import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, git, commitFile, parts } from '../board.mjs';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('g', e.passing(check));
}

function worked(e, id, file) {
  const label = e.ok(['dispatch', String(id)]).match(/^(B\d+) open/m)[1];
  const batch = e.json(['show', label]);
  commitFile(batch.worktree, file, '1\n', `${id}: ${file}`);
  return batch;
}

test('a question on a reference holds every card that carries it, those filed later too, until it is answered', withEnv({}, (e) => {
  board(e);
  assert.match(e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: 'jira:A-1' })]), /^Q1 asked to the owner: holds jira:A-1 \(no card yet\)$/m);
  const one = e.card('one', '[run] green', ['--ref', 'jira:A-1', '--words', 'w']);
  const two = e.card('two', '[run] green', ['--ref', 'jira:B-2', '--words', 'w']);
  const refused = e.run(['dispatch', String(one)]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, new RegExp(`card ${one} is blocked by Q1`));
  e.ok(['dispatch', String(two)]);
  assert.match(e.ok(['show', 'Q1']), new RegExp(`^holds: jira:A-1 card ${one}$`, 'm'));
  assert.match(e.ok(['owner']), new RegExp(`holds jira:A-1 card ${one} {3}→`));
  assert.match(e.ok(['answer', 'Q1', 'no', '--read', 'rule', '--words', 'no']), new RegExp(`cards ${one} free`));
  e.ok(['dispatch', String(one), '--force']);
}));

test('a question asked while a batch is in work stops it from being merged, on its reference or on its card, and the answer lets it land', withEnv({}, (e) => {
  board(e);
  const one = e.card('one', '[run] green', ['--ref', 'jira:A-1', '--words', 'w']);
  const batch = worked(e, one, 'a.txt');
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: 'jira:A-1' })]);
  const before = git(e.dir, 'rev-parse', 'main');
  const reported = e.ok(['report', 'B1', '--done', 'all'], { cwd: batch.worktree });
  assert.match(reported, new RegExp(`B1 reported, not landed: card ${one} is held by Q1`));
  assert.equal(git(e.dir, 'rev-parse', 'main'), before);
  const land = e.run(['land', 'B1']);
  assert.equal(land.code, 1);
  assert.match(land.err, new RegExp(`B1 not landed: card ${one} is held by Q1`));
  assert.match(e.ok(['next']), new RegExp(`B1 waits: card ${one} is held by Q1, so it is not merged`));
  e.ok(['ask', 'Is the wording right?', ...parts({ blocks: String(one) })]);
  e.ok(['answer', 'Q1', 'go', '--read', 'rule', '--words', 'go']);
  assert.match(e.run(['land', 'B1']).err, new RegExp(`card ${one} is held by Q2`));
  e.ok(['answer', 'Q2', 'yes', '--read', 'rule', '--words', 'yes']);
  assert.match(e.ok(['land', 'B1']), /B1 landed/);
  assert.notEqual(git(e.dir, 'rev-parse', 'main'), before);
}));

test('a card goes out under one reference, and the cards that would go out under none or two are one move for whoever leads the board', withEnv({}, (e) => {
  board(e);
  const none = e.card('no board of references yet', '[see] ok', ['--words', 'w']);
  assert.match(e.ok(['owner']), /^waiting on you: nothing$/m);
  const one = e.card('one', '[see] ok', ['--ref', 'jira:A-1', '--words', 'w']);
  const two = e.card('two', '[see] ok', ['--ref', 'jira:A-1', '--ref', 'jira:A-2', '--words', 'w']);
  const chosen = e.card('chosen', '[see] ok', ['--ref', 'jira:A-1', '--ref', 'meet:x', '--out', 'jira:A-1', '--words', 'w']);

  const items = () => e.state().settle.filter((w) => w.kind === 'refs');
  assert.deepEqual(items().map((w) => w.cards), [[none, two]]);
  assert.match(e.ok(['owner']), /^waiting on you: nothing$/m);
  assert.deepEqual(e.state().waiting, []);
  assert.match(e.ok(['next']), new RegExp(`\\d\\. 2 cards would go out under no reference or under two: ${none} ${two}: settle it, or write it up for the owner → minions ask .* --blocks ${none},${two}$`, 'm'));
  assert.match(e.ok(['show', String(one)]), /^goes out under: jira:A-1$/m);
  assert.match(e.ok(['show', String(chosen)]), /^goes out under: jira:A-1$/m);
  assert.match(e.ok(['show', String(two)]), /^goes out under: not chosen/m);

  const wrong = e.run(['edit', String(two), '--out', 'jira:Z-9']);
  assert.equal(wrong.code, 1);
  assert.match(wrong.err, /is not one of them/);
  e.ok(['edit', String(two), '--out', 'jira:A-2']);
  e.ok(['edit', String(none), '--ref', 'jira:A-3']);
  assert.deepEqual(items(), []);
  e.ok(['edit', String(two), '--replace-ref', 'jira:A-1', '--replace-ref', 'meet:x']);
  assert.deepEqual(items().map((w) => w.cards), [[two]], 'a choice that is no longer one of the references counts for nothing');
}));

