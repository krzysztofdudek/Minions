#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# inside the dev container (its Dockerfile sets MINIONS_DEV_CONTAINER) the suite and its checks run where they are; outside, through devcontainer exec
if [ -n "${MINIONS_DEV_CONTAINER:-}" ]; then
  in_container() { shift 2; "$@"; }
else
  in_container() { devcontainer exec "$@"; }
  # the base image is the Dockerfile's FROM; the dev container CLI tries a missing one five times, about a second apart, and does not show the registry's answer, so the pull is made here with tries of its own
  base=$(sed -n 's/^FROM \([^ ]*\).*/\1/p' .devcontainer/Dockerfile | head -n 1)
  if ! docker image inspect "$base" >/dev/null 2>&1; then
    attempt=1
    until docker pull "$base"; do
      [ "$attempt" -lt 3 ] || { echo "cannot pull the base image $base of the dev container, after 3 tries" >&2; exit 1; }
      attempt=$((attempt + 1))
      echo "pulling $base failed, trying again in 10 seconds" >&2
      sleep 10
    done
  fi
  devcontainer up --workspace-folder . >/dev/null
fi
status=0
# every process the suite starts inherits SUITE_RUN, so a process of this run is told from one an earlier run left; not a MINIONS_ name, because some tests drop those
run="$(date +%s)-$$"
# the tests of this run take this folder for their temporary files, and the run removes it when it ends, so a test that fails or is stopped leaves nothing in the dev container's /tmp
suite="/tmp/minions-suite-$run"
# a process started by devcontainer exec goes on when the client that started it is killed: a run told to stop ends its processes in the dev container itself
ended='for f in /proc/[0-9]*/environ; do grep -qazx "SUITE_RUN=$1" "$f" 2>/dev/null || continue; p=${f#/proc/}; kill -9 "${p%/environ}" 2>/dev/null; done; rm -rf "$2"'
stop() {
  trap - HUP INT TERM
  in_container --workspace-folder . sh -c "$ended" sh "$run" "$suite" >/dev/null 2>&1
  exit 143
}
trap stop HUP INT TERM
in_container --workspace-folder . mkdir -p "$suite" || { echo "cannot make the folder $suite in the dev container" >&2; exit 1; }
in_container --workspace-folder . env SUITE_RUN="$run" TMPDIR="$suite" MINIONS_TEST_PROCESSES="${MINIONS_TEST_PROCESSES:-}" node --test "$@" || status=$?
in_container --workspace-folder . node -e 'require("fs").rmSync(process.argv[1], { recursive: true, force: true })' "$suite" || { echo "cannot remove the folder $suite of this run in the dev container" >&2; status=1; }
if [ -z "${MINIONS_DEV_CONTAINER:-}" ]; then
  cid=$(docker ps -q --filter "label=devcontainer.local_folder=$(pwd -P)" | head -n 1)
  if [ -z "$cid" ]; then
    echo "no dev container runs for this checkout, so its engines, servers and agents cannot be checked" >&2
    exit 1
  fi
fi
tagged='for f in /proc/[0-9]*/environ; do grep -qazx "SUITE_RUN=$1" "$f" 2>/dev/null || continue; p=${f#/proc/}; p=${p%/environ}; c=$(tr "\000" " " 2>/dev/null < "/proc/$p/cmdline"); printf "%s %s\n" "$p" "${c% }"; done'
listed=$(in_container --workspace-folder . sh -c "$tagged" sh "$run") || { echo "cannot list the processes of the dev container" >&2; exit 1; }
alive=$(printf '%s\n' "$listed" | grep -E '[_]engine( |$)|[m]inions[.]mjs (serve|hub)( |$)' || true)
if [ -n "$alive" ]; then
  echo "engines or servers started by this run are still alive in the dev container:" >&2
  echo "$alive" >&2
  status=1
fi
# through devcontainer exec: a process's environment is readable only to the user it runs as
agents=$(in_container --workspace-folder . node scripts/left-agents.mjs "$run") || { echo "cannot list the agents left in the dev container" >&2; exit 1; }
if [ -n "$agents" ]; then
  echo "agents started by this run are still alive in the dev container:" >&2
  echo "$agents" >&2
  status=1
fi
exit "$status"
