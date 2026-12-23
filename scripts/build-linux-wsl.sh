#!/usr/bin/env bash
# Build the Linux artifacts (AppImage + deb) inside WSL Ubuntu from a Windows checkout.
# Usage (PowerShell, from the project root):
#   wsl -d Ubuntu-26.04 -- bash "$(wsl wslpath -u ((Get-Location).Path + '\scripts\build-linux-wsl.sh'))"
# Requires Node 20+ inside WSL (e.g. a user-space install in ~/.local/node).
set -euo pipefail

export PATH="$HOME/.local/node/bin:$PATH"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD="$HOME/cheshire-build"

rm -rf "$BUILD"
mkdir -p "$BUILD"
tar -C "$SRC" --exclude=node_modules --exclude=dist --exclude=.git -cf - . | tar -C "$BUILD" -xf -
cd "$BUILD"

node -v
npm -v
npm ci --no-audit --no-fund 2>&1 | tail -3
if [ ! -x node_modules/electron/dist/electron ]; then
  node node_modules/electron/install.js
fi

npx electron-builder --linux --publish never 2>&1 | tail -15
ls -la dist
