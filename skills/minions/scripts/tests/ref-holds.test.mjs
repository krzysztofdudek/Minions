import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, git, commitFile, parts } from './helpers.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
}

function worked(e, id, file) {
  e.ok(['dispatch', id]);
  const batch = e.json(['show', `B${e.events().filter((x) => x.do === 'batch.open').length}`]);
  commitFile(batch.worktree, file, '1\n', `${id}: ${file}`);
  return batch;
}

test('a question on a reference holds every card that carries it, those filed later too, until it is answered', withEnv({}, (e) => {
  board(e);
  assert.match(e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: 'jira:A-1' })]), /^Q1 asked to the owner: holds jira:A-1 \(no card yet\)$/m);
  e.ok(['add', 'one', '--c', '[run] green', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[run] green', '--ref', 'jira:B-2', '--words', 'w']);
  const refused = e.run(['dispatch', '1']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /card 1 is blocked by Q1/);
  e.ok(['dispatch', '2']);
  assert.match(e.ok(['show', 'Q1']), /^holds: jira:A-1 card 1$/m);
  assert.match(e.ok(['owner']), /holds jira:A-1 card 1 {3}→/);
  assert.match(e.ok(['answer', 'Q1', 'no', '--words', 'no']), /cards 1 free/);
  e.ok(['dispatch', '1', '--force']);
}));

test('a question asked while a batch is in work stops it from being merged, on its reference or on its card, and the answer lets it land', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'one', '--c', '[run] green', '--ref', 'jira:A-1', '--words', 'w']);
  const batch = worked(e, '1', 'a.txt');
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: 'jira:A-1' })]);
  const before = git(e.dir, 'rev-parse', 'main');
  const reported = e.ok(['report', 'B1', '--done', 'all'], { cwd: batch.worktree });
  assert.match(reported, /B1 reported, not landed: card 1 is held by Q1/);
  assert.equal(git(e.dir, 'rev-parse', 'main'), before);
  const land = e.run(['land', 'B1']);
  assert.equal(land.code, 1);
  assert.match(land.err, /B1 not landed: card 1 is held by Q1/);
  assert.match(e.ok(['next']), /B1 waits: card 1 is held by Q1, so it is not merged/);
  e.ok(['ask', 'Is the wording right?', ...parts({ blocks: '1' })]);
  e.ok(['answer', 'Q1', 'go', '--words', 'go']);
  assert.match(e.run(['land', 'B1']).err, /card 1 is held by Q2/);
  e.ok(['answer', 'Q2', 'yes', '--words', 'yes']);
  assert.match(e.ok(['land', 'B1']), /B1 landed/);
  assert.notEqual(git(e.dir, 'rev-parse', 'main'), before);
}));

test('a card goes out under one reference, and the cards that would go out under none or two are one move for whoever leads the board', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'no board of references yet', '--c', '[see] ok', '--words', 'w']);
  assert.match(e.ok(['owner']), /^waiting on you: nothing$/m);
  e.ok(['add', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[see] ok', '--ref', 'jira:A-1', '--ref', 'jira:A-2', '--words', 'w']);
  e.ok(['add', 'chosen', '--c', '[see] ok', '--ref', 'jira:A-1', '--ref', 'meet:x', '--out', 'jira:A-1', '--words', 'w']);

  const items = () => e.json(['board']).settle.filter((w) => w.kind === 'refs');
  assert.deepEqual(items().map((w) => w.cards), [[1, 3]]);
  assert.match(e.ok(['owner']), /^waiting on you: nothing$/m);
  assert.deepEqual(e.json(['board']).waiting, []);
  assert.match(e.ok(['next']), /\d\. 2 cards would go out under no reference or under two: 1 3: settle it, or write it up for the owner → minions ask .* --blocks 1,3$/m);
  assert.match(e.ok(['show', '2']), /^goes out under: jira:A-1$/m);
  assert.match(e.ok(['show', '4']), /^goes out under: jira:A-1$/m);
  assert.match(e.ok(['show', '3']), /^goes out under: not chosen/m);

  const wrong = e.run(['edit', '3', '--out', 'jira:Z-9']);
  assert.equal(wrong.code, 1);
  assert.match(wrong.err, /is not one of them/);
  e.ok(['edit', '3', '--out', 'jira:A-2']);
  e.ok(['edit', '1', '--ref', 'jira:A-3']);
  assert.deepEqual(items(), []);
  e.ok(['edit', '3', '--replace-ref', 'jira:A-1', '--replace-ref', 'meet:x']);
  assert.deepEqual(items().map((w) => w.cards), [[3]], 'a choice that is no longer one of the references counts for nothing');
}));

test('a record written before questions held references and cards named one reads as before', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: '1' })]);
  const asked = e.events().find((x) => x.do === 'question');
  assert.equal(asked.refs, undefined);
  assert.equal(e.events().find((x) => x.do === 'card.add').out, undefined);
  assert.match(e.ok(['show', 'Q1']), /^holds: card 1$/m);
  assert.match(e.ok(['show', '1']), /^goes out under: jira:A-1$/m);
}));

