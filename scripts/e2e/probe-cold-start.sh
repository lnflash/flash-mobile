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
# The step's timeout is 8 minutes. A probe killed by it leaves Maestro half
# started and the first flows fail (run 49117307721, where the first launch
# alone took 4.5 minutes), so stop well before it: these 300 s bound the
# Maestro and second-launch parts, and every other wait has its own limit.
deadline=$((SECONDS + 300))
left() { echo $((deadline - SECONDS)); }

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
  with_limit 150 xcrun simctl launch "$sim" "$app" || echo "launch failed or took over 150 s"
  sleep 45
  xcrun simctl io "$sim" screenshot "$out/$name.png" > /dev/null 2>&1 || true
  # On a slow runner the first `maestro hierarchy` can come back empty while
  # its driver is still starting: try again while time is left, then say so.
  for try in 1 2 3; do
    budget=$(( $(left) - 30 ))
    [ "$budget" -gt 100 ] && budget=100
    [ "$budget" -lt 20 ] && break
    with_limit "$budget" maestro hierarchy > "$out/$name-hierarchy.json" 2> "$out/$name-hierarchy.err" || true
    # A limit that ended the wrapper can leave its java behind.
    pkill -f "$HOME/.maestro/lib" 2> /dev/null || true
    [ -s "$out/$name-hierarchy.json" ] && break
    echo "== $name: hierarchy empty on try $try ($(left) s left)"
    sleep 5
  done
  # The network stack's retries of the absent Metro (port 8081) are noise.
  with_limit 45 xcrun simctl spawn "$sim" log show --start "$start" --info --debug --style compact \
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
  if [ -s "$out/$name-hierarchy.json" ]; then
    grep -oE '"(resource-id|accessibilityText|text)" *: *"[^"]+"' "$out/$name-hierarchy.json" |
      sort -u | head -40
  else
    echo "no hierarchy: maestro hierarchy gave nothing in the time this probe had. Its stderr:"
    # Scrub before the cut, so a cut can never leave part of a token.
    head -20 "$out/$name-hierarchy.err" 2> /dev/null |
      perl -pe 's/ory_st_[A-Za-z0-9]+/ory_st_***/g' | cut -c1-240
  fi
}

probe cold-1
# The second launch needs about 2 minutes: skip it rather than be killed.
if [ "$(left)" -ge 120 ]; then
  probe cold-2
else
  echo "== cold-2: skipped, $(left) s left of the probe's 300"
fi
exit 0
