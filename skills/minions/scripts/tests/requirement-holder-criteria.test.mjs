import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';

// taken out of tracing, the board accepts a card under no requirement as before: the holders are under test here
function tree(e) {
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--plain', 'The app makes invoices.', '--c', '[owner] the invoice shows its tax', '--words', 'agreed']);
  e.ok(['add', 'tax per line', '--kind', 'requirement', '--from', '1', '--plain', 'Each line of an invoice shows its tax.', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--done', '--note', 'built to the first text', '--plain', 'Each invoice line shows its tax, so the owner can check it.', '--c', '[see] the line shows the tax']);
}

function land(e, no, file) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, `${no}\n`, `${no}: ${file}`);
  e.ok(['report', `B${e.json(['show', String(no)]).batch.slice(1)}`, '--done', 'all'], { cwd: wt });
  return e.ok(['land', e.json(['show', String(no)]).batch]);
}

test('the owner takes every criterion off a requirement with requirements under it: it holds them, nothing built under it is marked to an earlier text, and the requirement under it is not stale', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  tree(e);
  e.ok(['edit', '1', '--replace-c', '', '--words', 'the owner takes the criterion off']);
  assert.match(e.ok(['show', '1']), /holds 1 agreed requirement/);
  assert.doesNotMatch(e.ok(['show', '3']), /built to the earlier text/);
  assert.doesNotMatch(e.ok(['show', '2']), /requirement: stale/);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['tick', '2', '--words', 'seen']);
  assert.equal(e.json(['show', '1']).stage, 'delivered', 'delivered by what is under it: nobody ticks it');
}));

test('a landing does not put a holder whose criteria were taken off back on the owner\'s list to prove again', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  tree(e);
  e.ok(['edit', '1', '--replace-c', '', '--words', 'the owner takes the criterion off']);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  e.ok(['tick', '2', '--words', 'seen']);
  e.ok(['add', 'the header', '--plain', 'Every page shows a header.', '--c', '[see] ok', '--words', 'w']);
  land(e, 4, 'header.txt');
  const holder = e.json(['show', '1']).id;
  assert.ok(!e.events().some((x) => x.do === 'batch.land' && (x.reprove ?? []).some((r) => r.card === holder)), 'the landing records no mark on the holder');
  assert.equal('reprove' in e.json(['show', '1']).delivery, false, 'nothing under it reads to prove again');
  assert.deepEqual(e.json(['owner']).waiting.filter((x) => x.kind === 'reprove'), [], 'nothing is on his list to prove again');
  assert.equal(e.json(['show', '1']).stage, 'delivered');
}));

test('taking every criterion off a requirement with no requirement under it still marks what was built to its earlier text: only a holder carries what its criteria said', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['trace', 'out', '--words', 'this board traces nothing']);
  e.ok(['add', 'invoices', '--kind', 'requirement', '--plain', 'The app makes invoices.', '--c', '[owner] the invoice shows its tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--done', '--note', 'built', '--plain', 'Each invoice line shows its tax.', '--c', '[see] the line shows the tax']);
  e.ok(['edit', '1', '--replace-c', '', '--words', 'the owner takes the criterion off']);
  assert.match(e.ok(['show', '2']), /^built to the earlier text of requirement 1: someone confirms it holds to the text as it reads now/m);
}));

test('a holder whose plain line changes in the same act is treated as any other change: what was built under it is marked and what is under it turns stale', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  tree(e);
  e.ok(['edit', '1', '--replace-c', '', '--plain', 'Invoices show the tax on every line.', '--words', 'the owner rewords it and takes the criterion off']);
  assert.match(e.ok(['show', '3']), /built to the earlier text of requirement 1/);
  assert.match(e.ok(['show', '2']), /requirement: stale/);
}));

test('an agent\'s proposal to take every criterion off a holder carries the same way once the owner says yes', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  tree(e);
  assert.match(e.ok(['edit', '1', '--replace-c', '']), /^C1 proposed/m);
  e.ok(['change', 'account', 'C1', '2', '--as', 'untouched', '--why', 'it keeps its own criteria']);
  e.ok(['change', 'apply', 'C1', '--words', 'yes']);
  assert.match(e.ok(['show', '1']), /holds 1 agreed requirement/);
  assert.doesNotMatch(e.ok(['show', '3']), /built to the earlier text/);
  assert.doesNotMatch(e.ok(['show', '2']), /requirement: stale/);
}));

test('a finished card under a holder, confirmed to the text its requirement had before, is not marked to an earlier text again when the owner takes every criterion off', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  tree(e);
  e.ok(['edit', '1', '--plain', 'Each invoice shows its tax, rounded.', '--words', 'the owner rewords it']);
  assert.match(e.ok(['show', '3']), /built to the earlier text of requirement 1/);
  e.ok(['confirm', '3', '--note', 'the line still shows the rounded tax', '--by', 'checker']);
  e.ok(['accept', '2', '--words', 'still right']);
  assert.doesNotMatch(e.ok(['show', '3']), /built to the earlier text/);
  e.ok(['edit', '1', '--replace-c', '', '--words', 'the owner takes the criterion off']);
  assert.match(e.ok(['show', '1']), /holds 1 agreed requirement/);
  assert.doesNotMatch(e.ok(['show', '3']), /built to the earlier text/);
  assert.doesNotMatch(e.ok(['show', '2']), /requirement: stale/);
}));
