import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { script, commitFile, git, codeOf, wtOf, inlineScript } from './board.mjs';

// a batch a review sent back for one finding, shown by a named result, by a command or by a text alone, and the page it is about: PASSES, FAILS, BLIND (nothing looked at it) or CUT (stopped at its limit)
const words = ['--words', 'yes'];
const PLAIN = 'The owner sends a page that is not safe.';
const TEST = 'the page is safe';

// how the page stands in the folder it is looked at: main says it over the branch, so a row can change it between the report and the landing;
// "together open" on main says it only where a page of the branch is there too, so main by itself fails nothing
const HOW = "import fs from 'node:fs';\nconst read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\\n')[0] : null);\nconst page = read('page.txt') ?? read('pages/page.txt');\nconst said = read('main.txt');\nconst how = said?.startsWith('together ') ? page && said.slice(9) : said ?? page;\n";
const EXITS = 'process.exitCode = { closed: 0, open: 1, blind: 2, cut: 124 }[how] ?? 0;\n';
const COMMAND = inlineScript(`${HOW}${EXITS}`);

export const PASSES = 'closed';
export const FAILS = 'open';
export const BLIND = 'blind';
export const CUT = 'cut';

export function board(e, { rounds = 2, auto = false, only = true } = {}) {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  const suite = script(e, 'suite.mjs', `${HOW}process.exitCode = how === 'cut' ? 124 : 0;\n`);
  const lists = script(e, 'lists.mjs', `${HOW}console.log('passed the shop opens');\nif (how === 'closed') console.log('passed ${TEST}');\nif (how === 'open') console.log('failed ${TEST}');\n`);
  for (const [key, value] of [['checks.suite.cmd', suite], ['checks.suite.outcomes', `command ${lists}`], ...(only ? [['checks.suite.only', `${suite} {tests}`]] : []), ['rounds', String(rounds)], ['land.auto', String(auto)]]) e.ok(['set', key, value, ...words]);
}

export function reported(e, name = 'page') {
  const card = e.card(`the ${name} is safe`, `[see] nobody sees another one's ${name}`, ['--class', 'critical', '--area', name]);
  const out = e.ok(['dispatch', String(card)]);
  const x = { e, name, card, wt: wtOf(out), label: out.match(/^(B\d+) open/m)[1] };
  commitFile(x.wt, `${name}.txt`, 'open\n', `the ${name}`);
  report(x);
  return x;
}

export const report = ({ e, label, wt }) => e.ok(['report', label, '--done', 'all'], { cwd: wt });
export const state = ({ e, label }) => e.thing(label).state;
export const main = (e) => git(e.dir, 'rev-parse', 'main');
export const reviews = (e) => e.json(['list', 'reviews']).reviews.length;

