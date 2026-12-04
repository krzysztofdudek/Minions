#!/bin/sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/.." && pwd)
jarl=""
pass=""
while [ $# -gt 0 ]; do
  case "$1" in
    --jarl) jarl=$2; shift 2 ;;
    *) pass="$pass $1"; shift ;;
  esac
done
if [ -z "$jarl" ] || [ ! -f "$jarl/skills/jarl/scripts/jarl.mjs" ]; then
  echo "usage: bench/run.sh --jarl <a Jarl directory that holds skills/jarl/scripts/jarl.mjs> [options of bench/run.mjs]" >&2
  exit 2
fi
jarl=$(cd "$jarl" && pwd)
commit=$(git -C "$repo" rev-parse --short HEAD)
if [ -n "$(git -C "$repo" status --porcelain)" ]; then commit="$commit with uncommitted changes"; fi
image=minions-bench-dev
devcontainer build --workspace-folder "$repo" --image-name "$image" >/dev/null 2>&1 || devcontainer build --workspace-folder "$repo" --image-name "$image"
# shellcheck disable=SC2086
exec docker run --rm \
  -u "$(id -u):$(id -g)" -e HOME=/tmp -e GIT_CONFIG_NOSYSTEM=1 \
  -v "$repo":/work -v "$jarl":/jarl:ro -w /work \
  "$image" node bench/run.mjs --jarl /jarl --commit "$commit" $pass
