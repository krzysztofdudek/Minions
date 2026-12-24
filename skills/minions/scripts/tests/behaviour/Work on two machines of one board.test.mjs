import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { commitFile, git, makeRepo, withEnv, wtOf } from '../board.mjs';
import { ON_TRIAL, WORDS, workspaces } from '../Shared present kit.mjs';
import { check, twoShops } from '../Two shops kit.mjs';

// the card built, reported and landed on this machine, on the code of the shop as it stands there
function lands(e, m, no, file) {
  const wt = wtOf(m.ok('dispatch', String(no)));
  commitFile(wt, file, 'it does\n', file);
  assert.match(e.ok(['report', `B${/-B(\d+)/.exec(path.basename(wt))[1]}`, '--done', 'all'], { cwd: wt }), new RegExp(`landed at .*cards ${no} done`));
}

const columns = (m) => Object.fromEntries(m.json('list', 'cards').cards.map((c) => [c.no, c.column]));
const doneWhen = (m, no) => m.ok('show', String(no)).split('\n').filter((line) => /^ +\d\. /.test(line)).map((line) => line.trim());

test('a machine reads the board after a check and a landing of another one, and goes on with a check and a landing of its own', withEnv(ON_TRIAL, (e) => {
  const { one, two, there } = twoShops(e);
  const door = e.leaf('The door works', ['[run:fast] it opens', '[run:fast] it shuts'], [], { cwd: one.dir });
  one.ok('probe', String(door), '--test', 'the door opens', '--criterion', '1');

  assert.match(check(e, one).all, /filed card 3 for "the door opens"/);
  two.ok('sync');
  assert.deepEqual(columns(two), columns(one));
  assert.match(doneWhen(two, door)[0], /^1\. failed: .*"the door opens" failed in a run of \d{4}-\d\d-\d\d on the target at [0-9a-f]{7} · not met while defect 3 is open on it$/);

  lands(e, one, 3, 'opens.txt');
  git(two.shop, 'pull', '-q', one.shop, 'main');
  two.ok('sync');
  assert.match(doneWhen(two, door)[0], /^1\. seen: .*"the door opens" of fast passed in a run of \d{4}-\d\d-\d\d on the target at [0-9a-f]{7}$/);
  assert.match(two.ok('show', '3'), /^batch of \S+, act \d+, commit [0-9a-f]{40}: it lies on the machine that made it$/m);
  for (const said of [two.ok('next'), two.ok('show', '3'), two.ok('show', String(door))]) assert.doesNotMatch(said, /null|undefined/);

  assert.match(check(e, two).all, /^R1 fast green/m);
  assert.equal(columns(two)[3], 'done');
  two.ok('probe', String(door), '--test', 'the door shuts', '--criterion', '2');
  two.ok('add', '--under', `${door}.2`, ...WORDS);
  lands(e, two, 4, 'shuts.txt');
  assert.deepEqual(columns(two), { 1: 'delivered', [door]: 'delivered', 3: 'done', 4: 'done' });

  git(one.shop, 'pull', '-q', two.shop, 'main');
  one.ok('sync');
  assert.deepEqual(doneWhen(one, door).map((line) => line.slice(0, 7)), ['1. seen', '2. seen']);
  assert.match(check(e, one).all, /^R\d+ fast green/m);
  assert.deepEqual(columns(one), columns(two));
  two.ok('sync');
  assert.equal(one.tip(), there());
  assert.equal(two.tip(), there());
}));

test('a result that a machine keeps for a test no criterion names stays the result of its own run, whatever another machine ran since', withEnv(ON_TRIAL, (e) => {
  const { one, two } = twoShops(e);
  const door = e.leaf('The door works', '[run:fast] it opens', [], { cwd: one.dir });
  commitFile(one.shop, 'opens.txt', 'it does\n', 'opens');
  git(two.shop, 'pull', '-q', one.shop, 'main');
  two.ok('sync');
  two.ok('probe', String(door), '--test', 'the door opens', '--criterion', '1');
  assert.match(check(e, two).all, /^R1 fast green/m);
  two.ok('edit', String(door), '--replace-c', '[run:fast] it opens wide', ...WORDS);

  git(one.shop, 'rm', '-q', 'opens.txt');
  git(one.shop, 'commit', '-qm', 'gone');
  git(two.shop, 'pull', '-q', one.shop, 'main');
  assert.match(check(e, one).all, /^R1 fast RED/m);
  two.ok('sync');
  two.ok('probe', String(door), '--test', 'the door opens', '--criterion', '1', '--why', 'it says the same');
  assert.doesNotMatch(doneWhen(two, door)[0], /^1\. seen/);
  assert.notEqual(columns(two)[door], 'delivered');
}));

test('a machine calls a check red on the target no longer once another machine saw it green on newer code', withEnv(ON_TRIAL, (e) => {
  const { one, two } = twoShops(e);
  e.leaf('The door works', '[run:fast] it opens', [], { cwd: one.dir });
  two.ok('sync');
  assert.match(check(e, two).all, /^R1 fast RED/m);
  assert.match(two.ok('next'), /fast is red on main/);
  commitFile(one.shop, 'opens.txt', 'it does\n', 'opens');
  assert.match(check(e, one).all, /^R1 fast green/m);
  two.ok('sync');
  assert.doesNotMatch(two.ok('next'), /fast is red on main/);
}));

test('a machine that takes back its landing of a card which another machine landed again since hears that the card stays landed, by whom and at which commit', withEnv(ON_TRIAL, (e) => {
  const { one, two } = twoShops(e);
  commitFile(one.shop, 'opens.txt', 'it does\n', 'opens');
  git(two.shop, 'pull', '-q', one.shop, 'main');
  const card = e.card('The door shuts', '[see] it shuts', [], { cwd: one.dir });
  const built = (m, file) => {
    const wt = wtOf(m.ok('dispatch', String(card)));
    commitFile(wt, file, 'it does\n', file);
    e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  };
  built(one, 'shuts.txt');
  git(two.shop, 'pull', '-q', one.shop, 'main');
  two.ok('sync');
  two.ok('return', String(card), ...WORDS);
  built(two, 'shuts again.txt');
  git(one.shop, 'pull', '-q', two.shop, 'main');
  one.ok('sync');
  assert.match(one.ok('revert', 'B1', '--why', 'the first one', ...WORDS), new RegExp(`card ${card} stays landed by a batch of two on \\S+ at [0-9a-f]{7}`));
  assert.equal(one.card(card).column, two.card(card).column);
}));

test('on a board of one machine a dispatch stays one write, with its checkout made', withEnv(ON_TRIAL, (e) => {
  const { machines: [one] } = workspaces(e, ['one']);
  one.ok('init', 'sell shoes', '--local', ...WORDS);
  one.ok('repo', 'add', 'shop', makeRepo(path.join(e.base, 'shop')));
  one.ok('set', 'product', 'shop', ...WORDS);
  const card = e.card('The door opens', '[see] it opens', [], { cwd: one.dir });
  const before = one.writes();
  const wt = wtOf(one.ok('dispatch', String(card)));
  assert.equal(one.writes(), before + 1);
  assert.equal(git(wt, 'rev-parse', '--abbrev-ref', 'HEAD'), one.json('show', 'B1').branch);
}));
