#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
devcontainer up --workspace-folder . >/dev/null
status=0
devcontainer exec --workspace-folder . env MINIONS_TEST_PROCESSES="${MINIONS_TEST_PROCESSES:-}" node --test "$@" || status=$?
cid=$(docker ps -q --filter "label=devcontainer.local_folder=$(pwd -P)" | head -n 1)
if [ -z "$cid" ]; then
  echo "no dev container runs for this checkout, so its engines and servers cannot be checked" >&2
  exit 1
fi
top=$(docker top "$cid" -eo pid,args) || { echo "cannot list the processes of the dev container" >&2; exit 1; }
alive=$(printf '%s\n' "$top" | grep -E '[_]engine( |$)|[m]inions[.]mjs serve' || true)
if [ -n "$alive" ]; then
  echo "engines or servers started by the suite are still alive in the dev container:" >&2
  echo "$alive" >&2
  status=1
fi
exit "$status"
