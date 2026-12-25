import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.SocketClient.prototype, 'connect_async', 'connect_finish');
Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async', 'read_line_finish_utf8');
Gio._promisify(Gio.OutputStream.prototype, 'write_all_async', 'write_all_finish');
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async', 'communicate_utf8_finish');

const RUN = '/run/omapasskey';
const DAEMON = '/usr/local/lib/omapasskey/omapasskeyd';
const HELPER = '/usr/local/lib/gnopasskey/gnopasskey-admin';

export const installed = () => GLib.file_test(DAEMON, GLib.FileTest.IS_EXECUTABLE);

async function open(name, cancellable) {
    const connection = await new Gio.SocketClient().connect_async(
        Gio.UnixSocketAddress.new(`${RUN}/${name}`), cancellable);
    return [connection, new Gio.DataInputStream({base_stream: connection.get_input_stream()})];
}

// Follows the status stream until it ends.
export async function follow(onMessage, cancellable) {
    const [connection, input] = await open('status.sock', cancellable);
    try {
        for (;;) {
            const [line] = await input.read_line_async(GLib.PRIORITY_DEFAULT, cancellable);
            if (line === null)
                return;
            onMessage(JSON.parse(line));
        }
    } finally {
        connection.close(null);
    }
}

// One request to the manager socket. The service answers only after the
// confirm keys were pressed; cancelling closes the socket, which withdraws it.
export async function manage(request, cancellable) {
    const [connection, input] = await open('manage.sock', cancellable);
    try {
        const bytes = new TextEncoder().encode(`${JSON.stringify(request)}\n`);
        await connection.get_output_stream().write_all_async(bytes, GLib.PRIORITY_DEFAULT, cancellable);
        const [line] = await input.read_line_async(GLib.PRIORITY_DEFAULT, cancellable);
        const reply = JSON.parse(line ?? '{"error":"the service closed the connection"}');
        if (!reply.ok)
            throw new Error(reply.error);
        return reply.data ?? [];
    } finally {
        connection.close(null);
    }
}

// Root-only commands. Returns false when the password dialog was dismissed.
export async function admin(request) {
    const process = Gio.Subprocess.new(['pkexec', HELPER],
        Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
    const [out] = await process.communicate_utf8_async(`${JSON.stringify(request)}\n`, null);
    if (process.get_if_exited() && process.get_exit_status() === 126)
        return false;
    if (!out)
        throw new Error('Administrator access was not granted');
    const reply = JSON.parse(out);
    if (!reply.ok)
        throw new Error(reply.error || 'the service refused the request');
    return true;
}
