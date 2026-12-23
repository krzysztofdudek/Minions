import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, script, wtOf, codeOf } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { leafEntries, firstWorked } from '../../lib/shipping.mjs';

const words = ['--words', 'yes'];
const owner = (e, ...args) => e.ok([...args, ...words]);

// a suite with one passed test for each file of work in its folder: export.txt and export-2.txt are both the test "export"
const SUITE = `import fs from 'node:fs';
const cases = ['other', ...new Set(fs.readdirSync('.').filter((f) => f.endsWith('.txt')).map((f) => f.replace(/(-\\d+)?\\.txt$/, '')))];
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((n) => '<testcase classname="s" name="' + n + '"/>').join('') + '</testsuite>');
`;

// slow runs only when a test asks for it, so no landing proves a criterion by the way
function board(e) {
  owner(e, 'init', 'a shop', '--check', `fast=${script(e, 'ok.mjs', '')}`, '--check', `slow=${script(e, 'suite.mjs', SUITE)}`);
  owner(e, 'set', 'checks.slow.outcomes', 'junit out/junit.xml');
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  owner(e, 'add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.');
}

const numberOf = (out) => Number(out.match(/^(?:card |requirement )?(\d+)\b/m)[1]);
const leaf = (e, title, ...criteria) => numberOf(owner(e, 'add', title, '--kind', 'requirement', '--from', '1', '--plain', `${title}.`, ...criteria.flatMap((c) => ['--c', c])));
const card = (e, ...under) => numberOf(owner(e, 'add', ...under.flatMap((x) => ['--under', x]), '--again'));

function commit(e, file, message = `work of ${file}`) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `${file} after ${start}\n`, message);
  return start;
}

const land = (e, no, file, message) => e.ok(['land', '--here', String(no), '--since', commit(e, file, message)]);
function takeOut(e, file) {
  git(e.dir, 'rm', '-q', file);
  git(e.dir, 'commit', '-qm', `${file} goes`);
}

const met = (e, no) => (e.ok(['show', String(no)]).match(/^met on the target: (.*)$/m)?.[1] ?? '').split(' · ').slice(1).map((x) => x.endsWith(' met') && !x.endsWith('not met'));
const wayOf = (e) => e.json(['show', 'C1']).state;
const see = (e, no) => e.ok(['see', String(no), '--note', 'a file comes out', '--by', 'tester']);
const prove = (e) => e.ok(['run', 'slow']);

const asking = (e) => new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' }).board();

// the board as it stands, with every past entry, run, judged review and ended batch thrown away, and with nobody to ask what git holds
function forgetful(e) {
  const b = asking(e);
  b.events.length = 0;
  b.byId.clear();
  b.runs.clear();
  for (const index of Object.values(b.runIdx)) index.clear();
  for (const [id, r] of b.reviews) if (r.verdict) b.reviews.delete(id);
  for (const [id, x] of b.batches) if (['landed', 'reverted', 'cancelled'].includes(x.state)) b.batches.delete(id);
  b.targetMoves.clear();
  b.oracle = () => assert.fail('git was asked');
  return b;
}

const moment = (x) => (x ? { n: x.n, day: x.at.slice(0, 10), commit: x.commit ?? x.tip ?? null } : null);

function answers(b) {
  const criteria = {};
  for (const r of [...b.cards.values()].filter((c) => c.kind === 'requirement' && c.criteria.length)) {
    const { items } = b.ownProof(r);
    criteria[r.no] = b.criteriaMet(r).map((x, i) => ({ met: x.met, since: moment(x.since), result: items[i].run?.no ?? items[i].see?.by ?? null, broken: items[i].named?.broken?.run.no ?? null, metAt: x.metAt?.n ?? null, lostAt: x.lostAt?.do ?? null }));
  }
  const lists = { added: [], changed: [], fixed: [], removed: [] };
  for (const x of leafEntries(b, { version: '0.2.0' })) lists[x.group].push(x.leaf.no);
  const worked = Object.fromEntries([...b.cards.values()].filter((c) => c.kind === 'requirement').map((c) => [c.no, firstWorked(c) ?? null]));
  return { criteria, lists, worked };
}

