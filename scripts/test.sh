#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# scripts/test.sh --program <file> [args]: one program of the repository, run with node in the dev container as the tests are, with the same checks of what it leaves
program=
if [ "${1:-}" = --program ]; then
  program=${2:-}
  case "$program" in
    ''|/*|..|../*|*/..|*/../*) program= ;;
  esac
  [ -n "$program" ] && [ -f "$program" ] || { echo "usage: scripts/test.sh --program <a file of the repository, named from its root> [arguments]" >&2; exit 2; }
  shift 2
fi
# the whole suite runs on GitHub only: without test files it is refused here, and GitHub Actions (which sets GITHUB_ACTIONS) runs it
if [ -z "$program" ] && [ "${GITHUB_ACTIONS:-}" != true ]; then
  named=
  skip=
  for arg in "$@"; do
    if [ -n "$skip" ]; then skip=; continue; fi
    case "$arg" in
      --test-name-pattern|--test-skip-pattern|--test-reporter|--test-reporter-destination|--test-concurrency|--test-timeout|--test-shard|--import|--require|--loader) skip=1 ;;
      -*) ;;
      *) named=1; break ;;
    esac
  done
  # naming every test file of the checkout is the whole suite too, as a list or as patterns
  if [ -n "$named" ]; then
    left=$(git ls-files -co --exclude-standard -- '*.test.mjs' 2>/dev/null | while IFS= read -r file; do
      # a file deleted or renamed and not committed yet is still in the index
      [ -e "$file" ] || continue
      found=
      for arg in "$@"; do
        arg=${arg#"$PWD"/}
        case "$file" in ${arg#./}) found=1; break ;; esac
      done
      [ -n "$found" ] && echo ran || { echo left; break; }
    done)
    # a checkout with a single test file has nothing to choose from, so naming that one is not refused
    case "$left" in *left*) ;; *ran*ran*) named= ;; esac
  fi
  [ -n "$named" ] || { echo "the whole test suite runs on GitHub, not on this machine: it runs in groups on the board's pushes of next, so a branch is not pushed for a run of its own; read the runs of next there (gh run list --branch next, gh run view <run>). Here run only the test files your change touches: scripts/test.sh <files>" >&2; exit 1; }
fi
# every process the suite starts inherits SUITE_RUN, so a process of this run is told from one an earlier run left; not a MINIONS_ name, because some tests drop those
run="$(date +%s)-$$"
note=
if [ -z "${MINIONS_DEV_CONTAINER:-}" ]; then
  # the base images are the Dockerfile's FROMs; the dev container CLI tries a missing one five times, about a second apart, and does not show the registry's answer, so the pull is made here with tries of its own
  for base in $(sed -n 's/^FROM \([^ ]*\).*/\1/p' .devcontainer/Dockerfile); do
    if ! docker image inspect "$base" >/dev/null 2>&1; then
      attempt=1
      until docker pull "$base"; do
        [ "$attempt" -lt 3 ] || { echo "cannot pull the base image $base of the dev container, after 3 tries" >&2; exit 1; }
        attempt=$((attempt + 1))
        echo "pulling $base failed, trying again in 10 seconds" >&2
        sleep 10
      done
    fi
  done
  # the dev container of this checkout, found or made as the tool does it for its own commands: from the image named by the content of
  # .devcontainer, shared by the main checkout and its working copies at the paths they have on the machine; GitHub builds with devcontainer up
  entered=$(node --input-type=module -e "
import { locateRoot } from './skills/minions/scripts/lib/root.mjs';
import { enterBox } from './skills/minions/scripts/lib/shared-box.mjs';
const dir = process.cwd();
try {
  const [shell, parent] = [Number(process.argv[1]), process.ppid];
  const box = await enterBox({ dir, root: locateRoot({ cwd: dir, env: process.env })?.root ?? null, pid: shell, run: process.argv[2], image: process.env.GITHUB_ACTIONS !== 'true', gone: () => process.ppid !== parent });
  console.log([box.id, box.here, box.note].join('\n'));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
" "$$" "$run") || exit 1
fi
# inside the dev container (its Dockerfile sets MINIONS_DEV_CONTAINER) the suite and its checks run where they are; outside, through devcontainer exec
if [ -n "${MINIONS_DEV_CONTAINER:-}" ]; then
  in_container() { shift 2; "$@"; }
else
  box=$(printf '%s\n' "$entered" | sed -n 1p)
  here=$(printf '%s\n' "$entered" | sed -n 2p)
  note=$(printf '%s\n' "$entered" | sed -n 3p)
  trap 'rm -f "$note"' EXIT
  # a checkout has the path it has on the machine, and each command goes there first
  in_container() {
    shift 2
    devcontainer exec --container-id "$box" sh -c 'cd "$0" && exec "$@"' "$here" "$@"
  }
fi
# the dev container's own Docker starts with it; what the tests start there must be gone when they end
inner='i=0; until docker info >/dev/null 2>&1; do i=$((i + 1)); [ $i -lt 60 ] || { echo "the end of /tmp/dockerd.log, the log of the dev container'"'"'s Docker:" >&2; tail -n 60 /tmp/dockerd.log >&2 || :; exit 1; }; sleep 1; done;docker ps -a --no-trunc --format "container {{.ID}} {{.Image}} {{.Names}}" && docker images -a --no-trunc --format "image {{.ID}} {{.Repository}}:{{.Tag}}"'
before=$(in_container --workspace-folder . sh -c "$inner") || { echo "the Docker of the dev container does not answer" >&2; exit 1; }
status=0
# the tests of this run take this folder for their temporary files, and the run removes it when it ends, so a test that fails or is stopped leaves nothing in the dev container's /tmp
suite="/tmp/minions-suite-$run"
# a file of this run in the machine's temporary folder, at the same path in the dev container (its /tmp is the machine's, see devcontainer.json): a probe's board there is seen inside
machine="/tmp/minions-machine-$run"
echo "$run" > "$machine" || { echo "cannot make the file $machine in the machine's temporary folder" >&2; exit 1; }
trap 'rm -f "$machine" ${note:+"$note"}' EXIT
# a process started by devcontainer exec goes on when the client that started it is killed: a run told to stop ends its processes in the dev container itself
ended='for f in /proc/[0-9]*/environ; do grep -qazx "SUITE_RUN=$1" "$f" 2>/dev/null || continue; p=${f#/proc/}; kill -9 "${p%/environ}" 2>/dev/null; done; rm -rf "$2"'
stop() {
  trap - HUP INT TERM
  in_container --workspace-folder . sh -c "$ended" sh "$run" "$suite" >/dev/null 2>&1
  exit 143
}
trap stop HUP INT TERM
# programs that go first on the tests' PATH. docker: runs side by side share the Docker of the dev container, and what a run makes there carries its number, so another run does not count it as its own.
# With MINIONS_CALLS naming a folder, each start of git, docker and Node writes a line there, and each test file its processor time, so a CI job can hold what
# its tests cost (scripts/Test costs.mjs). git and docker get the folder written into them, because some tests drop the MINIONS_ names
wrappers="$suite/wrappers"
[ -z "${MINIONS_CALLS:-}" ] || { mkdir -p "$MINIONS_CALLS" && rm -f "$MINIONS_CALLS/git" "$MINIONS_CALLS/docker" "$MINIONS_CALLS/node" "$MINIONS_CALLS/processor"; } || { echo "cannot make the folder $MINIONS_CALLS" >&2; exit 1; }
in_container --workspace-folder . sh -c 'mkdir -p "$1" || exit 1
count=:
[ -z "$3" ] || count="echo \"\${SUITE_FILE:-}\" >> \"$3/docker\""
printf "%s\n" "#!/bin/sh" "$count" "case \"\${1:-}\" in run|create|build) what=\$1; shift; exec /usr/bin/docker \"\$what\" --label suite-run=$2 \"\$@\" ;; esac" "exec /usr/bin/docker \"\$@\"" > "$1/docker"
chmod +x "$1/docker"
if [ -n "$3" ]; then
  printf "%s\n" "#!/bin/sh" "echo \"\${SUITE_FILE:-}\" >> \"$3/git\"" "exec /usr/bin/git \"\$@\"" > "$1/git"
  chmod +x "$1/git"
fi' sh "$wrappers" "$run" "${MINIONS_CALLS:-}" || { echo "cannot make the folder $suite in the dev container" >&2; exit 1; }
if [ -n "$program" ]; then set -- node "$program" "$@"; else set -- node --test "$@"; fi
in_container --workspace-folder . sh -c 'PATH="$0:$PATH"; export PATH; [ -z "$1" ] || { SUITE_CALLS=$1; NODE_OPTIONS="${NODE_OPTIONS:-} --import=\"$PWD/scripts/count-starts.mjs\""; export SUITE_CALLS NODE_OPTIONS; }; shift; exec "$@"' "$wrappers" "${MINIONS_CALLS:-}" env SUITE_RUN="$run" TMPDIR="$suite" MACHINE_TMP_FILE="$machine" MINIONS_TEST_PROCESSES="${MINIONS_TEST_PROCESSES:-}" MINIONS_TEST_PRESENT="${MINIONS_TEST_PRESENT:-}" "$@" || status=$?
in_container --workspace-folder . node -e 'require("fs").rmSync(process.argv[1], { recursive: true, force: true })' "$suite" || { echo "cannot remove the folder $suite of this run in the dev container" >&2; status=1; }
if [ -z "${MINIONS_DEV_CONTAINER:-}" ] && [ -z "$(docker ps -q --filter "id=$box")" ]; then
  echo "the dev container of this checkout no longer runs, so its engines, hubs and agents cannot be checked" >&2
  exit 1
fi
tagged='for f in /proc/[0-9]*/environ; do grep -qazx "SUITE_RUN=$1" "$f" 2>/dev/null || continue; p=${f#/proc/}; p=${p%/environ}; c=$(tr "\000" " " 2>/dev/null < "/proc/$p/cmdline"); printf "%s %s\n" "$p" "${c% }"; done'
listed=$(in_container --workspace-folder . sh -c "$tagged" sh "$run") || { echo "cannot list the processes of the dev container" >&2; exit 1; }
alive=$(printf '%s\n' "$listed" | grep -E '[_]engine( |$)|[m]inions[.]mjs hub( |$)' || true)
if [ -n "$alive" ]; then
  echo "engines or hubs started by this run are still alive in the dev container:" >&2
  echo "$alive" >&2
  status=1
fi
# through devcontainer exec: a process's environment is readable only to the user it runs as
# what other runs made is asked for before and after the list, so a thing made or removed in between is known too
others='others() { all=$(docker ps -a -q --no-trunc --filter label=suite-run; docker images -a -q --no-trunc --filter label=suite-run); mine=$(docker ps -a -q --no-trunc --filter "label=suite-run=$1"; docker images -a -q --no-trunc --filter "label=suite-run=$1"); printf "%s\n" "$all" | grep -vxF -- "$mine" | sed "s/^/other /"; }'
after=$(in_container --workspace-folder . sh -c "$others; others \"\$1\"; ( $inner ) || exit 1; others \"\$1\"; :" sh "$run") || { echo "the Docker of the dev container does not answer" >&2; exit 1; }
theirs=$(printf '%s\n' "$after" | sed -n 's/^other //p')
left=$(printf '%s\n' "$after" | grep -v '^other ' | while IFS= read -r x; do [ -z "$x" ] || { id=${x#* }; printf '%s\n' "$theirs" | grep -qxF -- "${id%% *}"; } || printf '%s\n' "$before" | grep -qxF -- "$x" || printf '%s\n' "$x"; done)
if [ -n "$left" ]; then
  echo "containers or images started by this run are still in the Docker of the dev container:" >&2
  echo "$left" >&2
  status=1
fi
agents=$(in_container --workspace-folder . node scripts/left-agents.mjs "$run") || { echo "cannot list the agents left in the dev container" >&2; exit 1; }
if [ -n "$agents" ]; then
  echo "agents started by this run are still alive in the dev container:" >&2
  echo "$agents" >&2
  status=1
fi
exit "$status"
