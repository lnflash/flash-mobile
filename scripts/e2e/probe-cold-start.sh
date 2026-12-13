#!/usr/bin/env bash
# ENG-935: what the app shows on a plain cold start, before any flow and before
# sign-in (no token is in this step's environment). Two launches: the first
# from the fresh install, the second with the data the first one wrote. Each
# leaves a screenshot, Maestro's view hierarchy and the app's log for that
# launch in .e2e/probe/. Diagnostics only: it never fails the job.
#
# $1 is the simulator id.
set -u
sim="$1"
app=com.lnflash
out=.e2e/probe
mkdir -p "$out"

# Runs "$@" for at most $limit seconds.
with_limit() {
  limit="$1"
  shift
  "$@" &
  pid=$!
  ( sleep "$limit"; kill "$pid" 2> /dev/null ) &
  watcher=$!
  wait "$pid"
  status=$?
  kill "$watcher" 2> /dev/null
  return $status
}

probe() {
  name="$1"
  start=$(date -u +"%Y-%m-%d %H:%M:%S")
  # The JS console logs at info level, which `log show` never has (info
  # lines are not kept in the log store): only a live stream records them.
  xcrun simctl spawn "$sim" log stream --level info --style compact \
    --predicate 'process == "Flash" AND subsystem == "com.facebook.react.log"' \
    > "$out/$name-js.log" 2> /dev/null &
  stream=$!
  sleep 2
  xcrun simctl launch "$sim" "$app" || echo "launch failed"
  sleep 45
  xcrun simctl io "$sim" screenshot "$out/$name.png" > /dev/null 2>&1 || true
  with_limit 100 maestro hierarchy > "$out/$name-hierarchy.json" 2> "$out/$name-hierarchy.err" || true
  # The network stack's retries of the absent Metro (port 8081) are noise.
  xcrun simctl spawn "$sim" log show --start "$start" --info --debug --style compact \
    --predicate 'process == "Flash"' 2> /dev/null |
    grep -v -e "com.apple.network" -e "CFNetwork" > "$out/$name.log" || true
  xcrun simctl terminate "$sim" "$app" > /dev/null 2>&1 || true
  kill "$stream" 2> /dev/null || true
  # Make sure the stream is gone, so the file is closed before the flows
  # start: end any left over `log stream` of this simulator, then wait.
  pkill -f "simctl spawn $sim log stream" 2> /dev/null || true
  pkill -f "log stream --level info --style compact" 2> /dev/null || true
  wait "$stream" 2> /dev/null || true
  echo "== $name: JS log"
  grep -e "com.facebook.react.log" "$out/$name-js.log" | cut -c1-240 | head -40
  echo "== $name: hierarchy ids and labels"
  grep -oE '"(resource-id|accessibilityText|text)" *: *"[^"]+"' "$out/$name-hierarchy.json" |
    sort -u | head -40
}

probe cold-1
probe cold-2
exit 0
