#!/usr/bin/env bash
# An isolated Herdr app for trying the mod without touching your own: its own home, its own herdr-core, a second
# herdr-core added as the machine `far`, and a display nobody sees (Xvfb). Linux only.
#
#   scripts/harness.sh up [light|dark]           start it, with the repo's mod and layout copied in
#   scripts/harness.sh sync                      copy the repo's mod in again (the app reloads it)
#   scripts/harness.sh agent [here|far]          a space with a stand-in for OMP (scripts/harness-agent.py); prints its terminal
#   scripts/harness.sh omp [here|far] [ARGS...]  a space with the real OMP: your logins, no memory, its sessions kept here,
#                                                no extension but the repo's; prints its terminal
#   scripts/harness.sh tell TERMINAL TEXT        type a line into a terminal (the stand-in's orders: say, user, state, mark, ...)
#   scripts/harness.sh run COMMAND...            run a command in its environment (hc, herdr-app)
#   scripts/harness.sh shot [FILE]               its window as a PNG
#   scripts/harness.sh look light|dark           switch the app's look
#   scripts/harness.sh hide | show               unmap or map its window
#   scripts/harness.sh click X Y | type TEXT | key KEY   pointer and keys in its window
#   scripts/harness.sh log                       what the app printed (a mod's console.log too)
#   scripts/harness.sh down                      stop what it started and delete its folder
#
# It lives in $HERDR_CHAT_HARNESS (default: $TMPDIR/herdr-chat-harness). hide, show, click, type and key need xdotool
# ($XDOTOOL names it). $OMP names the OMP to run (default: omp).
#
# Why it is built this way: a mod in a home picked with HERDR_APP_HOME can't read its own files (Herdr 0.1.18), so the
# app gets a HOME of its own instead. Any `hc` command starts a herdr-core when none runs, so every command here names
# this harness's session and folders. And it stops only processes it can tell are its own, by their environment: never
# stop a Herdr by name.
set -euo pipefail

HERE=$(cd "$(dirname "$0")/.." && pwd)
DIR=${HERDR_CHAT_HARNESS:-${TMPDIR:-/tmp}/herdr-chat-harness}
XDOTOOL=${XDOTOOL:-xdotool}
SESSION=herdr-chat-harness

die() { echo "harness: $*" >&2; exit 1; }
up_or_die() { [ -f "$DIR/env" ] || die "not up: run '$0 up' first"; }
in_env() ( set +u; . "$DIR/env"; "$@" )
far_env() { env -i HOME="$DIR/far/home" XDG_RUNTIME_DIR="$DIR/far/run" XDG_STATE_HOME="$DIR/far/state" PATH="$PATH" "$@"; }
window() { in_env "$XDOTOOL" search --name '^Herdr' | head -1; }
own() {
  # The processes named like $1 whose environment says they belong to this harness.
  local pid
  for pid in $(pgrep -f "$1" || true); do
    if tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null | grep -qx "HOME=$DIR/home"; then echo "$pid"; fi
  done
}

copy_mod() {
  local home="$DIR/home/.config/herdr-app"
  rm -rf "$home/mods/herdr-chat.new"
  cp -r "$HERE/mods/herdr-chat" "$home/mods/herdr-chat.new"
  rm -rf "$home/mods/herdr-chat"
  mv "$home/mods/herdr-chat.new" "$home/mods/herdr-chat"
  cp "$HERE/layouts/herdr-chat.json" "$home/layouts/herdr-chat.json"
}

look() {
  case "$1" in light|dark) ;; *) die "look: light or dark" ;; esac
  printf '{ "appearance": "%s", "telemetry": false }\n' "$1" > "$DIR/home/.config/herdr-app/settings.json"
}

space() {
  # A space on `here` or `far` whose terminal runs "$@"; prints the terminal.
  local where=$1 machine="" n cwd terminal; shift
  case "$where" in here) ;; far) machine=far ;; *) die "here or far" ;; esac
  n=$(find "$DIR/work" -mindepth 1 -maxdepth 1 -type d | wc -l)
  cwd="$DIR/work/s$n"; mkdir -p "$cwd"
  # The app takes a moment to know another machine: asked too early it makes no space, so it's asked for a while.
  local answer="" try
  for try in $(seq 1 20); do
    answer=$(in_env herdr-app do space.new --name "s$n" --folder "$cwd" --machine "$machine" 2>&1 || true)
    terminal=$(jq -r '.terminal // empty' <<< "$answer" 2> /dev/null || true)
    [ -z "$terminal" ] || break
    sleep 0.5
  done
  [ -n "$terminal" ] || die "the app made no space: $answer"
  sleep 1
  in_env hc send "$terminal" "$*" > /dev/null
  echo "$terminal"
}

case "${1:-}" in
up)
  [ ! -e "$DIR" ] || die "$DIR exists: run '$0 down' first"
  for tool in Xvfb herdr-app hc python3 jq pgrep; do command -v "$tool" > /dev/null || die "needs $tool"; done
  display=90; while [ -e "/tmp/.X11-unix/X$display" ]; do display=$((display + 1)); done
  mkdir -p "$DIR/home/.config/herdr-app/mods" "$DIR/home/.config/herdr-app/layouts" "$DIR/home/.config/herdr-app/cache/herdr-chat/sent" \
    "$DIR/state" "$DIR/run" "$DIR/far/home" "$DIR/far/run" "$DIR/far/state" "$DIR/work" "$DIR/omp-sessions"
  chmod 700 "$DIR/run" "$DIR/far/run"
  cat > "$DIR/env" <<EOF
