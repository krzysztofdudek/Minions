import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, wtOf, script } from '../board.mjs';
import { engineCtx } from '../../lib/engine.mjs';
import { proposals } from '../../lib/moves.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const column = (e, no) => e.thing(no).column;
const lastNo = (e) => e.json(['list', 'cards']).cards.at(-1).no;

const HELD = /blocked by:? no agreed requirement behind it/;
const behind = new Map();

function early(e, title) {
  const leaf = e.leaf(title);
  const no = Number(e.ok(['add', '--under', `${leaf}.1`, '--area', title.split(' ')[0], '--tag', 'rel', ...words]).match(/^(\d+) /m)[1]);
  behind.set(no, leaf);
  return no;
}

// the requirement is dropped while its card is ready, which leaves the card with none behind it
function unback(e, nos) {
  for (const no of nos) owner(e, ['drop', String(behind.get(no)), '--why', 'no longer promised']);
}

function refused(e, args, re) {
  let r;
  assert.equal(e.wrote(() => { r = e.run(args); }), false, `${args.join(' ')} records nothing`);
  assert.notEqual(r.code, 0, `${args.join(' ')} is refused`);
  assert.match(r.all, re, args.join(' '));
  return r.all;
}

const ctxOf = (e) => engineCtx(e.dir, e.env());

