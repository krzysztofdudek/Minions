import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git } from '../board.mjs';

const PLAIN = 'Only you reach production, so the release waits for you.';

test('the owner\'s own task is never dispatched nor planned, shows under what he does himself, holds the cards after it, and his tick closes it', withEnv({ git: false }, (e) => {
  e.board('g', ['--intake', 'open']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(e.ok(['add', 'deploy to production', '--for', 'owner', '--words', 'I deploy it myself']), /^1 the owner's own task: he does it himself; his tick closes it/m);
  e.ok(['add', 'announce the release', '--result', 'record', '--after', '1', '--c', '[see] sent', '--plain', PLAIN, '--words', 'w']);
  assert.equal(e.json(['show', '1']).column, 'owner');
  const d = e.run(['dispatch', '1', '--here']);
  assert.equal(d.code, 1);
  assert.match(d.err, /card 1 is the owner's own task: he does it himself, and nobody is sent to it/);
  assert.match(d.err, /^try: minions tick 1 --words "…"$/m);
  const next = e.ok(['next']);
  assert.match(next, /^on the owner: 1 task of your own/m);
  assert.doesNotMatch(next, /dispatch 1\b/);
  const state = e.state();
  assert.ok(!state.next.some((x) => x.cards.includes(1)));
  assert.deepEqual(state.own.map((t) => [t.no, t.proposed, t.holds]), [[1, false, [2]]]);
  assert.ok(!state.waiting.some((w) => (w.cards ?? []).includes(1)));
  const owner = e.ok(['owner']);
  assert.match(owner, /^waiting on you\n1\. 1 deploy to production · holds 2 {3}→ when it is done: minions tick 1 --words "…"$/m);
  assert.match(e.ok(['show', '2']), /^blocked by: card 1$/m);
  const done = e.run(['done', '1', '--note', 'deployed']);
  assert.equal(done.code, 1);
  assert.match(done.err, /closing card 1, the owner's own task/);
  assert.match(e.ok(['tick', '1', '--words', 'deployed it']), /^ticked: 1 done: the owner closed his own task$/m);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.doesNotMatch(e.ok(['show', '2']), /blocked by/);
  assert.deepEqual(e.state().own, []);
}));

test('an agent proposes a task for the owner with its plain line and what it is about; it waits as proposed until he takes it or drops it', withEnv({ git: false }, (e) => {
  e.board('g', ['--intake', 'open']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.matter('a task', ['--tag', 'feature:work', '--words', 'w']);
  let bare;
  assert.equal(e.wrote(() => { bare = e.run(['add', 'ask legal', '--for', 'owner', '--plain', PLAIN]); }), false, 'nothing is filed');
  assert.equal(bare.code, 1);
  assert.match(bare.err, /a task for the owner that an agent proposes says what it is about/);
  assert.match(e.run(['add', 'ask legal', '--for', 'owner', '--related', '1']).err, /needs a plain line for the owner/);
  assert.match(e.ok(['add', 'ask legal', '--for', 'owner', '--plain', PLAIN, '--related', '1']), /^2 the owner's own task, proposed by lead: it waits for him to take it \(minions accept 2 --words "…"\) or drop it$/m);
  e.ok(['add', 'call the bank', '--for', 'owner', '--plain', PLAIN, '--why', 'the account']);
  assert.equal(e.json(['show', '2']).column, 'owner');
  assert.match(e.ok(['owner']), /^\d+\. 2 ask legal \(proposed by lead\) {3}→ take it: minions accept 2 --words "…" · not yours: minions drop 2 --why "…" --words "…"\n {3}Only you reach production/m);
  assert.equal(e.wrote(() => assert.equal(e.run(['drop', '3', '--why', 'no']).code, 1)), false, 'a task proposed to him is dropped only with his words, by the lead too');
  e.ok(['drop', '3', '--why', 'no', '--words', 'not mine']);
  assert.equal(e.json(['show', '3']).mark.words, 'not mine');
  e.ok(['accept', '2', '--words', 'I take it']);
  const t = e.state().own;
  assert.deepEqual(t.map((x) => [x.no, x.proposed, x.related]), [[2, false, [1]]]);
}));

test('a card needs what this machine reaches: the machine says so in its own local settings, dispatch refuses and the moves and the engine\'s plan name what is missing', withEnv({ git: false }, (e) => {
  e.board('g');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.matter('run on the test machine', ['--tag', 'feature:work', '--needs', 'test-vm', '--needs', 'vpn', '--c', '[see] ok', '--words', 'w']);
  assert.match(e.ok(['show', '1']), /^needs: test-vm \(this machine cannot reach it\), vpn \(this machine cannot reach it\)$/m);
  const d = e.run(['dispatch', '1', '--here']);
  assert.equal(d.code, 1);
  assert.match(d.err, /this machine cannot reach test-vm, vpn: card 1 stays in Ready/);
  assert.match(d.err, /say so: minions reach test-vm vpn$/m);
  assert.match(e.ok(['next']), /card 1 stays in Ready: it needs test-vm and vpn, which this machine cannot reach +→ minions reach test-vm vpn/);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'a runner']);
  e.ok(['engine', 'on', '--words', 'on']);
  assert.equal(e.state().next.find((x) => x.cards.includes(1)).waits, 'a machine that reaches test-vm and vpn');
  e.ok(['engine', 'off', '--why', 'by hand']);
  assert.equal(e.wrote(() => { assert.match(e.ok(['reach', 'test-vm']), /^this machine reaches: test-vm$/m); }), false, 'what a machine reaches is not written into the record');
  assert.match(e.ok(['next']), /it needs vpn, which this machine cannot reach/);
  assert.equal(e.wrote(() => e.ok(['reach', 'vpn'])), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'reach.json'), 'utf8')).reach, ['test-vm', 'vpn']);
  assert.match(e.ok(['next']), /dispatch 1/);
  assert.match(e.ok(['dispatch', '1', '--here']), /^B1 open/m);
  e.ok(['reach', '--drop', 'vpn']);
  assert.match(e.ok(['reach']), /^this machine reaches: test-vm$/m);
  assert.match(e.run(['add', 'bad', '--result', 'record', '--needs', 'a b/c', '--words', 'w']).err, /a need is one word/);
}));

test('a card this machine cannot reach is not started or landed here, work in place, edits of cards in work and an agent filing an owner\'s task done are refused', withEnv({}, (a) => {
  a.board('the product');
  a.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  a.ok(['add', '--tag', 'feature:work', 'sign the release', '--for', 'owner', '--c', '[see] signed', '--words', 'I do it']);
  const importCard = a.card('import on the test machine', '[see] ok', ['--tag', 'feature:work', '--needs', 'test-vm']);
  const analysis = a.matter('analyse the import', ['--tag', 'feature:work', '--on', 'main', '--c', '[see] ok']);
  assert.equal(a.json(['show', '1']).column, 'owner');
  assert.match(a.run(['dispatch', String(importCard), '--here']).err, /this machine cannot reach test-vm/);
  assert.match(a.ok(['show', String(analysis)]), /^result: record from main$/m);
  assert.match(a.run(['land', '--here', String(importCard)]).err, /this machine cannot reach test-vm: card \d+ is not landed here/);
  const page = a.matter('a page', ['--tag', 'feature:work', '--result', 'show', '--c', '[see] ok', '--plain', PLAIN]);
  a.ok(['dispatch', String(page), '--here']);
  assert.match(a.run(['edit', String(page), '--needs', 'test-vm', '--words', 'w']).err, /card \d+ is in work in B1: what it needs changes only out of a batch/);
  assert.match(a.run(['edit', String(page), '--result', 'record', '--words', 'w']).err, /card \d+ is in work in B1: where its result goes changes only out of a batch/);
  assert.match(a.run(['add', 'call the bank', '--for', 'owner', '--plain', PLAIN, '--why', 'the account', '--done']).err, /a task for the owner is closed only by his words/);
}));
