import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { withEnv } from '../board.mjs';
import { script, commitFile, git, wtOf } from '../helpers.mjs';

const words = ['--words', 'yes'];
const owner = (e, args) => e.ok([...args, ...words]);
const show = (e, no) => e.ok(['show', String(no)]);
const column = (e, no) => e.json(['show', String(no)]).column;
const waits = (e, no) => show(e, no).match(/^waits for .*$/m)?.[0] ?? null;
const requirement = (e, title, from, ...criteria) => owner(e, ['add', title, '--kind', 'requirement', '--from', String(from), '--plain', `${title}.`, ...criteria.flatMap((c) => ['--c', c])]);

// a suite whose report says passed for every name in results.txt
const SUITE = `import fs from 'node:fs';
const all = fs.readFileSync('results.txt', 'utf8').split('\\n').filter(Boolean);
const named = process.argv.slice(2);
const cases = named.length ? all.filter((n) => named.includes(n)) : all;
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((n) => '<testcase classname="s" name="' + n + '"/>').join('') + '</testsuite>');
`;

// 1 the shop holds everything
function board(e) {
  const cmd = script(e, 'suite.mjs', SUITE);
  owner(e, ['init', 'a shop', '--check', `fast=${cmd}`]);
  owner(e, ['set', 'checks.fast.outcomes', 'junit out/junit.xml']);
  owner(e, ['set', 'checks.fast.only', `${cmd} {tests}`]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  commitFile(e.dir, 'results.txt', 'totals\n', 'results');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
}

test('A requirement that lacks only a test or a run is said to wait for that proof, with the move that gives it, and is said to wait for the owner only when his tick is all it lacks.', withEnv({}, (e) => {
  board(e);
  requirement(e, 'totals add up', 1, '[run] every total adds up', '[owner] he likes the total');
  assert.match(waits(e, 2), /^waits for a test named on criterion 1 → .* probe 2 --test "<test name>" --criterion 1$/);
  e.ok(['probe', '2', '--test', 'rounding', '--criterion', '1']);
  assert.match(waits(e, 2), /^waits for a run of fast that lists "rounding" as passed on main → .* run fast$/);
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  e.ok(['run', 'fast']);
  assert.equal(waits(e, 2), 'waits for the owner, whose tick it waits for');
  assert.match(show(e, 2), /^requirement: agreed · .* · waits for the owner's tick: 1 of 2 met \(his: 2\)/m);
  owner(e, ['tick', '2']);
  assert.equal(column(e, 2), 'delivered');
  assert.equal(waits(e, 2), null);
}));

test('The check that lands the last card of a requirement counts as its proof when it ran at the commit that landed and lists every result named on the requirement\'s criteria as passed.', withEnv({}, (e) => {
  board(e);
  requirement(e, 'invoices add up', 1, '[run] every total adds up');
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  e.ok(['run', 'fast']);
  owner(e, ['add', '--under', '2.1', '--again']);
  owner(e, ['edit', '2', '--replace-c', '[run] every total adds up', '--replace-c', '[run] a total shows cents', '--with', '3']);
  e.ok(['edit', '3', '--under', '2.2']);
  e.ok(['probe', '2', '--test', 'cents', '--criterion', '2', '--in', 'C1']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'results.txt', 'totals\ncents\n', 'cents');
  e.ok(['land', '--here', '3', '--since', start]);
  assert.equal(e.json(['show', 'C1']).state, 'in force');
  assert.equal(column(e, 2), 'delivered', show(e, 2));
}));

test('the landing of the last card of a requirement is no proof while the check does not list a result named on one of its criteria as passed', withEnv({}, (e) => {
  board(e);
  requirement(e, 'invoices add up', 1, '[run] every total adds up', '[run] a total shows cents');
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  e.ok(['probe', '2', '--test', 'cents', '--criterion', '2']);
  owner(e, ['add', '--under', '2.1', '--under', '2.2']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'work.txt', 'work\n', 'work');
  e.ok(['land', '--here', '3', '--since', start]);
  assert.match(show(e, 2), /1 of 2 met \(not met: 2\)/);
  assert.notEqual(column(e, 2), 'delivered');
}));

test('A green check of a landing whose merge did not reach the target proves no criterion of the requirement, which is delivered once the work lands.', withEnv({}, (e) => {
  board(e);
  commitFile(e.dir, 'README.md', 'a shop\n', 'readme');
  requirement(e, 'invoices add up', 1, '[run] every total adds up', '[run] a total shows cents');
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '1']);
  e.ok(['probe', '2', '--test', 'cents', '--criterion', '2']);
  e.ok(['run', 'fast']);
  owner(e, ['add', '--under', '2.2']);
  const wt = wtOf(e.ok(['dispatch', '3', '--by', 'lead']));
  commitFile(wt, 'results.txt', 'totals\ncents\n', 'cents');
  commitFile(wt, 'README.md', 'a shop with cents\n', 'readme too');
  writeFileSync(`${e.dir}/README.md`, 'the owner types here\n');
  const input = JSON.stringify({ cards: { 3: { state: 'done', proof: 'the cents test passes' } }, not_covered: 'nothing', landing_message: 'A total shows cents' });
  assert.match(e.run(['report', 'B1', '-'], { cwd: wt, input }).all, /green, not landed/);
  assert.match(show(e, 2), /^met on the target: 1 of 2 · 1 met · 2 not met$/m);
  assert.notEqual(column(e, 2), 'delivered');
  git(e.dir, 'checkout', '--', 'README.md');
  e.ok(['land', 'B1']);
  assert.equal(column(e, 2), 'delivered', show(e, 2));
}));