test('With nothing but the present state, each criterion reads met or not met with the result, the commit and the day, and a release lists what is new, changed, fixed and removed since the last version.', withEnv({}, (e) => {
  board(e);
  const exports = leaf(e, 'the list exports', '[run:slow] the export passes');
  const prints = leaf(e, 'the list prints', '[run:slow] the print passes');
  const opens = leaf(e, 'the list opens', '[see] the list opens');
  const fades = leaf(e, 'the list fades', '[run:slow] the fade passes');
  for (const [no, name] of [[exports, 'export'], [prints, 'print'], [fades, 'fade']]) {
    e.ok(['probe', String(no), '--test', name, '--criterion', '1']);
    land(e, card(e, `${no}.1`), `${name}.txt`);
  }
  const opened = card(e, `${opens}.1`);
  land(e, opened, 'open.txt');
  prove(e);
  see(e, opened);
  owner(e, 'release', '0.1.0', '--write');
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-qm', 'version 0.1.0');
  const first = answers(asking(e));
  assert.deepEqual(answers(forgetful(e)), first);
  assert.deepEqual(first.worked, { 1: null, [exports]: '0.1.0', [prints]: '0.1.0', [opens]: '0.1.0', [fades]: '0.1.0' });
  assert.deepEqual(first.lists, { added: [], changed: [], fixed: [], removed: [] });

  const wider = card(e, `${exports}.1`);
  owner(e, 'edit', String(exports), '--replace-c', '[run:slow] every export passes', '--with', String(wider));
  owner(e, 'retire', String(fades), '--in', 'C1');
  land(e, wider, 'export-2.txt');
  e.ok(['probe', String(exports), '--test', 'export', '--criterion', '1', '--why', 'it goes over every list']);
  takeOut(e, 'print.txt');
  prove(e);
  const broken = numberOf(owner(e, 'add', '--kind', 'defect', '--under', `${prints}.1`, '--test', 'print'));
  land(e, broken, 'print-2.txt');
  const sorts = leaf(e, 'the list sorts', '[run:slow] the sort passes');
  e.ok(['probe', String(sorts), '--test', 'sort', '--criterion', '1']);
  land(e, card(e, `${sorts}.1`), 'sort.txt');
  prove(e);
  takeOut(e, 'sort.txt');
  prove(e);

  const now = answers(asking(e));
  assert.deepEqual(answers(forgetful(e)), now);
  assert.deepEqual(now.lists, { added: [sorts], changed: [exports], fixed: [prints], removed: [fades] });
  const [run] = now.criteria[exports];
  assert.equal(run.met, true);
  assert.match(e.ok(['show', String(exports)]), new RegExp(`proven on the target on ${run.since.day} at ${run.since.commit.slice(0, 7)}`));
  assert.match(e.ok(['show', String(exports)]), new RegExp(`passed in R${run.result} on the target`));
  const [look] = now.criteria[opens];
  assert.deepEqual([look.met, look.result, !!look.since.commit], [true, 'tester', true]);
  const [gone] = now.criteria[sorts];
  assert.deepEqual([gone.met, gone.lostAt], [false, 'run']);
  assert.match(e.ok(['show', String(sorts)]), new RegExp(`in force, not met: \\[run\\] 1: "sort" gone in R${gone.broken}`));
}));

// a list that opens, and a change on its way that adds an export and a print; the export is named "export" before the change is in force
function changeOnItsWay(e) {
  board(e);
  const req = leaf(e, 'the list opens', '[see] the list opens');
  const [exports, prints] = [card(e, `${req}.1`), card(e, `${req}.1`)];
  owner(e, 'edit', String(req), '--add-c', '[run:slow] the export passes', '--add-c', '[see] the list prints', '--with', String(exports), '--with', String(prints));
  e.ok(['edit', String(exports), '--under', `${req}.2`]);
  e.ok(['edit', String(prints), '--under', `${req}.3`]);
  e.ok(['probe', String(req), '--test', 'export', '--criterion', '2', '--in', 'C1']);
  land(e, exports, 'export.txt');
  prove(e);
  return { req, exports, prints };
}

