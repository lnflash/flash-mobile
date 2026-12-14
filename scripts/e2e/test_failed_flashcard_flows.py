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

    def test_timestamped_info_line_without_the_token_is_kept(self):
        line = "20:15:44.720 [ INFO] real cause logged at info level"
        self.assertEqual(failed_flows.cause_lines(line), [line])

    def test_failed_flow_is_listed_and_unrun_flow_is_too(self):
        with tempfile.TemporaryDirectory() as tmp:
            flow_dir = Path(tmp)
            (flow_dir / "a.yaml").write_text("tags: [assistant]\n")
            (flow_dir / "b.yaml").write_text("tags: [assistant]\n")
            (flow_dir / "f.yaml").write_text("tags: [assistant, funded]\n")
            (flow_dir / "config.yaml").write_text("x: 1\n")
            report = Path(tmp) / "r.xml"
            report.write_text(
                "<testsuites><testsuite>"
                f"<testcase name='a' file='{flow_dir}/a.yaml'><failure message='x'/></testcase>"
                "</testsuite></testsuites>"
            )
            found = failed_flows.flows_to_retry(str(report), str(flow_dir), "funded")
            # a failed, b never ran; funded f and config are not expected.
            self.assertEqual([p.name for p in found], ["a.yaml", "b.yaml"])

    def test_passed_flow_is_not_listed(self):
        with tempfile.TemporaryDirectory() as tmp:
            flow_dir = Path(tmp)
            (flow_dir / "a.yaml").write_text("tags: [assistant]\n")
            report = Path(tmp) / "r.xml"
            report.write_text(
                f"<testsuites><testsuite><testcase name='a' file='{flow_dir}/a.yaml'/></testsuite></testsuites>"
            )
            self.assertEqual(failed_flows.flows_to_retry(str(report), str(flow_dir), "funded"), [])

    def test_file_that_is_not_a_checked_in_flow_is_not_listed(self):
        with tempfile.TemporaryDirectory() as tmp:
            flow_dir = Path(tmp)
            (flow_dir / "a.yaml").write_text("tags: [assistant]\n")
            report = Path(tmp) / "r.xml"
            report.write_text(
                "<testsuites><testsuite><testcase name='z' file='elsewhere/z.yaml'><failure message='x'/></testcase>"
                f"<testcase name='a' file='{flow_dir}/a.yaml'/></testsuite></testsuites>"
            )
            self.assertEqual(failed_flows.flows_to_retry(str(report), str(flow_dir), "funded"), [])

    def test_missing_or_malformed_report_prints_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            flow_dir = Path(tmp)
            (flow_dir / "a.yaml").write_text("tags: [assistant]\n")
            self.assertEqual(failed_flows.flows_to_retry(str(flow_dir / "none.xml"), str(flow_dir)), [])
            bad = flow_dir / "bad.xml"
            bad.write_text("<not xml")
            self.assertEqual(failed_flows.flows_to_retry(str(bad), str(flow_dir)), [])
            out = self.run_main("--failed", str(bad), str(flow_dir), "funded")
            self.assertEqual(out, "")


if __name__ == "__main__":
    unittest.main()
