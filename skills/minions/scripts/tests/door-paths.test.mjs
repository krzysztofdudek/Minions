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

test('a card with no agreed requirement behind it is held at every hand-out and refused by every act that would put it into work or close it; cards in work finish as they are', withEnv({}, (e) => {
  owner(e, ['init', 'a shop that sells']);
  owner(e, ['set', 'engine.tags', 'rel']);
  const held = early(e, 'held card');
  const working = early(e, 'working card');
  const out = e.ok(['dispatch', String(working)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  const { req } = tree(e);

  assert.equal(column(e, held), 'ready');
  const shown = e.ok(['show', String(held)]);
  assert.match(shown, /^blocked by: no agreed requirement behind it$/m);
  refused(e, ['dispatch', String(held)], /card \d+ is blocked by no agreed requirement behind it/);
  refused(e, ['dispatch', String(held), '--here'], /card \d+ is blocked by no agreed requirement behind it/);
  refused(e, ['dispatch', String(held), '--bring'], /card \d+ is blocked by no agreed requirement behind it/);
  refused(e, ['dispatch', String(held), '--force'], /card \d+ is blocked by no agreed requirement behind it/);
  const b = ctxOf(e).board();
  assert.ok(!proposals(b).some((p) => p.cards.some((c) => c.no === held)), 'the engine and the lead are offered no batch with it');
  assert.ok(b.blocked(b.cardOf(String(held))), 'the lead reads it blocked, as the engine does');

  refused(e, ['land', '--here', String(held)], /card \d+ is blocked by: no agreed requirement behind it: landing it here is refused; nothing is recorded/);
  refused(e, ['done', String(held), '--note', 'by hand'], /closing it done is refused/);
  refused(e, ['carry', String(held), '--carrier', 'a thread', '--progress', 'progress.md'], /carrying it is refused/);
  refused(e, ['send', String(held), '--to', path.join(e.base, 'out.json')], /sending it to another board is refused/);
  refused(e, ['add', 'a thing already done', '--done', '--note', 'made', ...words], /a card filed done is blocked by: no agreed requirement behind it: filing it done is refused; nothing is recorded/);
  assert.match(owner(e, ['add', 'a register entry', '--done', '--note', 'made', '--result', 'record']), /done/, 'a register entry for something outside the product passes');
  assert.match(owner(e, ['add', 'a backed thing already done', '--from', String(req), '--done', '--note', 'made']), /done/, 'a card under an agreed requirement may be filed done');

  const next = e.ok(['next']);
  assert.match(next, /^held at hand-out, no agreed requirement behind it: 1 card in Ready; back them in rank order: \d+ .*home \d+ \d+$/m);
  assert.match(e.ok(['owner']), /^1 card waits for a requirement before anyone works it: the lead puts each under one, in rank order$/m);
  assert.deepEqual(e.json(['owner']).unbacked.ready, [held]);

  const wt = wtOf(out);
  commitFile(wt, 'working.txt', 'working\n', 'working');
  assert.match(e.run(['report', batch, '--done', 'all'], { cwd: wt }).all, new RegExp(`^${batch} landed at `, 'm'), 'a card in work when the rule arrived lands as it is');
  assert.equal(column(e, working), 'checking');
  assert.doesNotMatch(e.ok(['show', String(working)]), /requirement behind it/, 'nothing holds it for a requirement: it waits only for its look');

  e.ok(['home', String(held), String(req)]);
  assert.doesNotMatch(e.ok(['show', String(held)]), HELD, 'once a requirement backs it, nothing holds it');
  assert.equal(e.json(['owner']).unbacked.line, null);
}));

test('every way around the door brings a card back to the same wall: consider --back, reopen, return, cancel, revert, a sync from an older tool, import jarl, take and requirements import; and the last backing is not taken back', withEnv({}, (e) => {
  owner(e, ['init', 'a shop that sells']);
  const considered = early(e, 'considered card');
  const dropped = early(e, 'dropped card');
  const returned = early(e, 'returned card');
  const cancelled = early(e, 'cancelled card');
  const reverted = early(e, 'reverted card');
  e.ok(['consider', String(considered), '--note', 'look first']);
  owner(e, ['drop', String(dropped), '--why', 'not now']);
  e.ok(['done', String(returned), '--note', 'by hand']);
  const opened = e.ok(['dispatch', String(cancelled)]).match(/^(B\d+) open: /m)[1];
  const landing = e.ok(['dispatch', String(reverted)]);
  const rb = landing.match(/^(B\d+) open: /m)[1];
  commitFile(wtOf(landing), 'reverted.txt', 'reverted\n', 'reverted');
  assert.match(e.run(['report', rb, '--done', 'all'], { cwd: wtOf(landing) }).all, new RegExp(`^${rb} landed at `, 'm'));
  const { req } = tree(e);
  const wall = (no, how) => {
    assert.equal(column(e, no), 'ready', `${how} brings it back to Ready`);
    refused(e, ['dispatch', String(no)], /is blocked by no agreed requirement behind it/);
  };

  e.ok(['consider', String(considered), '--back']);
  wall(considered, 'consider --back');
  owner(e, ['reopen', String(dropped), '--why', 'wanted after all']);
  wall(dropped, 'reopen');
  owner(e, ['return', String(returned)]);
  wall(returned, 'return');
  e.ok(['cancel', opened, '--why', 'start again']);
  wall(cancelled, 'cancel');
  e.ok(['revert', rb, '--why', 'take it out']);
  wall(reverted, 'revert');

  // a clone on an older tool wrote an acceptance the door would refuse; the sync brings its lines in as they are
  const older = [
    { id: 'older.1', n: 9001, at: '2026-12-01T00:00:00.000Z', by: 'lead', do: 'card.add', no: 90, title: 'synced card', criteria: [{ text: 'synced', by: 'see' }], kind: 'task', tags: [], after: [], caused_by: [], rank: 90 },
    { id: 'older.2', n: 9002, at: '2026-12-01T00:00:01.000Z', by: 'lead', do: 'card.accept', cards: ['older.1'], note: 'taken in by an older tool' },
  ];
  fs.writeFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), older.map((x) => `${JSON.stringify(x)}\n`).join(''));
  wall(90, 'a sync from an older tool');

  const loop = path.join(e.base, 'loop', '.jarl');
  fs.mkdirSync(path.join(loop, 'issues'), { recursive: true });
  fs.writeFileSync(path.join(loop, 'goal.md'), '# Goal\n\nWeekly totals.\n\nFormat: 4\n');
  fs.writeFileSync(path.join(loop, 'issues', '1-issue.md'), ['# 1 · Export the weekly totals', '', '**Status:** open', '**Kind:** gap', '**Priority:** 2', '**Tier:** standard', '**Key:** 20261102T0901-aaaa', '**Tags:** ', '**Files:** ', '**Found by:** owner', '', '## What', 'A file.', '', '## Why', 'The week.', '', '## Acceptance', '[owner] the file opens', '', '## Evidence', ''].join('\n'));
  fs.writeFileSync(path.join(loop, 'log.md'), '# Log\n\n- 2026-11-02 09:00 by jarl · opened · Weekly totals.\n- 2026-11-02 09:01 key 20261102T0901-aaaa by owner · filed 1 · Export the weekly totals\n');
  owner(e, ['import', 'jarl', path.dirname(loop)]);
  const imported = e.json(['list', 'cards']).cards.find((c) => c.title === 'Export the weekly totals');
  if (imported.column === 'ready') wall(imported.no, 'import jarl');
  else refused(e, ['accept', String(imported.no), ...words], /has no agreed requirement behind it/);

  const other = new Env({ git: false });
  try {
    owner(other, ['init', 'another board']);
    owner(other, ['add', 'sent card', '--c', '[see] sent', '--plain', 'Sent.']);
    other.ok(['send', '1', '--to', path.join(e.base, 'sent.json')]);
  } finally {
    other.cleanup();
  }
  owner(e, ['take', path.join(e.base, 'sent.json')]);
  const taken = e.json(['list', 'cards']).cards.find((c) => c.title === 'sent card');
  if (taken.column === 'ready') wall(taken.no, 'take');
  else refused(e, ['accept', String(taken.no), ...words], /has no agreed requirement behind it/);

  // another board's export moved here keeps a card in Ready as it stood there, and the wall holds it until this board's tree backs it
  const away = new Env({ git: false });
  const dir = path.join(e.base, 'moved');
  try {
    owner(away, ['init', 'a board with no tree']);
    owner(away, ['add', 'a promise there', '--kind', 'requirement', '--plain', 'A promise.', '--c', '[see] kept']);
    owner(away, ['add', 'moved card', '--from', '1', '--c', '[see] moved', '--plain', 'Moved.']);
    away.ok(['requirements', 'export', dir]);
  } finally {
    away.cleanup();
  }
  owner(e, ['requirements', 'import', dir]);
  const moved = e.json(['list', 'cards']).cards.find((c) => c.title === 'moved card');
  wall(moved.no, 'requirements import');

  owner(e, ['add', 'print the footer', '--from', String(req), '--c', '[see] the footer prints', '--plain', 'A footer.']);
  const backed = lastNo(e);
  assert.equal(column(e, backed), 'ready');
  refused(e, ['edit', String(backed), '--unfrom', String(req)], new RegExp(`card ${backed} would be left with no agreed requirement behind it: requirement ${req} is the last agreed requirement it stands under; nothing is recorded`));
  assert.match(e.run(['edit', String(backed), '--unfrom', String(req)]).all, new RegExp(`home ${backed} <requirement>`), 'it names the way to put the replacement first');
}));

