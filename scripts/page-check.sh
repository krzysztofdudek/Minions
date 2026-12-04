#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sizes=${SIZES:-1440x900 1180x800 728x820 390x844}
shots=${SHOTS:-${TMPDIR:-/tmp}/minions-page-shots}
image=mcr.microsoft.com/playwright:v1.49.0-jammy
mkdir -p "$shots"
work=$(mktemp -d)
devcontainer up --workspace-folder . >/dev/null
cid=$(docker ps -q --filter "label=devcontainer.local_folder=$PWD")
ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$cid")
in_dev() { devcontainer exec --workspace-folder . "$@"; }
stop_board() {
  in_dev sh -c "for f in /tmp/page-check-*.pid; do [ -f \"\$f\" ] && kill \$(cat \"\$f\") 2>/dev/null; rm -f \"\$f\"; done" >/dev/null 2>&1 || true
}
cleanup() { stop_board; rm -rf "$work"; }
trap cleanup EXIT INT TERM

modules=${PW_MODULES:-}
if [ -z "$modules" ]; then
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/w -v "$work:/w" -w /w "$image" sh -c 'npm init -y >/dev/null && npm i --silent --no-audit --no-fund playwright@1.49.0' >/dev/null
  modules=$work/node_modules
fi

port=4610
status=0
for size in $sizes; do
  port=$((port + 2))
  log="$work/demo-$size.log"
  in_dev sh -c "echo \$\$ > /tmp/page-check-$port.pid; exec sh scripts/demo.sh $port $ip" > "$log" 2>&1 &
  board=
  i=0
  while [ $i -lt 120 ]; do
    board=$(sed -n 's/^board: //p' "$log")
    if [ -n "$board" ] && grep -q "^http://" "$log"; then break; fi
    i=$((i + 1)); sleep 1
  done
  if [ -z "$board" ]; then echo "the demo board did not start:"; cat "$log"; exit 1; fi
  in_dev sh -c "echo \$\$ > /tmp/page-check-$((port + 1)).pid; exec node scripts/page-oracle.mjs $((port + 1)) $board" > "$work/oracle-$size.log" 2>&1 &
  sleep 2
  echo "== $size: board $board"
  docker run --rm --ipc=host -e NODE_PATH=/pw -e BASE="http://$ip:$port/" -e ORACLE="http://$ip:$((port + 1))/" -e SIZE="$size" -e SHOTS=/shots \
    -v "$shots:/shots" -v "$PWD/scripts:/check:ro" -v "$modules:/pw:ro" "$image" node /check/page-check.cjs || status=1
  stop_board
  sleep 1
done
port=$((port + 2))
in_dev sh -c "echo \$\$ > /tmp/page-check-$port.pid
  d=\$(mktemp -d); trap 'rm -rf \"\$d\"' EXIT
  git -C \"\$d\" init -q -b main && git -C \"\$d\" -c user.name=Demo -c user.email=demo@example.com commit -q --allow-empty -m start
  node skills/minions/scripts/minions.mjs init 'An empty board' --words 'start empty' --root \"\$d\" >/dev/null
  node skills/minions/scripts/minions.mjs serve --port $port --host 0.0.0.0 --allow-host $ip --root \"\$d\" & p=\$!
  trap 'kill \$p; wait \$p; rm -rf \"\$d\"; exit 0' TERM INT
  wait \$p" > "$work/empty.log" 2>&1 &
i=0
until grep -q "^http://" "$work/empty.log" || [ $i -ge 60 ]; do i=$((i + 1)); sleep 1; done
for size in ${EMPTY_SIZES:-1440x900 390x844}; do
  echo "== $size: an empty board"
  docker run --rm --ipc=host -e NODE_PATH=/pw -e EMPTY=1 -e BASE="http://$ip:$port/" -e SIZE="$size" -e SHOTS=/shots \
    -v "$shots:/shots" -v "$PWD/scripts:/check:ro" -v "$modules:/pw:ro" "$image" node /check/page-check.cjs || status=1
