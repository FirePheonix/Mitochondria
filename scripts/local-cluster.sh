#!/usr/bin/env bash
# Boot a local Mitochondria network on one Linux machine (e.g. Arch): a coordinator
# plus simulated devices with their own memory sizes, a "phone" with a low
# battery, and the real machine itself. Ctrl-C stops everything.
#
#   scripts/local-cluster.sh            # build (debug) and run
#   PROFILE=release scripts/local-cluster.sh
set -euo pipefail

cd "$(dirname "$0")/.."
PROFILE=${PROFILE:-debug}
PORT=${PORT:-7070}
TOKEN=${MITO_TOKEN:-local-dev-token-change-me}
STATE=${STATE:-.mito/local}

if [ "$PROFILE" = release ]; then cargo build --release --workspace; else cargo build --workspace; fi
BIN=target/$PROFILE
mkdir -p "$STATE/logs"

pids=()
cleanup() { echo; echo "stopping…"; kill "${pids[@]}" 2>/dev/null || true; wait 2>/dev/null || true; }
trap cleanup EXIT INT TERM

"$BIN/mito-coordinator" --listen "0.0.0.0:$PORT" --data-dir "$STATE/coordinator" --token "$TOKEN" \
  --orphan-grace-secs 15 >"$STATE/logs/coordinator.log" 2>&1 &
pids+=($!)
sleep 1

worker() { # name, extra args…
  local name=$1; shift
  "$BIN/mito-worker" --coordinator "127.0.0.1:$PORT" --token "$TOKEN" --name "$name" \
    --data-dir "$STATE/workers/$name" "$@" >"$STATE/logs/$name.log" 2>&1 &
  pids+=($!)
}

worker "$(hostname)"                                     # the real machine
worker sim-workstation --sim-mem-mb 32768 --sim-cpus 16 --reserve-mb 2048 --tag gpu
worker sim-laptop      --sim-mem-mb 8192  --sim-cpus 8  --reserve-mb 1024
worker sim-pixel       --sim-mem-mb 8192  --sim-cpus 8  --sim-platform android --reserve-mb 2730 --max-jobs 2
worker sim-old-phone   --sim-mem-mb 3072  --sim-cpus 4  --sim-platform android --sim-battery 14

cat <<EOF

  Mitochondria local network is up.
  Dashboard  http://localhost:$PORT/#token=$TOKEN
  CLI        cargo run -q -p mito -- login --url localhost:$PORT --token $TOKEN
             cargo run -q -p mito -- status
  Logs       $STATE/logs/

EOF
wait