// opens a review; what it returns hands the verdict in, after what is done meanwhile
export function opened({ e, label, wt, card }, meanwhile = () => {}) {
  const out = e.ok(['review', label]);
  const lbl = out.match(/^(V\d+) open/m)[1];
  const brief = e.ok(['brief', lbl, '--code', codeOf(out)]);
  meanwhile({ e, card });
  const hand = (findings) => {
    fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${lbl}.json`), JSON.stringify({ findings, covered: 'all' }));
    return e.ok(['verdict', lbl, '--code', codeOf(out)], { cwd: fs.existsSync(wt) ? wt : e.dir });
  };
  return Object.assign(hand, { opened: out, brief });
}

export function verdict(x, findings = []) {
  const hand = opened(x);
  return { opened: hand.opened, brief: hand.brief, said: hand(findings) };
}

const SHOWN = { result: { test: TEST, check: 'suite' }, command: { probe: COMMAND }, text: {} };
export const finding = (x, by) => ({ title: 'the page is open', plain: PLAIN, why: 'anyone reads it', blocks: true, about: x.card, breaks: { card: x.card, quote: `nobody sees another one's ${x.name}` }, done: ['[see] it is closed'], ...SHOWN[by] });

// a batch a review sent back for one finding, shown this way, and reported again with the page as given
export function sentBack(e, by) {
  const x = reported(e);
  assert.match(verdict(x, [finding(x, by)]).said, /^V1 changes: B1 back to w1 · 1 confirmed finding/m);
  return x;
}

export function mend(x, how, more = 'mended\n') {
  commitFile(x.wt, 'page.txt', `${how}\n${more}`, `the page is ${how}`);
  return report(x);
}

// two critical cards in one batch, sent back for one finding about the first: one commit serves both, or each has a commit of its own
export function pair(e, { shared, by, about = true, name = 'page', breaks = null, meanwhile }) {
  const card = (title, criterion) => e.card(title, `[see] ${criterion}`, ['--class', 'critical', '--area', name]);
  const first = card('the page is safe', `nobody sees another one's ${name}`);
  const second = card('the page is blue', 'it is blue');
  const wt = wtOf(e.ok(['dispatch', String(first), String(second)]));
  const commits = {};
  if (shared) commitFile(wt, 'page.txt', 'open\nblue\n', 'the page');
  else {
    commits[first] = [commitFile(wt, 'page.txt', 'open\n', 'the page')];
    commits[second] = [commitFile(wt, 'blue.txt', 'blue\n', 'the colour')];
  }
  const x = { e, name, card: first, second, wt, label: 'B1', shared };
  assert.match(handIn(x, [first, second], commits), /^B1 reported: waits for a review/m);
  const { about: named, ...rest } = { ...finding(x, by), ...(breaks ? { breaks } : {}) };
  const said = opened(x, meanwhile)([about ? { about: named, ...rest } : rest]);
  assert.match(said, meanwhile ? /^V1 changes: B1 is cancelled, so nothing goes back/m : /^V1 changes: B1 back to w1 · 1 confirmed finding/m);
  return Object.assign(x, { said });
}

// a report that hands in these cards and says nothing of any other
export function handIn({ e, label, wt }, cards, commits) {
  return e.run(['report', label, '-'], { cwd: wt, input: JSON.stringify({ cards: Object.fromEntries(cards.map((c) => [c, { state: 'done', proof: 'it is there' }])), ...(commits ? { commits } : {}) }) }).all;
}

// both the finding's page as given and, for the second card, a commit that has nothing to do with it
export const page = (x, how) => commitFile(x.wt, 'page.txt', `${how}\n${x.shared ? 'blue\n' : ''}once more\n`, `the page is ${how}`);

// Every order of what may become of a confirmed finding: how it is shown and what it breaks, what becomes of its card and its batch, and where it fails
export const begunAgain = ({ e }) => e.ok(['cancel', 'B1', '--why', 'begun again']);

// the next batch takes the card with a plain one, writes the same fault anew for both, and leaves the card out
function takenAlong(x) {
  const other = x.e.card('the page is big', '[see] it is big', ['--class', 'routine', '--area', 'page']);
  const wt = wtOf(x.e.ok(['dispatch', String(x.card), String(other)]));
  commitFile(wt, 'page.txt', 'open\nbig\n', 'the page, safe and big');
  Object.assign(x, { label: 'B2', wt, second: other });
}

const FATES = {
  'handed in': () => {},
  'left out': () => {},
  dropped: (x) => {
    handIn(x, [x.second]);
    putAway(x.e, x.card);
  },
  'taken by another batch': (x) => {
    handIn(x, [x.second]);
    x.e.ok(['dispatch', String(x.card), '--force']);
  },
  'taken along and left out': (x) => {
    begunAgain(x);
    takenAlong(x);
  },
  'taken along and left out, the verdict given after the cancel': takenAlong,
};
const FAILING = ['on the branch', 'on the target', 'on both'];
const WAYS = [['result', 'criterion'], ['result', 'test'], ['command', 'criterion'], ['command', 'test'], ['text', 'criterion']];

export function orders(fates) {
  return fates.flatMap((fate) => WAYS.flatMap(([by, breaks]) => FAILING.filter((where) => by !== 'text' || where === 'on the branch').map((where) => ({ by, breaks, fate, where }))));
}

const listed = (e) => e.json(['list', 'findings']).findings.map((c) => c.no);
const putAway = (e, card) => e.ok(['drop', String(card), '--why', 'not wanted', '--words', 'drop it']);
export const sent = (e, { by, breaks, ...how }) => pair(e, { shared: true, by, breaks: breaks === 'test' ? { test: TEST } : null, ...how });

// The one sentence for every order: a confirmed finding is ended with who and why, or stands on an open batch or on the list the owner reads.
export function hasHome(e, order) {
  const said = JSON.stringify(order);
  const { confirmed } = e.thing('V1');
  assert.equal(confirmed.length, 1, said);
  const [x] = confirmed;
  if (x.state === 'ended') assert.ok(x.by && x.why, `${said}: ended by ${x.by}, because ${x.why}`);
  else if (x.state === 'list') assert.deepEqual(listed(e), [x.card], said);
  else {
    assert.equal(x.state, 'batch', said);
    assert.ok(x.batches.length && x.batches.every((b) => ['open', 'back', 'reported'].includes(e.thing(b).state)), `${said}: ${x.batches}`);
  }
  return x;
}

// Brings the batch to its landing however the tool sends it back on the way: the page is mended, then main is, and a review speaks where one is asked for.
// The owner drops what a command shows from the list as soon as it is there, and what a result shows only at the end.
export function landThrough(e, order) {
  const { by, fate, where } = order;
  commitFile(e.dir, 'tests.txt', `${TEST}\n`, 'the test');
  const x = sent(e, { ...order, meanwhile: /after the cancel$/.test(fate) ? begunAgain : undefined });
  const says = (how) => commitFile(e.dir, 'main.txt', `${how}\n`, `main is ${how}`);
  const mergeMain = () => git(x.wt, 'merge', '-q', '--no-edit', 'main');
  if (where === 'on both') {
    says(FAILS);
    mergeMain();
  }
  FATES[fate](x);
  const cards = fate === 'handed in' ? [x.card, x.second] : [x.second];
  if (where === 'on the target') page(x, PASSES);
  const ways = [() => page(x, PASSES), () => {
    says(PASSES);
    mergeMain();
  }];
  let opened = false;
  for (let i = 0; i < 6 && state(x) !== 'landed'; i++) {
    if (state(x) !== 'reported') handIn(x, cards);
    if (by === 'command') for (const no of listed(e)) x.declined = putAway(e, no);
    if (state(x) !== 'reported') {
      ways.shift()?.();
      continue;
    }
    if (where === 'on the target' && !opened) {
      says(FAILS);
      opened = true;
    }
    if (/needs a review/.test(e.run(['land', x.label]).all)) verdict(x);
    // what the merge fails is main's fault here, on a finding the batch owes: it waits until main is mended
    if (state(x) === 'back') says(PASSES);
  }
  assert.equal(state(x), 'landed', JSON.stringify(order));
  return x;
}

// the sentence holds after the landing, once the card is put away too, and once the owner has dropped the finding from the list; what he dropped never comes back
export function staysHome(e, x, order) {
  const at = hasHome(e, order);
  if (x.declined) assert.deepEqual(listed(e), [], `${JSON.stringify(order)}: what he dropped came back`);
  const on = e.thing(x.card);
  if (on.column === 'doing') e.ok(['cancel', 'B2', '--why', 'not wanted']);
  if (!['done', 'dropped', 'landed'].includes(on.column)) putAway(e, x.card);
  const then = hasHome(e, order);
  if (at.state !== 'batch') assert.equal(then.state, at.state, `${JSON.stringify(order)}: it went away with its card`);
  if (then.state !== 'list') return;
  putAway(e, then.card);
  assert.equal(hasHome(e, order).state, 'ended');
}
