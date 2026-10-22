#!/usr/bin/env bash
# Spin the dashboard up or down: the backend (uv run main.py) and the Vite
# dev server (npm run dev), in the background, with their pids and logs in
# .run/.
#
#   ./app.sh start [--no-open]   start both, wait until they answer, open the browser
#   ./app.sh stop                stop both
#   ./app.sh restart [--no-open]
#   ./app.sh status
#
# TWS or IB Gateway should be running with the API enabled; without it the
# app still starts, and shows "IB desconectado" until one comes up.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
RUN="$ROOT/.run"
FRONTEND_PORT=5173
# Seconds each server has to answer after starting, and to stop
START_TIMEOUT=90
STOP_TIMEOUT=15

# Each server started in the background gets its own process group, so
# stop can clean up whatever a server leaves behind
set -m

# The backend's port as it reads it: the environment, then backend/.env, then 8000
api_port() {
  local port="${API_PORT:-}"
  if [ -z "$port" ] && [ -f "$ROOT/backend/.env" ]; then
    port=$(grep -E '^[[:space:]]*API_PORT[[:space:]]*=' "$ROOT/backend/.env" | tail -n 1 |
      cut -d= -f2 | sed 's/#.*//' | tr -d " \"'")
  fi
  echo "${port:-8000}"
}

backend_url() { echo "http://127.0.0.1:$(api_port)"; }
frontend_url() { echo "http://127.0.0.1:$FRONTEND_PORT"; }

# The pid of a server this script started, if it's still running
pid_of() {
  local file="$RUN/$1.pid" pid
  [ -f "$file" ] || return 1
  pid=$(cat "$file")
  if kill -0 "$pid" 2>/dev/null; then
    echo "$pid"
  else
    rm -f "$file"
    return 1
  fi
}

port_busy() { nc -z 127.0.0.1 "$1" >/dev/null 2>&1; }

# start_server NAME PORT DIR COMMAND...: run COMMAND in DIR in the background
start_server() {
  local name=$1 port=$2 dir=$3
  shift 3
  if pid_of "$name" >/dev/null; then
    echo "$name: already running (pid $(pid_of "$name"))"
    return
  fi
  if port_busy "$port"; then
    echo "$name: port $port is already in use by another process" >&2
    exit 1
  fi
  mkdir -p "$RUN"
  (cd "$dir" && exec nohup "$@" </dev/null >"$RUN/$name.log" 2>&1) &
  echo $! >"$RUN/$name.pid"
}

# wait_until NAME URL: wait for URL to answer, failing if NAME dies first
wait_until() {
  local name=$1 url=$2 waited=0
  until curl -sf -o /dev/null "$url"; do
    if ! pid_of "$name" >/dev/null; then
      echo "$name: exited while starting; the end of $RUN/$name.log:" >&2
      tail -n 20 "$RUN/$name.log" >&2
      exit 1
    fi
    if [ "$waited" -ge $((START_TIMEOUT * 2)) ]; then
      echo "$name: not answering at $url after ${START_TIMEOUT}s; see $RUN/$name.log" >&2
      exit 1
    fi
    sleep 0.5
    waited=$((waited + 1))
  done
}

stop_server() {
  local name=$1 pid waited=0
  if ! pid=$(pid_of "$name"); then
    echo "$name: not running"
    return
  fi
  # uv and npm pass SIGTERM on, so uvicorn shuts down cleanly and leaves IB
  kill -TERM "$pid" 2>/dev/null || true
  while kill -0 -- "-$pid" 2>/dev/null && [ "$waited" -lt $((STOP_TIMEOUT * 2)) ]; do
    sleep 0.5
    waited=$((waited + 1))
  done
  if kill -0 -- "-$pid" 2>/dev/null; then
    echo "$name: still running after ${STOP_TIMEOUT}s, killing it"
    kill -KILL -- "-$pid" 2>/dev/null || true
  fi
  rm -f "$RUN/$name.pid"
  echo "$name: stopped"
}

start() {
  local open_browser=$1
  if [ ! -d "$ROOT/frontend/node_modules" ]; then
    echo "frontend: installing dependencies"
    (cd "$ROOT/frontend" && npm install)
  fi
  start_server backend "$(api_port)" "$ROOT/backend" uv run main.py
  start_server frontend "$FRONTEND_PORT" "$ROOT/frontend" \
    npm run dev -- --port "$FRONTEND_PORT" --strictPort
  wait_until backend "$(backend_url)/api/health"
  wait_until frontend "$(frontend_url)/"
  status
  if [ "$open_browser" = yes ] && command -v open >/dev/null; then
    open "$(frontend_url)/"
  fi
}

stop() {
  # The frontend first: it proxies to the backend
  stop_server frontend
  stop_server backend
}

status() {
  local pid ib
  if pid=$(pid_of backend); then
    ib=$(curl -s "$(backend_url)/api/health" | sed -n 's/.*"ib":"\([a-z]*\)".*/\1/p')
    echo "backend:  running (pid $pid) at $(backend_url), IB ${ib:-unknown}"
  else
    echo "backend:  stopped"
  fi
  if pid=$(pid_of frontend); then
    echo "frontend: running (pid $pid) at $(frontend_url)/"
  else
    echo "frontend: stopped"
  fi
  echo "logs:     $RUN/backend.log, $RUN/frontend.log"
}

usage() {
  echo "usage: $0 start [--no-open] | stop | restart [--no-open] | status" >&2
  exit 2
}

open_browser=yes
case "${2:-}" in
  "") ;;
  --no-open) open_browser=no ;;
  *) usage ;;
esac

case "${1:-}" in
  start) start "$open_browser" ;;
  stop) stop ;;
  restart)
    stop
    start "$open_browser"
    ;;
  status) status ;;
  *) usage ;;
esac
