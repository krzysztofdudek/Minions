import fs from 'node:fs';
import { git, commitFile, script } from './board.mjs';
import { words, asking } from './Random orders kit.mjs';
import { Board } from '../lib/state.mjs';
import { readEvents } from '../lib/store.mjs';
import { productText, leafEntries } from '../lib/shipping.mjs';
import { cutAt, heldByRecord } from '../lib/cuts.mjs';
import { metOf } from '../lib/proofs.mjs';

// Random orders of every kind of act that can reach a criterion or what a release reads. An act the tool refuses in its state is one that did not happen.
const SUITE = `import fs from 'node:fs';
const cases = ['other', ...new Set(fs.readdirSync('.').filter((f) => /^(export|print)/.test(f)).map((f) => f.replace(/(-\\d+)?\\.txt$/, '')))];
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((n) => '<testcase classname="s" name="' + n + '"/>').join('') + '</testsuite>');
`;

const why = ['--why', 'so'];
const OFTEN = ['land', 'land', 'land', 'land', 'land2', 'look', 'look', 'prove', 'move', 'change', 'change', 'changein', 'retire', 'retire', 'version', 'version', 'revert', 'revert', 'undo', 'pruneuntil', 'prunein', 'work', 'hand'];

function setUp(e, owner, plain) {
  owner('init', 'a shop', '--check', 'fast=exit 0', '--check', `slow=${script(e, 'suite.mjs', SUITE)}`);
  owner('set', 'checks.slow.outcomes', 'junit out/junit.xml');
  owner('set', 'product', 'the-shop');
  fs.appendFileSync(`${e.dir}/.git/info/exclude`, 'out/\n');
  plain('the shop');
  for (const w of ['opens', 'closes']) plain(`the list ${w}`, 1, '--c', `[see] it ${w}`);
  plain('the list exports', 1, '--c', '[run:slow] the export passes');
  plain('the list prints', 1, '--c', '[run:slow] the print passes', '--c', '[owner] he likes it');
  plain('the list is quick', 1);
  plain('the list is quick to open', 6);
  owner('probe', '4', '--test', 'export', '--criterion', '1');
  owner('probe', '5', '--test', 'print', '--criterion', '1');
  for (const l of [2, 3, 4, 4, 5]) owner('add', '--under', `${l}.1`, '--again');
  owner('tag', 'later', '--title', 'later');
}

