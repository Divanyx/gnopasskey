# Security

Report vulnerabilities through GitHub's private reporting (Security → Report a vulnerability).

## Parts

| Part | Runs as | Can approve a request |
|---|---|---|
| `omapasskeyd` | its own user, sandboxed, no network | only after the keys were pressed |
| Prompt (GNOME Shell extension) | you | no, it reads a one-way status stream |
| *Passkeys* app | you | no, listing and deleting need the PIN and the keys |
| `gnopasskey-admin` | root through polkit, password every time | no, it sets the PIN and keys or erases everything |

The service is the unchanged Omapasskey release. Its key hierarchy, CTAP details and limits
are in [its SECURITY.md](https://github.com/Divanyx/omapasskey/blob/main/SECURITY.md).

## Protected against

- **Programs running as you.** The service reads the confirm keys itself, only from real
  hardware, and before it checks a PIN, so programs cannot use up PIN attempts either.
- **Copied disks and backups.** The stored keys work only in this TPM.
- **Hostile names.** Websites choose account names. They are shown as plain text without
  control or direction characters. Site names show anything but plain ASCII as an escape, and
  long ones lose their start, not the end that says who owns them.

## Not protected against

- **Root while you type the PIN.** Root can read it, and can then use the TPM.
- **PIN guessing by root if the TPM's lockout has no password.** The app shows a banner then;
  `sudo omapasskey tpm protect` sets one.
- **Fake prompts and fake PIN dialogs** by programs running as you. Compare the site with the
  browser's own dialog. A PIN alone is useless without the keys.
- **Someone at your unlocked computer who knows the PIN.**

The PIN is not kept after a request, but JavaScript cannot wipe it from memory. Closing the
app ends its process. The app locks itself after five minutes without input.

## Installation

The two service binaries are checked against `system/SHA256SUMS` after they are copied to a
root-owned place. They are reproducible and attested; CI checks the sums and the attestation.
The installer itself runs from your clone, so run it only from a session you trust.
