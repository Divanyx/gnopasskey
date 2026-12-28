#!/usr/bin/env bash
# Installs Gnopasskey for this computer and enables it for the current user.
#   ./install.sh             install or update (asks for sudo)
#   ./install.sh uninstall   remove it, keep passkeys and settings
#   ./install.sh purge       remove it and erase every passkey
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

SERVICE_VERSION=1.2.3
UUID=gnopasskey@divanyx.github.io
ID=io.github.divanyx.Gnopasskey
SERVICE=/usr/local/lib/omapasskey
CLI=/usr/local/bin/omapasskey
HELPER=/usr/local/lib/gnopasskey
APP=/usr/local/share/gnopasskey
EXTENSION=/usr/local/share/gnome-shell/extensions/$UUID
UNIT=/etc/systemd/system/omapasskeyd.service
CONF=/etc/omapasskey/omapasskey.conf
POLICY=/usr/share/polkit-1/actions/io.github.divanyx.gnopasskey.policy

die() { echo "Error: $*" >&2; exit 1; }
step() { printf '\n==> %s\n' "$*"; }
[[ $EUID -ne 0 ]] || die "run this as your own user; it calls sudo itself."

toggle_extension() { # true or false
  local script='
const Gio = imports.gi.Gio;
const [uuid, on] = ARGV;
const settings = new Gio.Settings({schema_id: "org.gnome.shell"});
const others = key => settings.get_strv(key).filter(u => u !== uuid);
const enabled = others("enabled-extensions");
settings.set_strv("enabled-extensions", on === "true" ? [...enabled, uuid] : enabled);
settings.set_strv("disabled-extensions", others("disabled-extensions"));
Gio.Settings.sync();'
  gjs -c "$script" "$UUID" "$1" || true
  # Read it back: a silent failure here would leave the prompt switched off.
  local now=false
  [[ $(gsettings get org.gnome.shell enabled-extensions) != *"'$UUID'"* ]] || now=true
  [[ $now == "$1" ]] || echo "Could not change the extension list; use the Extensions app."
}

install_all() {
  [[ -e /dev/tpmrm0 ]] || die "no TPM 2.0 found. Enable the TPM (fTPM or PTT) in the firmware setup."
  local tool arch name want answer
  for tool in curl gjs gnome-shell gsettings pkexec python3 sha256sum sudo; do
    command -v "$tool" >/dev/null || die "$tool is needed."
  done
  [[ $(gnome-shell --version) == "GNOME Shell 51"* ]] || die "GNOME Shell 51 is needed."
  (($(systemctl --version | awk 'NR==1 {print int($2)}') >= 254)) || die "systemd 254 or newer is needed."
  case $(uname -m) in
    x86_64) arch=amd64 ;;
    aarch64) arch=arm64 ;;
    *) die "no service build for $(uname -m)." ;;
  esac

  cat <<'TXT'
Gnopasskey stores passkeys in this computer's TPM. With sudo, this installs:
  - omapasskeyd, a sandboxed system service, and its command-line tool
  - the Passkeys app, its administrator helper and polkit rule
  - the GNOME Shell extension that shows the confirmation prompt
