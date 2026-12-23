import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf, git } from '../board.mjs';

function board(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal of the board', ['--check', `fast=${chk}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  return [
    e.card('invoices go out', 'works', ['--area', 'a', '--words', 'from the meeting']),
    e.card('a second invoice', 'works too', ['--area', 'b', '--words', 'from the meeting']),
  ];
}

test("a rule ended with nothing in its place leaves no rule in force: no brief or list of rules prints its text, and its own history shows the owner's words that ended it", withEnv({}, (e) => {
  const [one, two] = board(e);
  e.ok(['decide', 'one invoice per mail', '--scope', `card:${one}`, '--words', 'one invoice per mail']);
  e.ok(['dispatch', String(one)]);
  assert.match(e.ok(['brief', 'B1']), new RegExp(`^- D1 \\(owner: "one invoice per mail"\\) \\[card ${one}\\]: one invoice per mail$`, 'm'));
  assert.match(e.ok(['overturn', 'D1', '--words', 'no rule, drop it']), /^D1 overturned: nothing takes its place; D2 records it and holds no rule$/m);
  e.ok(['dispatch', String(two)]);
  assert.doesNotMatch(e.ok(['brief', 'B2']), /one invoice per mail|no longer holds/);
  assert.doesNotMatch(e.ok(['list', 'decisions']), /one invoice per mail|no longer holds/);
  assert.deepEqual(e.json(['list', 'decisions']).decisions, []);
  assert.match(e.ok(['show', 'D1']), /^ended with the owner's words "no rule, drop it"$/m);
  assert.match(e.ok(['show', 'D2']), /^ended · /m);
}));

test("a reviewer's brief does not hold the text of the ended rule on how rare a case is not worth filing", withEnv({}, (e) => {
  e.board('the goal of the board');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const card = e.card('invoices go out', '[see] an invoice goes out', ['--tag', 'feature:work', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'card-1.txt', 'x\n', 'work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-1.txt'], { cwd: wt });
  e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /File only what a person using the product would plausibly hit; name the rest in "not_covered"\./);
  assert.doesNotMatch(brief, /once a year|one in a thousand/);
}));

test("a rule ended as a part of a change shows the owner's words that agreed the change in its own history", withEnv({}, (e) => {
  e.board('the goal of the board', ['--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  const leaf = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const card = e.card('the rate', '[see] ok');
  e.ok(['decide', 'never round in the browser', '--scope', 'worker', '--words', 'never round in the browser']);
  e.ok(['edit', String(leaf), '--add-c', '[see] an invoice shows the rate', '--with', String(card)]);
  e.ok(['overturn', 'D1', '--in', 'C1']);
  e.ok(['change', 'agree', 'C1', '--words', 'yes, throw that rule out']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'rate.txt', 'x\n', 'the rate');
  e.ok(['land', '--here', String(card), '--since', start]);
  assert.doesNotMatch(e.ok(['list', 'decisions']), /never round/);
  assert.match(e.ok(['show', 'D1']), /^ended with the owner's words "yes, throw that rule out"$/m);
}));