test('with deliver pr the reference a card goes out under is its request: a card with two may share a pull request once one of them is chosen', withEnv({}, (e) => {
  board(e);
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  const one = e.card('one', '[run] green', ['--area', 'a', '--ref', 'jira:A-1', '--words', 'w']);
  const two = e.card('two', '[run] green', ['--area', 'a', '--ref', 'jira:A-1', '--ref', 'meet:x', '--words', 'w']);
  assert.match(e.run(['dispatch', `${one},${two}`]).err, /these cards are of 2/);
  e.ok(['edit', String(two), '--out', 'jira:A-1']);
  assert.match(e.ok(['dispatch', `${one},${two}`]), /^B1 open/m);
}));

test('with deliver pr a held pull request is not offered to the owner to merge, and a visit that merges is told not to', withEnv({}, (e) => {
  board(e);
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  const one = e.card('one', '[run] green', ['--ref', 'jira:A-1', '--words', 'w']);
  const batch = worked(e, one, 'a.txt');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: batch.worktree });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1'], { cwd: batch.worktree });
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: 'jira:A-1' })]);
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes'], { cwd: batch.worktree });
  assert.equal(e.owner().waiting.filter((w) => w.kind === 'merge').length, 0);
  assert.doesNotMatch(e.ok(['owner']), /B1 can be merged/);
  e.ok(['set', 'merge.by', 'worker', '--words', 'the worker merges']);
  const visit = e.ok(['visit', 'B1'], { cwd: batch.worktree });
  assert.match(visit, new RegExp(`^6\\. Never merge it: card ${one} is held by Q1 \\("Should this wait for the bank\\?"\\)`, 'm'));
  e.ok(['answer', 'Q1', 'go', '--read', 'rule', '--words', 'go']);
  assert.match(e.ok(['visit', 'B1'], { cwd: batch.worktree }), /^6\. Merge it only when the forge reports that it can be merged/m);
}));

test('a question with --blocks tag:<t> holds the cards of that series, beside the references it names', withEnv({}, (e) => {
  board(e);
  const login = e.card('login form', '[run] green', ['--tag', 'auth', '--words', 'w']);
  const logout = e.card('logout', '[run] green', ['--tag', 'auth', '--words', 'w']);
  const pay = e.card('pay', '[run] green', ['--ref', 'jira:A-1', '--words', 'w']);
  const other = e.card('other', '[run] green', ['--words', 'w']);
  assert.match(e.ok(['ask', 'Should sign-in wait for the new provider?', ...parts({ blocks: 'tag:auth' }), '--blocks', 'jira:A-1']), new RegExp(`^Q1 asked to the owner: holds jira:A-1 \\(cards ${login} ${logout} ${pay}\\)$`, 'm'));
  for (const id of [login, logout, pay]) assert.match(e.run(['dispatch', String(id)]).err, new RegExp(`card ${id} is blocked by Q1`));
  e.ok(['dispatch', String(other)]);
}));

