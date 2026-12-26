#!/usr/bin/env bash
# [v7.8.8] NgweSarYin API watchdog — host cron / systemd timer.
#
# Why this exists: docker-compose.yml already sets
# `restart: unless-stopped` plus a healthcheck on ngwesaryin-api, but
# Docker only *marks* a container unhealthy — it never restarts it.
# This script fills that gap from the host: probe the health endpoint,
# and after FAIL_THRESHOLD consecutive failures restart the container.
#
# No secrets are read or needed: the health endpoint is unauthenticated
# and bound to localhost only (127.0.0.1:8790 in docker-compose.yml).
#
# Exit codes:
#   0  healthy, or container restarted successfully
#   1  unhealthy but below threshold, or restart suppressed by cooldown
#   2  restart command failed
#
# Overrides (environment): HEALTH_URL, CONTAINER, FAIL_THRESHOLD,
# COOLDOWN_SECONDS, STATE_DIR, LOG_FILE, CURL_MAX_TIME.
set -u

HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8790/health}"
CONTAINER="${CONTAINER:-ngwesaryin-api}"
FAIL_THRESHOLD="${FAIL_THRESHOLD:-3}"
COOLDOWN_SECONDS="${COOLDOWN_SECONDS:-600}"
STATE_DIR="${STATE_DIR:-/var/tmp/ngwesaryin-watchdog}"
LOG_FILE="${LOG_FILE:-}"
CURL_MAX_TIME="${CURL_MAX_TIME:-5}"

mkdir -p "$STATE_DIR"
COUNT_FILE="$STATE_DIR/fail-count"
LAST_RESTART_FILE="$STATE_DIR/last-restart"

log() {
  local line
  line="$(date -u '+%Y-%m-%dT%H:%M:%SZ') watchdog: $*"
  echo "$line"
  if [ -n "$LOG_FILE" ]; then
    echo "$line" >>"$LOG_FILE" 2>/dev/null || true
  fi
}

# Serialize overlapping cron runs when flock is available.
if command -v flock >/dev/null 2>&1; then
  exec 9>"$STATE_DIR/lock"
  if ! flock -n 9; then
    log "another watchdog run is active; skipping"
    exit 0
  fi
fi

read_int() {
  local value=""
  [ -f "$1" ] && value="$(cat "$1" 2>/dev/null || true)"
  case "$value" in
    ''|*[!0-9]*) echo 0 ;;
    *) echo "$value" ;;
  esac
}

if curl -fsS --max-time "$CURL_MAX_TIME" "$HEALTH_URL" >/dev/null 2>&1; then
  fails="$(read_int "$COUNT_FILE")"
  if [ "$fails" -gt 0 ]; then
    log "healthy again after $fails failed probe(s); counter reset"
  fi
  echo 0 >"$COUNT_FILE"
  exit 0
fi

fails=$(( $(read_int "$COUNT_FILE") + 1 ))
echo "$fails" >"$COUNT_FILE"
log "health probe failed ($fails/$FAIL_THRESHOLD) url=$HEALTH_URL"

if [ "$fails" -lt "$FAIL_THRESHOLD" ]; then
  exit 1
fi

now="$(date +%s)"
last_restart="$(read_int "$LAST_RESTART_FILE")"
if [ "$last_restart" -gt 0 ] && [ $((now - last_restart)) -lt "$COOLDOWN_SECONDS" ]; then
  log "restart suppressed by cooldown (last restart $((now - last_restart))s ago, cooldown ${COOLDOWN_SECONDS}s)"
  exit 1
fi

log "restarting container $CONTAINER after $fails consecutive failures"
if docker restart "$CONTAINER" >/dev/null 2>&1; then
  echo "$now" >"$LAST_RESTART_FILE"
  echo 0 >"$COUNT_FILE"
  log "container $CONTAINER restarted"
  exit 0
fi

log "ERROR: docker restart $CONTAINER failed"
exit 2
