#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
devcontainer up --workspace-folder . >/dev/null
exec devcontainer exec --workspace-folder . node scripts/soak.mjs "$@"