test('a reported batch that a question holds does not keep its area closed: another card of the area is offered and dispatched, and the held batch lands once answered', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const one = e.card('one', '[run] green', ['--tag', 'feature:work', '--area', 'a', '--words', 'w']);
  const two = e.card('two', '[run] green', ['--tag', 'feature:work', '--area', 'a', '--words', 'w']);
  const batch = worked(e, one, 'a.txt');
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: String(one) })]);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: batch.worktree }), new RegExp(`B1 reported, not landed: card ${one} is held by Q1`));
  assert.ok(e.json(['next']).moves.some((m) => new RegExp(`dispatch ${two}( |$)`).test(m.cmd)), 'the area is offered again while B1 waits for the answer');
  assert.match(e.ok(['dispatch', String(two)]), /^B2 open/m);
  e.ok(['answer', 'Q1', 'go', '--read', 'rule', '--words', 'go']);
  assert.match(e.ok(['land', 'B1']), /B1 landed/);
}));

test('a batch still at work keeps its area closed while a question holds it', withEnv({}, (e) => {
  board(e);
  const one = e.card('one', '[run] green', ['--area', 'a', '--words', 'w']);
  const two = e.card('two', '[run] green', ['--area', 'a', '--words', 'w']);
  worked(e, one, 'a.txt');
  e.ok(['ask', 'Should this wait for the bank?', ...parts({ blocks: String(one) })]);
  assert.match(e.run(['dispatch', String(two)]).err, /area a is held by B1/);
  assert.ok(!e.json(['next']).moves.some((m) => new RegExp(`dispatch ${two}( |$)`).test(m.cmd)));
}));

test('a batch a question stopped gives up its area while every card still open in it waits on an answer: a ready card of the area starts beside a batch paused on the owner and one paused on the lead, a batch at work keeps the area, and the paused batch lands after its answer', withEnv({}, (e) => {
  board(e);
  const [one, two, three, four] = ['one', 'two', 'three', 'four'].map((t) => e.card(t, '[run] green', ['--area', 'a', '--words', 'w']));
  const b1 = worked(e, one, 'a.txt');
  assert.match(e.run(['dispatch', String(two)]).err, /area a is held by B1/);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: b1.worktree, input: JSON.stringify({ cards: { [one]: { state: 'stuck', note: 'which menu, the top or the side one?' } } }) }), new RegExp(`^card ${one} waits in B1 on a question to the lead`, 'm'));
  const b2 = worked(e, two, 'b.txt');
  assert.match(e.run(['dispatch', String(three)]).err, /area a is held by B2/);
  assert.match(e.ok(['report', 'B2', '-'], { cwd: b2.worktree, input: JSON.stringify({ cards: { [two]: { state: 'stuck', note: 'which footer, the short or the long one?' } } }) }), new RegExp(`^card ${two} waits in B2 on a question to the lead`, 'm'));
  e.ok(['ask', 'Should the menu wait for the bank?', ...parts({ blocks: String(one) })]);
  e.ok(['answer', 'Q1', 'asked the owner: Q3']);
  assert.match(e.ok(['next']), new RegExp(`B1 waits: card ${one} waits on the answer to Q3`));
  e.ok(['dispatch', String(three)]);
  assert.match(e.run(['dispatch', String(four)]).err, /area a is held by B3/);
  e.ok(['answer', 'Q3', 'go', '--read', 'rule', '--words', 'go']);
  assert.doesNotMatch(e.ok(['next']), /B1 waits/);
  commitFile(b1.worktree, 'menu.txt', 'menu\n', '1: menu');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.worktree }), /B1 landed at/);
  assert.equal(git(e.dir, 'show', 'main:menu.txt'), 'menu');
}));

test('a question a lead asks on a reference keeps the cards it holds when the lead passes it to the owner, until he answers', withEnv({}, (e) => {
  board(e);
  const one = e.card('one', '[run] green', ['--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['ask', 'Should this wait for the bank?', '--to', 'lead', ...parts({ blocks: 'jira:A-1' })]);
  e.ok(['ask', '--scope', 'once', 'Should the bank be asked first?', ...parts({})]);
  assert.match(e.ok(['answer', 'Q1', 'asked the owner: Q2']), new RegExp(`^Q1 answered: asked the owner as Q2, so card ${one} waits on Q2 until he answers$`, 'm'));
  assert.match(e.ok(['show', 'Q2']), new RegExp(`^holds: jira:A-1 card ${one}$`, 'm'));
  assert.match(e.run(['dispatch', String(one)]).err, new RegExp(`card ${one} is blocked by Q2`));
  assert.match(e.ok(['answer', 'Q2', 'go', '--read', 'rule', '--words', 'go']), new RegExp(`cards ${one} free`));
}));