function actsOf(e, { owner, plain, any: act, pick }) {
  let count = 0;
  let version = 0;
  const land = (name, ...cards) => {
    const start = git(e.dir, 'rev-parse', 'HEAD');
    commitFile(e.dir, `${name}-${++count}.txt`, 'x\n', `work ${count}`);
    return act('land', '--here', ...cards, '--since', start);
  };
  return {
    file: ({ leaf, crit }) => owner('add', '--under', `${leaf}.${crit}`, '--again'),
    offer: ({ leaf, crit }) => act('add', '--under', `${leaf}.${crit}`, '--again'),
    defect: ({ leaf, crit }) => owner('add', '--kind', 'defect', '--under', `${leaf}.${crit}`, '--test', pick(['export', 'print'])),
    under: ({ any }) => plain(`the list has ${++count}`, any),
    leafnew: ({ any }) => plain(`the list does ${++count}`, any, '--c', `[see] it does ${count}`),
    propose: ({ any }) => act('add', `an idea ${++count}`, '--kind', 'requirement', '--from', any, '--plain', 'It is so.', '--c', '[see] it is so'),
    accept: ({ idea }) => owner('accept', idea),
    // a task of the owner's, handed back to the agents before or after his word, then made work on the product; a rule of his takes in what is handed back
    task: () => act('add', `call them ${++count}`, '--for', 'owner', '--plain', 'He calls them.', '--why', 'they asked', '--tag', 'later'),
    hand: ({ task }) => act('edit', task, '--for', 'agents'),
    work: ({ matter, leaf, crit }) => owner('edit', matter, '--result', 'merge', '--under', `${leaf}.${crit}`),
    rule: () => owner('decide', `what is for later goes in ${++count}`, '--scope', 'all', '--accepts', 'tag:later'),
    land: ({ open }) => land(pick(['export', 'print', 'work']), open),
    land2: ({ open, open2 }) => land('work', open, open2),
    done: ({ open }) => act('done', open, '--note', 'there'),
    prove: () => act('run', 'slow'),
    away() {
      const file = pick(fs.readdirSync(e.dir).filter((x) => /^(export|print)-/.test(x)));
      if (!file) return { code: 1 };
      fs.rmSync(`${e.dir}/${file}`);
      git(e.dir, 'commit', '-qam', `${file} goes`);
      return act('run', 'slow');
    },
    look: ({ leaf }) => act('see', leaf, '--note', 'there', '--by', 'tester'),
    lookcard: ({ card }) => act('see', card, '--note', 'there', '--by', 'tester'),
    tick: ({ leaf }) => owner('tick', leaf),
    move: ({ open, leaf, crit }) => act('edit', open, '--under', `${leaf}.${crit}`),
    hang: ({ any, other }) => owner('edit', any, '--from', other),
    unhang: ({ any, other }) => owner('edit', any, '--unfrom', other),
    say: ({ leaf }) => owner('edit', leaf, '--replace-c', `[see] it does ${++count}`),
    name: ({ any }) => owner('edit', any, '--title', `the list renamed ${++count}`),
    change: ({ open, leaf }) => owner('edit', leaf, '--add-c', `[see] it says ${++count}`, '--with', open),
    changein: ({ any, change }) => owner('edit', any, '--add-c', `[see] it adds ${++count}`, '--in', change),
    changenew: ({ any, change }) => plain(`a part ${++count}`, any, '--c', `[see] part ${count}`, '--in', change),
    prunein: ({ any, change }) => owner('prune', any, 'out', '--branch', ...why, '--in', change),
    retire: ({ any, change }) => owner('retire', any, '--in', change),
    retireinto: ({ any, other, change }) => owner('retire', any, '--in', change, '--into', other),
    undo: ({ change }) => owner('change', 'drop', change, ...why),
    agree: ({ change }) => owner('change', 'agree', change),
    drop: ({ any }) => owner('drop', any, ...why),
    defer: ({ any }) => owner('defer', any, ...why),
    leave: ({ card }) => owner('drop', card, ...why),
    defercard: ({ card }) => owner('defer', card, ...why),
    reopen: ({ dropped }) => owner('reopen', dropped, ...why),
    return: ({ card }) => owner('return', card),
    returnreq: ({ any }) => owner('return', any),
    revert: ({ batch }) => owner('revert', batch, ...why),
    prune: ({ any }) => owner('prune', any, 'out', '--branch', ...why),
    pruneuntil: ({ any, some }) => owner('prune', any, 'out', '--branch', ...why, '--until', some),
    prunetag: ({ any }) => owner('prune', any, 'out', '--branch', ...why, '--until', 'tag:later'),
    prunethe: () => owner('prune', 'tag:later', 'out', '--branch', ...why),
    lift: ({ pruning }) => owner('prune', 'lift', pruning),
    park: () => owner('tag', 'later', pick(['--park', '--unpark', '--close', '--reopen']), ...why),
    tagged: ({ any }) => owner('edit', any, '--tag', 'later'),
    version() {
      const out = owner('release', `0.${++version}.0`, '--write');
      git(e.dir, 'add', '-A');
      git(e.dir, 'commit', '-q', '--allow-empty', '-m', `version ${version}`);
      return out;
    },
  };
}