for (const [how, takeBack] of [
  ['reverted', (e) => owner(e, 'revert', 'B1', '--why', 'not this way')],
  ['returned', (e, no) => owner(e, 'return', String(no))],
]) {
  test(`a change does not come into force on a proof given before the card that brought its criterion was ${how} and dropped`, withEnv({}, (e) => {
    const { exports, prints } = changeOnItsWay(e);
    takeBack(e, exports);
    owner(e, 'drop', String(exports), '--why', 'no');
    e.ok(['done', String(prints), '--note', 'there']);
    assert.equal(wayOf(e), 'on its way');
    assert.match(e.ok(['show', 'C1']), /no card names the criterion "the export passes" of requirement \d+, and nothing proves it on the target yet/);
    if (how === 'reverted') commit(e, 'export-2.txt');
    prove(e);
    assert.equal(wayOf(e), 'in force', 'a proof given since brings it in');
  }));
}

// one export proven by a named result, and one by a look, both brought by one card
function twoProofs(e) {
  board(e);
  const run = leaf(e, 'the list exports', '[run:slow] the export passes');
  const look = leaf(e, 'the export is seen', '[see] a file comes out');
  e.ok(['probe', String(run), '--test', 'export', '--criterion', '1']);
  const no = card(e, `${run}.1`, `${look}.1`);
  land(e, no, 'export.txt');
  const both = () => {
    prove(e);
    see(e, look);
  };
  const reads = () => [...met(e, run), ...met(e, look)];
  both();
  assert.deepEqual(reads(), [true, true]);
  return { run, look, no, both, reads };
}

test('a revert clears what the work proved also when the owner had returned and dropped its card before', withEnv({}, (e) => {
  const { no, both, reads } = twoProofs(e);
  owner(e, 'return', String(no));
  owner(e, 'drop', String(no), '--why', 'he takes it as it is');
  both();
  assert.deepEqual(reads(), [true, true]);
  owner(e, 'revert', 'B1', '--why', 'out after all');
  assert.deepEqual(reads(), [false, false]);
}));

test('a revert of the first landing of a card that landed again leaves the card landed, and a proof given after the revert meets its criteria', withEnv({}, (e) => {
  const { no, both, reads } = twoProofs(e);
  owner(e, 'return', String(no));
  land(e, no, 'export-2.txt');
  both();
  assert.match(owner(e, 'revert', 'B1', '--why', 'the first one'), new RegExp(`card ${no} stays landed by B2`));
  assert.deepEqual(reads(), [false, false], 'what was proven, was proven with the work taken off');
  assert.equal(e.json(['show', String(no)]).column, 'checking');
  both();
  assert.deepEqual(reads(), [true, true]);
}));

test('dropping a card that was done again takes nothing from the look given after it', withEnv({}, (e) => {
  board(e);
  const req = leaf(e, 'the list exports', '[see] a file comes out');
  const no = card(e, `${req}.1`);
  e.ok(['done', String(no), '--note', 'there']);
  owner(e, 'return', String(no));
  e.ok(['done', String(no), '--note', 'again']);
  assert.deepEqual(met(e, req), [false]);
  see(e, req);
  assert.deepEqual(met(e, req), [true]);
  owner(e, 'drop', String(no), '--why', 'no');
  assert.deepEqual(met(e, req), [true]);
  owner(e, 'reopen', String(no), '--why', 'back');
  assert.deepEqual(met(e, req), [true]);
}));

test('a revert of a batch clears also what the work of a card left out of its landing proved', withEnv({}, (e) => {
  board(e);
  const exports = leaf(e, 'the list exports', '[run:slow] the export passes');
  const opens = leaf(e, 'the list opens', '[see] it opens');
  e.ok(['probe', String(exports), '--test', 'export', '--criterion', '1']);
  const [part, whole, later] = [card(e, `${exports}.1`), card(e, `${opens}.1`), card(e, `${opens}.1`)];
  const wt = wtOf(e.ok(['dispatch', String(part), String(whole), '--worker', 'w']));
  commitFile(wt, 'export.txt', 'x\n', 'the export');
  commitFile(wt, 'open.txt', 'x\n', 'it opens');
  owner(e, 'edit', String(part), '--after', String(later));
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { [part]: { state: 'waiting' }, [whole]: { state: 'done', proof: 'opened it' } } }));
  assert.match(e.ok(['report', 'B1', '--file', file], { cwd: wt }), /^B1 landed at /m);
  prove(e);
  assert.deepEqual(met(e, exports), [true]);
  owner(e, 'revert', 'B1', '--why', 'no');
  assert.deepEqual(met(e, exports), [false]);
}));

