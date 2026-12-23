#!/usr/bin/env bash
# Print the errors in a raw xcodebuild log. xcpretty drops what a failing script phase
# prints and every error with no file and line, such as a missing Swift module, so a
# job can end in "exit code 65" with no reason in sight.
set -euo pipefail

log="${1:?usage: show-xcode-errors.sh <xcodebuild log>}"
if [ ! -f "$log" ]; then
  echo "No xcodebuild log at $log"
  exit 0
fi

echo "== Errors =="
grep -nE -A6 '(^|[[:space:]])(fatal )?error:' "$log" | cut -c1-600 | head -n 200 || true
echo "== Failed script phases =="
grep -nE -B25 '^Command [A-Za-z]+ failed' "$log" | cut -c1-600 | head -n 200 || true
echo "== Failed commands =="
grep -n -A30 'The following build commands failed' "$log" | cut -c1-600 | head -n 60 || true
