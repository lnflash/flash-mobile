#!/usr/bin/env python3
"""List Flashcard Maestro flows that failed or were skipped after a driver loss.

With --causes first, print each failed flow's name and the first lines of its
failure instead, so a failed first pass says why in the job log (Maestro's
console prints only "[Failed] <name>").
"""

import sys
import xml.etree.ElementTree as ET
from pathlib import Path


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
            text = " ".join(
                part for part in (node.get("message"), node.text) if part
            )
            lines = [line.strip() for line in text.splitlines() if line.strip()]
            print(f"{case.get('name', '?')}: {tag}")
            for line in lines[:3] or ["(no message)"]:
                # Whole lines: the workflow scrubs, then cuts.
                print(f"  {line}")


def main() -> None:
    if sys.argv[1:2] == ["--causes"]:
        causes(sys.argv[2] if len(sys.argv) > 2 else "")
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
