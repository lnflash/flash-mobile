#!/usr/bin/env python3
"""List Flashcard Maestro flows that failed or were skipped after a driver loss.

With --failed first, print the file of each failed test case in the report
(the Ask Flash retry). With --causes first, print each failed flow's name and the first lines of its
failure instead, so a failed first pass says why in the job log (Maestro's
console prints only "[Failed] <name>").
"""

import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


# Maestro's own start-up polling of the XCUITest driver, logged at INFO while
# the driver comes up. It is not a flow failure and buries the real cause.
NOISE = re.compile(
    r"xcTestDriverStatusCheck|^\d{2}:\d{2}:\d{2}\.\d+\s+\[\s*INFO\s*\]"
)


def cause_lines(text: str) -> list:
    """The non-empty lines of a failure message, without Maestro's own noise."""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return [line for line in lines if not NOISE.search(line)]


def failed_files(report: str) -> None:
    """Print the file of each failed test case (no skipped-flow logic)."""
    try:
        cases = list(ET.parse(report).iter("testcase"))
    except (OSError, ET.ParseError):
        return  # No report: the workflow retries the whole directory.
    for case in cases:
        failed = case.find("failure") is not None or case.find("error") is not None
        if failed and case.get("file"):
            print(case.get("file"))


def causes(report: str) -> None:
    try:
        cases = list(ET.parse(report).iter("testcase"))
    except (OSError, ET.ParseError) as error:
        print(f"no JUnit report to read causes from ({error})")
        return
    for case in cases:
        for tag in ("failure", "error"):
            node = case.find(tag)
            if node is None:
                continue
            text = "\n".join(
                part for part in (node.get("message"), node.text) if part
            )
            lines = cause_lines(text)
            print(f"{case.get('name', '?')}: {tag}")
            for line in lines[:3] or ["(no message)"]:
                # Whole lines: the workflow scrubs, then cuts.
                print(f"  {line}")


def main() -> None:
    if sys.argv[1:2] == ["--causes"]:
        causes(sys.argv[2] if len(sys.argv) > 2 else "")
        return
    if sys.argv[1:2] == ["--failed"]:
        failed_files(sys.argv[2] if len(sys.argv) > 2 else "")
        return
    expected = {
        path
        for path in Path(".maestro/flashcard").glob("*.yaml")
        if path.name != "config.yaml"
    }
    try:
        cases = list(ET.parse(sys.argv[1]).iter("testcase"))
    except (IndexError, OSError, ET.ParseError):
        return  # No report: the workflow retries the whole directory.
    if not cases:
        return

    seen = set()
    retry = set()
    for case in cases:
        path = Path(case.get("file", ""))
        if path not in expected:
            continue
        seen.add(path)
        if case.find("failure") is not None or case.find("error") is not None:
            retry.add(path)

    retry.update(expected - seen)
    for path in sorted(retry):
        print(path)


if __name__ == "__main__":
    main()
