#!/usr/bin/env bash
# bb runs this script in every new worktree: installs dependencies from the lock file.
set -euo pipefail
bun install --frozen-lockfile
