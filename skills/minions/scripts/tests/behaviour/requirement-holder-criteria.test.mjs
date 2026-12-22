import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';

// 1 holds 2; card 3 is work of 2, done; the holders are under test here
function tree(e) {
  e.ok(['add', 'invoices', '--kind', 'requirement', '--plain', 'The app makes invoices.', '--c', '[owner] the invoice shows its tax', '--words', 'agreed']);
  e.ok(['add', 'tax per line', '--kind', 'requirement', '--from', '1', '--plain', 'Each line of an invoice shows its tax.', '--c', '[owner] the tax is right', '--words', 'agreed']);
  e.ok(['add', '--under', '2.1', '--done', '--note', 'built to the first text']);
}

function land(e, no, file) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, `${no}\n`, `${no}: ${file}`);
  e.ok(['report', `B${e.json(['show', String(no)]).batch.slice(1)}`, '--done', 'all'], { cwd: wt });
  return e.ok(['land', e.json(['show', String(no)]).batch]);
}

test('the owner takes every criterion off a requirement with requirements under it: it holds them, and the requirement under it is not stale', withEnv({ git: false }, (e) => {
  e.board('g');
  tree(e);
  e.ok(['edit', '1', '--replace-c', '', '--words', 'the owner takes the criterion off']);
  assert.match(e.ok(['show', '1']), /holds 1 agreed requirement/);
  assert.doesNotMatch(e.ok(['show', '2']), /requirement: stale/);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['tick', '2', '--words', 'seen']);
  assert.equal(e.json(['show', '1']).stage, 'delivered', 'delivered by what is under it: nobody ticks it');
}));

test('a landing does not put a holder whose criteria were taken off back on the owner\'s list to prove again', withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  tree(e);
  e.ok(['edit', '1', '--replace-c', '', '--words', 'the owner takes the criterion off']);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['tick', '2', '--words', 'seen']);
  e.ok(['add', '--under', '2.1', '--again', '--words', 'w']);
  land(e, 4, 'header.txt');
  assert.equal('reprove' in e.json(['show', e.json(['show', '4']).batch]).landed, false, 'the landing records no mark on the holder');
  assert.equal('reprove' in e.json(['show', '1']).delivery, false, 'nothing under it reads to prove again');
  assert.deepEqual(e.json(['owner']).waiting.filter((x) => x.kind === 'reprove'), [], 'nothing is on his list to prove again');
  assert.equal(e.json(['show', '1']).stage, 'delivered');
}));

test('a holder whose plain line changes in the same act is treated as any other change: what is under it turns stale', withEnv({ git: false }, (e) => {
  e.board('g');
  tree(e);
  e.ok(['edit', '1', '--replace-c', '', '--plain', 'Invoices show the tax on every line.', '--words', 'the owner rewords it and takes the criterion off']);
  assert.match(e.ok(['show', '2']), /requirement: stale/);
}));

test('an agent\'s proposal to take every criterion off a holder carries the same way once the owner says yes', withEnv({ git: false }, (e) => {
  e.board('g');
  tree(e);
  assert.match(e.ok(['edit', '1', '--replace-c', '']), /^C1 proposed/m);
  e.ok(['change', 'account', 'C1', '2', '--as', 'untouched', '--why', 'it keeps its own criteria']);
  e.ok(['change', 'apply', 'C1', '--words', 'yes']);
  assert.match(e.ok(['show', '1']), /holds 1 agreed requirement/);
  assert.doesNotMatch(e.ok(['show', '2']), /requirement: stale/);
}));
