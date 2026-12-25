import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {BarLevel} from 'resource:///org/gnome/shell/ui/barLevel.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {describe, keyLabels, outcomeText} from './text.js';

const TICK_MS = 200;

// The confirmation card. It takes neither keyboard focus nor clicks: the
// browser keeps both, and the service reads the confirm keys from the
// keyboard itself. St.Label shows plain text; markup is never enabled.
export class Prompt {
    show(prompt, {countdown = true} = {}) {
        this.hide();
        this._id = prompt.id;
        const {title, subject, destructive} = describe(prompt);
        const monitor = Main.layoutManager.focusMonitor ?? Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;

        this._overlay = new St.Widget({
            style_class: 'gnopasskey-dim',
            layout_manager: new Clutter.BinLayout(),
            reactive: false,
            x: monitor.x, y: monitor.y, width: monitor.width, height: monitor.height,
            opacity: 0,
        });
        const card = new St.BoxLayout({
            style_class: `modal-dialog gnopasskey-card${destructive ? ' gnopasskey-destructive' : ''}`,
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
            accessible_role: Atk.Role.ALERT,
            accessible_name: `${title} ${subject}`,
        });
        this._overlay.add_child(card);

        this._icon = new St.Icon({
            style_class: 'gnopasskey-icon',
            icon_name: destructive ? 'dialog-warning-symbolic' : 'dialog-password-symbolic',
            x_align: Clutter.ActorAlign.CENTER,
        });
        card.add_child(this._icon);

        const text = new St.BoxLayout({
            style_class: 'message-dialog-content',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        text.add_child(new St.Label({style_class: 'message-dialog-title', text: title}));
        if (subject) {
            const site = new St.Label({style_class: 'message-dialog-description gnopasskey-site', text: subject});
            // Cut the start, not the end: the end of a host name says who owns it.
            site.clutter_text.ellipsize = Pango.EllipsizeMode.START;
            text.add_child(site);
        }
        card.add_child(text);

        this._keys = new St.BoxLayout({
            style_class: 'gnopasskey-keys',
            x_align: Clutter.ActorAlign.CENTER,
        });
        const labels = keyLabels(prompt);
        labels.forEach((label, i) => {
            if (i > 0)
                this._keys.add_child(new St.Label({text: '+', y_align: Clutter.ActorAlign.CENTER}));
            this._keys.add_child(new St.Label({style_class: 'gnopasskey-key', text: label}));
        });
        card.add_child(this._keys);

        this._hint = new St.Label({
            style_class: 'gnopasskey-hint',
            text: 'Press together to approve · Esc to cancel',
            x_align: Clutter.ActorAlign.CENTER,
        });
        card.add_child(this._hint);

        this._bar = new BarLevel({style_class: 'gnopasskey-time', x_expand: true, value: 1});
        this._bar.visible = countdown;
        card.add_child(this._bar);

        Main.layoutManager.addTopChrome(this._overlay);
        global.compositor.disable_unredirect();
        this._overlay.ease({opacity: 255, duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD});

        if (countdown) {
            const total = Math.max(1000, Number(prompt.timeoutMs) || 30000);
            const start = GLib.get_monotonic_time();
            this._tick = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK_MS, () => {
                const left = 1 - (GLib.get_monotonic_time() - start) / 1000 / total;
                this._bar.value = Math.max(0, left);
                if (left > 0)
                    return GLib.SOURCE_CONTINUE;
                this._tick = 0;
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    finish(id, result) {
        if (!this._overlay || id !== this._id)
            return;
        this._stopTick();
        const ok = result === 'confirmed';
        this._icon.icon_name = ok ? 'object-select-symbolic' : 'process-stop-symbolic';
        this._hint.text = outcomeText(result);
        // Faded rather than removed, so the card keeps its size.
        this._keys.opacity = 0;
        this._bar.opacity = 0;
        this._close = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ok ? 700 : 4000, () => {
            this._close = 0;
            this.hide();
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopTick() {
        if (this._tick)
            GLib.source_remove(this._tick);
        this._tick = 0;
    }

    hide() {
        this._stopTick();
        if (this._close)
            GLib.source_remove(this._close);
        this._close = 0;
        if (!this._overlay)
            return;
        global.compositor.enable_unredirect();
        this._overlay.destroy();
        this._overlay = this._icon = this._hint = this._keys = this._bar = null;
    }
}
