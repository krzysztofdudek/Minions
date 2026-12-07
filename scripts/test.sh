#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
devcontainer up --workspace-folder . >/dev/null
status=0
# the run's tag rides in the environment of what it starts, and a process keeps it after its parent ends: another run's engines and servers do not carry it
run="$$-$(date +%s)"
devcontainer exec --workspace-folder . env MINIONS_TEST_PROCESSES="${MINIONS_TEST_PROCESSES:-}" MINIONS_TEST_RUN="$run" node --test "$@" || status=$?
tagged='for f in /proc/[0-9]*/environ; do grep -qazx "MINIONS_TEST_RUN=$1" "$f" 2>/dev/null || continue; p=${f#/proc/}; p=${p%/environ}; printf "%s %s\n" "$p" "$(tr "\000" " " 2>/dev/null < "/proc/$p/cmdline")"; done'
listed=$(devcontainer exec --workspace-folder . sh -c "$tagged" sh "$run") || { echo "cannot list the processes of the dev container" >&2; exit 1; }
alive=$(printf '%s\n' "$listed" | grep -E '[_]engine |[m]inions[.]mjs serve' || true)
if [ -n "$alive" ]; then
  echo "engines or servers started by this run are still alive in the dev container:" >&2
  echo "$alive" >&2
  status=1
fi
exit "$status"
