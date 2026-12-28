"""Website-chosen names must never reach a markup parser, and the vendored
service files must keep what earlier reviews and bugs taught us."""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).parent.parent
read = lambda p: (ROOT / p).read_text()


class Static(unittest.TestCase):
    def test_no_markup(self):
        for p in ("app/main.js", "extension/prompt.js", "extension/extension.js"):
            for bad in (r"set_markup", r"use_markup['\"]?\s*[:=]\s*true", r"body_use_markup", r"tooltip_markup"):
                self.assertIsNone(re.search(bad, read(p)), f"{p}: {bad}")

    def test_rows_and_toasts_are_plain(self):
        self.assertIsNone(re.search(r"new Adw\.(ActionRow|ExpanderRow|Toast)\(", read("app/main.js")))

    def test_site_strings_are_cleaned(self):
        for field in ("rpId", "userName", "displayName"):
            for m in re.finditer(rf"[^\n]*p\.{field}[^\n]*", read("app/main.js")):
                line = m.group()
                if "groupBy" in line or "!==" in line:
                    continue
                self.assertRegex(line, rf"safe(Name|Site)\(p\.{field}\)", line)

    def test_prompt_takes_no_input(self):
        self.assertNotRegex(read("extension/prompt.js"), r"pushModal|grab_key_focus|reactive: true")

    def test_extension_never_writes_to_the_service(self):
        self.assertNotRegex(read("extension/client.js"), r"get_output_stream|manage\.sock|admin\.sock")

    def test_unit(self):
        unit = read("system/omapasskeyd.service")
        for line in ("OpenFile=/dev/uhid:uhid", "DeviceAllow=/dev/uhid rw", "DevicePolicy=closed",
                     "NoNewPrivileges=yes", "CapabilityBoundingSet=", "PrivateNetwork=yes"):
            self.assertIn(line + "\n", unit)
        self.assertIn("MemoryMax=20M", read("system/memory.conf"))

    def test_defaults(self):
        self.assertIn('"confirm_keys = leftctrl+rightctrl"', read("install.sh"))

    def test_installer_creates_missing_folders(self):
        # A fresh system may lack /etc/sysusers.d and similar folders.
        for line in read("install.sh").splitlines():
            if re.search(r"sudo install .*(/etc/\w[\w-]*\.d/|\$POLICY|/usr/local/share/)", line):
                self.assertRegex(line, r"install -(D|d)", line)
        self.assertIn("install -d /usr/local/bin ", read("install.sh"))


if __name__ == "__main__":
    unittest.main()
