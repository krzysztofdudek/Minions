import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf, probeScript } from './helpers.mjs';

const QUESTION = 'Which price should the bundle show: the list price or the discount?';

function missingThenAgain(e, { two = true } = {}) {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('red.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'one', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  const wt1 = wtOf(e.ok(['dispatch', '1', '2']));
  const one = commitFile(wt1, 'one.txt', 'one\n', 'one');
  const mine = two ? commitFile(wt1, 'two.txt', 'two by B1\n', 'two') : null;
  const red = commitFile(wt1, 'red.txt', 'red\n', 'still red');
  const first = e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { 1: 'done' }, commits: { 1: [one, red], ...(mine ? { 2: [mine] } : {}) } }) });
  assert.match(first, /card 2 missing from the report: back in Ready/);
  assert.match(first, two ? /B1 back to you: card 2 came back to Ready as missing, and its work is still on this branch/ : /B1 back to you: landing check fast RED/);
  const wt2 = wtOf(e.ok(['dispatch', '2', '--force']));
  return { wt1, wt2 };
}

test('a card left out of a report and given to a new batch leaves the old one: not listed, not landed with it, in one open batch', withEnv({}, (e) => {
  const { wt1, wt2 } = missingThenAgain(e);
  const old = e.json(['show', 'B1']);
  assert.deepEqual(old.cards, [1]);
  assert.deepEqual(old.left.map((l) => [l.card, l.to, l.why]), [[2, 'B2', 'missing']]);
  assert.match(e.ok(['show', 'B1']), /^B1 back: .* · cards 1 · /m);
  assert.doesNotMatch(e.ok(['show', 'B1']), /^ {2}2 · two/m);
  const open = e.json(['list', 'batches']).batches.filter((x) => ['open', 'reported', 'back'].includes(x.state) && x.cards.includes(2));
  assert.deepEqual(open.map((x) => x.label), ['B2']);
  const brief = e.ok(['brief', 'B1'], { cwd: wt1 });
  assert.match(brief, /## Cards that left this batch\n- 2 · two: went to B2 after it was reported missing here\. It does not land with this batch: leave it out of your work and your report\. Its work is still on your branch: [0-9a-f]{7} two\. Take it out with git revert --no-edit [0-9a-f]{7}, then report again\./);
  assert.doesNotMatch(brief.split('## Cards that left')[0], /^2 · two/m);

  commitFile(wt2, 'two.txt', 'two by B2\n', 'two again');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /B2 landed at/);
  const main = git(e.dir, 'rev-parse', 'main');

  git(wt1, 'rm', '-q', 'red.txt');
  git(wt1, 'commit', '-q', '-m', 'green');
  const back = e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { 1: 'done', 2: 'done' }, exhibits: [{ card: 2, path: 'two.txt' }] }) });
  assert.match(back, /card 2 not in B1: ignored/);
  assert.match(back, /^exhibit two\.txt skipped: card 2 left B1 for B2$/m);
  assert.match(back, /^B1 back to you: card 2 went to B2, and its work is still on this branch: ([0-9a-f]{7}) two; take it out \(git revert --no-edit \1\), commit, report again; main was not touched$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), main);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').at(-1).kind, 'left');
  assert.match(e.ok(['brief', 'B1'], { cwd: wt1 }), /## What came back\n- card 2 went to B2, and its work is still on this branch/);

  const sha = git(wt1, 'log', '--format=%h', '-1', '--grep', '^two$');
  git(wt1, 'revert', '--no-edit', sha);
  const landed = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  assert.match(landed, /B1 landed at .* · cards 1 /);
  assert.equal(fs.readFileSync(path.join(e.dir, 'two.txt'), 'utf8'), 'two by B2\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'one.txt'), 'utf8'), 'one\n');
  assert.equal(e.json(['show', '2']).batch, 'B2');
  assert.deepEqual(e.json(['show', 'B1']).cards, [1]);
}));

