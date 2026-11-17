#!/usr/bin/env bash
# bb запускает этот скрипт в каждом новом worktree: ставим зависимости по lock-файлу.
set -euo pipefail
bun install --frozen-lockfile
