import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';

import * as Service from './service.js';
import {safeName, safeSite} from './text.js';

const APP_ID = 'io.github.divanyx.Gnopasskey';
const REPO = 'https://github.com/Divanyx/gnopasskey';
const LOCK_AFTER_SECONDS = 300;

const sentence = s => s ? s[0].toUpperCase() + s.slice(1) : '';
const escape = s => GLib.markup_escape_text(s, -1);
const date = seconds => GLib.DateTime.new_from_unix_local(seconds).format('%d-%m-%Y %H:%M');
const button = (label, action, classes = []) => {
    const b = new Gtk.Button({label, halign: Gtk.Align.CENTER, css_classes: ['pill', ...classes]});
    b.connect('clicked', action);
    return b;
};
// Names in the list are chosen by websites, so widgets must not parse markup.
// Set first and on its own: in one call the title could be applied before it.
const plain = (type, props) => Object.assign(new type({use_markup: false}), props);

const Window = GObject.registerClass(class extends Adw.ApplicationWindow {
    _init(application) {
        super._init({application, title: 'Passkeys', default_width: 480, default_height: 620,
            width_request: 340, height_request: 400});
        this._state = null;
        this._alive = new Gio.Cancellable();

        const menu = new Gio.Menu();
        const service = new Gio.Menu();
        service.append('Change PIN…', 'win.change-pin');
        service.append('Confirmation Keys…', 'win.keys');
        service.append('Erase All Passkeys…', 'win.reset');
        menu.append_section(null, service);
        const about = new Gio.Menu();
        about.append('About Gnopasskey', 'win.about');
        menu.append_section(null, about);

        this._lockButton = new Gtk.Button({icon_name: 'system-lock-screen-symbolic', tooltip_text: 'Lock', visible: false});
        this._lockButton.connect('clicked', () => this._lock());
        const header = new Adw.HeaderBar();
        header.pack_start(this._lockButton);
        header.pack_end(new Gtk.MenuButton({icon_name: 'open-menu-symbolic', menu_model: menu, primary: true, tooltip_text: 'Main Menu'}));

        this._bin = new Adw.Bin({vexpand: true});
        this._banner = new Adw.Banner({title: 'Root could reset the PIN guess limit', button_label: 'Fix…'});
        this._banner.connect('button-clicked', () => this._explainLockout());
        this._toasts = new Adw.ToastOverlay({child: this._bin});
        const view = new Adw.ToolbarView({content: this._toasts});
        view.add_top_bar(header);
        view.add_top_bar(this._banner);
        this.content = view;

        this._actions = {};
        for (const [name, run] of Object.entries({
            'change-pin': () => this._pinDialog(true),
            'keys': () => this._keysDialog(),
            'reset': () => this._resetDialog(),
            'about': () => this._about(),
        })) {
            const action = new Gio.SimpleAction({name});
            action.connect('activate', run);
            this.add_action(action);
            this._actions[name] = action;
        }

        // Any input postpones the automatic lock.
        const keys = new Gtk.EventControllerKey({propagation_phase: Gtk.PropagationPhase.CAPTURE});
        keys.connect('key-pressed', () => { this._touch(); return false; });
        this.add_controller(keys);
        const motion = new Gtk.EventControllerMotion();
        motion.connect('motion', () => this._touch());
        this.add_controller(motion);

        this.connect('close-request', () => {
            this._alive.cancel();
            this._request?.cancel();
            this._clearTimer();
            return false;
        });
        this._render();
        this._follow();
    }

    async _follow() {
        while (!this._alive.is_cancelled()) {
            try {
                await Service.follow(m => this._handle(m), this._alive);
            } catch {
                // Not running yet; tried again below.
            }
            if (this._alive.is_cancelled())
                return;
            if (this._state) {
                this._state = null;
                this._lock();
            }
            await new Promise(done => GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
                done();
                return GLib.SOURCE_REMOVE;
            }));
        }
    }

    _handle(message) {
        if (message.type !== 'hello' && message.type !== 'state')
            return;
        const before = this._state;
        this._state = {...before, ...message.state};
        if (!before || before.pinSet !== this._state.pinSet)
            this._lock();
        else if (this._tries)
            this._tries.label = this._triesText();
        this._updateChrome();
    }

    _updateChrome() {
        const ready = this._state !== null;
        this._actions['change-pin'].enabled = ready && this._state.pinSet;
        this._actions['keys'].enabled = ready;
        this._actions['reset'].enabled = ready;
        this._banner.revealed = ready && this._state.pinSet && this._state.lockoutProtected === false;
        this._lockButton.visible = Boolean(this._passkeys);
    }

    _toast(title) {
        this._toasts.add_toast(plain(Adw.Toast, {title: safeName(sentence(title), 200)}));
    }

    _triesText() {
        const n = this._state?.pinRetries ?? 8;
        return n >= 8 ? '' : `${n} of 8 PIN attempts left`;
    }

    _keysText() {
        return (this._state?.confirmKeys?.length ? this._state.confirmKeys : ['Left Ctrl', 'Right Ctrl']).join(' + ');
    }

    // ---- pages

    _render() {
        this._tries = null;
        this._updateChrome();
        if (!this._state)
            this._bin.child = this._servicePage();
        else if (!this._state.pinSet)
            this._bin.child = new Adw.StatusPage({
                icon_name: 'dialog-password-symbolic',
                title: 'Choose a PIN',
                description: 'Browsers ask for it each time you use a passkey from this computer.',
                child: button('Set PIN…', () => this._pinDialog(false), ['suggested-action']),
            });
        else if (this._passkeys)
            this._bin.child = this._listPage();
        else
            this._bin.child = this._unlockPage();
    }

    _servicePage() {
        const installed = Service.installed();
        const command = installed ? 'sudo systemctl restart omapasskeyd' : './install.sh';
        const page = new Adw.StatusPage({
            icon_name: 'dialog-warning-symbolic',
            title: installed ? 'Service Not Running' : 'Service Not Installed',
            description: installed
                ? 'Start it in a terminal. This page updates by itself.'
                : 'Run the installer from the Gnopasskey folder in a terminal.',
        });
        page.child = new Gtk.Label({label: command, selectable: true, css_classes: ['monospace']});
        return page;
    }

    _unlockPage() {
        const entry = new Adw.PasswordEntryRow({title: 'PIN'});
        const group = new Adw.PreferencesGroup();
        group.add(entry);
        this._tries = new Gtk.Label({label: this._triesText(), css_classes: ['warning']});
        const show = button('Show Passkeys', () => unlock(), ['suggested-action']);
        show.sensitive = false;
        entry.connect('changed', () => (show.sensitive = entry.text.length > 0));
        entry.connect('entry-activated', () => unlock());
        const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 18});
        [group, show, this._tries].forEach(w => box.append(w));
        const unlock = async () => {
            if (!entry.text || !show.sensitive)
                return;
            const pin = entry.text;
            entry.text = '';
            box.sensitive = false;
            const list = await this._manage({cmd: 'list', pin});
            if (list) {
                this._passkeys = list;
                this._touch();
                this._render();
            } else {
                box.sensitive = true;
                entry.grab_focus();
            }
        };
        return new Adw.StatusPage({
            icon_name: 'system-lock-screen-symbolic',
            title: 'Passkeys Are Locked',
            description: escape(`Enter your PIN, then press ${this._keysText()}.`),
            child: new Adw.Clamp({maximum_size: 340, child: box}),
        });
    }

    _listPage() {
        if (!this._passkeys.length) {
            return new Adw.StatusPage({
                icon_name: 'dialog-password-symbolic',
                title: 'No Passkeys Yet',
                description: 'Add one in a website’s security settings. If the browser offers a choice, pick “security key”.',
            });
        }
        const page = new Adw.PreferencesPage();
        const sites = Map.groupBy(this._passkeys, p => p.rpId);
        for (const site of [...sites.keys()].sort()) {
            const group = new Adw.PreferencesGroup({title: escape(safeSite(site))});
            for (const p of sites.get(site)) {
                const item = plain(Adw.ExpanderRow, {
                    title: safeName(p.userName) || safeName(p.displayName) || 'Unnamed account',
                    subtitle: p.discoverable ? 'Passkey' : 'Security key',
                });
                const detail = (title, subtitle) =>
                    item.add_row(plain(Adw.ActionRow, {title, subtitle, css_classes: ['property'], subtitle_selectable: true}));
                if (p.displayName && p.displayName !== p.userName)
                    detail('Name', safeName(p.displayName));
                detail('Created', date(p.created));
                detail('Encryption (PRF)', p.prf ? 'Supported' : 'Not used');
                const remove = new Adw.ButtonRow({title: 'Delete Passkey…'});
                remove.add_css_class('destructive-action');
                remove.connect('activated', () => this._deleteDialog(p));
                item.add_row(remove);
                group.add(item);
            }
            page.add(group);
        }
        return page;
    }

    // ---- locking

    _clearTimer() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }

    _touch() {
        const now = GLib.get_monotonic_time();
        if (!this._passkeys || (this._timer && now - this._touched < 1e6))
            return;
        this._touched = now;
        this._clearTimer();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, LOCK_AFTER_SECONDS, () => {
            this._timer = 0;
            this._lock();
            return GLib.SOURCE_REMOVE;
        });
    }

    _lock() {
        this._clearTimer();
        this._passkeys = null;
        this._render();
    }

    // ---- requests

    // Asks the service, which waits for the confirm keys. Null on failure.
    async _manage(request) {
        this._request = new Gio.Cancellable();
        try {
            return await Service.manage(request, this._request);
        } catch (e) {
            if (!this._alive.is_cancelled())
                this._toast(e.message);
            return null;
        } finally {
            this._request = null;
        }
    }

    async _admin(request, done) {
        try {
            if (await Service.admin(request))
                this._toast(done);
        } catch (e) {
            this._toast(e.message);
        }
    }

    _dialog({heading, body, action, destructive = false, rows = [], valid = () => true}, run) {
        const dialog = new Adw.AlertDialog({heading, body, close_response: 'cancel', default_response: 'ok'});
        dialog.add_response('cancel', 'Cancel');
        dialog.add_response('ok', action);
        dialog.set_response_appearance('ok', destructive
            ? Adw.ResponseAppearance.DESTRUCTIVE : Adw.ResponseAppearance.SUGGESTED);
        const update = () => dialog.set_response_enabled('ok', valid());
        if (rows.length) {
            const group = new Adw.PreferencesGroup();
            for (const r of rows) {
                r.activates_default = true;
                r.connect('changed', update);
                group.add(r);
            }
            dialog.extra_child = group;
            dialog.focus_widget = rows[0];
        }
        update();
        dialog.connect('response', (_d, response) => {
            const values = rows.map(r => r.text);
            rows.forEach(r => (r.text = ''));
            if (response === 'ok')
                run(...values);
        });
        dialog.present(this);
    }

    _pinDialog(change) {
        const old = new Adw.PasswordEntryRow({title: 'Current PIN'});
        const pin = new Adw.PasswordEntryRow({title: 'New PIN'});
        const again = new Adw.PasswordEntryRow({title: 'Repeat New PIN'});
        const rows = change ? [old, pin, again] : [pin, again];
        this._dialog({
            heading: change ? 'Change PIN' : 'Set PIN',
            body: 'Use at least 6 characters. Letters make it much harder to guess. After 8 wrong attempts, only erasing all passkeys helps.',
            action: change ? 'Change' : 'Set PIN',
            rows,
            valid: () => [...pin.text].length >= 6 && new TextEncoder().encode(pin.text).length <= 63 &&
                pin.text === again.text && (!change || old.text.length > 0),
        }, (...v) => change
            ? this._admin({cmd: 'change-pin', pin: v[0], newPin: v[1]}, 'PIN changed')
            : this._admin({cmd: 'set-pin', pin: v[0]}, 'PIN set'));
    }

    _keysDialog() {
        const keys = new Adw.EntryRow({title: 'Two to four keys', text: this._state.confirmSpec || 'leftctrl+rightctrl'});
        this._dialog({
            heading: 'Confirmation Keys',
            body: 'Press these together to approve a request. The default is leftctrl+rightctrl.',
            action: 'Apply',
            rows: [keys],
            valid: () => /^[a-z0-9]{1,16}(\+[a-z0-9]{1,16}){1,3}$/.test(keys.text),
        }, value => this._admin({cmd: 'set-keys', keys: value}, 'Confirmation keys changed'));
    }

    _resetDialog() {
        const typed = new Adw.EntryRow({title: 'Type “erase” to continue'});
        this._dialog({
            heading: 'Erase All Passkeys?',
            body: 'The PIN and every passkey on this computer will be lost. You need another way to sign in to those sites.',
            action: 'Erase', destructive: true, rows: [typed],
            valid: () => typed.text === 'erase',
        }, () => this._admin({cmd: 'reset'}, 'All passkeys erased'));
    }

    _deleteDialog(p) {
        const pin = new Adw.PasswordEntryRow({title: 'PIN'});
        this._dialog({
            heading: 'Delete Passkey?',
            body: `You can no longer sign in to ${safeSite(p.rpId)} with it. Enter your PIN, then press ${this._keysText()}. Remove it from the website too.`,
            action: 'Delete', destructive: true, rows: [pin],
            valid: () => pin.text.length > 0,
        }, async value => {
            const list = await this._manage({cmd: 'delete', pin: value, id: p.id});
            // The window may have locked itself while waiting.
            if (list && this._passkeys) {
                this._passkeys = list;
                this._render();
                this._toast('Passkey deleted');
            }
        });
    }

    _explainLockout() {
        const dialog = new Adw.AlertDialog({
            heading: 'Protect the PIN Guess Limit',
            body: 'This TPM’s lockout has no password, so a program with root access could keep guessing your PIN. This command sets one and shows a recovery code to write down:',
            extra_child: new Gtk.Label({label: 'sudo omapasskey tpm protect', selectable: true, css_classes: ['monospace']}),
        });
        dialog.add_response('close', 'Close');
        dialog.present(this);
    }

    _about() {
        new Adw.AboutDialog({
            application_icon: APP_ID,
            application_name: 'Gnopasskey',
            developer_name: 'Divanyx',
            version: pkgVersion,
            comments: `Passkeys in this computer’s TPM.\nService: omapasskeyd ${escape(safeName(this._state?.version ?? '(not running)'))}`,
            website: REPO,
            issue_url: `${REPO}/issues`,
            license_type: Gtk.License.MIT_X11,
        }).present(this);
    }
});

const here = Gio.File.new_for_uri(import.meta.url).get_parent();
const [, versionBytes] = here.get_child('VERSION').load_contents(null);
const pkgVersion = new TextDecoder().decode(versionBytes).trim();

// No background mode: closing the window ends the process, and with it goes
// everything it knew.
const app = new Adw.Application({application_id: APP_ID});
app.connect('activate', () => (app.active_window ?? new Window(app)).present());
const quit = new Gio.SimpleAction({name: 'quit'});
quit.connect('activate', () => app.active_window ? app.active_window.close() : app.quit());
app.add_action(quit);
app.set_accels_for_action('app.quit', ['<Control>q']);
app.set_accels_for_action('window.close', ['<Control>w']);
await app.runAsync([]);
