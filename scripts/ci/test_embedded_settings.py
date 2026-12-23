"""Run: python3 -m unittest discover -s scripts/ci -p test_embedded_settings.py"""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

import check_embedded_settings as check


class EmbeddedSettings(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.write("config/embedded-settings.json", json.dumps(
            {"every": ["PUBLIC"], "debugOnly": ["DEV_ONLY"]}))

    def write(self, path, text):
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)

    def android(self, variant, config, values):
        self.write(f"{check.ANDROID}/source/buildConfig/{variant}/com/lnflash/BuildConfig.java",
                   'public static final boolean DEBUG = false;\n' + "".join(
                       f'public static final String {name} = "secret-value";\n' for name in config))
        self.write(f"{check.ANDROID}/res/resValues/{variant}/values/gradleResValues.xml",
                   '<string name="google_app_id">x</string>' + "".join(
                       f'<string name="{name}" translatable="false">secret-value</string>' for name in values))

    def ios(self, names):
        pairs = ",".join(f'@"{name}":@"secret: \\"value\\""' for name in names)
        self.write(check.IOS, f"  #define DOT_ENV @{{ {pairs} }};\n")

    def run_check(self, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            status = check.main(list(args), self.root)
        self.assertNotIn("secret", out.getvalue())
        return status, out.getvalue()

    def test_listed_settings_pass(self):
        self.android("release", ["PUBLIC"], ["PUBLIC"])
        self.ios(["PUBLIC"])
        self.assertEqual(self.run_check("android")[0], 0)
        self.assertEqual(self.run_check("ios")[0], 0)

    def test_unlisted_setting_fails_unnamed(self):
        self.android("release", ["PUBLIC", "OTHER"], ["PUBLIC"])
        self.ios(["PUBLIC", "OTHER"])
        for platform in ("android", "ios"):
            status, output = self.run_check(platform)
            self.assertEqual(status, 1)
            self.assertNotIn("OTHER", output)
            self.assertIn("OTHER", self.run_check(platform, "--names")[1])

    def test_unlisted_android_resource_fails(self):
        self.android("release", ["PUBLIC"], ["PUBLIC", "OTHER"])
        self.assertEqual(self.run_check("android")[0], 1)

    def test_debug_only_setting(self):
        self.android("release", ["DEV_ONLY"], [])
        self.android("debug", ["DEV_ONLY"], [])
        self.ios(["DEV_ONLY"])
        self.assertEqual(self.run_check("android")[0], 1)
        self.assertEqual(self.run_check("android", "--debug")[0], 0)
        self.assertEqual(self.run_check("ios")[0], 1)
        self.assertEqual(self.run_check("ios", "--debug")[0], 0)

    def test_no_build_fails(self):
        self.assertEqual(self.run_check("android")[0], 1)
        self.assertEqual(self.run_check("ios")[0], 1)
        for untouched in ("", "  #define DOT_ENV @{  };\n"):
            self.write(check.IOS, untouched)
            self.assertEqual(self.run_check("ios")[0], 1)

    def test_wrong_usage(self):
        self.assertEqual(self.run_check()[0], 2)
        self.assertEqual(self.run_check("ios", "--unknown")[0], 2)


if __name__ == "__main__":
    unittest.main()
