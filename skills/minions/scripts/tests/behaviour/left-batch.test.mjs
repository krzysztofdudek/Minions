import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf, probeScript } from '../board.mjs';

const card = (e, title) => e.card(title, '[run] green', ['--area', 'a', '--words', 'w']);
const lastFail = (e) => e.json(['show', 'B1']).fails.at(-1);
const QUESTION = 'Which price should the bundle show: the list price or the discount?';

function missingThenAgain(e, { two = true } = {}) {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('red.txt') ? 1 : 0);\n");
  e.board('the goal', e.passing(check));
  const first_ = card(e, 'one');
  const second = card(e, 'two');
  const wt1 = wtOf(e.ok(['dispatch', String(first_), String(second)]));
  const one = commitFile(wt1, 'one.txt', 'one\n', 'one');
  const mine = two ? commitFile(wt1, 'two.txt', 'two by B1\n', 'two') : null;
  const red = commitFile(wt1, 'red.txt', 'red\n', 'still red');
  const first = e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { [first_]: 'done' }, commits: { [first_]: [one, red], ...(mine ? { [second]: [mine] } : {}) } }) });
  assert.match(first, new RegExp(`card ${second} missing from the report: back in Ready`));
  assert.match(first, two ? new RegExp(`B1 back to you: card ${second} came back to Ready as missing, and its work is still on this branch`) : /B1 back to you: landing check fast RED/);
  const wt2 = wtOf(e.ok(['dispatch', String(second), '--force']));
  return { wt1, wt2, one: first_, two: second };
}

test('a card left out of a report and given to a new batch leaves the old one: not listed, not landed with it, in one open batch', withEnv({}, (e) => {
  const { wt1, wt2, one, two } = missingThenAgain(e);
  const old = e.json(['show', 'B1']);
  assert.deepEqual(old.cards, [one]);
  assert.deepEqual(old.left.map((l) => [l.card, l.to, l.why]), [[two, 'B2', 'missing']]);
  assert.match(e.ok(['show', 'B1']), new RegExp(`^B1 back: .* · cards ${one} · `, 'm'));
  assert.doesNotMatch(e.ok(['show', 'B1']), new RegExp(`^ {2}${two} · two`, 'm'));
  const open = e.json(['list', 'batches']).batches.filter((x) => ['open', 'reported', 'back'].includes(x.state) && x.cards.includes(two));
  assert.deepEqual(open.map((x) => x.label), ['B2']);
  const brief = e.ok(['brief', 'B1'], { cwd: wt1 });
  assert.match(brief, new RegExp(`## Cards that left this batch\\n- ${two} · two \\(criterion 1\\): went to B2 after it was reported missing here\\. It does not land with this batch: leave it out of your work and your report\\. Its work is still on your branch: [0-9a-f]{7} two\\. Take it out with git revert --no-edit [0-9a-f]{7}, then report again\\.`));
  assert.doesNotMatch(brief.split('## Cards that left')[0], new RegExp(`^${two} · two`, 'm'));

  commitFile(wt2, 'two.txt', 'two by B2\n', 'two again');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /B2 landed at/);
  const main = git(e.dir, 'rev-parse', 'main');

  git(wt1, 'rm', '-q', 'red.txt');
  git(wt1, 'commit', '-q', '-m', 'green');
  const back = e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { [one]: 'done', [two]: 'done' }, exhibits: [{ card: two, path: 'two.txt' }] }) });
  assert.match(back, new RegExp(`card ${two} not in B1: ignored`));
  assert.match(back, new RegExp(`^exhibit two\\.txt skipped: card ${two} left B1 for B2$`, 'm'));
  assert.match(back, new RegExp(`^B1 back to you: card ${two} went to B2, and its work is still on this branch: ([0-9a-f]{7}) two; take it out \\(git revert --no-edit \\1\\), commit, report again; main was not touched$`, 'm'));
  assert.equal(git(e.dir, 'rev-parse', 'main'), main);
  assert.equal(lastFail(e).kind, 'left');
  assert.match(e.ok(['brief', 'B1'], { cwd: wt1 }), new RegExp(`## What came back\\n- card ${two} went to B2, and its work is still on this branch`));

  const sha = git(wt1, 'log', '--format=%h', '-1', '--grep', '^two$');
  git(wt1, 'revert', '--no-edit', sha);
  const landed = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  assert.match(landed, new RegExp(`B1 landed at .* · cards ${one} `));
  assert.equal(fs.readFileSync(path.join(e.dir, 'two.txt'), 'utf8'), 'two by B2\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'one.txt'), 'utf8'), 'one\n');
  assert.equal(e.json(['show', String(two)]).batch, 'B2');
  assert.deepEqual(e.json(['show', 'B1']).cards, [one]);
}));

