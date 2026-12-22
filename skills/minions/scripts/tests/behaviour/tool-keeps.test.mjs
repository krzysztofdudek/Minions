import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf } from '../board.mjs';

const NO_TRACE = /Nothing you write into the repository names Minions, a board label \(B12, P12\) or a card number: no code, comment, test, file, commit message, branch or pull request; the Minions repository itself is the one exception\./;

function freshBoard(e) {
  e.board('the goal of the board', e.passing());
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const card = String(e.card('greet the visitor', '[run] it greets', ['--area', 'a']));
  const wt = wtOf(e.ok(['dispatch', card]));
  const worker = e.ok(['brief', 'B1'], { cwd: wt });
  commitFile(wt, 'hello.txt', 'hello\n', 'Greet the visitor');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const reviewer = e.ok(['brief', 'V1']);
  assert.match(e.ok(['list', 'decisions']), /no decisions/);
  return { card, worker, reviewer };
}

test('a fresh board with no decisions speaks English of its own: its briefs, digest and views hold no letter outside a to z, and they name no language for the owner', withEnv({}, (e) => {
  const { card, worker, reviewer } = freshBoard(e);
  const shown = { worker, reviewer, next: e.ok(['next']), show: e.ok(['show', card]), cards: e.ok(['list', 'cards']), health: e.ok(['health']) };
  for (const [name, text] of Object.entries(shown)) {
    const foreign = [...text.matchAll(/\p{L}/gu)].map((m) => m[0]).filter((c) => !/[A-Za-z]/.test(c));
    assert.deepEqual(foreign, [], `${name} holds letters outside a to z`);
    assert.doesNotMatch(text, /\b(Polish|German|French|Spanish|Ukrainian)\b/, `${name} names a language for the owner`);
  }
  assert.match(worker, /carries "plain": 1 to 3 sentences for the owner, in the language of his own words here/);
  assert.match(reviewer, /carries "plain": 1 to 3 sentences for the owner, in the language of his own words here/);
}));

test('a fresh board with no decisions tells its worker to leave no trace of the board in the repository and to rewrite, never weaken, a test its cards change on purpose, makes such a trace a finding for its reviewer, and tells no agent to clean up', withEnv({}, (e) => {
  const { worker, reviewer } = freshBoard(e);
  assert.doesNotMatch(worker, /## (Boundaries|Rules in force for you)/);
  assert.match(worker, NO_TRACE);
  assert.match(worker, /Never weaken, skip or delete a test or a check to get green, except a test that asserts behaviour your cards deliberately change: rewrite it to assert the new behaviour in this batch, and list it in the report under "test_rewrites" as \{test, file, old, new\}\. Any other test that is wrong stays as it is, and the report says so\./);
  assert.match(reviewer, /A sign of the board written into the repository \(Minions, a board label, a card number\) is a finding, unless it is Minions itself\./);
  for (const [name, text] of Object.entries({ worker, reviewer })) {
    assert.doesNotMatch(text, /clean(?:ing)? up|clean-up|tidy|worktree remove|remove (?:your|the|its) (?:checkout|branch|container|temporary)/i, `${name} tells an agent to clean up`);
  }
}));
