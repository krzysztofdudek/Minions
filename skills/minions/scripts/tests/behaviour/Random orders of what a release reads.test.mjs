import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, script } from '../board.mjs';
import { words, dice, asking } from '../Random orders kit.mjs';
import { productText, leafEntries } from '../../lib/shipping.mjs';

// Random orders of acts that move cards and requirements, bring changes in and take them out, with a version written now and then. What a release compares with is
// kept as the board goes; asked whole after each act, the board has to say the same. An act the tool refuses in its state is one that did not happen.
// in turn: a change dropped, a card moved, the last requirement under one dropped, a change opened, and two landings that bring a retirement in
const MOVING = [6, 14, 19, 63, 76, 97];
const MOVES = 18;

function moving(e, roll) {
  const owner = (...args) => e.run([...args, ...words]);
  const plain = (title, up, ...more) => owner('add', title, '--kind', 'requirement', ...(up ? ['--from', String(up)] : []), '--plain', `${title}.`, ...more);
  owner('init', 'a shop', '--check', `fast=${script(e, 'ok.mjs', '')}`);
  plain('the shop');
  for (const what of ['opens', 'closes', 'prints']) plain(`the list ${what}`, 1, '--c', `[see] it ${what}`);
  plain('the list is quick', 1);
  plain('the list is quick to open', 5);
  for (const leaf of [2, 2, 3, 4]) owner('add', '--under', `${leaf}.1`, '--again');
  let count = 0;
  let version = 0;
  const pick = (list) => list[roll(list.length)];
  const numbers = (b, test) => [...b.cards.values()].filter(test).map((c) => String(c.no));
  const acts = {
    file: ({ leaf }) => owner('add', '--under', `${leaf}.1`, '--again'),
    under: ({ any }) => plain(`the list has ${++count}`, any),
    land({ open }) {
      const start = git(e.dir, 'rev-parse', 'HEAD');
      commitFile(e.dir, `work-${++count}.txt`, 'x\n', `work ${count}`);
      return e.run(['land', '--here', open, '--since', start]);
    },
    look: ({ leaf }) => e.run(['see', leaf, '--note', 'there', '--by', 'tester']),
    move: ({ open, leaf }) => e.run(['edit', open, '--under', `${leaf}.1`]),
    hang: ({ any, other }) => owner('edit', any, '--from', other),
    say: ({ leaf }) => owner('edit', leaf, '--replace-c', `[see] it does ${++count}`),
    change: ({ open, leaf }) => owner('edit', leaf, '--add-c', `[see] it says ${++count}`, '--with', open),
    retire: ({ any, change }) => owner('retire', any, '--in', change),
    undo: ({ change }) => owner('change', 'drop', change, '--why', 'so'),
    drop: ({ any }) => owner('drop', any, '--why', 'so'),
    leave: ({ card }) => owner('drop', card, '--why', 'so'),
    reopen: ({ dropped }) => owner('reopen', dropped, '--why', 'so'),
    return: ({ card }) => owner('return', card),
    revert: ({ batch }) => owner('revert', batch, '--why', 'so'),
    version() {
      const out = owner('release', `0.${++version}.0`, '--write');
      git(e.dir, 'add', '-A');
      git(e.dir, 'commit', '-q', '--allow-empty', '-m', `version ${version}`);
      return out;
    },
  };
  const often = ['file', 'file', 'land', 'land', 'land', 'land', 'look', 'look', 'move', 'move', 'change', 'change', 'retire', 'retire', 'version', 'version', ...Object.keys(acts)];
  return () => {
    const b = asking(e);
    const requirement = (c) => c.kind === 'requirement' && c.no !== 1;
    const work = (c) => c.kind !== 'requirement' && c.mark !== 'dropped';
    const open = (c) => work(c) && !c.landed;
    const on = {
      any: pick(numbers(b, requirement)), other: pick(numbers(b, (c) => c.kind === 'requirement')), leaf: pick(['2', '3', '4']), card: pick(numbers(b, work)), open: pick(numbers(b, open)),
      dropped: pick(numbers(b, (c) => c.mark === 'dropped')), batch: pick([...b.batches.values()].filter((x) => x.state === 'landed').map((x) => `B${x.no}`)), change: pick([...b.changes.values()].filter((x) => !x.inForce && !x.dropped).map((x) => `C${x.no}`)),
    };
    const name = pick(often);
    const used = [];
    const said = acts[name](new Proxy(on, { get: (_, k) => (used.push(on[k] ?? 'none'), on[k] ?? 'none') }));
    return { name, act: [name, ...used].join(' '), done: said.code === 0 };
  };
}

const kept = (r) => ({ no: r.no, did: r.held?.at(-1)?.did ?? null });

for (const seed of MOVING) {
  test(`after each act of a random order the last thing kept of each requirement for a release is what the product does under it then (seed ${seed})`, withEnv({}, (e) => {
    const next = moving(e, dice(seed));
    const order = [];
    while (order.length < MOVES) {
      const { name, act, done } = next();
      if (!done) continue;
      order.push(act);
      const b = asking(e);
      const reqs = [...b.cards.values()].filter((c) => c.kind === 'requirement');
      assert.deepEqual(reqs.map(kept), reqs.map((r) => ({ no: r.no, did: productText(b, r) })), order.join(', '));
      if (name === 'version') assert.deepEqual(leafEntries(b, { version: '9.0.0' }).map((x) => `${x.group} ${x.leaf.no}`), [], `nothing is done since ${order.join(', ')}`);
    }
  }));
}