test('a commit the report says serves a card the batch never held keeps the batch from landing: it goes back naming the commit, main is not touched, and it lands once that commit is taken out', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0);\n');
  e.board('the goal', e.passing(check));
  const one = card(e, 'one');
  const two = card(e, 'two');
  const wt1 = wtOf(e.ok(['dispatch', String(one)]));
  commitFile(wt1, 'one.txt', 'one\n', 'one');
  const full = commitFile(wt1, 'two.txt', 'two\n', 'two');
  const main = git(e.dir, 'rev-parse', 'main');
  const sha = git(wt1, 'log', '--format=%h', '-1', '--grep', '^two$');
  const back = e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { [one]: 'done' }, commits: { [two]: [full] } }) });
  assert.match(back, new RegExp(`^B1 back to you: card ${two} is not in this batch, and its work is still on this branch: ${sha} two; take it out \\(git revert --no-edit ${sha}\\), commit, report again; main was not touched$`, 'm'));
  assert.equal(git(e.dir, 'rev-parse', 'main'), main);
  assert.equal(fs.existsSync(path.join(e.dir, 'two.txt')), false);
  assert.equal(lastFail(e).kind, 'left');
  assert.match(e.ok(['brief', 'B1'], { cwd: wt1 }), new RegExp(`## What came back\\n- card ${two} is not in this batch, and its work is still on this branch: [0-9a-f]{7} two`));

  git(wt1, 'revert', '--no-edit', sha);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), new RegExp(`B1 landed at .* · cards ${one} `));
  assert.equal(fs.existsSync(path.join(e.dir, 'two.txt')), false);
  assert.equal(fs.readFileSync(path.join(e.dir, 'one.txt'), 'utf8'), 'one\n');
}));

test('the old batch lands as before when the card that left has no commit of its own on its branch', withEnv({}, (e) => {
  const { wt1, one, two } = missingThenAgain(e, { two: false });
  assert.match(e.ok(['brief', 'B1'], { cwd: wt1 }), new RegExp(`## Cards that left this batch\\n- ${two} · two \\(criterion 1\\): went to B2 after it was reported missing here\\. It does not land with this batch: leave it out of your work and your report\\.\\n`));
  git(wt1, 'rm', '-q', 'red.txt');
  git(wt1, 'commit', '-q', '-m', `Note ${two}: one more line`);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), new RegExp(`B1 landed at .* · cards ${one} `));
}));

test('a card reported stuck that no batch took keeps its work off the batch: the batch goes back until that work is taken out, then lands without it', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0);\n');
  const probe = probeScript(e, 'probe.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('fixed.txt') ? 0 : 1);\n");
  e.board('the goal', e.passing(check));
  const one = card(e, 'one');
  const leaf = e.leaf('two', '[run] green');
  const two = Number(e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--probe', probe, '--area', 'a', '--words', 'w']).match(/^(\d+) /m)[1]);
  const wt1 = wtOf(e.ok(['dispatch', String(one), String(two)]));
  commitFile(wt1, 'one.txt', 'one\n', 'one');
  const made = commitFile(wt1, 'two.txt', 'two\n', 'two');
  const main = git(e.dir, 'rev-parse', 'main');
  const first = e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { [one]: 'done', [two]: { state: 'stuck', note: QUESTION, reproduced: false } }, commits: { [two]: [made] } }) });
  assert.match(first, new RegExp(`^B1 back to you: card ${two} came back to Ready as stuck, and its work is still on this branch: ([0-9a-f]{7}) two; take it out \\(git revert --no-edit \\1\\), commit, report again; main was not touched$`, 'm'));
  assert.equal(git(e.dir, 'rev-parse', 'main'), main);
  assert.equal(fs.existsSync(path.join(e.dir, 'two.txt')), false);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt1 }), new RegExp(`## Cards that left this batch\\n- ${two} · two \\(criterion 1\\): broken: came back to Ready after it was reported stuck here\\. It does not land with this batch: leave it out of your work and your report\\. Its work is still on your branch: [0-9a-f]{7} two\\. Take it out with git revert --no-edit [0-9a-f]{7}, then report again\\.`));

  const sha = git(wt1, 'log', '--format=%h', '-1', '--grep', '^two$');
  git(wt1, 'revert', '--no-edit', sha);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), new RegExp(`B1 landed at .* · cards ${one} `));
  assert.equal(fs.existsSync(path.join(e.dir, 'two.txt')), false);
  assert.equal(fs.readFileSync(path.join(e.dir, 'one.txt'), 'utf8'), 'one\n');
}));
