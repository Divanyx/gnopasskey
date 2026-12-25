# Gnopasskey

Passkeys for GNOME, stored in this computer's TPM. The GNOME version of
[Omapasskey](https://github.com/Divanyx/omapasskey), using the same service.

![The confirmation prompt](preview.png)

> **Early version.** The interface was tested on GNOME 51 with a simulated TPM and
> simulated key presses. Reports are welcome.

- Browsers see a USB security key, so Firefox and Chromium need no extension.
- Every use needs your PIN **and Left Ctrl + Right Ctrl on a physical keyboard**. Programs,
  scripts and remote desktops cannot press them.
- Private keys are created in the TPM and cannot be exported, not even by root.
- The prompt follows the GNOME theme, light or dark, and your accent color.
- The *Passkeys* app lists and deletes passkeys and changes the PIN and the keys.

## Memory

Only the service stays in memory, and systemd caps it at **20 MB** (`MemoryMax`). A test
build with the TPM simulator inside it peaked at 15.8 MB. The prompt is part of GNOME Shell and
starts no process of its own. The *Passkeys* app is a normal GTK app that peaked at 67 MB while
open; closing it ends it.

## Install

Needs GNOME 51, a TPM 2.0, systemd 254 or newer, `gjs`, `polkit` and `python3`.

    git clone https://github.com/Divanyx/gnopasskey && cd gnopasskey
    ./install.sh             # lists what it installs, asks, then uses sudo
    ./install.sh uninstall   # keeps your passkeys; "purge" erases them

Log out and back in, open *Passkeys*, set a PIN, and try it on [webauthn.io](https://webauthn.io).

**Passkeys made here cannot be copied or backed up.** Clearing the TPM or replacing the
mainboard loses them. Keep a second way to sign in to every account.

## Limits

- Bluetooth LE keyboards cannot confirm: Linux presents them like software keyboards.
- Chromium may ask for the keys twice, once to choose the key and once for the PIN.
- WebKitGTK apps, such as GNOME Web, have no passkey support.

See [SECURITY.md](SECURITY.md) for what this protects against and what it does not.

## Development

    gjs -m tests/text.js && python3 tests/test_admin.py && python3 tests/test_static.py

`extension/` is the prompt, `app/` the manager and its root helper, `system/` the service unit
and pinned checksums. The service itself is developed in Omapasskey.

[MIT](LICENSE)
