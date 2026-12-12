#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sizes=${SIZES:-1440x900 1180x800 728x820 390x844}
shots=${SHOTS:-${TMPDIR:-/tmp}/minions-page-shots}
box=/tmp/minions-page-shots
mkdir -p "$shots"
work=$(mktemp -d)
for name in empty waits bring stalled plan touch touch-demo; do : > "$work/$name.log"; done
devcontainer up --workspace-folder . >/dev/null
cid=$(docker ps -q --filter "label=devcontainer.local_folder=$PWD")
dev() { devcontainer exec --workspace-folder . "$@"; }
# a pid file misses what a process starts, and an agent outlives the process that started it: the run's number rides in the environment instead
run=$$
in_dev() { dev env MINIONS_PAGE_CHECK="$run" "$@"; }
ends='tagged() { for n in "$@"; do grep -lazx "MINIONS_PAGE_CHECK=$n" /proc/[0-9]*/environ 2>/dev/null; done | sed "s|^/proc/||;s|/environ$||" | sort -u; }; end() { p=$(tagged "$@"); [ -n "$p" ] || return 0; kill $p 2>/dev/null; i=0; while [ -n "$(tagged "$@")" ] && [ $i -lt 50 ]; do i=$((i + 1)); sleep 0.2; done; p=$(tagged "$@"); [ -z "$p" ] || { kill -9 $p 2>/dev/null; sleep 1; }; left=$(tagged "$@"); for q in $left; do echo "left running: $q $(tr "\000" " " < /proc/$q/cmdline)"; done; [ -z "$left" ]; }; end "$@"'
lister='grep -haz "^MINIONS_PAGE_CHECK=" /proc/[0-9]*/environ 2>/dev/null | tr "\000" "\n" | sed "s|^MINIONS_PAGE_CHECK=||" | sort -u'
stop_board() {
  dev sh -c "$ends" sh "$run" || { echo "the page check could not end every process it started: see above" >&2; return 1; }
}
# a run killed outright cannot end its own processes: the next run ends what the runs no longer alive left running
leftovers() {
  runs=$(dev sh -c "$lister") || { echo "the page check could not list the processes of earlier runs" >&2; exit 1; }
  dead=
  for n in $runs; do kill -0 "$n" 2>/dev/null || dead="$dead $n"; done
  [ -z "$dead" ] || dev sh -c "$ends" sh $dead || { echo "the page check could not end the processes of earlier runs: see above" >&2; exit 1; }
}
cleanup() { stop_board || true; in_dev rm -rf "$box" >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
leftovers
in_dev mkdir -p "$box"
check() {
  in_dev env SHOTS="$box" "$@" node scripts/page-check.cjs || status=1
  docker cp "$cid:$box/." "$shots/" 2>/dev/null || true
}

check_touch() {
  kind=$1
  shift
  in_dev env SHOTS="$box" TOUCH="$kind" "$@" node scripts/touch-check.cjs || status=1
  docker cp "$cid:$box/." "$shots/" 2>/dev/null || true
}

port=4610
status=0
for size in $sizes; do
  port=$((port + 2))
  log="$work/demo-$size.log"
  : > "$log"
  in_dev sh -c "exec sh scripts/demo.sh $port" > "$log" 2>&1 &
  board=
  i=0
  while [ $i -lt 300 ]; do
    board=$(sed -n 's/^board: //p' "$log")
    if [ -n "$board" ] && grep -q "^http://" "$log"; then break; fi
    i=$((i + 1)); sleep 1
  done
  if [ -z "$board" ]; then echo "the demo board did not start:"; cat "$log"; exit 1; fi
  in_dev sh -c "exec node scripts/page-oracle.mjs $((port + 1)) $board" > "$work/oracle-$size.log" 2>&1 &
  sleep 2
  echo "== $size: board $board"
  check BASE="http://127.0.0.1:$port/" ORACLE="http://127.0.0.1:$((port + 1))/" SIZE="$size"
  stop_board || status=1
  sleep 1
done
port=$((port + 2))
in_dev sh -c "
  d=\$(mktemp -d); trap 'rm -rf \"\$d\"' EXIT
  git -C \"\$d\" init -q -b main && git -C \"\$d\" -c user.name=Demo -c user.email=demo@example.com commit -q --allow-empty -m start
  node skills/minions/scripts/minions.mjs init 'An empty board' --words 'start empty' --root \"\$d\" >/dev/null
  node skills/minions/scripts/minions.mjs serve --port $port --host 0.0.0.0 --root \"\$d\" & p=\$!
  trap 'kill \$p; wait \$p; rm -rf \"\$d\"; exit 0' TERM INT
  wait \$p" > "$work/empty.log" 2>&1 &
i=0
until grep -q "^http://" "$work/empty.log" || [ $i -ge 60 ]; do i=$((i + 1)); sleep 1; done
for size in ${EMPTY_SIZES:-1440x900 390x844}; do
  echo "== $size: an empty board"
  check EMPTY=1 BASE="http://127.0.0.1:$port/" SIZE="$size"
done
stop_board || status=1
sleep 1
port=$((port + 2))
in_dev sh -c "
  d=\$(mktemp -d)
  git -C \"\$d\" init -q -b main && git -C \"\$d\" -c user.name=Demo -c user.email=demo@example.com commit -q --allow-empty -m start
  m() { node skills/minions/scripts/minions.mjs \"\$@\" --root \"\$d\" >/dev/null; }
  m init 'A board that waits' --words 'start'
  m set runner.worker.cmd 'node -e 0 {prompt}' --words 'a stand-in worker'
  m add 'Send the invoice by e-mail' --c '[see] it arrives' --words 'send it'
  m ask 'Which mail service sends the invoices?' --context 'Invoices go out by e-mail.' --option 'the built-in one => they go out at once' --option 'the firm server => they come from its own address' --recommend 2 --because 'customers trust that address' --blocks 1
  m add 'The header reads like paper' --c '[owner] the header is right' --done --words 'check the header'
  m add 'A dark theme' --kind idea --plain 'The page glares at night.'
  m add 'A log of exports' --kind idea --plain 'Nobody can tell what was sent.'
  node skills/minions/scripts/minions.mjs serve --port $port --host 0.0.0.0 --drive --words 'drive' --root \"\$d\" & p=\$!
  trap 'kill \$p; wait \$p; rm -rf \"\$d\"; exit 0' TERM INT
  wait \$p" > "$work/waits.log" 2>&1 &
i=0
until grep -q "^http://" "$work/waits.log" || [ $i -ge 60 ]; do i=$((i + 1)); sleep 1; done
for size in $sizes; do
  echo "== $size: a board that waits on the owner"
  check WAITS=1 BASE="http://127.0.0.1:$port/" SIZE="$size"
done
stop_board || status=1
sleep 1
port=$((port + 2))
in_dev sh -c "
  d=\$(mktemp -d)
  git -C \"\$d\" init -q -b main && git -C \"\$d\" -c user.name=Demo -c user.email=demo@example.com commit -q --allow-empty -m start
  m() { node skills/minions/scripts/minions.mjs \"\$@\" --root \"\$d\" >/dev/null; }
  m init 'A board whose worker brings its checkout' --words 'start'
  m add 'Send the invoice by e-mail' --c '[see] it arrives' --area mail --words 'send it'
  m dispatch 1 --bring
  node skills/minions/scripts/minions.mjs serve --port $port --host 0.0.0.0 --root \"\$d\" & p=\$!
  trap 'kill \$p; wait \$p; rm -rf \"\$d\"; exit 0' TERM INT
  wait \$p" > "$work/bring.log" 2>&1 &
i=0
until grep -q "^http://" "$work/bring.log" || [ $i -ge 60 ]; do i=$((i + 1)); sleep 1; done
for size in $sizes; do
  echo "== $size: a batch that waits for its worker's checkout"
  check BRING=1 BASE="http://127.0.0.1:$port/" SIZE="$size"
done
stop_board || status=1
sleep 1
port=$((port + 2))
in_dev sh -c "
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
  node \$cli serve --port $port --host 0.0.0.0 --drive --words 'drive' --root \$d & p=\$!
  trap 'kill \$p; wait \$p; rm -rf \$t; exit 0' TERM INT
  wait \$p" > "$work/stalled.log" 2>&1 &
i=0
until grep -q "^http://" "$work/stalled.log" || [ $i -ge 60 ]; do i=$((i + 1)); sleep 1; done
if ! grep -q "^http://" "$work/stalled.log"; then echo "the board with a stalled review did not start:"; cat "$work/stalled.log"; exit 1; fi
for size in $sizes; do
  echo "== $size: a stalled review, a card with no checkout and conflict markers"
  check STALLED=1 BASE="http://127.0.0.1:$port/" SIZE="$size"
done
stop_board || status=1
sleep 1
plan_sizes=${PLAN_SIZES:-1440x900 1180x800 820x1180 390x844 320x568}
for size in $plan_sizes; do
port=$((port + 2))
in_dev sh -c "
  t=\$(mktemp -d); d=\$t/plan; mkdir \$d
  export MINIONS_HOME=\"\$t/home\" MINIONS_WORKTREES=\"\$t/wt/{name}\"
  export GIT_AUTHOR_NAME=Demo GIT_AUTHOR_EMAIL=demo@example.com GIT_COMMITTER_NAME=Demo GIT_COMMITTER_EMAIL=demo@example.com
  git -C \$d init -q -b main && git -C \$d commit -q --allow-empty -m start
  node skills/minions/scripts/minions.mjs init 'A plan of twelve releases' --words 'start' --root \$d >/dev/null
  node scripts/plan-board.mjs \$d
  node scripts/page-oracle.mjs $((port + 1)) \$d & o=\$!
  node skills/minions/scripts/minions.mjs serve --port $port --host 0.0.0.0 --root \$d & p=\$!
  trap 'kill \$p \$o; wait \$p \$o; rm -rf \$t; exit 0' TERM INT
  wait \$p" > "$work/plan.log" 2>&1 &
i=0
until grep -q "^http://" "$work/plan.log" || [ $i -ge 120 ]; do i=$((i + 1)); sleep 1; done
if ! grep -q "^http://" "$work/plan.log"; then echo "the board of twelve releases did not start:"; cat "$work/plan.log"; exit 1; fi
echo "== $size: the wall of 300 cards not done under twelve releases"
check TREE=1 BASE="http://127.0.0.1:$port/" ORACLE="http://127.0.0.1:$((port + 1))/" SIZE="$size"
stop_board || status=1
sleep 1
port=$((port + 2))
done
touch_sizes=${TOUCH_SIZES:-390x844 360x740 320x568 820x1180 1180x820}
in_dev sh -c "exec sh scripts/touch-board.sh $port" > "$work/touch.log" 2>&1 &
i=0
until grep -q "^ready" "$work/touch.log" || [ $i -ge 180 ]; do i=$((i + 1)); sleep 1; done
if ! grep -q "^ready" "$work/touch.log"; then echo "the crowded board did not start:"; cat "$work/touch.log"; exit 1; fi
for size in $touch_sizes; do
  echo "== $size: touch, a crowded board and the hub"
  check_touch crowded BASE="http://127.0.0.1:$port/" HUB="http://127.0.0.1:$((port + 1))/" SIZE="$size"
done
stop_board || status=1
sleep 1
port=$((port + 3))
in_dev sh -c "exec sh scripts/demo.sh $port" > "$work/touch-demo.log" 2>&1 &
i=0
until grep -q "^http://" "$work/touch-demo.log" || [ $i -ge 300 ]; do i=$((i + 1)); sleep 1; done
for size in $touch_sizes; do
  echo "== $size: touch, the demo board"
  check_touch demo BASE="http://127.0.0.1:$port/" SIZE="$size"
done
stop_board || status=1
echo "screenshots: $shots"
exit $status
