#!/data/data/com.termux/files/usr/bin/bash
# Make an Android phone a Mitochondria compute node, inside Termux.
#
# Prerequisites (from F-Droid or GitHub, not the Play Store build):
#   Termux, Termux:API (battery + notifications), Termux:Boot (start on boot)
#
#   curl -O <this file> or copy the repo over, then:
#   bash packaging/termux/install.sh --coordinator 192.168.1.20:7070 --pair 123456
#
# What it does:
#   1. installs Rust, git and termux-api, and builds mito-worker natively
#   2. pairs with your coordinator (the token is saved in ~/.mito/worker)
#   3. adds a Termux:Boot script so the worker starts when the phone boots
#   4. starts it now under a wake lock
#
# Android rules it lives within: Termux keeps a foreground-service
# notification while it runs; the wake lock stops Doze from freezing the
# worker between jobs; the worker reports the battery and stops taking new
# work below --min-battery unless charging. Also turn off battery
# optimisation for Termux (Settings > Apps > Termux > Battery > Unrestricted),
# or Android may still kill it in the background.
set -euo pipefail

COORD=""
PAIR=""
BINARY=""
EXTRA=(--min-battery 30 --max-jobs 2)
while [ $# -gt 0 ]; do
  case "$1" in
    --coordinator) COORD="$2"; shift 2 ;;
    --pair) PAIR="$2"; shift 2 ;;
    # A prebuilt mito-worker (from the GitHub release): skips installing Rust and building.
    --binary) BINARY="$2"; shift 2 ;;
    *) EXTRA+=("$1"); shift ;;
  esac
done

if [ -z "${PREFIX:-}" ] || [[ "$PREFIX" != *com.termux* ]]; then
  echo "Run this inside Termux on Android." >&2
  exit 1
fi

pkg update -y
if [ -n "$BINARY" ]; then
  pkg install -y termux-api
  install -Dm755 "$BINARY" "$PREFIX/bin/mito-worker"
else
  pkg install -y rust git termux-api
  REPO="$(cd "$(dirname "$0")/../.." && pwd)"
  cd "$REPO"
  # Only the worker is needed on the phone; it has no C dependencies.
  cargo build --release -p mito-worker
  install -Dm755 target/release/mito-worker "$PREFIX/bin/mito-worker"
fi

ARGS=()
[ -n "$COORD" ] && ARGS+=(--coordinator "$COORD")
if [ -n "$PAIR" ]; then
  echo "Pairing…"
  mito-worker "${ARGS[@]}" --pair "$PAIR" --pair-only || { echo "Pairing failed; check the code and address." >&2; exit 1; }
fi

mkdir -p "$HOME/.termux/boot" "$HOME/.mito"
# Each argument is shell-quoted (printf %q) so an address with spaces or ';'
# cannot inject commands into the generated script, which is why it is a bash
# script rather than sh (%q output is bash syntax).
{
  echo '#!/data/data/com.termux/files/usr/bin/bash'
  echo 'termux-wake-lock'
  printf 'exec mito-worker'
  [ "${#ARGS[@]}" -gt 0 ] && printf ' %q' "${ARGS[@]}"
  printf ' %q' "${EXTRA[@]}"
  # shellcheck disable=SC2016
  printf ' >> "$HOME/.mito/worker.log" 2>&1\n'
} > "$HOME/.termux/boot/mito-worker"
chmod +x "$HOME/.termux/boot/mito-worker"

echo "Starting the worker (log: ~/.mito/worker.log)…"
nohup "$HOME/.termux/boot/mito-worker" >/dev/null 2>&1 &
echo "Done. It will also start on boot via Termux:Boot."
