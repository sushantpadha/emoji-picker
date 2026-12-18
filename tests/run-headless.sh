#!/bin/sh
# Run the picker inside a throwaway headless GNOME Shell and drive it with a
# virtual keyboard. Needs gnome-shell, gjs, dbus, plus xwayland (for the
# XWayland case) or Xvfb (for SESSION=x11). Results and screenshots land in
# $1 (default /tmp/emoji-picker-test).
#   tests/run-headless.sh                 # Wayland session
#   SESSION=x11 tests/run-headless.sh     # Xorg session on Xvfb
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=${1:-/tmp/emoji-picker-test}
UUID=emoji-picker@sushantpadha.github.io

mkdir -p "$OUT"
rm -f "$OUT"/results.json "$OUT"/*.png "$OUT"/*.txt
rm -rf "$OUT/home" "$OUT/run"
mkdir -p "$OUT/home" "$OUT/run"
chmod 700 "$OUT/run"
cp "$ROOT/tests/entry-app.js" "$OUT/"

export HOME="$OUT/home" XDG_RUNTIME_DIR="$OUT/run" EMOJI_PICKER_TEST_DIR="$OUT"
unset WAYLAND_DISPLAY DISPLAY XDG_SESSION_TYPE || true
make -C "$ROOT" -s pack
gnome-extensions install --force "$ROOT/dist/$UUID.shell-extension.zip"
mkdir -p "$HOME/.local/share/gnome-shell/extensions"
cp -r "$ROOT/tests/picker-test@local" "$HOME/.local/share/gnome-shell/extensions/"

dbus-run-session -- sh -c "
  # No system bus here: point the Shell at the session bus so it starts.
  export DBUS_SYSTEM_BUS_ADDRESS=\$DBUS_SESSION_BUS_ADDRESS
  gsettings set org.gnome.shell disable-user-extensions false
  gsettings set org.gnome.shell enabled-extensions \"['picker-test@local', '$UUID']\"
  gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
  if [ '${SESSION:-wayland}' = x11 ]; then
    Xvfb :57 -screen 0 1280x800x24 >'$OUT/xvfb.log' 2>&1 & xpid=\$!
    sleep 1
    DISPLAY=:57 gnome-shell --x11 --replace >'$OUT/shell.log' 2>&1 &
  else
    gnome-shell --headless --wayland --virtual-monitor 1280x800 >'$OUT/shell.log' 2>&1 &
  fi
  pid=\$!
  for i in \$(seq 1 120); do [ -f '$OUT/results.json' ] && break; sleep 0.5; done
  kill \$pid 2>/dev/null; wait \$pid 2>/dev/null || true
  [ -n \"\${xpid:-}\" ] && kill \$xpid 2>/dev/null || true
"
if [ ! -f "$OUT/results.json" ]; then
  echo "no results; see $OUT/shell.log"; tail -30 "$OUT/shell.log"; exit 1
fi
cat "$OUT/results.json"
! grep -q '"ok": false' "$OUT/results.json"
