import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Env, withEnv, git, commitFile, wtOf, script } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { proposals } from '../lib/moves.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const column = (e, no) => e.json(['show', String(no)]).column;
const lastNo = (e) => e.events().filter((x) => x.do === 'card.add' && !x.id.startsWith('older.')).sort((x, y) => x.n - y.n).at(-1).no;
const HELD = /blocked by:? no agreed requirement behind it/;

// a card taken in while the board had no tree yet: the door did not hold it then
function early(e, title) {
  owner(e, ['add', title, '--c', `[see] ${title}`, '--plain', `${title}.`, '--area', title.split(' ')[0], '--tag', 'rel']);
  return lastNo(e);
}

// the tree arrives: 1 the shop holds 2 invoices add up
function tree(e) {
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  const top = lastNo(e);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', String(top), '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);
  return { top, req: lastNo(e) };
}

function refused(e, args, re) {
  const before = e.events().length;
  const r = e.run(args);
  assert.notEqual(r.code, 0, `${args.join(' ')} is refused`);
  assert.match(r.all, re, args.join(' '));
  assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
  return r.all;
}

const ctxOf = (e) => {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
};


test('a fix for a check red on the target is handed out at once with nothing behind it, lands and closes', withEnv({}, (e) => {
  owner(e, ['init', 'a shop that sells', '--check', 'fast=node -e "process.exit(require(\'fs\').existsSync(\'broken\')?1:0)"']);
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  const { req } = tree(e);
  owner(e, ['engine', 'on']);
  owner(e, ['engine', 'off']);
  e.older(['add', 'the menu', '--from', String(req), '--c', '[run] green', '--plain', 'A menu.', '--area', 'menu', ...words]);
  const menu = lastNo(e);
  commitFile(e.dir, 'broken', 'x\n', 'break it');
  const first = e.ok(['dispatch', String(menu)]);
  commitFile(wtOf(first), 'menu.txt', 'menu\n', 'menu');
  assert.match(e.run(['report', first.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wtOf(first) }).all, /red on main by itself/);
  const filed = e.events().filter((x) => x.do === 'card.add' && /is red by itself/.test(x.title)).at(-1);
  assert.ok(filed, 'the red check on the target filed a card');
  const no = filed.no;
  assert.deepEqual(filed.from_cards ?? [], [], 'the record gives it nothing to stand under');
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
  owner(e, ['init', 'a shop that sells', '--check', `fast=${cmd}`]);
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
  e.older(['add', 'print the footer bold', '--from', String(busy), '--c', '[see] bold', '--plain', 'Bold.', ...words]);
  e.run(['run', 'fast']);
  assert.equal(e.events().filter((x) => x.do === 'door.start').length, 0, 'nothing marks the rule before the first start');

  const on = owner(e, ['engine', 'on']);
  assert.match(on, /^the rule that work stands under an agreed requirement holds from now \(main at [0-9a-f]{7}\): cards in work finish as they are; 1 requirement agreed before it is in force, with every named test green at the tip and no open card; 3 others are listed for the lead, 2 branches, one at a time$/m);
  assert.equal(e.events().filter((x) => x.do === 'door.start').length, 1);
  owner(e, ['engine', 'off']);
  owner(e, ['engine', 'on']);
  assert.equal(e.events().filter((x) => x.do === 'door.start').length, 1, 'the first start is marked once');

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
  owner(e, ['init', 'a shop that sells']);
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  const { req } = tree(e);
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

  e.older(['add', 'the menu', '--from', String(req), '--c', '[see] a menu', '--plain', 'A menu.', '--area', 'menu', ...words]);
  const out = e.ok(['dispatch', String(lastNo(e))]);
  commitFile(wtOf(out), 'menu.txt', 'menu\n', 'menu');
  const landed = e.run(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wtOf(out) }).all;
  assert.match(landed, /^not integrated: 2 commits on main that no card brought/m, 'the next landing names them');

  const since = landed.match(/--since ([0-9a-f]{12})$/m)[1];
  e.older(['add', 'adopt the hand work', '--from', String(req), '--c', '[see] adopted', '--plain', 'Adopted.', ...words]);
  const adopt = lastNo(e);
  e.ok(['land', '--here', String(adopt), '--since', since]);
  assert.doesNotMatch(e.run(['gate']).all, /not integrated/, 'once a backed card adopts them, nothing is left outside');
}));
