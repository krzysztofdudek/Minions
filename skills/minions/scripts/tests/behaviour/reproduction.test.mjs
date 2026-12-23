import test from 'node:test';
import assert from 'node:assert/strict';
import { commitFile, git, withEnv } from '../board.mjs';

const setup = (e) => {
  e.board('the goal', ['--check', 'fast=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
};

// a defect filed under a requirement of its own, whose criterion says where the fault is
const defect = (e, title, flags = [], criterion = '[see] the search box') => {
  const leaf = e.leaf(title, criterion);
  const shown = flags.includes('--probe') ? [] : ['--test', `${title}, shown`];
  return String(Number(e.ok(['add', '--under', `${leaf}.1`, '--kind', 'defect', ...shown, ...flags, '--words', 'w']).match(/^(\d+) /m)[1]));
};

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a defect whose probe is red on the target is given to a worker', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps', ['--probe', has('fixed.txt')]);
  assert.match(e.ok(['dispatch', card]), /^B1 open: /m);
  assert.match(e.ok(['brief', 'B1']), /A defect no command shows: work it by its criteria, and say in the proof what you tried\./);
}));

test('a defect with no probe and no check of its own is given to a worker, who works it by its criteria, and the board names no wait for it', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps');
  assert.doesNotMatch(e.ok(['next']), /nothing a command can run to show its fault/);
  assert.match(e.ok(['dispatch', card]), /^B1 open: /m);
}));

test('a defect with a check of its own and no red run of it on the target is given to a worker', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps', [], '[run] the search box stays on its row');
  assert.match(e.ok(['dispatch', card]), /^B1 open: /m);
}));

test('a defect whose probe passes on the target is given to a worker, who works it by its criteria', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps', ['--probe', has('fixed.txt')]);
  commitFile(e.dir, 'fixed.txt', 'x\n', 'the fix');
  assert.match(e.ok(['dispatch', card]), /^B1 open: /m);
}));

test('a defect its worker could not reproduce is dispatched again with no probe added, to be worked by its criteria', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps', ['--probe', has('fixed.txt')]);
  const wt = wtOf(e.ok(['dispatch', card]));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'stuck', note: 'the steps of the card show no fault', reproduced: false } } }) });
  assert.match(e.ok(['dispatch', card, '--force']), /^B2 open: /m);
}));

test('"reproduced": false is taken only from a defect reported stuck', withEnv({}, (e) => {
  setup(e);
  const card = String(e.card('x', '[see] y', ['--area', 'a']));
  const wt = wtOf(e.ok(['dispatch', card]));
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'z', reproduced: false } } }) });
  assert.equal(r.code, 1);
  assert.match(r.err, /"reproduced": false goes with a defect reported stuck/);
}));

test('a defect with a check of its own and no red run of it on the target is offered for dispatch and named as waiting nowhere', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps', ['--tag', 'feature:work'], '[run] the search box stays on its row');
  const next = e.ok(['next']);
  assert.match(next, new RegExp(`dispatch ${card}\\b`));
  assert.doesNotMatch(next, /waits for its fault to be shown/);
  assert.doesNotMatch(e.ok(['health', 'waits']), new RegExp(`card ${card} waits for its fault to be shown`));
}));

test('a defect whose probe passes on the target is offered for dispatch and named as waiting nowhere', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps', ['--tag', 'feature:work', '--probe', has('fixed.txt')]);
  commitFile(e.dir, 'fixed.txt', 'x\n', 'the fix');
  const next = e.ok(['next']);
  assert.match(next, new RegExp(`dispatch ${card}\\b`));
  assert.doesNotMatch(next, /waits for its fault to be shown/);
  assert.doesNotMatch(e.ok(['health', 'waits']), new RegExp(`card ${card} waits for its fault to be shown`));
}));

test('a defect whose probe is red on the target is offered for dispatch and not named as waiting', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps', ['--tag', 'feature:work', '--probe', has('fixed.txt')]);
  const next = e.ok(['next']);
  assert.match(next, new RegExp(`dispatch ${card}\\b`));
  assert.doesNotMatch(next, /waits for its fault to be shown/);
}));

test('a defect its worker could not reproduce is named as waiting nowhere, with no probe added', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps', ['--tag', 'feature:work', '--probe', has('fixed.txt')]);
  const wt = wtOf(e.ok(['dispatch', card]));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'stuck', note: 'the steps of the card show no fault', reproduced: false } } }) });
  assert.doesNotMatch(e.ok(['health', 'waits']), new RegExp(`card ${card} waits for its fault`));
}));

const looks = (file) => `node -e "const f = require('fs'); process.exit(!f.existsSync('helper.txt') ? 2 : f.existsSync('${file}') ? 0 : 1)"`;

