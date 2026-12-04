#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
devcontainer up --workspace-folder . >/dev/null
if [ "$#" -eq 0 ]; then set -- skills/minions/scripts/tests/; fi
exec devcontainer exec --workspace-folder . node --test "$@"
