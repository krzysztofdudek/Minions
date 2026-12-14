import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Env, withEnv, git, commitFile, wtOf } from './helpers.mjs';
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
  const { top, req } = tree(e);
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

  const dir = path.join(e.base, 'tree');
  e.ok(['requirements', 'export', dir]);
  fs.writeFileSync(path.join(dir, 'refunds.md'), ['---', 'title: refunds are paid back', `parent: ${top}`, '---', '', '## For the owner', '', 'Money comes back.', '', '## Criteria', '', '- [see] a refund is paid back', ''].join('\n'));
  e.ok(['requirements', 'import', dir]);
  const leaf = e.json(['list', 'cards']).cards.find((c) => c.title === 'refunds are paid back');
  owner(e, ['add', 'pay refunds', '--c', '[see] paid', '--plain', 'Refunds.', '--from', String(leaf.no)]);
  assert.equal(column(e, lastNo(e)), 'ideas', 'a requirement an import brings is not agreed, so it backs nothing');

  owner(e, ['add', 'print the footer', '--from', String(req), '--c', '[see] the footer prints', '--plain', 'A footer.']);
  const backed = lastNo(e);
  assert.equal(column(e, backed), 'ready');
  refused(e, ['edit', String(backed), '--unfrom', String(req)], new RegExp(`card ${backed} would be left with no agreed requirement behind it: requirement ${req} is the last agreed requirement it stands under; nothing is recorded`));
  assert.match(e.run(['edit', String(backed), '--unfrom', String(req)]).all, new RegExp(`home ${backed} <requirement>`), 'it names the way to put the replacement first');
}));

test('a fix for a check red on the target is handed out at once with nothing behind it, lands, and stays in Checking until a requirement backs it', withEnv({}, (e) => {
  owner(e, ['init', 'a shop that sells', '--check', 'fast=node -e "process.exit(require(\'fs\').existsSync(\'broken\')?1:0)"']);
  const { req } = tree(e);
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
