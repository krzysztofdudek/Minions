#!/bin/sh
set -eu

case "${1:-}" in
  ''|*[!0-9]*) echo "usage: scripts/touch-board.sh <port> (the hub listens on <port> + 1)" >&2; exit 2 ;;
esac
port=$1

here=$(cd "$(dirname "$0")/.." && pwd)
cli="$here/skills/minions/scripts/minions.mjs"
tmp=$(mktemp -d)
server=
hub=
stop() { kill $server $hub 2>/dev/null || true; wait 2>/dev/null || true; rm -rf "$tmp"; }
trap 'stop; exit 0' INT TERM
trap stop EXIT
export MINIONS_HOME="$tmp/home" MINIONS_WORKTREES="$tmp/wt/{name}"
export GIT_AUTHOR_NAME=Demo GIT_AUTHOR_EMAIL=demo@example.com GIT_COMMITTER_NAME=Demo GIT_COMMITTER_EMAIL=demo@example.com

board() {
  mkdir -p "$tmp/boards/$1"
  git -C "$tmp/boards/$1" init -q -b main
  git -C "$tmp/boards/$1" commit -q --allow-empty -m start
  node "$cli" init "$2" --words 'start' --root "$tmp/boards/$1" >/dev/null
}

repo="$tmp/boards/crowded"
board crowded 'A board with far more on it than one screen holds, so that every part of the page has something to scroll.'
m() { node "$cli" "$@" --root "$repo" >/dev/null; }

long='The words of this reason are long on purpose, so the panel of the card has to scroll on a phone.'
i=1
while [ $i -le 14 ]; do
  m tag "line-$i" --title "Line of work number $i" --c "[see] line $i reads well" --words "line $i"
  i=$((i + 1))
done

i=1
while [ $i -le 14 ]; do
  m add "Work in hand number $i" --c "[see] it is done" --area "area-$i" --tag "line-$i" --words "do $i"
  i=$((i + 1))
done
m set wip 20 --words 'many at once'
i=1
while [ $i -le 14 ]; do
  m dispatch $i --bring
  i=$((i + 1))
done

criteria=
i=1
while [ $i -le 12 ]; do
  criteria="$criteria --c=[see]_criterion_${i}_holds_on_a_phone_and_on_a_tablet_too"
  i=$((i + 1))
done
# shellcheck disable=SC2086
m add "The card with a long story" $criteria --why "$long $long $long $long $long $long" --area story --tag line-1 --top --words 'tell it'

i=1
while [ $i -le 49 ]; do
  m add "Card number $i waits in the long lane of Ready" --c "[see] number $i is there" --area "area-$((i % 14 + 1))" --tag "line-$((i % 14 + 1))" --words "do $i"
  i=$((i + 1))
done
i=1
while [ $i -le 24 ]; do
  m add "Idea number $i for later" --kind idea --by w1 --why "$long" --plain "Idea $i would save a step. Without it you do the step by hand every time."
  i=$((i + 1))
done
i=1
while [ $i -le 16 ]; do
  m ask "Question $i: which of the two ways should number $i go, given that both have a price?" --context "Both ways cost something, and number $i can take only one." --option "the first way => it is done sooner" --option "the second way => it costs less" --recommend 1 --because "time matters more here" --meanwhile 1 --to owner
  i=$((i + 1))
done
i=1
while [ $i -le 5 ]; do
  m add "Look at result number $i" --c '[owner] the result is right' --done --words "look $i"
  i=$((i + 1))
done
i=1
while [ $i -le 4 ]; do
  m add "Send letter number $i yourself" --for owner --plain "Letter $i only goes out when you send it." --words "mine $i"
  m add "Requirement $i to agree on" --kind requirement --plain "Requirement $i says what you get." --words "need $i"
  i=$((i + 1))
done
i=1
while [ $i -le 30 ]; do
  m decide "Rule number $i: amounts show two decimals and the code of the currency, never a bare sign" --scope worker --words "rule $i"
  i=$((i + 1))
done

i=1
while [ $i -le 14 ]; do
  board "other-$i" "Another board, number $i, with a goal that runs over two lines of a narrow card on a phone."
  node "$cli" add "An idea on board $i" --kind idea --by w1 --plain "It saves a step. Without it you do it by hand." --root "$tmp/boards/other-$i" >/dev/null
  i=$((i + 1))
done
node "$cli" add "Send the invoice of the other board yourself" --for owner --plain "The invoice only goes out when you send it." --words "mine" --root "$tmp/boards/other-1" >/dev/null
node "$cli" duty add 2 "$long" --place "e-mail" --to "the customer of the other board" --root "$tmp/boards/other-1" >/dev/null

node "$cli" hub find add "$tmp/boards/*" >/dev/null
# the board's server starts before the hub: a server that starts while a hub already runs yields the board to that hub
node "$cli" serve --port "$port" --host 0.0.0.0 --root "$repo" > "$tmp/serve.log" 2>&1 &
server=$!
i=0
until grep -q '^http://' "$tmp/serve.log"; do
  i=$((i + 1))
  if [ $i -ge 60 ]; then cat "$tmp/serve.log"; exit 1; fi
  sleep 1
done
node "$cli" hub --port $((port + 1)) --host 0.0.0.0 > "$tmp/hub.log" 2>&1 &
hub=$!
i=0
until grep -q '^http://' "$tmp/hub.log"; do
  i=$((i + 1))
  if [ $i -ge 60 ]; then cat "$tmp/hub.log"; exit 1; fi
  sleep 1
done
echo ready
wait $server