done
stop_board
sleep 1
port=$((port + 2))
in_dev sh -c "echo \$\$ > /tmp/page-check-$port.pid
  d=\$(mktemp -d)
  git -C \"\$d\" init -q -b main && git -C \"\$d\" -c user.name=Demo -c user.email=demo@example.com commit -q --allow-empty -m start
  m() { node skills/minions/scripts/minions.mjs \"\$@\" --root \"\$d\" >/dev/null; }
  m init 'A board that waits' --words 'start'
  m set runner.worker.cmd 'node -e 0 {prompt}' --words 'a stand-in worker'
  m add 'Send the invoice by e-mail' --c '[see] it arrives' --words 'send it'
  m ask 'Which mail service sends the invoices?' --blocks 1
  m add 'The header reads like paper' --c '[owner] the header is right' --done --words 'check the header'
  m add 'A dark theme' --kind idea --plain 'The page glares at night.'
  m add 'A log of exports' --kind idea --plain 'Nobody can tell what was sent.'
  node skills/minions/scripts/minions.mjs serve --port $port --host 0.0.0.0 --allow-host $ip --drive --words 'drive' --root \"\$d\" & p=\$!
  trap 'kill \$p; wait \$p; rm -rf \"\$d\"; exit 0' TERM INT
  wait \$p" > "$work/waits.log" 2>&1 &
i=0
until grep -q "^http://" "$work/waits.log" || [ $i -ge 60 ]; do i=$((i + 1)); sleep 1; done
for size in $sizes; do
  echo "== $size: a board that waits on the owner"
  docker run --rm --ipc=host -e NODE_PATH=/pw -e WAITS=1 -e BASE="http://$ip:$port/" -e SIZE="$size" -e SHOTS=/shots \
    -v "$shots:/shots" -v "$PWD/scripts:/check:ro" -v "$modules:/pw:ro" "$image" node /check/page-check.cjs || status=1
done
stop_board
sleep 1
port=$((port + 2))
in_dev sh -c "echo \$\$ > /tmp/page-check-$port.pid
  d=\$(mktemp -d)
  git -C \"\$d\" init -q -b main && git -C \"\$d\" -c user.name=Demo -c user.email=demo@example.com commit -q --allow-empty -m start
  m() { node skills/minions/scripts/minions.mjs \"\$@\" --root \"\$d\" >/dev/null; }
  m init 'A board whose worker brings its checkout' --words 'start'
  m add 'Send the invoice by e-mail' --c '[see] it arrives' --area mail --words 'send it'
  m dispatch 1 --bring
  node skills/minions/scripts/minions.mjs serve --port $port --host 0.0.0.0 --allow-host $ip --root \"\$d\" & p=\$!
  trap 'kill \$p; wait \$p; rm -rf \"\$d\"; exit 0' TERM INT
  wait \$p" > "$work/bring.log" 2>&1 &
i=0
until grep -q "^http://" "$work/bring.log" || [ $i -ge 60 ]; do i=$((i + 1)); sleep 1; done
for size in $sizes; do
  echo "== $size: a batch that waits for its worker's checkout"
  docker run --rm --ipc=host -e NODE_PATH=/pw -e BRING=1 -e BASE="http://$ip:$port/" -e SIZE="$size" -e SHOTS=/shots \
    -v "$shots:/shots" -v "$PWD/scripts:/check:ro" -v "$modules:/pw:ro" "$image" node /check/page-check.cjs || status=1
done
stop_board
sleep 1
port=$((port + 2))
in_dev sh -c "echo \$\$ > /tmp/page-check-$port.pid
  t=\$(mktemp -d); d=\$t/shop; mkdir \$d
  export MINIONS_WORKTREES=\"\$t/wt/{name}\"
  export GIT_AUTHOR_NAME=Demo GIT_AUTHOR_EMAIL=demo@example.com GIT_COMMITTER_NAME=Demo GIT_COMMITTER_EMAIL=demo@example.com
  git -C \$d init -q -b main && git -C \$d commit -q --allow-empty -m start
  cli=\$PWD/skills/minions/scripts/minions.mjs
  m() { node \$cli \"\$@\" --root \$d; }
  m init 'A board with a stalled review' --words 'start' >/dev/null
  m set runner.worker.cmd 'node -e 0 {prompt}' --words 'a stand-in worker' >/dev/null
  m set runner.reviewer.cmd 'node -e 0 {prompt}' --words 'a reviewer that never answers' >/dev/null
  m set attempts 1 --words 'once' >/dev/null
  m add 'Lock the account after five wrong passwords' --c '[see] the sixth try is refused' --class critical --area auth --words 'lock it' >/dev/null
  wt=\$(m dispatch 1 | sed -n 's/^B1 open: .* · //p')
  echo locked > \$wt/lock.txt && git -C \$wt add -A && git -C \$wt commit -q -m '1: lock'
  (cd \$wt && m report B1 --done all --note 'locked' >/dev/null)
  m repo add shop-app \$d >/dev/null
  m add 'Print the receipt in the shop app' --c '[see] it prints' --repo shop-app --words 'print it' >/dev/null
  rm \$d/.minions/local/repos.json
  m add 'Keep the sample of a merge conflict' --c '[see] it is there' --area fixtures --words 'keep it' >/dev/null
  wt=\$(m dispatch 3 | sed -n 's/^B2 open: .* · //p')
  mkdir -p \$wt/skills/merge/tests/fixtures/a-conflict-with-a-long-name
  printf '<<<<<<< ours\\nmine\\n=======\\ntheirs\\n>>>>>>> theirs\\n' > \$wt/skills/merge/tests/fixtures/a-conflict-with-a-long-name/sample.txt
  git -C \$wt add -A && git -C \$wt commit -q -m '3: sample'
  (cd \$wt && m report B2 --done all >/dev/null)
  node \$cli serve --port $port --host 0.0.0.0 --allow-host $ip --drive --words 'drive' --root \$d & p=\$!
  trap 'kill \$p; wait \$p; rm -rf \$t; exit 0' TERM INT
  wait \$p" > "$work/stalled.log" 2>&1 &
i=0
until grep -q "^http://" "$work/stalled.log" || [ $i -ge 60 ]; do i=$((i + 1)); sleep 1; done
if ! grep -q "^http://" "$work/stalled.log"; then echo "the board with a stalled review did not start:"; cat "$work/stalled.log"; exit 1; fi
for size in $sizes; do
  echo "== $size: a stalled review, a card with no checkout and conflict markers"
  docker run --rm --ipc=host -e NODE_PATH=/pw -e STALLED=1 -e BASE="http://$ip:$port/" -e SIZE="$size" -e SHOTS=/shots \
    -v "$shots:/shots" -v "$PWD/scripts:/check:ro" -v "$modules:/pw:ro" "$image" node /check/page-check.cjs || status=1
done
stop_board
echo "screenshots: $shots"
exit $status
