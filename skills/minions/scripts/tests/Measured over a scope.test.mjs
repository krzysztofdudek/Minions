import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';

const words = ['--words', 'tak'];
const LIB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib');
const owner = (e, args) => e.ok([...args, ...words]);
const items = (e, lines, dir = e.dir) => commitFile(dir, 'items.txt', `${lines.join('\n')}\n`, 'items');
const met = (e, no) => e.ok(['show', String(no)]).match(/^met on the target: .*$/m)[0];
const row = (e, no) => e.ok(['requirements']).match(new RegExp(`^ *${no} · .*$`, 'm'))[0];
const column = (e, no) => e.json(['show', String(no)]).column;
const report = (e, label, wt, cards) => e.run(['report', label, '-'], { cwd: wt, input: JSON.stringify({ cards, not_covered: 'nothing', landing_message: 'The answers come in time' }) });

function refused(e, args, what) {
  const before = e.events().length;
  const r = e.run(args);
  assert.notEqual(r.code, 0, `${args.join(' ')}\n${r.all}`);
  assert.match(r.err, what);
  assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
}

// check speed reads items.txt, one item of the scope and its outcome on each line; given names, it measures only those. 2 stands under 1 the tool
function board(e, { only = true } = {}) {
  const cmd = script(e, 'speed.mjs', `import fs from 'node:fs';
const named = process.argv.slice(2);
const all = fs.existsSync('items.txt') ? fs.readFileSync('items.txt', 'utf8').split('\\n').filter(Boolean) : [];
const mine = all.filter((l) => !named.length || named.includes(l.slice(0, l.lastIndexOf(' '))));
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/items.txt', mine.map((l) => l.slice(l.lastIndexOf(' ') + 1) + ' ' + l.slice(0, l.lastIndexOf(' '))).join('\\n') + '\\n');
process.exitCode = mine.some((l) => l.endsWith(' failed')) ? 1 : 0;
`);
  const read = script(e, 'read.mjs', "import fs from 'node:fs';\nprocess.stdout.write(fs.readFileSync('out/items.txt', 'utf8'));\n");
  e.ok(['init', 'a tool that answers', ...words, '--check', 'fast=node -e 0', '--check', `speed=${cmd}`]);
  e.ok(['set', 'checks.speed.outcomes', `command ${read}`, ...words]);
  if (only) e.ok(['set', 'checks.speed.only', `${cmd} {tests}`, ...words]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  owner(e, ['add', 'the tool', '--kind', 'requirement', '--plain', 'The tool works.']);
  owner(e, ['add', 'every command that only reads answers in time', '--kind', 'requirement', '--from', '1', '--plain', 'Reading is quick.', '--c', '[run:speed] Scope: the read-only commands. Measure: each of them answers in time.']);
}

const measure = (e) => e.ok(['probe', '2', '--every', '--criterion', '1']);

test('a criterion measured over a scope is met when the check lists at least one item and every one passes, and the tree shows how many do', withEnv({}, (e) => {
  board(e);
  assert.match(measure(e), /^\[run\] 1 of requirement 2 is measured by speed: each result of a whole run is one item of its scope, and it is met when there is at least one and all pass\nnothing runs now: no whole run of speed has listed its items yet \(minions run speed\)$/m);
  assert.equal(met(e, 2), 'met on the target: 0 of 1 · 1 not met, no whole run of speed has listed its items yet');
  e.run(['run', 'speed']);
  assert.match(met(e, 2), /^met on the target: 0 of 1 /, 'a scope with no item in it is not met');

  items(e, ['show passed', 'next failed', 'list cards skipped']);
  e.run(['run', 'speed']);
  assert.equal(met(e, 2), 'met on the target: 0 of 1 · 1 not met, 1 of 3 items meet it');
  assert.match(row(e, 2), / · \[run\] 1: 1 of 3 items meet it$/);
  assert.match(e.ok(['show', '2']), /^ {2}1\. pending: .*: measured by speed over every item of its scope: 1 of 3 items meet it in R\d+; not yet "next" failed, "list cards" skipped on the target at [0-9a-f]{7} · not met while defect 3 is open on it$/m);
  assert.deepEqual(e.json(['requirements']).tree[0].children[0].items, [{ criterion: 1, met: 1, all: 3, check: 'speed' }]);

  items(e, ['show passed', 'next passed', 'list cards passed']);
  e.ok(['run', 'speed', '--test', 'show']);
  assert.match(met(e, 2), /1 not met, 1 of 3 items meet it$/, 'a run of chosen items says nothing of the scope');
  e.ok(['run', 'speed']);
  assert.equal(met(e, 2), 'met on the target: 1 of 1 · 1 met, 3 of 3 items meet it');
  assert.equal(column(e, 2), 'delivered');

  items(e, ['show passed', 'next passed', 'list cards passed', 'stats failed']);
  e.run(['run', 'speed']);
  assert.equal(met(e, 2), 'met on the target: 0 of 1 · 1 not met, 3 of 4 items meet it', 'an item that joins the scope is measured with no act of anyone');
  assert.match(row(e, 2), /in force, not met: \[run\] 1: "stats" failed in R\d+/);
}));

test('a card in the scope of a measured criterion is done once it holds for the items the card is about, and one that names none waits for every item', withEnv({}, (e) => {
  board(e);
  measure(e);
  items(e, ['show failed', 'next failed', 'stats failed']);
  assert.match(owner(e, ['add', '--under', '2.1', '--about', 'show', '--about', 'next']), /^3 ready \(owner\)$/m);
  owner(e, ['add', '--under', '2.1', '--about', 'stats', '--again']);
  owner(e, ['add', '--under', '2.1', '--again']);
  e.run(['run', 'speed']);
  assert.equal(e.json(['show', '3']).title, 'every command that only reads answers in time (criterion 1) for "show", "next"');
  assert.deepEqual(e.json(['show', '3']).about, ['show', 'next']);
  assert.match(e.ok(['show', '3']), /^brings the code to criterion 1 of requirement 2 · for the items "show", "next" of its scope, and done once those pass$/m);
  for (const no of ['3', '4', '5']) e.ok(['done', no, '--note', 'built']);

  items(e, ['show passed', 'next failed', 'stats failed']);
  e.run(['run', 'speed']);
  assert.deepEqual(['3', '4', '5'].map((no) => column(e, no)), ['checking', 'checking', 'checking']);
  assert.match(e.ok(['show', '3']), /^ {2}1\. failed: .*: its tests "show", "next" of speed: "next" failed in R\d+/m);
  items(e, ['show passed', 'next passed', 'stats failed']);
  e.run(['run', 'speed']);
  assert.deepEqual(['3', '4', '5'].map((no) => column(e, no)), ['done', 'checking', 'checking'], 'the run is red and holds for the items of card 3');
  assert.equal(column(e, 2), 'agreed');
  items(e, ['show passed', 'next passed', 'stats passed']);
  e.ok(['run', 'speed']);
  assert.deepEqual(['3', '4', '5'].map((no) => column(e, no)), ['done', 'done', 'done']);
  assert.equal(column(e, 2), 'delivered');
}));

test('the brief of a card in a scope names its items, and a report whose item still fails sends the batch back', withEnv({}, (e) => {
  board(e);
  measure(e);
  items(e, ['show failed', 'next failed']);
  owner(e, ['add', '--under', '2.1', '--about', 'show']);
  const wt = wtOf(e.ok(['dispatch', '3', '--by', 'lead']));
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /^ {3}criterion 1 holds over a scope, and check speed gives one result for each item of it: this card is done when "show" passes$/m);
  commitFile(wt, 'work.txt', 'half\n', 'half of it');
  const done = { 3: { state: 'done', proof: 'show answers' } };
  const back = report(e, 'B1', wt, done);
  assert.match(back.all, /B1 back to you: the named tests of \[run\] 1 of card 3 fail: "show"/);
  items(e, ['show passed', 'next failed'], wt);
  assert.match(report(e, 'B1', wt, { 3: { ...done[3], tests: { 2.1: ['a test'] } } }).all, /criterion 2\.1 is measured by check speed over every item of its scope, so no single test stands on it/);
  const r = report(e, 'B1', wt, done);
  assert.equal(r.code, 0, r.all);
  if (column(e, 3) !== 'done') e.run(['run', 'speed']);
  assert.equal(column(e, 3), 'done', 'the other item is not its work');
  assert.equal(column(e, 2), 'agreed');
}));

