#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk}"
export PATH="$JAVA_HOME/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
export FIRESTORE_EMULATOR_HOST="127.0.0.1:8181"
export FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099"

EMU_DIR="$ROOT_DIR/.dev-emulator-data"
mkdir -p "$EMU_DIR"

NEED_SEED=0
if [ ! -f "$EMU_DIR/firebase-export-metadata.json" ]; then
  NEED_SEED=1
fi

PIDS=()
cleanup() {
  echo ""
  echo "[ngwesaryin-dev] Stopping local full-stack services..."
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill -INT "$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
  echo "[ngwesaryin-dev] Stopped cleanly."
}
trap cleanup INT TERM EXIT

if [ "$NEED_SEED" -eq 1 ]; then
  npx firebase emulators:start --project ngwesaryin --only auth,firestore --export-on-exit="$EMU_DIR" >"$ROOT_DIR/.dev-emulator.log" 2>&1 &
else
  npx firebase emulators:start --project ngwesaryin --only auth,firestore --import="$EMU_DIR" --export-on-exit="$EMU_DIR" >"$ROOT_DIR/.dev-emulator.log" 2>&1 &
fi
EMU_PID=$!
PIDS+=("$EMU_PID")

echo "[ngwesaryin-dev] Waiting for Firebase Auth (:9099) & Firestore (:8181) emulators..."
for _ in $(seq 1 60); do
  if curl -s -o /dev/null http://127.0.0.1:8181/ && curl -s -o /dev/null http://127.0.0.1:9099/; then
    break
  fi
  sleep 1
done

if [ "$NEED_SEED" -eq 1 ]; then
  echo "[ngwesaryin-dev] First boot detected -> importing 2,942-doc Firestore snapshot & Auth users..."
  node "$ROOT_DIR/scripts/seed-emulator.mjs"
fi

if [ ! -d "$ROOT_DIR/dist" ]; then
  echo "[ngwesaryin-dev] Building initial dist/ for Cloudflare Pages Functions..."
  npm run build
fi

npx wrangler pages dev "$ROOT_DIR/dist" --ip 127.0.0.1 --port 8788 --no-show-interactive-dev-session >"$ROOT_DIR/.dev-pages.log" 2>&1 &
PAGES_PID=$!
PIDS+=("$PAGES_PID")

echo "[ngwesaryin-dev] Starting Vite Dev Server on http://127.0.0.1:3000 (API proxied -> :8788)..."
echo "================================================================="
echo "  App (Vite + API):  http://127.0.0.1:3000"
echo "  Pages Functions:   http://127.0.0.1:8788"
echo "  Firebase UI:       http://127.0.0.1:4000"
echo "  Auth Emulator:     http://127.0.0.1:9099"
echo "  Firestore Emu:     http://127.0.0.1:8181"
echo "  Dev Test Account:  dev@ngwesaryin.local / DevPassword123!"
echo "================================================================="
npm run dev