test('a commit the report says serves a card the batch never held keeps the batch from landing: it goes back naming the commit, main is not touched, and it lands once that commit is taken out', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0);\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'one', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt1, 'one.txt', 'one\n', 'one');
  const full = commitFile(wt1, 'two.txt', 'two\n', 'two');
  const main = git(e.dir, 'rev-parse', 'main');
  const sha = git(wt1, 'log', '--format=%h', '-1', '--grep', '^two$');
  const back = e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { 1: 'done' }, commits: { 2: [full] } }) });
  assert.match(back, new RegExp(`^B1 back to you: card 2 is not in this batch, and its work is still on this branch: ${sha} two; take it out \\(git revert --no-edit ${sha}\\), commit, report again; main was not touched$`, 'm'));
  assert.equal(git(e.dir, 'rev-parse', 'main'), main);
  assert.equal(fs.existsSync(path.join(e.dir, 'two.txt')), false);
  assert.equal(e.events().filter((x) => x.do === 'batch.fail').at(-1).kind, 'left');
  assert.match(e.ok(['brief', 'B1'], { cwd: wt1 }), /## What came back\n- card 2 is not in this batch, and its work is still on this branch: [0-9a-f]{7} two/);

  git(wt1, 'revert', '--no-edit', sha);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /B1 landed at .* · cards 1 /);
  assert.equal(fs.existsSync(path.join(e.dir, 'two.txt')), false);
  assert.equal(fs.readFileSync(path.join(e.dir, 'one.txt'), 'utf8'), 'one\n');
}));

test('the old batch lands as before when the card that left has no commit of its own on its branch', withEnv({}, (e) => {
  const { wt1 } = missingThenAgain(e, { two: false });
  assert.match(e.ok(['brief', 'B1'], { cwd: wt1 }), /## Cards that left this batch\n- 2 · two: went to B2 after it was reported missing here\. It does not land with this batch: leave it out of your work and your report\.\n/);
  git(wt1, 'rm', '-q', 'red.txt');
  git(wt1, 'commit', '-q', '-m', 'Note 2: one more line');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /B1 landed at .* · cards 1 /);
}));

test('a card reported stuck that no batch took keeps its work off the batch: the batch goes back until that work is taken out, then lands without it', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0);\n');
  const probe = probeScript(e, 'probe.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('fixed.txt') ? 0 : 1);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'one', '--c', '[run] green', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--kind', 'defect', '--probe', probe, '--area', 'a', '--words', 'w']);
  const wt1 = wtOf(e.ok(['dispatch', '1', '2']));
  commitFile(wt1, 'one.txt', 'one\n', 'one');
  const two = commitFile(wt1, 'two.txt', 'two\n', 'two');
  const main = git(e.dir, 'rev-parse', 'main');
  const first = e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { 1: 'done', 2: { state: 'stuck', note: QUESTION, reproduced: false } }, commits: { 2: [two] } }) });
  assert.match(first, /^B1 back to you: card 2 came back to Ready as stuck, and its work is still on this branch: ([0-9a-f]{7}) two; take it out \(git revert --no-edit \1\), commit, report again; main was not touched$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), main);
  assert.equal(fs.existsSync(path.join(e.dir, 'two.txt')), false);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt1 }), /## Cards that left this batch\n- 2 · two: came back to Ready after it was reported stuck here\. It does not land with this batch: leave it out of your work and your report\. Its work is still on your branch: [0-9a-f]{7} two\. Take it out with git revert --no-edit [0-9a-f]{7}, then report again\./);

  const sha = git(wt1, 'log', '--format=%h', '-1', '--grep', '^two$');
  git(wt1, 'revert', '--no-edit', sha);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /B1 landed at .* · cards 1 /);
  assert.equal(fs.existsSync(path.join(e.dir, 'two.txt')), false);
  assert.equal(fs.readFileSync(path.join(e.dir, 'one.txt'), 'utf8'), 'one\n');
}));