test('a probe that fails with an exit other than 1 shows no fault: it is not registered, and a card filed with it is filed without it', withEnv({}, (e) => {
  setup(e);
  const card = defect(e, 'the search box jumps');
  const list = e.leaf('the list jumps', '[see] the list');
  const r = e.run(['probe', card, 'node -e "process.exit(2)"']);
  assert.equal(r.code, 1);
  assert.match(r.err, /the probe shows nothing \(R\d+\): it exits 2, not 1: a probe exits 1 to show its fault, and any other failure says it could not run; nothing is recorded/);
  assert.equal(e.json(['list', 'probes']).probes.length, 0);
  const filed = e.ok(['add', '--under', `${list}.1`, '--kind', 'defect', '--test', 'the list, shown', '--probe', 'node -e "process.exit(3)"', '--words', 'w']);
  const second = filed.match(/^(\d+) /m)[1];
  assert.match(filed, new RegExp(`the probe shows nothing \\(R\\d+\\): it exits 3, not 1: .*; card ${second} filed without it`));
  assert.equal(e.json(['list', 'probes']).probes.length, 0);
  assert.match(e.ok(['probe', card, 'node -e "process.exit(1)"']), new RegExp(`^P1 guards card ${card}: red now \\(R\\d+, exit 1\\)$`, 'm'));
}));

test('a defect whose probe fails on the target for another reason than its fault is still given to a worker, who works it by its criteria', withEnv({}, (e) => {
  setup(e);
  commitFile(e.dir, 'helper.txt', 'x\n', 'the helper');
  const card = defect(e, 'the search box jumps', ['--tag', 'feature:work', '--probe', looks('fixed.txt')]);
  git(e.dir, 'rm', '-q', 'helper.txt');
  git(e.dir, 'commit', '-q', '-m', 'the helper goes');
  assert.doesNotMatch(e.ok(['next']), /waits for its fault to be shown/);
  assert.match(e.ok(['dispatch', card]), /^B1 open: /m);
}));

test('a batch whose probe fails for another reason before any work is told it shows nothing of its card', withEnv({}, (e) => {
  setup(e);
  commitFile(e.dir, 'helper.txt', 'x\n', 'the helper');
  const card = String(e.card('the search box jumps', '[see] the search box', ['--probe', looks('fixed.txt')]));
  git(e.dir, 'rm', '-q', 'helper.txt');
  git(e.dir, 'commit', '-q', '-m', 'the helper goes');
  assert.match(e.ok(['dispatch', card]), new RegExp(`^P1 fails before any work for another reason than its fault, so it shows nothing of card ${card}: it exits 2, not 1`, 'm'));
}));

// the defect and, where asked for, a card beside it, handed to one worker, with the target moved on meanwhile
function caughtUp(e, { beside = false } = {}) {
  setup(e);
  const card = defect(e, 'the search box jumps');
  const other = beside ? String(e.card('the footer', '[see] it shows', ['--words', 'w'])) : null;
  const wt = wtOf(e.ok(['dispatch', card, ...(other ? [other] : [])]));
  commitFile(e.dir, 'elsewhere.txt', 'x\n', 'other work');
  return { card, other, wt };
}

const unreproduced = (e, wt, card, more = {}) => e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'stuck', note: 'the steps of the card show no fault', reproduced: false }, ...more } }) });

const backWithNoQuestion = (e, card) => {
  assert.equal(e.json(['show', card]).column, 'ready');
  assert.doesNotMatch(e.ok(['list', 'questions']), /^Q\d+ /m);
};

test('a defect its worker could not reproduce, whose branch holds only a merge of the target, returns to Ready with no question', withEnv({}, (e) => {
  const { card, wt } = caughtUp(e);
  git(wt, 'merge', '-q', '--no-ff', 'main', '-m', 'catch up with main');
  unreproduced(e, wt, card);
  backWithNoQuestion(e, card);
}));

test('a batch that reports a defect not reproduced lands its other card, and the defect returns to Ready with no question, also after a fast-forward to the target', withEnv({}, (e) => {
  const { card, other, wt } = caughtUp(e, { beside: true });
  git(wt, 'merge', '-q', '--no-edit', 'main');
  commitFile(wt, 'footer.txt', 'footer\n', `${other}: footer`);
  unreproduced(e, wt, card, { [other]: 'done' });
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  backWithNoQuestion(e, card);
  assert.match(e.ok(['show', card]), /came back from B1: stuck: the steps of the card show no fault/);
  assert.match(e.ok(['dispatch', card]), /^B2 open: /m);
  assert.match(e.ok(['brief', 'B2']), /^ {3}not reproduced by the worker of B1: the steps of the card show no fault$/m);
}));

test('a fast-forward alone leaves an unreproduced defect in Ready with its batch ended', withEnv({}, (e) => {
  const { card, wt } = caughtUp(e);
  git(wt, 'merge', '-q', '--no-edit', 'main');
  unreproduced(e, wt, card);
  backWithNoQuestion(e, card);
  assert.equal(e.json(['show', 'B1']).state, 'cancelled');
}));

test('work committed for an unreproduced defect and already put on the target under a message without its number still lands', withEnv({}, (e) => {
  const { card, wt } = caughtUp(e);
  git(wt, 'merge', '-q', '--no-edit', 'main');
  commitFile(wt, 'work.txt', 'x\n', 'a tidy of the search box');
  git(e.dir, 'merge', '-q', '--no-edit', git(wt, 'rev-parse', 'HEAD'));
  unreproduced(e, wt, card);
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  backWithNoQuestion(e, card);
}));
