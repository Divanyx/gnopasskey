"""python3 tests/test_admin.py"""
import importlib.machinery
import importlib.util
import json
import pathlib
import unittest

path = pathlib.Path(__file__).parent.parent / "app" / "gnopasskey-admin"
loader = importlib.machinery.SourceFileLoader("admin", str(path))
admin = importlib.util.module_from_spec(importlib.util.spec_from_loader("admin", loader))
loader.exec_module(admin)


class Parse(unittest.TestCase):
    def ok(self, req, want=None):
        self.assertEqual(admin.parse(json.dumps(req)), want or req)

    def bad(self, req):
        with self.assertRaises(ValueError):
            admin.parse(json.dumps(req))

    def test_accepts(self):
        self.ok({"cmd": "set-pin", "pin": "abcdef"})
        self.ok({"cmd": "change-pin", "pin": "a", "newPin": "b"})
        self.ok({"cmd": "reset"})
        self.ok({"cmd": "set-keys", "keys": "leftctrl+rightctrl"})

    def test_extra_fields_are_dropped(self):
        self.ok({"cmd": "reset", "code": "x"}, {"cmd": "reset"})

    def test_rejects(self):
        for req in ([], {}, {"cmd": "tpm-protect", "code": "x"}, {"cmd": "list", "pin": "x"},
                    {"cmd": "set-pin"}, {"cmd": "set-pin", "pin": 1}, {"cmd": ["reset"]},
                    {"cmd": "set-keys", "keys": "--help"}, {"cmd": "set-keys", "keys": "leftctrl"},
                    {"cmd": "set-keys", "keys": "a+b\n"}, {"cmd": "set-keys", "keys": "a+b;id"}):
            with self.subTest(req=req):
                self.bad(req)

    def test_not_json(self):
        with self.assertRaises(ValueError):
            admin.parse(b"")


if __name__ == "__main__":
    unittest.main()