test('a criterion that moves word for word to another requirement waits there for the card the owner returned', withEnv({}, (e) => {
  const { run: from, no } = twoProofs(e);
  const to = leaf(e, 'the lists', '[see] the list opens');
  const prints = card(e, `${to}.1`);
  owner(e, 'return', String(no));
  owner(e, 'edit', String(to), '--add-c', '[run:slow] the export passes', '--add-c', '[see] the list prints', '--with', String(prints));
  e.ok(['edit', String(prints), '--under', `${to}.3`]);
  owner(e, 'retire', String(from), '--in', 'C1', '--into', String(to));
  land(e, prints, 'print.txt');
  assert.equal(wayOf(e), 'in force');
  prove(e);
  assert.deepEqual(met(e, to), [false, false, false]);
  assert.match(e.ok(['show', String(to)]), new RegExp(`2\\. pending: \\[run:slow\\] the export passes: not met until card ${no}, which the owner returned, lands again`));
  land(e, no, 'export-2.txt');
  prove(e);
  assert.deepEqual(met(e, to), [false, true, false]);
}));

test('a criterion of a returned card that the owner rewords is proven by a result named on the new words and passed since', withEnv({}, (e) => {
  const { run, no } = twoProofs(e);
  owner(e, 'return', String(no));
  prove(e);
  assert.deepEqual(met(e, run), [false]);
  owner(e, 'edit', String(run), '--replace-c', '[run:slow] every export passes');
  e.ok(['probe', String(run), '--test', 'export', '--criterion', '1', '--why', 'says the same']);
  assert.deepEqual(met(e, run), [false], 'the last result is older than the words');
  prove(e);
  assert.deepEqual(met(e, run), [true]);
}));

const REWRITE = ['scrub', '--words', 'yes'];
for (const [when, acts] of [
  ['between a revert and the next landing', (e, no) => {
    owner(e, 'revert', 'B1', '--why', 'no');
    e.ok(REWRITE);
    land(e, no, 'export-2.txt', 'the export again');
  }],
  ['at the tip a result is given for next', (e, no) => {
    owner(e, 'revert', 'B1', '--why', 'no');
    land(e, no, 'export-2.txt', `${no}: the export again`);
    e.ok(REWRITE);
  }],
]) {
  test(`a history written anew ${when} keeps the later result a proof, and one that lists the test no more breaks it`, withEnv({}, (e) => {
    board(e);
    const req = leaf(e, 'the list exports', '[run:slow] the export passes');
    e.ok(['probe', String(req), '--test', 'export', '--criterion', '1']);
    const no = card(e, `${req}.1`);
    land(e, no, 'export.txt', `${no}: add the export`);
    prove(e);
    acts(e, no);
    prove(e);
    assert.deepEqual(met(e, req), [true]);
    takeOut(e, 'export-2.txt');
    prove(e);
    assert.deepEqual(met(e, req), [false]);
  }));
}

// Each row is one order of acts on a criterion two cards bring, a and b. t is the moment the owner speaks: after it the criterion was met or not (after),
// and at the end it reads met or not, with the act that last took it away.
const ORDERS = [
  ['nothing lands', ['t'], { met: false, after: false, lost: null }],
  ['it was met before and stays met', ['a lands', 'proof', 't'], { met: true, after: true, lost: null }],
  ['it was lost before', ['a lands', 'proof', 'a reverted', 't'], { met: false, after: false, lost: 'batch.revert' }],
  ['it lands and nothing proves it', ['a lands', 't', 'b lands', 'b reverted', 'b dropped'], { met: false, after: false, lost: null }],
  ['met by the other card, whose landing is reverted and which is dropped', ['a lands', 't', 'b lands', 'proof', 'b reverted', 'b dropped'], { met: false, after: true, lost: 'batch.revert' }],
  ['met by the other card, which is returned and dropped', ['a lands', 't', 'b lands', 'proof', 'b returned', 'b dropped'], { met: false, after: true, lost: 'card.return' }],
  ['met, lost and met again', ['a lands', 'proof', 't', 'a reverted', 'b lands', 'proof'], { met: true, after: true, lost: 'batch.revert' }],
  ['a result breaks it', ['a lands', 'proof', 't', 'test gone', 'proof'], { met: false, after: true, lost: 'run' }],
];

