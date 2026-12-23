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

test('a card with no agreed requirement behind it is held at the hand-out, whoever accepted it: dispatch refuses it and the engine reads it held; it is still closed like any other, cards in work finish as they are, and requirements counts both as worked without one', withEnv({}, (e) => {
  owner(e, ['init', 'a shop that sells']);
  owner(e, ['set', 'engine.tags', 'rel']);
  const held = early(e, 'held card');
  const working = early(e, 'working card');
  const out = e.ok(['dispatch', String(working)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  tree(e);

  assert.equal(column(e, held), 'ready');
  assert.match(e.ok(['show', String(held)]), HELD);
  const b = ctxOf(e).board();
  assert.ok(b.blocked(b.cardOf(String(held))), 'the lead and the engine read it held');
  assert.ok(!proposals(b, { every: true }).some((x) => x.cards.some((c) => c.no === held)), 'the engine proposes no batch with it');
  refused(e, ['dispatch', String(held)], new RegExp(`card ${held} has no agreed requirement behind it: .*the owner's words alone take no card there: it stays in Ready; nothing is recorded`));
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
  owner(e, ['init', 'a shop that sells']);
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
  const { req } = tree(e);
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

  // a clone on an older tool wrote an acceptance the door would refuse; the sync brings its lines in as they are
  const older = [
    { id: 'older.1', n: 9001, at: '2026-12-01T00:00:00.000Z', by: 'lead', do: 'card.add', no: 90, title: 'synced card', criteria: [{ text: 'synced', by: 'see' }], kind: 'task', tags: [], after: [], caused_by: [], rank: 90 },
    { id: 'older.2', n: 9002, at: '2026-12-01T00:00:01.000Z', by: 'lead', do: 'card.accept', cards: ['older.1'], note: 'taken in by an older tool' },
  ];
  fs.writeFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), older.map((x) => `${JSON.stringify(x)}\n`).join(''));
  wall(90, 'a sync from an older tool');

  // another board's export moved here keeps a card in Ready as it stood there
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

  e.older(['add', 'print the footer', '--from', String(req), '--c', '[see] the footer prints', '--plain', 'A footer.']);
  const backed = lastNo(e);
  if (column(e, backed) !== 'ready') e.ok(['accept', String(backed), '--note', 'it builds the invoices', '--line', 'Stopka.']);
  assert.equal(column(e, backed), 'ready');
  refused(e, ['edit', String(backed), '--unfrom', String(req)], new RegExp(`card ${backed} would be left with no agreed requirement behind it: requirement ${req} is the last agreed requirement it stands under; nothing is recorded`));
  assert.match(e.run(['edit', String(backed), '--unfrom', String(req)]).all, new RegExp(`home ${backed} <requirement>`), 'it names the way to put the replacement first');
}));
