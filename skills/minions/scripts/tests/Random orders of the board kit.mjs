import fs from 'node:fs';
import { git, commitFile, script } from './board.mjs';
import { words, asking } from './Random orders kit.mjs';
import { Board } from '../lib/state.mjs';
import { actsOf as givenActs } from './record.mjs';
import { productText, leafEntries } from '../lib/shipping.mjs';
import { cutAt, heldByRecord } from '../lib/cuts.mjs';
import { metOf } from '../lib/proofs.mjs';
import { isMatter } from '../lib/door.mjs';
import { leaving } from '../lib/record/domain/leaving.mjs';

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

// Acts that reach no criterion and nothing a version lists, but leave something on the board: what goes out from a matter, a commit no card brought, and his words
// over what holds a release. An order takes them only when it is asked to, so that the orders of the other seeds stay what they were picked for.
function sideActs(e, { owner, any: act, pick }) {
  let count = 0;
  const item = (test) => pick([...asking(e).duties.values()].filter((d) => d.state === 'open' && test(d)));
  const on = (d, how) => (d ? how(d, `O${d.no}`) : { code: 1 });
  return {
    item() {
      const matter = pick([...asking(e).cards.values()].filter((c) => isMatter(c) && c.mark !== 'dropped'));
      return matter ? act('duty', 'add', String(matter.no), `We open at ${++count}.`, '--place', 'the door', '--to', 'the guests') : act('add', `tell the guests ${++count}`, '--result', 'record', '--plain', 'They hear of it.', '--why', 'they asked');
    },
    itemsaid: () => on(item(() => true), (_, no) => act('duty', 'edit', no, `We open at ${++count}.`)),
    itemagreed: () => on(item((d) => !d.agreed), (_, no) => owner('duty', 'agree', no, '--read', e.thing(no).read)),
    itemout: () => on(item((d) => d.agreed), (_, no) => act('duty', 'done', no, '--where', 'on the door')),
    itemskipped: () => on(item(() => true), (_, no) => owner('duty', 'skip', no, ...why)),
    loose() {
      commitFile(e.dir, `loose-${++count}.txt`, 'x\n', `loose ${count}`);
      return { code: 0 };
    },
    // the gate may hold on something else too, and says so with its code after it wrote his words down
    over() {
      const before = givenActs(e.dir).length;
      owner('gate', '--over');
      return { code: givenActs(e.dir).length > before ? 0 : 1 };
    },
  };
}
const SIDE_OFTEN = ['item', 'item', 'itemagreed', 'loose', 'over', 'over', 'over', 'over'];

// Questions, answers and rules of every form that leaves the record another way: by its answer, by the end of a card, a tag or a day, or by the change that brings it.
// An order takes them only when it is asked to, as it takes the side acts.
function spokenActs(e, { owner, any: act, pick }) {
  let count = 0;
  // a command names only what the record still holds
  const held = (part, test) => {
    const b = asking(e);
    const gone = new Set(leaving(b).map(({ label }) => label));
    return pick([...b[part].values()].filter((one) => test(one) && !gone.has(b.label(one))));
  };
  const question = (test) => held('questions', test);
  const label = (letter, one) => (one ? `${letter}${one.no}` : 'none');
  const waits = (q) => !q.answer && !q.withdrawn;
  const asked = (...more) => act('ask', `Which way, the ${++count}?`, '--context', 'There are two ways.', '--option', 'left => they go left', '--option', 'right => they go right', '--recommend', '1', '--because', 'it is shorter', ...more);
  const rule = () => held('decisions', (d) => !d.pending);
  const day = () => pick(['2000-01-01', '2999-01-01']);
  return {
    ask: ({ card }) => asked('--blocks', card),
    askact: ({ card }) => asked('--blocks', card, '--act', `1 ${pick(['accept', 'return', 'drop'])} ${card}`),
    asktag: () => asked('--tag', 'later'),
    askfree: () => asked('--nothing-waits', '--scope', pick(['once', 'all', 'worker'])),
    askmean: ({ card }) => asked('--meanwhile', '1', '--allowed-by', 'go on', '--blocks', card),
    asklead: ({ card }) => act('ask', `How wide, the ${++count}?`, '--to', 'lead', '--blocks', card),
    pick: () => owner('answer', label('Q', question((q) => waits(q) && q.to === 'owner')), '--pick', pick(['1', '2'])),
    // in his own words: read as they are said, or left for a lead who reads them later
    freely() {
      const [id, said] = [...asking(e).spoken][0] ?? [];
      count += 1;
      if (said && count % 2) return act('answer', asking(e).label(id), '--read', count % 4 === 1 ? '1' : 'rule', '--at', said.at, ...(count % 4 === 1 ? [] : ['--pick', 'none']));
      return owner('answer', label('Q', question((q) => waits(q) && q.to === 'owner')), `as you like, ${count}`, ...(count % 3 ? ['--read', 'rule'] : []));
    },
    leftopen: () => owner('answer', label('Q', question((q) => ['open', 'refused'].includes(q.answer?.act))), '--pick', pick(['1', '2', 'none'])),
    ruled: () => act('answer', label('Q', question((q) => waits(q) && q.to === 'lead')), `${++count} wide`),
    passed: () => act('answer', label('Q', question((q) => waits(q) && q.to === 'lead')), `asked the owner: ${label('Q', question((q) => waits(q) && q.to === 'owner'))}`),
    withdraw: () => owner('withdraw', label('Q', question(waits)), ...why),
    putoff: ({ some }) => owner('later', label('Q', question((q) => waits(q) && q.to === 'owner')), '--until', pick(['2999-01-01', some, 'tag:later'])),
    takeback: () => owner('later', label('Q', question((q) => waits(q) && q.to === 'owner')), '--back'),
    decidecard: ({ some, card }) => owner('decide', `the ${++count} stays`, '--scope', `card:${some}`, '--scope', `card:${card}`),
    decidetag: () => owner('decide', `what is for later stays, ${++count}`, '--scope', 'tag:later'),
    decideuntil: ({ some }) => owner('decide', `it stays so, ${++count}`, '--scope', 'all', '--until', pick([some, 'tag:later', day()])),
    decidein: ({ change }) => owner('decide', `it is so with it, ${++count}`, '--scope', 'all', '--replaces', label('D', rule()), '--in', change),
    replace: () => owner('decide', `it is otherwise, ${++count}`, '--scope', 'all', '--replaces', label('D', rule())),
    over: () => owner('decide', `it is so for all, ${++count}`, '--scope', 'worker', '--over', label('D', rule())),
    overturn: () => owner('overturn', label('D', rule())),
  };
}
// What his answers leave to do, and the ways it gets done: a tick of a tag or a requirement he is asked for, a card filed from what he said, and the word that nothing is left.
// An order takes them only when it is asked to, on top of the spoken ones.
function owedActs(e, { owner, any: act, pick }) {
  let count = 0;
  const question = (test) => pick([...asking(e).questions.values()].filter(test));
  const asked = (...more) => act('ask', `Is it right, the ${++count}?`, '--context', 'It is made.', '--option', 'yes => it is ticked', '--option', 'no => it goes back', '--recommend', '1', '--because', 'it looks so', ...more);
  const owes = (q) => !!q?.answer?.owes?.length;
  return {
    taglooks: () => owner('tag', 'later', '--c', pick(['[owner] it looks right', '[owner] it reads right', '[see] it is there'])),
    tagticked: () => owner('tick', 'tag:later'),
    asktagtick: () => asked('--tag', 'later', '--act', '1 tick tag:later'),
    asktick: ({ leaf }) => asked('--blocks', leaf, '--act', `1 tick ${leaf}`),
    askback: ({ card }) => asked('--blocks', card, '--act', `2 return ${card}`),
    nothingleft: () => owner('answer', `Q${question(owes)?.no}`, '--pick', 'none'),
    filefrom: ({ leaf, crit }) => owner('add', '--under', `${leaf}.${crit}`, '--again', '--from', `Q${question((q) => owes(q) || q.answer)?.no}`),
  };
}
const OWED_OFTEN = ['taglooks', 'taglooks', 'asktagtick', 'asktagtick', 'asktagtick', 'asktick', 'asktick', 'askback', 'askmean', 'askmean', 'freely', 'freely', 'freely', 'freely', 'pick', 'pick', 'pick', 'filefrom', 'nothingleft', 'leftopen'];

