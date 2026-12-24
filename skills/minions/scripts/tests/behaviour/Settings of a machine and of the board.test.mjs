import { test } from 'node:test';
import assert from 'node:assert/strict';
import { git, withEnv } from '../board.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';

const MACHINE = [
  ['runner.worker.cmd', 'claude -p {prompt}'],
  ['agents.worker.hard', 'some-model provider=p effort=high'],
  ['wip', '7'],
  ['budget.agents.day', '9'],
];

// everything the remote was ever sent, so a value that left the machine shows even when a later write took it back
const sent = (origin) => git(origin, 'log', '-p', '--all', '--format=%B');

test('a runner, a model and a limit set on one clone hold there, are sent nowhere and change nothing on another; a check and a review setting hold on both', withEnv(ON_TRIAL, (e) => {
  const { origin, machines: [one, two], there } = sharedBoard(e);
  const before = { tip: there(), wip: two.json('config').wip };
  for (const [key, value] of MACHINE) assert.match(one.ok('set', key, value, ...WORDS), /kept by this machine$/m);
  assert.equal(there(), before.tip);
  assert.equal(one.tip(), before.tip);
  assert.doesNotMatch(sent(origin), /claude -p|some-model|budget\.agents|"wip"/);

  const mine = one.json('config');
  for (const [key, value] of MACHINE) {
    assert.equal(String(mine[key]), value);
    assert.equal(mine.homes[key], 'this machine');
  }
  two.ok('sync');
  const theirs = two.json('config');
  assert.equal(theirs.wip, before.wip);
  for (const key of ['runner.worker.cmd', 'agents.worker.hard', 'budget.agents.day']) assert.equal(theirs[key] ?? null, null);
  assert.match(two.refused('engine', 'on'), /the engine needs a worker runner/);

  assert.match(one.ok('set', 'checks.fast.cmd', 'node check.mjs', ...WORDS), /kept by the board$/m);
  one.ok('set', 'review.standard', 'before', ...WORDS);
  two.ok('sync');
  for (const m of [one, two]) {
    const config = m.json('config');
    assert.equal(config['review.standard'], 'before');
    assert.match(m.ok('config'), /^checks\.fast\.when = landing {3}· the board$/m);
    assert.match(m.ok('config'), /^review\.standard = before {3}· the board$/m);
  }
  assert.match(one.ok('config'), /^wip = 7 {3}· this machine$/m);
  assert.equal(one.json('config').wip, 7);

  one.goesAway();
  one.files('written while the remote is away');
  one.ok('set', 'wip', '4', ...WORDS);
  two.files('written first by the other one');
  one.comesBack();
  one.ok('sync');
  assert.equal(one.titles().length, 2);
  assert.equal(one.json('config').wip, 4);
}));
