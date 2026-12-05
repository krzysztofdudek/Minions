#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
devcontainer up --workspace-folder . >/dev/null
exec devcontainer exec --workspace-folder . env MINIONS_TEST_PROCESSES="${MINIONS_TEST_PROCESSES:-}" node --test "$@"
