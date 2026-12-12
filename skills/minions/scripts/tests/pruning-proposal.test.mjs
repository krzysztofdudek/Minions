import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const TEXT = ['Invoices', 'Every invoice shows the tax.', 'Invoices go out on paper.', 'Invoices go out by e-mail.', 'Prices are in euro.'].join('\n');

function copy(e, ref, text, more = []) {
  const file = path.join(e.dir, `copy-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(file, text);
  try {
    return e.ok(['source', ref, '--file', file, ...more]);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

// requirement 1 shows the tax, requirement 2 is the paper invoices, card 3 hangs under requirement 2
function tree(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'invoices on paper', '--kind', 'requirement', '--plain', 'Customers get their invoices on paper.', '--words', 'agreed']);
  e.ok(['add', 'a paper invoice total', '--from', '2', '--c', '[see] shown', '--words', 'w']);
  copy(e, 'confluence:Billing', TEXT, ['--day', '2026-12-01']);
}

test('a pruning filed without the owner\'s words is a proposal: it prunes nothing, its quoted lines read proposed, and his words put it in force so the lines read pruned', withEnv({ git: false }, (e) => {
  tree(e);
  const filed = e.ok(['prune', '--branch', '2', 'invoices on paper', '--why', 'every customer gets them by e-mail']);
  assert.match(filed, /^X1 proposed: requirement 2 \(invoices on paper\) is out, and everything under it: invoices on paper · why: every customer gets them by e-mail$/m);
  assert.match(filed, /^it prunes nothing until the owner's words put it in force: .*prune X1 --words "…"; or drop it: .*prune drop X1 --why "…" --words "…"$/m);
  assert.match(filed, /^would reach 2 cards once it is in force: 2 3$/m);

  const shown = e.json(['show', 'X1']);
  assert.deepEqual([shown.proposed, shown.inForce], [true, false]);
  assert.equal(shown.proposal.by, shown.by, 'whoever filed it is on record as the proposer');
  assert.deepEqual(e.json(['show', '3']).pruned, [], 'a proposal prunes nothing');
  assert.equal(e.json(['show', '2']).stage, 'agreed');
  assert.doesNotMatch(e.ok(['show', '3']), /blocked by/);
  assert.deepEqual(e.json(['list', 'prunings']).prunings.map((p) => [p.label, p.proposed, p.inForce]), [['X1', true, false]]);
  assert.match(e.ok(['next']), /^\d+\. X1 waits: proposed prune of invoices on paper/m);

  e.ok(['quote', 'X1', 'confluence:Billing#3,4']);
  assert.deepEqual(e.json(['show', 'source', 'confluence:Billing']).lines.map((l) => [l.no, l.state, l.by]), [[1, 'not decomposed yet', []], [2, 'not decomposed yet', []], [3, 'proposed', ['X1']], [4, 'proposed', ['X1']], [5, 'not decomposed yet', []]]);
  assert.match(e.ok(['show', 'source', 'confluence:Billing']), /^source confluence:Billing · the copy of 2026-12-01 · 0 quoted · 0 pruned · 2 proposed · 0 context · 3 not decomposed yet$/m);
  assert.match(e.ok(['show', 'X1']), /^quotes: confluence:Billing, lines 3-4 of the copy of 2026-12-01$/m);

  const owner = e.json(['owner']).waiting.find((x) => x.name === 'X1');
  assert.equal(owner.kind, 'change');
  assert.deepEqual(owner.say.map((s) => s.said), ['X1: yes', 'X1: drop', 'X1: later']);
  assert.match(owner.line, /^X1 · proposed prune: invoices on paper · touches /);
  assert.match(e.ok(['owner']), /^\d\. X1 {3}→ .*prune X1 --words "…"\n {3}A proposal to leave something out of a requirement you agreed: Customers get their invoices on paper\.\n {3}What would be left out: invoices on paper\.\n {3}The reason: every customer gets them by e-mail\.\n {3}It reaches 1 requirement\.$/m);
  assert.match(e.ok(['owner']), /^ {3}or drop it: .*prune drop X1 --why "…" --words "…"$/m);
  assert.match(e.ok(['owner']), /^ {3}he answers an agent with: X1: yes · X1: drop · X1: later$/m);

  assert.match(e.run(['prune', 'X1']).err, /putting X1 in force is the owner's: it needs his exact words/);
  assert.match(e.run(['prune', 'X1', 'extra', '--words', 'tak']).err, /prune X1 takes only the owner's words/);
  assert.match(e.run(['prune', 'lift', 'X1', '--words', 'tak']).err, /X1 is a proposal and not in force, so there is nothing to lift/);

  assert.match(e.ok(['prune', 'X1', '--words', 'papieru nie wysyłamy']), /^X1 in force: requirement 2 \(invoices on paper\) is out, and everything under it: invoices on paper$/m);
  assert.match(e.run(['prune', 'X1', '--words', 'again']).err, /X1 is in force already/);
  const x1 = e.json(['show', 'X1']);
  assert.deepEqual([x1.proposed, x1.inForce, x1.by, x1.words], [false, true, 'owner', 'papieru nie wysyłamy']);
  assert.deepEqual(e.json(['show', '3']).pruned, ['X1']);
  assert.deepEqual(e.json(['show', 'source', 'confluence:Billing']).lines.filter((l) => l.no >= 3 && l.no <= 4).map((l) => [l.state, l.by]), [['pruned', ['X1']], ['pruned', ['X1']]]);
  assert.deepEqual(e.json(['show', 'source', 'confluence:Billing']).counts, { quoted: 0, pruned: 2, proposed: 0, context: 0, 'not decomposed yet': 3 });
  assert.deepEqual(e.json(['owner']).waiting.filter((x) => x.name === 'X1'), [], 'his words answered it: it is no longer waiting');
  assert.equal(e.events().filter((x) => x.do === 'prune.accept').length, 1);
}));

test('a proposal the session drops holds nothing: its quoted lines are not decomposed yet again, and it cannot be put in force or quoted onto afterwards', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['prune', '2', 'paper invoices', '--why', 'the client sends them by e-mail']);
  e.ok(['quote', 'X1', 'confluence:Billing#3']);
  assert.equal(e.json(['show', 'source', 'confluence:Billing']).lines.find((l) => l.no === 3).state, 'proposed');
  assert.match(e.ok(['show', 'X1']), /^X1 · proposed situation: paper invoices$/m);

  assert.match(e.ok(['prune', 'drop', 'X1', '--why', 'the client sends them by e-mail after all', '--words', 'nie, papier zostaje']), /^X1 dropped: nothing is pruned by it, and the lines quoted onto it hold nothing now$/m);
  assert.equal(e.json(['show', 'source', 'confluence:Billing']).lines.find((l) => l.no === 3).state, 'not decomposed yet');
  assert.deepEqual(e.json(['show', 'source', 'confluence:Billing']).counts, { quoted: 0, pruned: 0, proposed: 0, context: 0, 'not decomposed yet': 5 });
  const dropped = e.json(['show', 'X1']);
  assert.deepEqual([dropped.proposed, dropped.inForce, dropped.dropped.why], [false, false, 'the client sends them by e-mail after all']);
  assert.match(e.ok(['show', 'X1']), /^dropped by .* on .*: the client sends them by e-mail after all$/m);
  assert.deepEqual(e.json(['list', 'prunings']).prunings, []);
  assert.deepEqual(e.json(['owner']).waiting.filter((x) => x.name === 'X1'), []);
  assert.doesNotMatch(e.ok(['next']), /X1 waits/);

  assert.match(e.run(['prune', 'X1', '--words', 'tak']).err, /X1 is dropped: it holds nothing and cannot be put in force/);
  assert.match(e.run(['prune', 'drop', 'X1', '--why', 'again']).err, /X1 is dropped already/);
  assert.match(e.run(['quote', 'X1', 'confluence:Billing#3']).err, /X1 is dropped: it holds nothing any more/);
  assert.equal(e.events().filter((x) => x.do === 'prune.drop').length, 1);
}));

test('a proposal the owner puts off with later leaves For you until its day, and comes back with later --back', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['prune', '--branch', '2', 'invoices on paper', '--why', 'every customer gets them by e-mail']);
  assert.match(e.ok(['owner']), /^\d\. X1 {3}→ .*\n {3}A proposal to leave something out of a requirement you agreed: Customers get their invoices on paper\.\n {3}What would be left out: invoices on paper\.\n {3}The reason: every customer gets them by e-mail\.$/m);

  assert.match(e.ok(['later', 'X1', '--words', 'później']), /^X1 put off until \d{4}-\d{2}-\d{2}: it leaves your list until then$/m);
  assert.deepEqual(e.json(['owner']).waiting.filter((x) => x.name === 'X1'), [], 'put off, it is off For you');
  assert.deepEqual(e.json(['owner']).later.map((x) => x.label), ['X1']);
  assert.deepEqual([e.json(['show', 'X1']).proposed, e.json(['show', 'X1']).inForce], [true, false], 'putting it off puts nothing in force');

  assert.match(e.ok(['later', 'X1', '--back', '--words', 'wracamy']), /^X1 is back on your list$/m);
  assert.deepEqual(e.json(['owner']).waiting.filter((x) => x.name === 'X1').map((x) => x.say.map((s) => s.said)), [['X1: yes', 'X1: drop', 'X1: later']]);
  assert.deepEqual(e.json(['owner']).later, []);
}));

test('the owner\'s words on a drop of a proposal read back in show and in its JSON', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['prune', '2', 'paper invoices', '--why', 'the client sends them by e-mail']);
  assert.match(e.ok(['prune', 'drop', 'X1', '--why', 'the client sends them by e-mail after all', '--words', 'nie, papier zostaje']), /^X1 dropped: nothing is pruned by it, and the lines quoted onto it hold nothing now$/m);
  assert.match(e.ok(['show', 'X1']), /^dropped by owner \("nie, papier zostaje"\) on \d{4}-\d{2}-\d{2}: the client sends them by e-mail after all$/m);
  assert.equal(e.json(['show', 'X1']).dropped.words, 'nie, papier zostaje');
}));

test('a session drops a proposal another agent filed only with the owner\'s words, and they read back', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['prune', '2', 'paper invoices', '--why', 'the client sends them by e-mail'], { env: { MINIONS_BY: 'analyst-7' } });
  assert.match(e.run(['prune', 'drop', 'X1', '--why', 'the client sends them by e-mail after all'], { env: { MINIONS_BY: 'lead' } }).err, /dropping X1, proposed by analyst-7, is the owner's call: it needs his exact words/);
  assert.equal(e.json(['show', 'X1']).proposed, true);
  assert.match(e.ok(['prune', 'drop', 'X1', '--why', 'the client sends them by e-mail after all', '--words', 'nie, papier zostaje'], { env: { MINIONS_BY: 'lead' } }), /^X1 dropped: nothing is pruned by it, and the lines quoted onto it hold nothing now$/m);
  assert.match(e.ok(['show', 'X1']), /^dropped by owner \("nie, papier zostaje"\) on \d{4}-\d{2}-\d{2}: the client sends them by e-mail after all$/m);
  assert.equal(e.json(['show', 'X1']).dropped.words, 'nie, papier zostaje');
}));

test('a proposal is dropped only with the owner\'s words, also when its own proposer, the session or the lead drops it', withEnv({ git: false }, (e) => {
  tree(e);
  e.ok(['prune', '2', 'paper invoices', '--why', 'the client sends them by e-mail'], { env: { MINIONS_BY: 'analyst-7' } });
  assert.match(e.run(['prune', 'drop', 'X1', '--why', 'not needed after all'], { env: { MINIONS_BY: 'analyst-7' } }).err, /dropping X1, proposed by analyst-7, is the owner's call: it needs his exact words/);
  assert.match(e.run(['prune', 'drop', 'X1', '--why', 'not needed after all']).err, /dropping X1, proposed by analyst-7, is the owner's call: it needs his exact words/);
  assert.match(e.run(['prune', 'drop', 'X1', '--why', 'not needed after all'], { env: { MINIONS_BY: 'lead' } }).err, /dropping X1, proposed by analyst-7, is the owner's call: it needs his exact words/);
  assert.equal(e.json(['show', 'X1']).proposed, true);
  assert.match(e.ok(['prune', 'drop', 'X1', '--why', 'not needed after all', '--words', 'nie, papier zostaje'], { env: { MINIONS_BY: 'analyst-7' } }), /^X1 dropped: nothing is pruned by it, and the lines quoted onto it hold nothing now$/m);
  assert.match(e.ok(['show', 'X1']), /^dropped by owner \("nie, papier zostaje"\) on \d{4}-\d{2}-\d{2}: not needed after all$/m);
  assert.deepEqual([e.json(['show', 'X1']).dropped.by, e.json(['show', 'X1']).dropped.words, e.json(['show', 'X1']).dropped.withdrawn], ['owner', 'nie, papier zostaje', false]);
}));