const SPOKEN_OFTEN = ['ask', 'ask', 'pick', 'pick', 'freely', 'ruled', 'decidecard', 'decidecard', 'done', 'done', 'return', 'return', 'reopen', 'reopen', 'leave', 'park', 'park'];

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

// plays an order and gives its acts, its record, and what a version listed right after it, which has to be nothing; side, spoken, owed: the order takes these acts too
export function play(e, roll, moves, { side = false, spoken = false, owed = false } = {}) {
  const act = (...args) => e.run(args);
  const owner = (...args) => e.run([...args, ...words]);
  const plain = (title, up, ...more) => owner('add', title, '--kind', 'requirement', ...(up ? ['--from', String(up)] : []), '--plain', `${title}.`, ...more);
  const pick = (list) => list[roll(list.length)];
  setUp(e, owner, plain);
  if (side) {
    // a commit no card brought holds a release only from the first start of the engine on
    owner('set', 'runner.worker.cmd', 'node -e 0 {prompt}');
    owner('engine', 'on');
    owner('engine', 'off');
  }
  const more = { ...(side ? sideActs(e, { owner, any: act, pick }) : {}), ...(spoken ? spokenActs(e, { owner, any: act, pick }) : {}), ...(owed ? owedActs(e, { owner, any: act, pick }) : {}) };
  const acts = { ...actsOf(e, { owner, plain, any: act, pick }), ...more };
  const often = [...OFTEN, ...Object.keys(acts), ...(side ? SIDE_OFTEN : []), ...(spoken ? SPOKEN_OFTEN : []), ...(owed ? [...OWED_OFTEN, ...OWED_OFTEN, ...OWED_OFTEN] : [])];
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
  return { order, twice, events: givenActs(e.dir) };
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
        // what a dropped requirement asks rests until it is brought back, and is right again from that act on
        if (r.mark === 'dropped') continue;
        for (const x of metOf(b, r)) if (!!r.standing.now[x.index].met !== x.met) out.add(`criterion ${r.no}.${x.index + 1} after entry ${i}, ${e.do}`);
      }
    });
    b.oracle = null;
  });
  return [...out];
}

const TWICE = new Set(['card.mark', 'card.accept', 'card.return', 'card.done', 'card.edit', 'card.see', 'batch.land', 'batch.revert', 'change.drop', 'change.agree', 'prune', 'prune.lift', 'tick', 'criterion.tests', 'release', 'run', 'run.end', 'gate.over', 'duty.agree', 'duty.done', 'duty.skip', 'clone', 'numbers.take']);

// the record with one entry written twice, as two clones that say the same leave it
export function doubled(events, roll) {
  const can = events.flatMap((e, i) => (TWICE.has(e.do) ? [i] : []));
  const i = can[roll(can.length)];
  const list = [...events];
  list.splice(i + 1 + roll(3), 0, { ...events[i], id: `${events[i].id}x` });
  return list.map((e, j) => ({ ...e, n: j + 1 }));
}