for (const [name, acts, want] of ORDERS) {
  test(`a criterion remembers when it was last met and what took it away: ${name}`, withEnv({}, (e) => {
    board(e);
    const req = leaf(e, 'the list exports', '[run:slow] the export passes');
    e.ok(['probe', String(req), '--test', 'export', '--criterion', '1']);
    const cards = { a: card(e, `${req}.1`), b: card(e, `${req}.1`) };
    const batches = {};
    let t = null;
    for (const act of acts) {
      const [who, what] = act.split(' ');
      const no = String(cards[who]);
      if (act === 't') t = asking(e).n;
      else if (act === 'proof') prove(e);
      else if (act === 'test gone') takeOut(e, 'export.txt');
      else if (what === 'lands') batches[who] = land(e, no, who === 'a' ? 'export.txt' : 'export-2.txt').match(/^(B\d+) landed/m)[1];
      else if (what === 'reverted') owner(e, 'revert', batches[who], '--why', 'no');
      else if (what === 'returned') owner(e, 'return', no);
      else owner(e, 'drop', no, '--why', 'no');
    }
    const b = forgetful(e);
    const r = b.cardOf(String(req));
    const [x] = b.criteriaMet(r);
    assert.deepEqual({ met: x.met, after: b.metAfter(r, 0, t), lost: x.lostAt?.do ?? null }, want);
    if (want.lost && !x.met) assert.ok(x.metAt.n < x.lostAt.n);
  }));
}

// the result comes while the export is named elsewhere: by other words for a time, or by a requirement that took it over until its card was reverted
for (const [how, away, back] of [
  ['its words asked for another check for a time', (e, no) => {
    owner(e, 'edit', String(no), '--replace-c', '[run:fast] the export passes');
  }, (e, no) => {
    owner(e, 'edit', String(no), '--replace-c', '[run:slow] the export passes');
  }],
  ['a change that moved it to another requirement was reverted', (e, no) => {
    const to = leaf(e, 'the lists', '[see] the list opens');
    const prints = card(e, `${to}.1`);
    owner(e, 'edit', String(to), '--add-c', '[run:slow] the export passes', '--add-c', '[see] the list prints', '--with', String(prints));
    e.ok(['edit', String(prints), '--under', `${to}.3`]);
    owner(e, 'retire', String(no), '--in', 'C1', '--into', String(to));
    land(e, prints, 'print.txt');
    assert.equal(wayOf(e), 'in force');
  }, (e) => {
    owner(e, 'revert', 'B2', '--why', 'not this way');
    assert.equal(wayOf(e), 'on its way');
  }],
]) {
  for (const [first, then] of [['green', 'red'], ['red', 'green']]) {
    test(`a criterion hears a result that turned ${then} while ${how}`, withEnv({}, (e) => {
      board(e);
      const no = leaf(e, 'the list exports', '[run:slow] the export passes');
      e.ok(['probe', String(no), '--test', 'export', '--criterion', '1']);
      land(e, card(e, `${no}.1`), 'export.txt');
      if (first === 'red') takeOut(e, 'export.txt');
      prove(e);
      assert.deepEqual(met(e, no), [first === 'green']);
      away(e, no);
      if (then === 'red') takeOut(e, 'export.txt');
      else commit(e, 'export-2.txt');
      prove(e);
      back(e, no);
      assert.deepEqual(met(e, no), [then === 'green']);
    }));
  }
}

test('a release after a version known only from its git tag lists as removed what was dropped after the tag and before the next landing', withEnv({}, (e) => {
  board(e);
  const exports = leaf(e, 'the list exports', '[run:slow] the export passes');
  const prints = leaf(e, 'the list prints', '[see] the list prints');
  e.ok(['probe', String(exports), '--test', 'export', '--criterion', '1']);
  land(e, card(e, `${exports}.1`), 'export.txt');
  prove(e);
  const next = card(e, `${prints}.1`);
  git(e.dir, 'tag', '-a', 'v0.1.0', '-m', 'v0.1.0');
  e.clock.shift(60000);
  owner(e, 'drop', String(exports), '--why', 'no more');
  land(e, next, 'print.txt');
  assert.deepEqual(e.json(['release', '0.2.0']).leaves.map((x) => [x.group, x.no]), [['removed', exports], ['added', prints]]);
}));

