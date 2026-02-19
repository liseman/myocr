#!/usr/bin/env bash
set -e

cd "$(dirname "$0")"
ROOT_DIR="$(pwd)"

echo "=== MyOCR Setup & Start ==="

# --- Backend ---
echo ""
echo "[1/4] Setting up Python virtual environment..."
if [ ! -d backend/venv ]; then
  python3 -m venv backend/venv
fi
source backend/venv/bin/activate

echo "[2/4] Installing backend dependencies..."
pip install -q -r backend/requirements.txt

# --- Frontend ---
echo "[3/4] Installing frontend dependencies..."
cd "$ROOT_DIR/frontend"
if [ ! -d node_modules ]; then
  npm install --silent
fi

# --- Start servers ---
echo "[4/4] Starting servers..."
cd "$ROOT_DIR"

# Kill any existing instances
pkill -f "uvicorn backend.main:app" 2>/dev/null || true
pkill -f "next dev" 2>/dev/null || true
sleep 1

# Start backend
source backend/venv/bin/activate
uvicorn backend.main:app --host 0.0.0.0 --port 8000 &
BACKEND_PID=$!

# Start frontend
cd "$ROOT_DIR/frontend"
npx next dev -p 3000 -H 0.0.0.0 &
FRONTEND_PID=$!

cd "$ROOT_DIR"

echo ""
echo "=== MyOCR is running ==="
echo "  Frontend: http://localhost:3000"
echo "  Backend:  http://localhost:8000"
echo "  API Docs: http://localhost:8000/api/docs"
echo ""
echo "Press Ctrl+C to stop both servers."

# Trap Ctrl+C to kill both
trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit 0" INT TERM
wait
