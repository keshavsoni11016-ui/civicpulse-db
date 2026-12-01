#!/usr/bin/env bash
set -euo pipefail

echo "Starting CivicPulse AI – Nivaran Intelligence..."
if [ ! -d "node_modules" ]; then
  npm install
fi

npm run dev
