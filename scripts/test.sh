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
  [ -n "$named" ] || { echo "the whole test suite runs on GitHub, not on this machine: it runs in groups on the board's pushes of next, so a branch is not pushed for a run of its own; read the runs of next there (gh run list --branch next, gh run view <run>). Here run only the test files your change touches: scripts/test.sh <files>" >&2; exit 1; }
fi
# every process the suite starts inherits SUITE_RUN, so a process of this run is told from one an earlier run left; not a MINIONS_ name, because some tests drop those
run="$(date +%s)-$$"
shared=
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
  # an image named by the content of .devcontainer serves every checkout of that content, a clone too; GitHub builds with devcontainer up
  image=
  if [ "${GITHUB_ACTIONS:-}" != true ]; then
    image=$(node scripts/dev-image.mjs) || exit 1
  fi
  # the main checkout and its working copies share one dev container for each content of .devcontainer; a clone, or a copy in a folder that is not shared, has its own
  shared=$(node --input-type=module -e "
import { locateRoot } from './skills/minions/scripts/lib/root.mjs';
import { enterSharedBox } from './skills/minions/scripts/lib/shared-box.mjs';
const dir = process.cwd();
try {
  const box = enterSharedBox({ dir, root: locateRoot({ cwd: dir, env: process.env })?.root ?? null, pid: Number(process.argv[1]), run: process.argv[2] });
  if (box) console.log([box.id, box.here, box.note].join('\n'));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
" "$$" "$run") || exit 1
fi
# inside the dev container (its Dockerfile sets MINIONS_DEV_CONTAINER) the suite and its checks run where they are; outside, through devcontainer exec
if [ -n "${MINIONS_DEV_CONTAINER:-}" ]; then
  in_container() { shift 2; "$@"; }
elif [ -n "$shared" ]; then
  box=$(printf '%s\n' "$shared" | sed -n 1p)
  here=$(printf '%s\n' "$shared" | sed -n 2p)
  note=$(printf '%s\n' "$shared" | sed -n 3p)
  trap 'rm -f "$note"' EXIT
  # a checkout has the path it has on the machine, and each command goes there first
  in_container() {
    shift 2
    devcontainer exec --container-id "$box" sh -c 'cd "$0" && exec "$@"' "$here" "$@"
  }
else
  # the board's folders and a worktree's git folder lie outside the checkout: the dev container sees each only when it is mounted there at the same path, and the tool makes a container again that lacks one only when no process of its user runs in it, so this run makes it with all of them
  folders=$(node --input-type=module -e "
import { locateRoot } from './skills/minions/scripts/lib/root.mjs';
import { outsideFolders } from './skills/minions/scripts/lib/runs.mjs';
const cwd = process.cwd();
console.log(outsideFolders(locateRoot({ cwd, env: process.env })?.root ?? null, cwd).join('\n'));
") || { echo "cannot read the board's folders of this checkout" >&2; exit 1; }
  up() {
    set -- --workspace-folder .
    [ -z "$image" ] || set -- "$@" --override-config "$config/devcontainer.json"
    while IFS= read -r f; do
      [ -n "$f" ] || continue
      set -- "$@" --mount "type=bind,source=$f,target=$f"
    done <<EOF
$folders
EOF
    MINIONS_RUN="$run" devcontainer up "$@" >/dev/null
    node --input-type=module -e "import { endClients } from './skills/minions/scripts/lib/shared-box.mjs'; endClients(process.argv[1]);" "$run"
  }
  config=
  if [ -n "$image" ]; then
    config=$(mktemp -d)
    trap 'rm -rf "$config"' EXIT
    printf '{"image":"%s"}\n' "$image" > "$config/devcontainer.json"
  fi
  here=$(pwd -P)
  # devcontainer exec looks its container up again on every call, and nothing in that lookup reads which folder the container holds: the run picks the running container that holds this folder once, and every later call goes to it, so its result is of this checkout's code
  holding() {
    for id in $(docker ps -q --filter "label=devcontainer.local_folder=$here"); do
      if docker inspect -f '{{range .Mounts}}{{if eq .Type "bind"}}{{.Source}}{{"\n"}}{{end}}{{end}}' "$id" | grep -qxF -- "$here"; then
        echo "$id"
        return
      fi
    done
  }
  up
  # devcontainer up starts the container it finds for the folder, however old: one made before the dev container's files last changed is made again
  cid=$(holding)
  created=$(docker inspect -f '{{.Created}}' "$cid" 2>/dev/null | sed -n 's/^\([0-9]\{4\}\)-\([0-9][0-9]\)-\([0-9][0-9]\)T\([0-9][0-9]\):\([0-9][0-9]\):\([0-9][0-9]\).*/\1\2\3\4\5.\6/p')
  if [ -n "$created" ]; then
    made=$(mktemp)
    TZ=UTC touch -t "$created" "$made"
    newer=$(find .devcontainer -type f -newer "$made" | head -n 1)
    rm -f "$made"
    if [ -n "$newer" ]; then
      # not while a process of its user runs in it: removing the container would stop that process, such as another run's tests
      if [ "$(node --input-type=module -e "import { userRunning } from './skills/minions/scripts/lib/containers.mjs'; console.log(userRunning(process.argv[1]) ? 'busy' : 'free')" "$cid")" != free ]; then
        echo "the dev container was made before $newer changed, but a process of the dev container's user runs in it: it is not made again while that process runs" >&2
        exit 1
      fi
      echo "the dev container was made before $newer changed: making it again" >&2
      # with its unnamed volumes, which hold the images of its own Docker; devcontainer up --remove-existing-container would leave them
      docker rm -f -v "$cid" >/dev/null
      up
    fi
  fi
  box=$(holding)
  if [ -z "$box" ]; then
    echo "no running dev container holds this checkout, $here: its tests would run on another folder's copy of the code, so they do not run" >&2
    exit 1
  fi
  [ -z "$config" ] || rm -rf "$config"
  trap - EXIT
  in_container() { devcontainer exec --container-id "$box" "$@"; }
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
# git, with MINIONS_GIT_CALLS naming a file: it writes a line there for each git call, so a CI job can count the git calls of its tests; it holds the file's path itself, because some tests drop the MINIONS_ names
wrappers="$suite/wrappers"
[ -z "${MINIONS_GIT_CALLS:-}" ] || : > "$MINIONS_GIT_CALLS"
in_container --workspace-folder . sh -c 'mkdir -p "$1" || exit 1
printf "%s\n" "#!/bin/sh" "case \"\${1:-}\" in run|create|build) what=\$1; shift; exec /usr/bin/docker \"\$what\" --label suite-run=$2 \"\$@\" ;; esac" "exec /usr/bin/docker \"\$@\"" > "$1/docker"
chmod +x "$1/docker"
if [ -n "$3" ]; then
  printf "%s\n" "#!/bin/sh" "echo start >> \"$3\"" "exec /usr/bin/git \"\$@\"" > "$1/git"
  chmod +x "$1/git"
fi' sh "$wrappers" "$run" "${MINIONS_GIT_CALLS:-}" || { echo "cannot make the folder $suite in the dev container" >&2; exit 1; }
if [ -n "$program" ]; then set -- node "$program" "$@"; else set -- node --test "$@"; fi
in_container --workspace-folder . sh -c 'PATH="$0:$PATH"; export PATH; exec "$@"' "$wrappers" env SUITE_RUN="$run" TMPDIR="$suite" MACHINE_TMP_FILE="$machine" MINIONS_TEST_PROCESSES="${MINIONS_TEST_PROCESSES:-}" "$@" || status=$?
in_container --workspace-folder . node -e 'require("fs").rmSync(process.argv[1], { recursive: true, force: true })' "$suite" || { echo "cannot remove the folder $suite of this run in the dev container" >&2; status=1; }
if [ -z "${MINIONS_DEV_CONTAINER:-}" ] && [ -z "$(docker ps -q --filter "id=$box")" ]; then
  echo "the dev container of this checkout no longer runs, so its engines, servers and agents cannot be checked" >&2
  exit 1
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
