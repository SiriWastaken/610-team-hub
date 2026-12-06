#!/bin/sh
# Creates local env files for emulator development without overwriting existing ones.
set -e
cd "$(dirname "$0")/.."
if [ ! -f .env.local ]; then
  printf 'DEV_ADMIN_USERNAME=admin\nDEV_ADMIN_PASSWORD=%s\n' "${DEV_ADMIN_PASSWORD:?Set DEV_ADMIN_PASSWORD, e.g. DEV_ADMIN_PASSWORD=... npm run setup}" > .env.local
  echo "Created .env.local"
fi
if [ ! -f .env.development.local ]; then
  sed -n '/^# ===== .env.development.local/,/^# ===== Production/p' .env.example | grep -E '^# [A-Z_]+=' | sed 's/^# //' > .env.development.local
  echo "Created .env.development.local"
fi
