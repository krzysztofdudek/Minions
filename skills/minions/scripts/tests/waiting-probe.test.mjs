import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, commitFile, withEnv } from './helpers.mjs';
import { openLead } from '../lib/briefs.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

const setup = (e) => e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

function land(e, card, batch, file) {
  e.ok(['add', `card ${card}`, '--c', '[run] green', '--area', `a${card}`, '--words', 'w']);
  e.ok(['dispatch', String(card)]);
  const wt = e.json(['show', batch]).worktree;
  commitFile(wt, file, 'x\n', `${card}: ${file}`);
  return e.ok(['report', batch, '--done', 'all'], { cwd: wt });
}

const column = (e, card) => e.json(['show', String(card)]).column;

const libCtx = (e) => {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
};

test('a probe added to a done card with --at runs on the target at once and the card stays done when it is green', withEnv({}, (e) => {
  setup(e);
  const before = git(e.dir, 'rev-parse', 'main');
  land(e, 1, 'B1', 'fix.txt');
  const out = e.ok(['probe', '1', has('fix.txt'), '--at', before]);
  assert.match(out, /^P1 of card 1 on main: green \(R\d+\) · card 1 is in done$/m);
  assert.equal(column(e, 1), 'done');
  assert.match(e.ok(['health']), /probes: 1 standing, 1 green at the tip/);
}));

test('a probe red on the target when added to a done card runs again at later landings and the card is done once it is green', withEnv({}, (e) => {
  setup(e);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['probe', '1', has('later.txt')]);
  assert.equal(column(e, 1), 'checking');
  assert.match(land(e, 2, 'B2', 'other.txt'), /^P1 of card 1 on main: RED \(R\d+\) · card 1 is in checking$/m);
  assert.equal(column(e, 2), 'done');
  assert.match(land(e, 3, 'B3', 'later.txt'), /^P1 of card 1 on main: green \(R\d+\) · card 1 is in done$/m);
  assert.equal(column(e, 1), 'done');
}));

test('gate runs the probe a finished card waits on and counts the card by the result', withEnv({}, (e) => {
  setup(e);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['probe', '1', has('hand.txt')]);
  assert.match(e.run(['gate']).out, /open: 1 checking/);
  commitFile(e.dir, 'hand.txt', 'x\n', 'by hand');
  assert.doesNotMatch(e.run(['gate']).out, /open: /);
  assert.equal(column(e, 1), 'done');
}));

test('with land.probes set to batch a landing leaves the probe of a finished card to the gate', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'land.probes', 'batch', '--words', 'w']);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['probe', '1', has('later.txt')]);
  assert.doesNotMatch(land(e, 2, 'B2', 'later.txt'), /^P1 of card 1/m);
  assert.equal(column(e, 1), 'checking');
  e.run(['gate']);
  assert.equal(column(e, 1), 'done');
}));

test('a probe added to a card whose result was recorded is refused, and one an older record holds never keeps the card from done', withEnv({}, (e) => {
  setup(e);
  const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
  e.ok(['add', 'analyse the flow', '--result', 'record', '--c', '[see] read', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'the document', doc: '# The flow' } } }) });
  const late = e.run(['probe', '1', has('never.txt')]);
  assert.equal(late.code, 1);
  assert.match(late.err, /card 1's result was recorded, not merged: no run could ever count for a probe added now/);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  const dir = path.join(e.dir, '.minions', 'events');
  const file = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()[0];
  const writer = path.basename(file, '.jsonl');
  const last = e.events().filter((x) => x.id.startsWith(`${writer}.`)).at(-1);
  fs.appendFileSync(path.join(dir, file), JSON.stringify({ id: `${writer}.${last.n + 1}`, n: last.n + 1, at: '2026-12-01T10:00:00Z', by: 'lead', do: 'probe.add', no: 1, card: e.events().find((x) => x.do === 'card.add').id, cmd: has('never.txt'), files: [] }) + '\n');
  e.ok(['see', '1', '--note', 'read it', '--by', 'tester']);
  assert.equal(column(e, 1), 'done');
}));

test('lead --made names a card that moved from checking to done during its call, and refuses a card that has not moved', withEnv({}, (e) => {
  setup(e);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['probe', '1', has('hand.txt')]);
  assert.equal(column(e, 1), 'checking');
  const call = openLead(libCtx(e), 'plain', e.events().find((x) => x.do === 'card.add').id);
  const early = e.run(['lead', `L${call.no}`, '--made', '1', '--note', 'not yet']);
  assert.equal(early.code, 1);
  assert.match(early.all, /1 was not written or changed since L1 opened/);
  commitFile(e.dir, 'hand.txt', 'x\n', 'by hand');
  e.run(['gate']);
  assert.equal(column(e, 1), 'done');
  assert.match(e.ok(['lead', `L${call.no}`, '--made', '1', '--note', 'its probe is green now']), /^L1 closed: card 1 holds the outcome · its probe is green now$/m);
}));
