#!/usr/bin/env python3
"""List Maestro flows (Flashcard or Ask Flash) that failed or never ran.

Default: REPORT, the Flashcard flows. With --failed first (--failed REPORT DIR
[EXCLUDED_TAG]), the same for the flows in DIR, leaving out config.yaml and any
flow tagged EXCLUDED_TAG (the Ask Flash retry). With --causes first, print each
failed flow's name and the first lines of its failure instead, so a failed first pass says why in the job log (Maestro's
console prints only "[Failed] <name>").
"""

import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


# Maestro's own start-up polling of the XCUITest driver, logged at INFO while
# the driver comes up. It is not a flow failure and buries the real cause.
NOISE = re.compile(r"xcTestDriverStatusCheck")


def cause_lines(text: str) -> list:
    """The non-empty lines of a failure message, without Maestro's own noise."""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return [line for line in lines if not NOISE.search(line)]


def flows_to_retry(report, directory=".maestro/flashcard", excluded_tag=None) -> list:
    """Flows in `directory` that failed in the report or never ran, sorted.

    Empty when there is no readable report or it holds no test cases: the
    workflow then retries the whole directory.
    """
    expected = set()
    for path in Path(directory).glob("*.yaml"):
        if path.name == "config.yaml":
            continue
        if excluded_tag and re.search(
            r"^tags:\s*\[[^\]]*\b" + re.escape(excluded_tag) + r"\b",
            path.read_text(),
            re.MULTILINE,
        ):
            continue
        expected.add(path)
    try:
        cases = list(ET.parse(report).iter("testcase"))
    except (OSError, ET.ParseError):
        return []
    if not cases:
        return []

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
    return sorted(retry)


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
        args = sys.argv[2:]
        flows = flows_to_retry(
            args[0] if args else "",
            args[1] if len(args) > 1 else ".maestro/flashcard",
            args[2] if len(args) > 2 else None,
        )
    else:
        flows = flows_to_retry(sys.argv[1] if len(sys.argv) > 1 else "")
    for path in flows:
        print(path)


if __name__ == "__main__":
    main()
