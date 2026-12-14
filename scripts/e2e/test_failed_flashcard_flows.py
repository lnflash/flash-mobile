"""Tests for failed-flashcard-flows.py: python3 -I -m unittest discover scripts/e2e"""

import contextlib
import importlib.util
import io
import os
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("failed_flows", HERE / "failed-flashcard-flows.py")
failed_flows = importlib.util.module_from_spec(spec)
spec.loader.exec_module(failed_flows)

NOISE_LINE = (
    "20:15:44.720 [ INFO] xcuitest.installer.LocalXCTestInstaller."
    "xcTestDriverStatusCheck: [Failed] Perform XCUITest driver status check "
    "on ABC, exception: java.net.ConnectException"
)

REPORT = f"""<testsuites><testsuite>
<testcase name="Ask Flash check balance" file=".maestro/assistant/check-balance.yaml">
<failure message="Assertion is false: id: ask-flash-balances is visible">{NOISE_LINE}
{NOISE_LINE}
Second real line</failure></testcase>
<testcase name="ok" file=".maestro/assistant/other.yaml"/>
</testsuite></testsuites>"""


class FailedFlows(unittest.TestCase):
    def run_main(self, *args):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "report.xml")
            Path(path).write_text(REPORT)
            out = io.StringIO()
            old = failed_flows.sys.argv
            failed_flows.sys.argv = ["x", *[path if a == "REPORT" else a for a in args]]
            try:
                with contextlib.redirect_stdout(out):
                    failed_flows.main()
            finally:
                failed_flows.sys.argv = old
            return out.getvalue()

    def test_noise_is_dropped(self):
        self.assertEqual(failed_flows.cause_lines(NOISE_LINE), [])
        self.assertEqual(failed_flows.cause_lines(f"real\n{NOISE_LINE}\nmore"), ["real", "more"])

    def test_real_info_line_without_noise_is_kept(self):
        self.assertEqual(failed_flows.cause_lines("Element not found"), ["Element not found"])

    def test_causes_prints_only_real_lines(self):
        out = self.run_main("--causes", "REPORT")
        self.assertIn("Assertion is false", out)
        self.assertIn("Second real line", out)
        self.assertNotIn("xcTestDriverStatusCheck", out)

    def test_failed_lists_only_failed_files(self):
        out = self.run_main("--failed", "REPORT")
        self.assertEqual(out.split(), [".maestro/assistant/check-balance.yaml"])


if __name__ == "__main__":
    unittest.main()