test('a defect on a measured criterion is about the item it shows broken, and an edit changes the items of a card', withEnv({}, (e) => {
  board(e);
  measure(e);
  items(e, ['show failed', 'next failed']);
  e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'show']);
  owner(e, ['add', '--under', '2.1', '--about', 'next', '--again']);
  e.run(['run', 'speed']);
  assert.match(e.ok(['edit', '4', '--about', 'next', '--about', 'stats']), /^4 edited: the items it is about · /m);
  assert.deepEqual(e.json(['show', '4']).about, ['next', 'stats']);
  e.ok(['edit', '4', '--about', 'none']);
  assert.equal(e.json(['show', '4']).about, undefined);
  e.ok(['done', '3', '--note', 'built']);
  items(e, ['show passed', 'next failed']);
  e.run(['run', 'speed']);
  assert.equal(column(e, 3), 'done');
}));

test('items are named only on a criterion measured over a scope, and only a requirement is measured', withEnv({}, (e) => {
  board(e, { only: false });
  refused(e, ['add', '--under', '2.1', '--about', 'show', ...words], /no criterion this card names is measured over one; nothing is recorded/);
  measure(e);
  owner(e, ['add', '--under', '2.1', '--about', 'show']);
  refused(e, ['add', 'quick', '--about', 'show', ...words], /--about goes with --under/);
  refused(e, ['add', '--under', '2.1', '--about', ' ', ...words], /--about names an item of the scope/);
  refused(e, ['probe', '3', '--every'], /--every measures a criterion of a requirement over its whole scope, and card 3 is none/);
  refused(e, ['probe', '3', '--test', 'a test'], /\[run\] 1 of card 3 is measured by check speed over every item of its scope/);
  refused(e, ['probe', '2', '--every', '--test', 'a test'], /give --every or --test, not both/);
  refused(e, ['probe', '2', '--every', '--check', 'fast'], /asks for check speed/);
}));

