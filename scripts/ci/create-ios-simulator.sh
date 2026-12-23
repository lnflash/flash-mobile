#!/usr/bin/env bash
# Create an iPhone simulator and export its id as SIM_ID for the steps after this one.
#
# GitHub's macOS image sometimes lists no devices at all for its iOS runtime, so a build
# that names one ("iPhone 16") fails. Create our own: the newest available iOS runtime,
# then the newest plain `iPhone N` that runtime itself supports (picking them separately
# can pair a device the runtime rejects). Same recipe as flash-pos's card e2e job.
set -euo pipefail

name="${1:?usage: create-ios-simulator.sh <simulator name>}"

read -r RUNTIME DEVICE_TYPE < <(xcrun simctl list runtimes available -j | node -e '
  const num = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  const r = JSON.parse(require("fs").readFileSync(0, "utf8")).runtimes
    .filter(x => x.platform === "iOS" && x.isAvailable)
    .sort((a, b) => num(a.version, b.version))
    .at(-1);
  const d = (r?.supportedDeviceTypes ?? [])
    .filter(t => /^iPhone \d+$/.test(t.name))
    .sort((a, b) => num(a.name, b.name))
    .at(-1);
  console.log(r?.identifier ?? "", d?.identifier ?? "");') || true
echo "runtime: ${RUNTIME:-<none>}"
echo "device type: ${DEVICE_TYPE:-<none>}"
if [ -z "${RUNTIME:-}" ] || [ -z "${DEVICE_TYPE:-}" ]; then
  echo "::error::No available iOS runtime with a supported plain iPhone device type."
  xcrun simctl list runtimes available
  exit 1
fi
SIM=$(xcrun simctl create "$name" "$DEVICE_TYPE" "$RUNTIME")
echo "SIM_ID=$SIM" >> "$GITHUB_ENV"
echo "simulator $SIM ($DEVICE_TYPE, $RUNTIME)"