function placesOf(b, pick, roll) {
  const nos = (test) => pick([...b.cards.values()].filter(test).map((c) => String(c.no)));
  const live = (c) => c.mark !== 'dropped';
  const req = (c) => c.kind === 'requirement' && c.no !== 1;
  const work = (c) => c.kind !== 'requirement' && live(c);
  const open = (c) => work(c) && c.for !== 'owner' && !c.landed && !c.done;
  const leaf = nos((c) => req(c) && c.criteria.length > 0 && live(c));
  const label = (letter, map, test) => pick([...map.values()].filter(test).map((x) => `${letter}${x.no}`));
  return {
    leaf, crit: String(1 + roll(Math.max(1, b.cardOf(leaf ?? '1')?.criteria.length ?? 1))), any: nos(req), other: nos((c) => c.kind === 'requirement'), card: nos(work), some: nos(live), open: nos(open), open2: nos(open),
    idea: nos((c) => !c.accepted && live(c)), dropped: nos((c) => !!c.mark), task: nos((c) => work(c) && c.for === 'owner'), matter: nos((c) => open(c) && !c.brings),
    batch: label('B', b.batches, (x) => x.state === 'landed'), change: label('C', b.changes, (x) => !x.inForce && !x.dropped), pruning: label('X', b.prunings, (x) => !x.lifted),
  };
}

// a board that tells which commit holds another by its record, as git does for a command
function told(b) {
  b.oracle = (_, commit, by) => heldByRecord(b, commit, by);
  return b;
}

// plays an order and gives its acts, its record, and what a version listed right after it, which has to be nothing
export function play(e, roll, moves) {
  const act = (...args) => e.run(args);
  const owner = (...args) => e.run([...args, ...words]);
  const plain = (title, up, ...more) => owner('add', title, '--kind', 'requirement', ...(up ? ['--from', String(up)] : []), '--plain', `${title}.`, ...more);
  const pick = (list) => list[roll(list.length)];
  setUp(e, owner, plain);
  const acts = actsOf(e, { owner, plain, any: act, pick });
  const often = [...OFTEN, ...Object.keys(acts)];
  const order = [];
  const twice = [];
  for (let tries = 0; order.length < moves && tries < moves * 5; tries++) {
    const on = placesOf(asking(e), pick, roll);
    const name = pick(often);
    const used = [];
    const { code } = acts[name](new Proxy(on, { get: (_, k) => (used.push(on[k] ?? 'none'), on[k] ?? 'none') }));
    if (code !== 0) continue;
    order.push([name, ...used].join(' '));
    if (name === 'version') twice.push(...leafEntries(told(asking(e)), { version: '9.0.0' }).map((x) => `${x.group} ${x.leaf.no} right after ${order.length} acts`));
  }
  return { order, twice, events: readEvents(e.dir) };
}

// Reads a record one entry at a time, and after each compares what the board keeps with the same asked of it whole: what the product does under each requirement,
// joined with what is cut out, and whether each criterion is met.
export function stale(events) {
  const b = new Board();
  const out = new Set();
  events.forEach((e, i) => {
    b.apply(e);
    told(b);
    b.settled(() => {
      for (const r of b.proofs.requirements) {
        const kept = r.held?.at(-1)?.did ?? null;
        if ((kept != null && cutAt(b, r, { n: e.n, at: e.at }) ? null : kept) !== productText(b, r)) out.add(`the text of ${r.no} after entry ${i}, ${e.do}`);
        for (const x of metOf(b, r)) if (!!r.standing.now[x.index].met !== x.met) out.add(`criterion ${r.no}.${x.index + 1} after entry ${i}, ${e.do}`);
      }
    });
    b.oracle = null;
  });
  return [...out];
}

const TWICE = new Set(['card.mark', 'card.accept', 'card.return', 'card.done', 'card.edit', 'card.see', 'batch.land', 'batch.revert', 'change.drop', 'change.agree', 'prune', 'prune.lift', 'tick', 'criterion.tests', 'release', 'run']);

// the record with one entry written twice, as two clones that say the same leave it
export function doubled(events, roll) {
  const can = events.flatMap((e, i) => (TWICE.has(e.do) ? [i] : []));
  const i = can[roll(can.length)];
  const list = [...events];
  list.splice(i + 1 + roll(3), 0, { ...events[i], id: `${events[i].id}x` });
  return list.map((e, j) => ({ ...e, n: j + 1 }));
}