test('A requirement with no criteria that holds others is delivered when every agreed requirement under it is, and only then, without a tick; one only proposed under it changes nothing; and taking every criterion off a requirement that holds others marks nothing under it as stale.', withEnv({}, (e) => {
  board(e);
  requirement(e, 'invoices', 1, '[run] an old promise of its own');
  requirement(e, 'invoices add up', 2, '[run] every total adds up');
  requirement(e, 'invoices show cents', 2, '[see] cents show');
  owner(e, ['edit', '2', '--replace-c', '']);
  for (const no of [3, 4]) assert.doesNotMatch(show(e, no), /stale/);
  assert.equal(column(e, 2), 'agreed');
  e.ok(['probe', '3', '--test', 'totals', '--criterion', '1']);
  e.ok(['run', 'fast']);
  assert.equal(column(e, 3), 'delivered');
  assert.equal(column(e, 2), 'agreed');
  assert.match(show(e, 2), /holds 2 agreed requirements: 1 delivered · delivered when every requirement under it is: waits for 4/);
  e.ok(['add', 'invoices show a date', '--kind', 'requirement', '--from', '2', '--plain', 'Invoices show a date.', '--c', '[run] a date shows']);
  e.ok(['see', '4', '--note', 'cents show', '--by', 'tester']);
  assert.equal(column(e, 2), 'delivered', show(e, 2));
}));

test('show and requirements name each [run] criterion with no result named on it.', withEnv({}, (e) => {
  board(e);
  requirement(e, 'invoices add up', 1, '[run] every total adds up', '[run] a total shows cents', '[run] the date shows');
  e.ok(['probe', '2', '--test', 'totals', '--criterion', '2']);
  assert.match(show(e, 2), /no test of its own: \[run\] 1, \[run\] 3$/m);
  assert.match(e.ok(['requirements']), /^ {2}2 · invoices add up · .*no test of its own: \[run\] 1, \[run\] 3/m);
}));

// whether a requirement under another is agreed, only proposed, put away or retired
function under(e, how, parent) {
  const plain = ['--kind', 'requirement', '--from', String(parent), '--plain', 'Dates show.', '--c', '[run] a date shows'];
  if (how === 'proposed') return void e.ok(['add', `dates under ${parent}`, ...plain]);
  const no = Number(owner(e, ['add', `dates under ${parent}`, ...plain]).match(/^(\d+) /m)[1]);
  if (how === 'put away') owner(e, ['defer', String(no), '--why', 'later']);
  if (how !== 'retired') return;
  requirement(e, `the change under ${parent}`, 1, '[see] it reads well');
  const changed = no + 1;
  const card = Number(owner(e, ['add', '--under', `${changed}.1`, '--again']).match(/^(\d+) /m)[1]);
  owner(e, ['edit', String(changed), '--replace-c', '[see] it reads well', '--replace-c', '[see] it reads better', '--with', String(card)]);
  e.ok(['edit', String(card), '--under', `${changed}.2`]);
  owner(e, ['retire', String(no), '--in', 'C1']);
  e.ok(['done', String(card), '--note', 'built']);
  assert.equal(column(e, no), 'dropped', show(e, no));
}

const behind = (e, no) => {
  owner(e, ['set', 'engine.tags', 'go']);
  return Number(owner(e, ['add', 'print the totals', '--result', 'record', '--tag', 'go', '--after', String(no), '--c', '[see] ok']).match(/^(\d+) /m)[1]);
};
const holder = (e, no) => show(e, no).match(/^(held by:|waiting for) .*$/gm)?.join('\n') ?? show(e, no);

for (const how of ['agreed', 'proposed', 'put away', 'retired']) {
  test(`A requirement with criteria of its own that lacks only a test says so with one ${how} under it, and so does a card that waits behind it`, withEnv({}, (e) => {
    board(e);
    requirement(e, 'totals add up', 1, '[run] every total adds up');
    under(e, how, 2);
    assert.match(waits(e, 2) ?? show(e, 2), /^waits for a test named on criterion 1 → .* probe 2 --test/);
    assert.match(holder(e, behind(e, 2)), /probe 2 --test/);
  }));

  test(`A requirement with no criteria waits for the agreed requirements under it, with one ${how} beside the one that lacks its test`, withEnv({}, (e) => {
    board(e);
    owner(e, ['add', 'invoices', '--kind', 'requirement', '--from', '1', '--plain', 'Invoices work.']);
    requirement(e, 'totals add up', 2, '[run] every total adds up');
    under(e, how, 2);
    assert.equal(waits(e, 2), null);
    const card = holder(e, behind(e, 2));
    assert.match(card, how === 'agreed' ? /probe \d+ --test/ : /probe 3 --test/);
    assert.doesNotMatch(card, /the owner/);
  }));
}

test('A card behind a requirement three levels above the missing test is given the move for that test', withEnv({}, (e) => {
  board(e);
  owner(e, ['add', 'sales', '--kind', 'requirement', '--from', '1', '--plain', 'Sales work.']);
  owner(e, ['add', 'invoices', '--kind', 'requirement', '--from', '2', '--plain', 'Invoices work.']);
  requirement(e, 'totals add up', 3, '[run] every total adds up');
  assert.match(waits(e, 4), /probe 4 --test/);
  assert.match(holder(e, behind(e, 2)), /probe 4 --test/);
}));
