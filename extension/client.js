import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.SocketClient.prototype, 'connect_async', 'connect_finish');
// The shell itself binds this to the byte variant, and the first binding wins.
Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async', 'read_line_finish');

const decoder = new TextDecoder();
const SOCKET = '/run/omapasskey/status.sock';

// Follows the service's read-only event stream. Nothing is ever sent: this
// side can show a request but has no way to approve one.
export class StatusClient {
    constructor(onMessage, onLost) {
        this._onMessage = onMessage;
        this._onLost = onLost;
        this._cancellable = new Gio.Cancellable();
        this._delay = 2;
        this._run();
    }

    async _run() {
        const cancellable = this._cancellable;
        let connection = null;
        try {
            connection = await new Gio.SocketClient().connect_async(
                Gio.UnixSocketAddress.new(SOCKET), cancellable);
            const input = new Gio.DataInputStream({base_stream: connection.get_input_stream()});
            for (;;) {
                const [line] = await input.read_line_async(GLib.PRIORITY_DEFAULT, cancellable);
                if (line === null || cancellable.is_cancelled())
                    break;
                this._delay = 2;
                try {
                    this._onMessage(JSON.parse(decoder.decode(line)));
                } catch (e) {
                    console.warn(`Gnopasskey: ${e.message}`);
                }
            }
        } catch {
            // Not installed, stopped or restarting: retried below.
        }
        connection?.close_async(GLib.PRIORITY_DEFAULT, null, null);
        if (cancellable.is_cancelled())
            return;
        this._onLost();
        this._retry = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, this._delay, () => {
            this._retry = 0;
            this._run();
            return GLib.SOURCE_REMOVE;
        });
        this._delay = Math.min(this._delay * 2, 30);
    }

    destroy() {
        this._cancellable.cancel();
        if (this._retry)
            GLib.source_remove(this._retry);
        this._retry = 0;
    }
}