test('show of a requirement with criteria has no line of a proof that a worker did not write', withEnv({}, (e) => {
  board(e);
  const no = leaf(e, 'the list exports', '[see] the list exports');
  assert.doesNotMatch(e.ok(['show', String(no)]), /^proof:/m);
}));

test('a result from a checkout that lacks a revert the board knows proves nothing of the work taken back, however many commits of its own it has', withEnv({}, (e) => {
  const { run, both, reads } = twoProofs(e);
  const behind = git(e.dir, 'rev-parse', 'HEAD');
  owner(e, 'revert', 'B1', '--why', 'no');
  const now = git(e.dir, 'rev-parse', 'HEAD');
  git(e.dir, 'reset', '-q', '--hard', behind);
  for (const file of ['one.txt', 'two.txt', 'three.txt']) commit(e, file);
  prove(e);
  assert.deepEqual(met(e, run), [false]);
  git(e.dir, 'reset', '-q', '--hard', now);
  commit(e, 'export-2.txt');
  both();
  assert.deepEqual(reads(), [true, true], 'the result at the target is heard after the one from behind');
}));

// a batch sent back for one finding that a text alone describes, and a review of that finding which calls it wrong
for (const [about, whose] of [[true, 'the card'], [false, 'no card']]) {
  test(`a review that judged only a finding about ${whose} is no look at the work, and the look that found it meets nothing`, withEnv({}, (e) => {
    board(e);
    const req = leaf(e, 'the list exports', '[see] a file comes out');
    const no = card(e, `${req}.1`);
    owner(e, 'edit', String(no), '--class', 'critical');
    const wt = wtOf(e.ok(['dispatch', String(no)]));
    commitFile(wt, 'export.txt', 'x\n', 'the export');
    assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /waits for a review/);
    const judge = (out, verdict) => {
      const label = out.match(/^(V\d+) open/m)[1];
      return e.run(['verdict', label, '-', '--code', codeOf(out)], { cwd: wt, input: JSON.stringify(verdict) }).all;
    };
    const finding = { title: 'the file is empty', plain: 'The file is empty.', why: 'it holds no line', blocks: true, ...(about ? { about: no } : {}), breaks: { card: no, quote: 'a file comes out' }, done: ['[see] it holds lines'] };
    assert.match(judge(e.ok(['review', 'B1']), { findings: [finding], covered: 'all' }), /^V1 changes: B1 back/m);
    assert.match(judge(e.ok(['review', 'B1', '--finding', 'V1.1', '--why', 'it holds one']), { says: 'wrong', because: 'the file holds a line' }), /^V2 judged V1\.1 wrong/m);
    e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
    if (e.thing('B1').state !== 'landed') e.ok(['land', 'B1']);
    assert.deepEqual(met(e, req), [false]);
    see(e, req);
    assert.deepEqual(met(e, req), [true]);
  }));
}

test('a verdict that comes after the landing is a look at what landed, and its blocker holds that look until it is done', withEnv({}, (e) => {
  board(e);
  const req = leaf(e, 'the list exports', '[see] a file comes out');
  const no = card(e, `${req}.1`);
  owner(e, 'edit', String(no), '--class', 'critical');
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'export.txt', 'x\n', 'the export');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const out = e.ok(['review', 'B1']);
  owner(e, 'edit', String(no), '--class', 'routine');
  e.ok(['land', 'B1']);
  owner(e, 'edit', String(no), '--class', 'critical');
  assert.deepEqual(met(e, req), [false]);
  const finding = { title: 'the file is empty', plain: 'The file is empty.', why: 'it holds no line', blocks: true, about: no, breaks: { card: no, quote: 'a file comes out' }, done: ['[see] it holds lines'] };
  const said = e.run(['verdict', 'V1', '-', '--code', codeOf(out)], { cwd: e.dir, input: JSON.stringify({ findings: [finding], covered: 'all' }) }).all;
  assert.match(said, /^V1 findings: B1 landed before this verdict/m);
  assert.deepEqual(met(e, req), [false]);
  const [blocker] = e.json(['list', 'findings']).findings;
  owner(e, 'accept', String(blocker.no));
  e.ok(['done', String(blocker.no), '--note', 'it holds lines']);
  see(e, blocker.no);
  assert.deepEqual(met(e, req), [true]);
}));

