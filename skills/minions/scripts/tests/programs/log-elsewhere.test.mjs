import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { engineCtx, engineTick } from '../../lib/engine.mjs';
import { world } from '../sync-kit.mjs';
import { HEAD, SLOW, go, runner, setup, tick, settle } from '../engine-kit.mjs';

const DAY = 24 * 60 * 60 * 1000;
const ENDS = `${HEAD}console.log(JSON.stringify({ minions: 'checkout', state: 'none' }));\n`;

test('on another machine show of the card names the machine that holds the log and the day it goes', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'the card', '--result', 'record', '--c', '[see] there', '--area', 'a', '--words', 'w']);
  const opened = one.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  one.m.ok(['run', 'hello', '--cmd', 'node -e "console.log(1)"']);
  const hand = path.join(e.base, 'report.json');
  fs.writeFileSync(hand, JSON.stringify({ cards: { 1: { state: 'done', proof: 'there', doc: 'what was found' } } }));
  one.m.ok(['report', opened, '--file', hand]);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.match(two.m.ok(['show', '1']), /^log on .+, goes \d{4}-\d\d-\d\d: .*report of /m);
  assert.doesNotMatch(two.m.ok(['show', '1']), /^log here/m);
}));

test('the log of an agent is counted from its end, on the machine that made it and on another alike', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  e.card('make it', '[see] it works', ['--tag', 'feature:work', '--area', 'a']);
  // the start is recorded ten days back and the end today, and it is read five days later
  e.clock.shift(-10 * DAY);
  // a round of the engine as a process of its own would not see the moved clock
  const round = () => engineTick(engineCtx(e.dir, e.env()));
  await round();
  go(e, 'B1');
  await settle(e);
  e.clock.shift(10 * DAY);
  await round();
  assert.doesNotMatch(e.ok(['show', 'A1']), / running /);
  e.clock.shift(5 * DAY);
  e.ok(['run', 'hello', '--cmd', 'node -e 0']);
  assert.match(e.ok(['show', 'A1']), /^log:$/m);
  const goes = /^log here, goes (\S+): .*A1/m.exec(e.ok(['show', 'B1']))?.[1];
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'zzzzzzzz\n');
  assert.match(e.ok(['show', 'B1']), new RegExp(`^log on .+, goes ${goes}: .*A1`, 'm'));
}));

test('nothing is kept of the log of a reviewer that ended without a verdict once its batch is cancelled', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'ends.mjs', ENDS), '--words', 'use the script']);
  e.card('secure it', '[see] it is safe', ['--tag', 'feature:work', '--class', 'critical', '--area', 'auth']);
  tick(e);
  await settle(e);
  tick(e);
  await settle(e);
  e.ok(['cancel', 'B1', '--why', 'not wanted']);
  tick(e);
  await settle(e);
  assert.doesNotMatch(e.ok(['show', 'A2']), / running /);
  e.clock.shift(15 * DAY);
  e.ok(['run', 'hello', '--cmd', 'node -e 0']);
  const agents = path.join(e.dir, '.minions', 'local', 'agents');
  assert.deepEqual(fs.readdirSync(agents).filter((n) => n.endsWith('.kept')), []);
  assert.match(e.ok(['show', 'A2']), /^its log went after 14 days$/m);
}));