test('a fix for a check red on the target is handed out at once with nothing behind it, lands, and stays in Checking until a requirement backs it', withEnv({}, (e) => {
  owner(e, ['init', 'a shop that sells', '--check', 'fast=node -e "process.exit(require(\'fs\').existsSync(\'broken\')?1:0)"']);
  owner(e, ['set', 'runner.worker.cmd', 'node -e 0 {prompt}']);
  const { req } = tree(e);
  owner(e, ['engine', 'on']);
  owner(e, ['engine', 'off']);
  owner(e, ['add', 'the menu', '--from', String(req), '--c', '[run] green', '--plain', 'A menu.', '--area', 'menu']);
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
  assert.equal(column(e, no), 'checking', 'it landed, and waits for a requirement behind it');
  assert.match(e.ok(['show', String(no)]), /an agreed requirement behind it|no agreed requirement behind it/);
  assert.match(e.ok(['accept', String(no), '--under', `${req}.1`, '--note', 'the menu shows the totals', '--line', 'Naprawa trzyma się wymagania.']), new RegExp(`^${no} stands under criterion 1 of requirement ${req}`, 'm'));
  assert.equal(column(e, no), 'done', 'once backed it closes');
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
  owner(e, ['add', 'print the footer bold', '--from', String(busy), '--c', '[see] bold', '--plain', 'Bold.']);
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
  assert.match(e.ok(['next']), new RegExp(`^agreed before the rule and not seen proven: 3 requirements in 2 branches; the lead goes through them a branch at a time, branch ${invoices} \\(invoices\\) first \\(2\\): .*requirements --first-day ${invoices}$`, 'm'));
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
  assert.match(gate, /^not integrated: 2 commits on main that no card brought, since the rule that work stands under a requirement took hold \([0-9a-f]{7} [0-9a-f]{7}\); a card that stands under a requirement adopts them: .*land --here <card> --since [0-9a-f]{12}$/m);

  owner(e, ['add', 'the menu', '--from', String(req), '--c', '[see] a menu', '--plain', 'A menu.', '--area', 'menu']);
  const out = e.ok(['dispatch', String(lastNo(e))]);
  commitFile(wtOf(out), 'menu.txt', 'menu\n', 'menu');
  const landed = e.run(['report', out.match(/^(B\d+) open: /m)[1], '--done', 'all'], { cwd: wtOf(out) }).all;
  assert.match(landed, /^not integrated: 2 commits on main that no card brought/m, 'the next landing names them');

  const since = gate.match(/--since ([0-9a-f]{12})$/m)[1];
  owner(e, ['add', 'adopt the hand work', '--from', String(req), '--c', '[see] adopted', '--plain', 'Adopted.']);
  const adopt = lastNo(e);
  e.ok(['land', '--here', String(adopt), '--since', since]);
  assert.doesNotMatch(e.run(['gate']).all, /not integrated/, 'once a backed card adopts them, nothing is left outside');
}));