test('a check that measures a scope and is red on the target by itself gets one card under its requirement for each item that fails', withEnv({}, (e) => {
  board(e);
  measure(e);
  e.ok(['set', 'checks.speed.when', 'landing', ...words]);
  owner(e, ['add', 'the menu opens', '--kind', 'requirement', '--from', '1', '--plain', 'A menu.', '--c', '[see] the menu opens']);
  owner(e, ['add', '--under', '3.1']);
  items(e, ['show failed', 'next failed', 'stats passed']);
  const wt = wtOf(e.ok(['dispatch', '4', '--by', 'lead']));
  commitFile(wt, 'menu.txt', 'menu\n', 'the menu');
  const r = report(e, 'B1', wt, { 4: { state: 'done', proof: 'it opens' } });
  const filed = e.events().filter((x) => x.do === 'card.add' && x.kind === 'defect');
  assert.deepEqual(filed.map((x) => x.red_test.test).sort(), ['next failed', 'show failed'].map((x) => x.split(' ')[0]).sort(), r.all);
  for (const x of filed) assert.deepEqual(e.json(['show', String(x.no)]).links.from, [2]);
}));

test('the read-only commands of the tool are a scope one check measures, each command an item, though they are no branch of the tree', withEnv({}, (e) => {
  board(e);
  const url = (f) => JSON.stringify(new URL(`file://${path.join(LIB, f)}`).href);
  const cmd = script(e, 'commands.mjs', `const { COMMANDS } = await import(${url('commands.mjs')});
for (const [name, c] of Object.entries(COMMANDS)) if (c.read) console.log((typeof c.run === 'function' ? 'passed ' : 'failed ') + name);
`);
  e.ok(['set', 'checks.speed.cmd', 'node -e 0', ...words]);
  e.ok(['set', 'checks.speed.outcomes', `command ${cmd}`, ...words]);
  measure(e);
  e.ok(['run', 'speed']);
  const [{ met: pass, all }] = e.json(['requirements']).tree[0].children[0].items;
  assert.ok(all > 10, `${all} read-only commands`);
  assert.equal(pass, all);
  assert.equal(column(e, 2), 'delivered');
}));
