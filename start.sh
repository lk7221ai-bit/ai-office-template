#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' '請先安裝 Node.js 22.13 或更新版。' >&2
  exit 1
fi
exec node server.mjs "$@"