# The harness's environment. Source it in a subshell only: it replaces HOME.
# Without your session's bus, a file picker or a notification the app asks for can't open on your desktop.
unset WAYLAND_DISPLAY HC_SCOPE HC_TERMINAL_ID HC_TERMINAL_SOCKET HERDR_APP_HOME HINDSIGHT_API_TOKEN XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME DBUS_SESSION_BUS_ADDRESS
export HOME="$DIR/home" DISPLAY=":$display" HC_SESSION="$SESSION" XDG_STATE_HOME="$DIR/state" XDG_RUNTIME_DIR="$DIR/run" HERDR_TELEMETRY=0
export HARNESS_REAL_HOME="$HOME"
EOF
  copy_mod
  # The layout shown, the welcome skipped, and the mod's reads said in the app's log (`log | grep '\[herdr-chat\]'`).
  echo '{"layout":"herdr-chat","frame.welcomed":"finished","herdr-chat.debug":true}' > "$DIR/home/.config/herdr-app/shared.json"
  look "${2:-dark}"
  # The reader finds an OMP session through OMP's own crumbs: the real OMP writes them under your home.
  if [ -d "$HOME/.omp" ]; then ln -s "$HOME/.omp" "$DIR/home/.omp"; ln -s "$HOME/.omp" "$DIR/far/home/.omp"; fi
  setsid nohup Xvfb ":$display" -screen 0 1600x1000x24 -nolisten tcp > "$DIR/xvfb.log" 2>&1 < /dev/null &
  sleep 1
  ( set +u; . "$DIR/env"; setsid nohup herdr-app > "$DIR/app.log" 2>&1 < /dev/null & )
  for _ in $(seq 1 40); do in_env herdr-app status > /dev/null 2>&1 && break; sleep 0.5; done
  in_env herdr-app status > /dev/null 2>&1 || die "the app didn't start: see $DIR/app.log"
  in_env hc machine add --via "env -i HOME=$DIR/far/home XDG_RUNTIME_DIR=$DIR/far/run XDG_STATE_HOME=$DIR/far/state PATH=$PATH sh -c" --name far > /dev/null
  echo "up in $DIR on display :$display"
  ;;
sync) up_or_die; copy_mod ;;
agent)
  up_or_die
  n=$(find "$DIR/work" -mindepth 1 -maxdepth 1 -type d | wc -l)
  space "${2:-far}" "$(command -v python3) $HERE/scripts/harness-agent.py $DIR/work/s$n.jsonl"
  ;;
omp)
  up_or_die
  where=${2:-far}; shift; [ $# -gt 0 ] && shift
  printf 'memory:\n  backend: "off"\n' > "$DIR/omp.yml"
  real=$(in_env printenv HARNESS_REAL_HOME)
  space "$where" "env -u HINDSIGHT_API_TOKEN HOME=$real $(command -v "${OMP:-omp}") --config $DIR/omp.yml --session-dir $DIR/omp-sessions --no-extensions -e $HERE/omp/herdr-chat-live.ts --no-title $*"
  ;;
tell) up_or_die; in_env hc send "$2" "$3" > /dev/null ;;
run) up_or_die; shift; in_env "$@" ;;
shot) up_or_die; in_env herdr-app shot "${2:-$DIR/shot.png}" ;;
look) up_or_die; look "${2:-}" ;;
hide) up_or_die; in_env "$XDOTOOL" windowunmap "$(window)" ;;
show) up_or_die; in_env "$XDOTOOL" windowmap "$(window)" ;;
click) up_or_die; in_env "$XDOTOOL" mousemove --window "$(window)" "$2" "$3" click 1 2> /dev/null ;;
type) up_or_die; in_env "$XDOTOOL" type --window "$(window)" --delay 25 "$2" 2> /dev/null ;;
key) up_or_die; in_env "$XDOTOOL" key --window "$(window)" "$2" 2> /dev/null ;;
log) up_or_die; cat "$DIR/app.log" ;;
down)
  [ -f "$DIR/env" ] || die "$DIR is no harness"
  real=$(in_env printenv HARNESS_REAL_HOME)
  for pid in $(own herdr-app); do kill "$pid" 2> /dev/null || true; done
  # Each core is stopped through its own socket, when it has one: a core that isn't there isn't started to be stopped.
  if [ -S "$DIR/far/run/herdr-core/default.sock" ]; then far_env hc server stop > /dev/null 2>&1 || true; fi
  if [ -S "$DIR/run/herdr-core/$SESSION.sock" ]; then in_env hc server stop > /dev/null 2>&1 || true; fi
  display=$(in_env printenv DISPLAY)
  for pid in $(pgrep -f "Xvfb $display " || true); do kill "$pid" 2> /dev/null || true; done
  # The crumbs its agents left among your OMP's point into its folder.
  for crumb in "$real/.omp/agent/terminal-sessions"/*; do
    if [ -f "$crumb" ] && grep -q "^$DIR/" "$crumb"; then rm -f "$crumb"; fi
  done
  rm -rf "$DIR"
  echo "down"
  ;;
*) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