test('with deliver pr the reference a card goes out under is its request: a card with two may share a pull request once one of them is chosen', withEnv({}, (e) => {
  board(e);
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  e.ok(['add', 'one', '--c', '[run] green', '--area', 'a', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[run] green', '--area', 'a', '--ref', 'jira:A-1', '--ref', 'meet:x', '--words', 'w']);
  assert.match(e.run(['dispatch', '1,2']).err, /these cards are of 2/);
  e.ok(['edit', '2', '--out', 'jira:A-1']);
  assert.match(e.ok(['dispatch', '1,2']), /^B1 open/m);
}));

test('with deliver pr a held pull request is not offered to the owner to merge, and a visit that merges is told not to', withEnv({}, (e) => {
  board(e);
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  e.ok(['add', 'one', '--c', '[run] green', '--ref', 'jira:A-1', '--words', 'w']);
  const batch = worked(e, '1', 'a.txt');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: batch.worktree });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1'], { cwd: batch.worktree });
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: 'jira:A-1' })]);
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes'], { cwd: batch.worktree });
  assert.equal(e.json(['owner']).waiting.filter((w) => w.kind === 'merge').length, 0);
  assert.doesNotMatch(e.ok(['owner']), /B1 can be merged/);
  e.ok(['set', 'merge.by', 'worker', '--words', 'the worker merges']);
  const visit = e.ok(['visit', 'B1'], { cwd: batch.worktree });
  assert.match(visit, /^6\. Never merge it: card 1 is held by Q1 \("Should this wait for the bank\?"\)/m);
  e.ok(['answer', 'Q1', 'go', '--words', 'go']);
  assert.match(e.ok(['visit', 'B1'], { cwd: batch.worktree }), /^6\. Merge it only when the forge reports that it can be merged/m);
}));

test('a question with --blocks tag:<t> holds the cards of that series, beside the references it names', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'login form', '--c', '[run] green', '--tag', 'auth', '--words', 'w']);
  e.ok(['add', 'logout', '--c', '[run] green', '--tag', 'auth', '--words', 'w']);
  e.ok(['add', 'pay', '--c', '[run] green', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['add', 'other', '--c', '[run] green', '--words', 'w']);
  assert.match(e.ok(['ask', 'Should sign-in wait for the new provider?', ...parts({ blocks: 'tag:auth' }), '--blocks', 'jira:A-1']), /^Q1 asked to the owner: holds jira:A-1 \(cards 1 2 3\)$/m);
  for (const id of ['1', '2', '3']) assert.match(e.run(['dispatch', id]).err, new RegExp(`card ${id} is blocked by Q1`));
  e.ok(['dispatch', '4']);
}));

test('a reported batch that a question holds does not keep its area closed: another card of the area is offered and dispatched, and the held batch lands once answered', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  const batch = worked(e, '1', 'a.txt');
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: '1' })]);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: batch.worktree }), /B1 reported, not landed: card 1 is held by Q1/);
  assert.ok(e.json(['next']).moves.some((m) => /dispatch 2( |$)/.test(m.cmd)), 'the area is offered again while B1 waits for the answer');
  assert.match(e.ok(['dispatch', '2']), /^B2 open/m);
  e.ok(['answer', 'Q1', 'go', '--words', 'go']);
  assert.match(e.ok(['land', 'B1']), /B1 landed/);
}));

test('a batch still at work keeps its area closed while a question holds it', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'one', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  worked(e, '1', 'a.txt');
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: '1' })]);
  assert.match(e.run(['dispatch', '2']).err, /area a is held by B1/);
  assert.ok(!e.json(['next']).moves.some((m) => /dispatch 2( |$)/.test(m.cmd)));
}));

test('a batch a question stopped gives up its area while every card still open in it waits on an answer: a ready card of the area starts beside a batch paused on the owner and one paused on the lead, a batch at work keeps the area, and the paused batch lands after its answer', withEnv({}, (e) => {
  board(e);
  for (const t of ['one', 'two', 'three', 'four']) e.ok(['add', t, '--c', '[run] green', '--area', 'a', '--words', 'w']);
  const b1 = worked(e, '1', 'a.txt');
  assert.match(e.run(['dispatch', '2']).err, /area a is held by B1/);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: b1.worktree, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'which menu, the top or the side one?' } } }) }), /^card 1 waits in B1 on a question to the lead/m);
  const b2 = worked(e, '2', 'b.txt');
  assert.match(e.run(['dispatch', '3']).err, /area a is held by B2/);
  assert.match(e.ok(['report', 'B2', '-'], { cwd: b2.worktree, input: JSON.stringify({ cards: { 2: { state: 'stuck', note: 'which footer, the short or the long one?' } } }) }), /^card 2 waits in B2 on a question to the lead/m);
  e.ok(['ask', 'Should the menu wait for the bank?', ...parts({ blocks: '1' })]);
  e.ok(['answer', 'Q1', 'asked the owner: Q3']);
  assert.match(e.ok(['next']), /B1 waits: card 1 waits on the answer to Q3/);
  e.ok(['dispatch', '3']);
  assert.match(e.run(['dispatch', '4']).err, /area a is held by B3/);
  e.ok(['answer', 'Q3', 'go', '--words', 'go']);
  assert.doesNotMatch(e.ok(['next']), /B1 waits/);
  commitFile(b1.worktree, 'menu.txt', 'menu\n', '1: menu');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.worktree }), /B1 landed at/);
  assert.equal(git(e.dir, 'show', 'main:menu.txt'), 'menu');
}));

test('a question a lead asks on a reference keeps the cards it holds when the lead passes it to the owner, until he answers', withEnv({}, (e) => {
  board(e);
  e.ok(['add', 'one', '--c', '[run] green', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['ask', 'Should this wait for the bank?', '--to', 'lead', ...parts({ blocks: 'jira:A-1' })]);
  e.ok(['ask', '--scope', 'once', 'Should the bank be asked first?', ...parts({})]);
  assert.match(e.ok(['answer', 'Q1', 'asked the owner: Q2']), /^Q1 answered: asked the owner as Q2, so card 1 waits on Q2 until he answers$/m);
  assert.match(e.ok(['show', 'Q2']), /^holds: jira:A-1 card 1$/m);
  assert.match(e.run(['dispatch', '1']).err, /card 1 is blocked by Q2/);
  assert.match(e.ok(['answer', 'Q2', 'go', '--words', 'go']), /cards 1 free/);
}));