The two service binaries come from GitHub and are checked against pinned
SHA-256 sums. Existing passkeys and settings are kept.
TXT
  read -r -p "Continue? [y/N] " answer
  [[ $answer == [yY]* ]] || die "nothing was changed."

  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  step "Downloading omapasskeyd $SERVICE_VERSION"
  for name in omapasskeyd omapasskey; do
    curl --proto '=https' --tlsv1.2 -fsSL --retry 3 --max-time 180 -o "$tmp/$name" \
      "https://github.com/Divanyx/omapasskey/releases/download/v$SERVICE_VERSION/$name-linux-$arch"
  done

  step "Installing (sudo)"
  sudo install -d /usr/local/bin "$SERVICE" "$HELPER" "$APP" "$EXTENSION" /etc/omapasskey "$UNIT.d"
  for name in omapasskeyd omapasskey; do
    want=$(awk -v f="$name-linux-$arch" '$2 == f {print $1}' system/SHA256SUMS)
    [[ -n $want ]] || die "no pinned checksum for $name-linux-$arch"
    # Checked as a root-owned copy, so nothing can swap it after the check.
    sudo install -m 0600 "$tmp/$name" "$SERVICE/.$name.new"
    if ! echo "$want  $SERVICE/.$name.new" | sudo sha256sum -c --quiet; then
      sudo rm -f "$SERVICE/.$name.new"
      die "$name does not match its pinned checksum; it was not installed."
    fi
    sudo chmod 0755 "$SERVICE/.$name.new"
  done
  sudo mv "$SERVICE/.omapasskeyd.new" "$SERVICE/omapasskeyd"
  sudo mv "$SERVICE/.omapasskey.new" "$CLI"
  sudo install -m 0644 system/omapasskeyd.service "$UNIT"
  sudo install -m 0644 system/memory.conf "$UNIT.d/gnopasskey-memory.conf"
  sudo install -Dm 0644 system/omapasskey.sysusers /etc/sysusers.d/omapasskey.conf
  sudo install -Dm 0644 system/omapasskey.modules-load /etc/modules-load.d/omapasskey.conf
  sudo test -e "$CONF" || printf '%s\n' \
    "# Users whose desktop shows the prompts, by UID." "users = $(id -u)" \
    "min_pin_length = 6" "# Seconds to press the keys (5-120)." "presence_timeout = 30" \
    "confirm_keys = leftctrl+rightctrl" | sudo install -m 0644 /dev/stdin "$CONF"

  grep -Eq "^[[:space:]]*users[[:space:]]*=(.*[, ])?$(id -u)([, #]|\$)" "$CONF" ||
    echo "Note: add your UID $(id -u) to 'users' in $CONF, or prompts stay hidden for you."

  sudo install -m 0755 app/gnopasskey-admin "$HELPER/gnopasskey-admin"
  sudo install -Dm 0644 data/io.github.divanyx.gnopasskey.policy "$POLICY"
  sudo install -m 0644 app/main.js app/service.js app/VERSION extension/text.js "$APP/"
  sudo install -m 0644 extension/* "$EXTENSION/"
  sudo install -Dm 0644 "data/$ID.desktop" "/usr/local/share/applications/$ID.desktop"
  sudo install -Dm 0644 "data/$ID.svg" "/usr/local/share/icons/hicolor/scalable/apps/$ID.svg"

  sudo systemd-sysusers /etc/sysusers.d/omapasskey.conf
  sudo systemctl daemon-reload
  sudo systemctl enable --quiet omapasskeyd
  sudo systemctl reset-failed omapasskeyd 2>/dev/null || true
  sudo systemctl restart omapasskeyd || {
    sudo journalctl -u omapasskeyd -b -n 15 --no-pager -o cat
    die "the service did not start; its log is above."
  }
  toggle_extension true

  step "Done"
  cat <<'TXT'
1. Log out and back in, so GNOME loads the prompt.
2. Open "Passkeys" and set a PIN.
3. Try it on https://webauthn.io

These passkeys cannot be copied off this computer. Keep a second way to sign
in to every account.
TXT
}

uninstall_all() {
  local answer
  if [[ $1 == purge ]]; then
    read -r -p "Every passkey on this computer will be lost. Type 'erase' to continue: " answer
    [[ $answer == erase ]] || die "nothing was changed."
  fi
  toggle_extension false
  sudo systemctl disable --now omapasskeyd 2>/dev/null || true
  sudo rm -f "$UNIT" "$UNIT.d/gnopasskey-memory.conf" "$CLI" "$POLICY" \
    /etc/sysusers.d/omapasskey.conf /etc/modules-load.d/omapasskey.conf \
    "/usr/local/share/applications/$ID.desktop" "/usr/local/share/icons/hicolor/scalable/apps/$ID.svg"
  sudo rmdir "$UNIT.d" 2>/dev/null || true
  sudo rm -rf "$SERVICE" "$HELPER" "$APP" "$EXTENSION"
  sudo systemctl daemon-reload
  if [[ $1 == purge ]]; then
    sudo rm -rf /var/lib/omapasskey /etc/omapasskey
    echo "Removed, passkeys erased."
  else
    echo "Removed. Passkeys are still in /var/lib/omapasskey."
  fi
}

case ${1:-install} in
  install) install_all ;;
  uninstall | purge) uninstall_all "$1" ;;
  *) sed -n '2,5p' install.sh | cut -c3-; exit 2 ;;
esac