test('naming the product anew takes nothing from what was proven before, however many runs came since', withEnv({}, (e) => {
  const { run, look, reads } = twoProofs(e);
  const since = asking(e).criteriaMet(asking(e).cardOf(String(run)))[0].since.n;
  // more whole runs than the board keeps for a test named later
  for (let i = 0; i < 21; i++) prove(e);
  owner(e, 'set', 'product', 'the-shop');
  assert.deepEqual(reads(), [true, true]);
  assert.equal(asking(e).criteriaMet(asking(e).cardOf(String(run)))[0].since.n, since);
  assert.equal(e.json(['show', String(look)]).column, 'delivered');
}));

for (const [which, key] of [['whole check', 'cmd'], ['chosen tests', 'only']]) {
  test(`putting back the command of the ${which} brings back what its results had proven, and a result under another command never counts for it`, withEnv({}, (e) => {
    board(e);
    const suite = script(e, 'suite.mjs', SUITE);
    if (key === 'only') owner(e, 'set', 'checks.slow.only', `${suite} {tests}`);
    const no = leaf(e, 'the list exports', '[run:slow] the export passes');
    e.ok(['probe', String(no), '--test', 'export', '--criterion', '1']);
    // with a command for chosen tests, the landing runs them and nothing else lists the export
    prove(e);
    land(e, card(e, `${no}.1`), 'export.txt');
    if (key === 'cmd') prove(e);
    assert.deepEqual(met(e, no), [true]);
    const [was, other] = key === 'cmd' ? [suite, `${suite} again`] : [`${suite} {tests}`, `${suite} again {tests}`];
    owner(e, 'set', `checks.slow.${key}`, other);
    assert.deepEqual(met(e, no), [false], 'the result is of another command');
    owner(e, 'set', `checks.slow.${key}`, was);
    assert.deepEqual(met(e, no), [true]);
  }));
}

// writes the version and gives what it lists
function release(e, version) {
  const { leaves } = e.json(['release', version]);
  owner(e, 'release', version, '--write');
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-qm', `version ${version}`);
  return leaves.map((x) => `${x.group} ${x.no}`);
}

test('a requirement retired by a landing is listed as removed by the next version and by none after it, also when it was met by a look', withEnv({}, (e) => {
  board(e);
  const [opens, closes] = ['opens', 'closes'].map((x) => leaf(e, `the list ${x}`, `[see] it ${x}`));
  for (const no of [opens, closes]) {
    land(e, card(e, `${no}.1`), `work-${no}.txt`);
    see(e, no);
  }
  assert.deepEqual(release(e, '0.1.0'), [`added ${opens}`, `added ${closes}`]);
  const bye = card(e, `${closes}.1`);
  owner(e, 'edit', String(closes), '--add-c', '[see] it says goodbye', '--with', String(bye));
  e.ok(['edit', String(bye), '--under', `${closes}.2`]);
  owner(e, 'retire', String(opens), '--in', 'C1');
  land(e, bye, 'bye.txt');
  assert.deepEqual(release(e, '0.2.0'), [`removed ${opens}`, `changed ${closes}`]);
  assert.deepEqual(release(e, '0.3.0'), []);
}));

test('a requirement whose last open card moves elsewhere is in the product from then on, and only one version lists it as new', withEnv({}, (e) => {
  board(e);
  const [exports, prints] = ['exports', 'prints'].map((x) => leaf(e, `the list ${x}`, `[see] it ${x}`));
  const [built, moves] = [card(e, `${exports}.1`), card(e, `${exports}.1`)];
  land(e, built, 'export.txt');
  e.ok(['edit', String(moves), '--under', `${prints}.1`]);
  assert.deepEqual(release(e, '0.1.0'), [`added ${exports}`]);
  land(e, card(e, `${exports}.1`), 'more.txt');
  assert.deepEqual(release(e, '0.2.0'), []);
}));