test('a card with no agreed requirement behind it is held at the hand-out, whoever accepted it: dispatch refuses it and the engine reads it held; it is still closed like any other, cards in work finish as they are, and requirements counts both as worked without one', withEnv({}, (e) => {
  e.board('a shop that sells');
  owner(e, ['set', 'engine.tags', 'rel']);
  const held = early(e, 'held card');
  const working = early(e, 'working card');
  const out = e.ok(['dispatch', String(working)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  unback(e, [held, working]);

  assert.equal(column(e, held), 'ready');
  assert.match(e.ok(['show', String(held)]), HELD);
  const b = ctxOf(e).board();
  assert.ok(b.blocked(b.cardOf(String(held))), 'the lead and the engine read it held');
  assert.ok(!proposals(b, { every: true }).some((x) => x.cards.some((c) => c.no === held)), 'the engine proposes no batch with it');
  refused(e, ['dispatch', String(held)], new RegExp(`card ${held} has no agreed requirement behind it.*: .*the owner's words alone take no card there: it stays in Ready; nothing is recorded`));
  assert.doesNotMatch(e.ok(['owner']), /waits for a requirement before anyone works it/);
  assert.equal(e.json(['owner']).unbacked, undefined);
  refused(e, ['add', 'a thing already done', '--done', '--note', 'made', ...words], /a card that changes the product holds no text of its own/);

  const wt = wtOf(out);
  commitFile(wt, 'working.txt', 'working\n', 'working');
  assert.match(e.run(['report', batch, '--done', 'all'], { cwd: wt }).all, new RegExp(`^${batch} landed at `, 'm'), 'a card in work when the rule arrived lands as it is');
  assert.equal(column(e, working), 'checking');
  assert.doesNotMatch(e.ok(['show', String(working)]), /requirement behind it/, 'nothing holds it for a requirement: it waits only for its look');

  e.ok(['done', String(held), '--note', 'by hand']);
  assert.equal(column(e, held), 'checking', 'closing it done is not refused');
  assert.match(e.ok(['requirements']), new RegExp(`^worked with no requirement behind them: 2 cards \\(${held} ${working}\\)$`, 'm'), 'his words that took them in back neither');
}));

test('every way back brings a card to Ready, where it meets the blocker of a card with no agreed requirement behind it until a requirement backs it: reopen, return, cancel, revert, a sync from an older tool, take and requirements import; and the last backing is not taken back', withEnv({}, (e) => {
  e.board('a shop that sells');
  const dropped = early(e, 'dropped card');
  const returned = early(e, 'returned card');
  const cancelled = early(e, 'cancelled card');
  const reverted = early(e, 'reverted card');
  owner(e, ['drop', String(dropped), '--why', 'not now']);
  e.ok(['done', String(returned), '--note', 'by hand']);
  const opened = e.ok(['dispatch', String(cancelled)]).match(/^(B\d+) open: /m)[1];
  const landing = e.ok(['dispatch', String(reverted)]);
  const rb = landing.match(/^(B\d+) open: /m)[1];
  commitFile(wtOf(landing), 'reverted.txt', 'reverted\n', 'reverted');
  assert.match(e.run(['report', rb, '--done', 'all'], { cwd: wtOf(landing) }).all, new RegExp(`^${rb} landed at `, 'm'));
  unback(e, [dropped, returned, cancelled, reverted]);
  const wall = (no, how) => {
    assert.equal(column(e, no), 'ready', `${how} brings it back to Ready`);
    const b = ctxOf(e).board();
    assert.ok(b.blockers(b.cardOf(String(no))).some((x) => x.kind === 'unbacked'), `${how} brings it to the blocker until a requirement backs it`);
  };

  owner(e, ['reopen', String(dropped), '--why', 'wanted after all']);
  wall(dropped, 'reopen');
  owner(e, ['return', String(returned)]);
  wall(returned, 'return');
  e.ok(['cancel', opened, '--why', 'start again']);
  wall(cancelled, 'cancel');
  e.ok(['revert', rb, '--why', 'take it out']);
  wall(reverted, 'revert');

}));

test('a fix for a check red on the target is handed out at once with nothing behind it, lands and closes', withEnv({}, (e) => {
  e.board('a shop that sells', e.passing('node -e "process.exit(require(\'fs\').existsSync(\'broken\')?1:0)"'));
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  owner(e, ['engine', 'on']);
  owner(e, ['engine', 'off']);
  const menu = e.card('the menu', '[run] green', ['--area', 'menu']);
  commitFile(e.dir, 'broken', 'x\n', 'break it');
  const first = e.ok(['dispatch', String(menu)]);
  commitFile(wtOf(first), 'menu.txt', 'menu\n', 'menu');
  assert.match(e.run(['report', first.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wtOf(first) }).all, /red on main by itself/);
  const filed = e.json(['list', 'cards']).cards.filter((x) => /is red by itself/.test(x.title)).at(-1);
  assert.ok(filed, 'the red check on the target filed a card');
  const no = filed.no;
  assert.deepEqual(e.thing(no).links.from, [], 'the record gives it nothing to stand under');
  assert.equal(column(e, no), 'ready', 'it goes to work at once');
  const out = e.ok(['dispatch', String(no)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  const wt = wtOf(out);
  git(wt, 'rm', '-q', 'broken');
  git(wt, 'commit', '-q', '-m', 'mend it');
  assert.match(e.run(['report', batch, '--done', 'all'], { cwd: wt }).all, new RegExp(`^${batch} landed at `, 'm'));
  assert.equal(column(e, no), 'done', 'it closes with nothing behind it');
  assert.match(e.ok(['requirements']), new RegExp(`^worked with no requirement behind them: 1 card \\(${no}\\)$`, 'm'));
}));

// a suite that writes a JUnit report: each line of results.txt in the folder it runs in is a test and its outcome; given names, it runs only those it has
const SUITE = `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('results.txt') ? fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean).map((l) => { const at = l.lastIndexOf(' '); return { n: l.slice(0, at), o: l.slice(at + 1) }; }) : [];
const cases = named.length ? all.filter((c) => named.includes(c.n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((c) => '<testcase classname="s" name="' + c.n + '">' + (c.o === 'failed' ? '<failure/>' : '') + '</testcase>').join('') + '</testsuite>');
process.exitCode = cases.some((c) => c.o === 'failed') ? 1 : 0;
`;

function suiteBoard(e) {
  const cmd = script(e, 'suite.mjs', SUITE);
  e.board('a shop that sells', ['--check', `fast=${cmd}`]);
  owner(e, ['set', 'checks.fast.outcomes', 'junit out/junit.xml']);
  owner(e, ['set', 'checks.fast.only', `${cmd} {tests}`]);
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
}

function named(e, title, from, tests) {
  owner(e, ['add', title, '--kind', 'requirement', '--from', String(from), '--plain', `${title}.`, '--c', `[run] ${title}`]);
  const no = lastNo(e);
  if (tests) e.ok(['probe', String(no), ...tests.flatMap((t) => ['--test', t]), '--criterion', '1']);
  return no;
}

test('at the first start under the rule, a requirement agreed before with every named test green at the tip and no open card is in force, and the others are listed for the lead a branch at a time', withEnv({}, (e) => {
  suiteBoard(e);
  commitFile(e.dir, 'results.txt', 'tax passed\nrounding failed\nfooter passed\n', 'results');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  const top = lastNo(e);
  owner(e, ['add', 'invoices', '--kind', 'requirement', '--from', String(top), '--plain', 'Invoices.']);
  const invoices = lastNo(e);
  const proven = named(e, 'invoices show the tax', invoices, ['tax']);
  const red = named(e, 'invoices round each line', invoices, ['rounding']);
  const untested = named(e, 'invoices carry a number', invoices, null);
  owner(e, ['add', 'receipts', '--kind', 'requirement', '--from', String(top), '--plain', 'Receipts.']);
  const receipts = lastNo(e);
  const busy = named(e, 'receipts carry a footer', receipts, ['footer']);
  const bold = Number(e.ok(['add', '--under', `${busy}.1`, ...words]).match(/^(\d+) /m)[1]);
  e.run(['run', 'fast']);
  assert.equal(e.thing(proven).first_day, null, 'nothing marks the rule before the first start');

  const on = owner(e, ['engine', 'on']);
  assert.match(on, /^the rule that work stands under an agreed requirement holds from now \(main at [0-9a-f]{7}\): cards in work finish as they are; 1 requirement agreed before it is in force, with every named test green at the tip and no open card; 3 others are listed for the lead, 2 branches, one at a time$/m);
  const marked = e.ok(['requirements', '--first-day']);
  owner(e, ['engine', 'off']);
  assert.doesNotMatch(owner(e, ['engine', 'on']), /the rule that work stands under an agreed requirement holds from now/);
  assert.equal(e.ok(['requirements', '--first-day']), marked, 'the first start is marked once');

  assert.match(e.ok(['show', String(proven)]), /^first day: agreed before the rule took hold, and in force: every named test green at the tip, no open card$/m);
  assert.match(e.ok(['show', String(red)]), /^first day: agreed before the rule took hold, and listed for the lead: the tests of criterion 1 are red at the tip \(R\d+\)$/m);
  assert.match(e.ok(['show', String(untested)]), /^first day: .*listed for the lead: criterion 1 names no test$/m);
  assert.match(e.ok(['show', String(busy)]), new RegExp(`^first day: .*listed for the lead: card ${lastNo(e)} cut from it is open$`, 'm'));

  const list = e.ok(['requirements', '--first-day']);
  assert.match(list, /^agreed before the rule took hold on \d{4}-\d\d-\d\d: 1 requirement in force, 3 others for the lead in 2 branches; the owner is asked nothing$/m);
  assert.match(list, new RegExp(`^branch ${invoices} \\(invoices\\): 2 requirements$`, 'm'));
  assert.match(list, new RegExp(`^${red} · invoices round each line · the tests of criterion 1 are red at the tip`, 'm'));
  assert.match(list, new RegExp(`^then: ${receipts} \\(1\\)$`, 'm'));
  assert.doesNotMatch(list, new RegExp(`^${busy} · `, 'm'), 'one branch at a time');
  assert.doesNotMatch(e.ok(['next']), /agreed before the rule/, 'the list of the first day stays in requirements --first-day, out of next');
  assert.deepEqual(e.json(['requirements', '--first-day', String(receipts)]).listed.map((x) => x.requirements.map((r) => r.card)), [[busy]]);

  owner(e, ['add', 'invoices show the date', '--kind', 'requirement', '--from', String(invoices), '--plain', 'Dates.', '--c', '[run] dated']);
  assert.equal(e.json(['show', String(lastNo(e))]).first_day, null, 'a requirement agreed after the rule took hold is not read for the first day');
}));

test('commits on the target that no card brought, and a pull request merged outside, read not integrated at the next landing and at the gate, and a backed card that adopts them mends it', withEnv({}, (e) => {
  e.board('a shop that sells');
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  commitFile(e.dir, 'before.txt', 'before\n', 'made before the rule');
  owner(e, ['engine', 'on']);
  assert.doesNotMatch(e.run(['gate']).all, /not integrated/, 'commits from before the rule are not counted');

  commitFile(e.dir, 'hand.txt', 'by hand\n', 'made by hand');
  git(e.dir, 'checkout', '-q', '-b', 'outside');
  commitFile(e.dir, 'pr.txt', 'from a pull request\n', 'a pull request');
  git(e.dir, 'checkout', '-q', 'main');
  git(e.dir, 'merge', '-q', '--no-ff', '-m', 'merge the pull request', 'outside');
  const gate = e.run(['gate']).all;
  assert.match(gate, /2 commits not integrated/);
  assert.match(gate, /^not integrated: 2 commits on main that no card brought, since the rule that work stands under a requirement took hold \([0-9a-f]{7} [0-9a-f]{7}\)$/m);

  const out = e.ok(['dispatch', String(e.card('the menu', '[see] a menu', ['--area', 'menu']))]);
  commitFile(wtOf(out), 'menu.txt', 'menu\n', 'menu');
  const landed = e.run(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wtOf(out) }).all;
  assert.match(landed, /^not integrated: 2 commits on main that no card brought/m, 'the next landing names them');

  const since = landed.match(/--since ([0-9a-f]{12})$/m)[1];
  const adopt = e.card('adopt the hand work', '[see] adopted');
  e.ok(['land', '--here', String(adopt), '--since', since]);
  assert.doesNotMatch(e.run(['gate']).all, /not integrated/, 'once a backed card adopts them, nothing is left outside');
}));
