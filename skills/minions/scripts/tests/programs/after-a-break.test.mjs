import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PATIENCE, SCRIPT, withEnv } from '../board.mjs';
import { forgetProcessCaches, pidAlive } from '../../lib/util.mjs';
import { engineCtx, engineLoop, engineTick } from '../../lib/engine.mjs';
import { HEAD, runner } from '../engine-kit.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';

// a worker that writes down each of its turns, stops on a question in the first one and ends the others without a report
const ASKS_ONCE = `${HEAD}const turns = path.join(process.env.MINIONS_ROOT, '..', 'turns.txt');
fs.appendFileSync(turns, label + '\\n');
if (fs.readFileSync(turns, 'utf8') === label + '\\n') {
  const [card] = JSON.parse(spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'show', label, '--json'], { encoding: 'utf8' }).stdout).cards;
  const file = path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { [card]: { state: 'stuck', note: 'Which colour is the door?', doc: 'The door as it stands.' } } }));
  m('report', label);
}
`;

const turnsOf = (m) => fs.readFileSync(path.join(m.dir, '..', 'turns.txt'), 'utf8').trim().split('\n');

const ctxOf = (e, m) => engineCtx(m.dir, e.env());

// one round of an engine that goes on by itself, with no command that would look at the shared record for it, and the end of the workers it started; what it said
async function round(e, m) {
  forgetProcessCaches();
  const said = engineTick(ctxOf(e, m)).done.join('\n');
  await workersEnd(e, m);
  return said;
}

async function workersEnd(e, m) {
  const pids = [...ctxOf(e, m).board().agents.values()].filter((a) => a.state === 'running').map((a) => a.pid);
  const end = Date.now() + PATIENCE;
  while (pids.some(pidAlive)) {
    assert.ok(Date.now() < end, 'the workers end');
    await new Promise((r) => setTimeout(r, 50));
  }
}

// two machines of one board whose engine hands out the cards of these titles
const working = (e, ...titles) => sharedBoard(e, ['one', 'two'], (m) => {
  m.ok('tag', 'feature:work', '--title', 'The work', ...WORDS);
  for (const [name, value] of [['engine.tags', 'feature:work'], ['runner.worker.cmd', runner(e, 'worker.mjs', ASKS_ONCE)]]) m.ok('set', name, value, ...WORDS);
  for (const title of titles) m.files(title, '--tag', 'feature:work');
  m.ok('engine', 'on', ...WORDS);
}).machines;

test('an engine that worked away from the shared record goes on once with an answer that another machine gave meanwhile', withEnv(ON_TRIAL, async (e) => {
  const [one, two] = working(e, 'Paint the door');
  await round(e, one);
  await round(e, one);
  assert.equal(turnsOf(one).length, 1, 'its worker stopped on a question');
  two.ok('sync');
  one.goesAway();
  one.ok('edit', '1', '--why', 'guests see it first');
  await round(e, one);
  assert.equal(turnsOf(one).length, 2, 'the edit starts a turn, which nobody else hears of yet');
  two.ok('answer', 'Q1', 'red');
  one.comesBack();
  const back = [await round(e, one), await round(e, one), await round(e, one)];
  assert.equal(turnsOf(one).length, 3, 'the answer starts one turn');
  assert.match(back.join('\n'), /A3 worker w1 started on B1/);
}));

test('an engine that slept while another machine worked looks at the shared record before it hands anything out', withEnv(ON_TRIAL, async (e) => {
  const [one, two] = working(e, 'Paint the door', 'Oil the hinges');
  two.ok('sync');
  two.ok('drop', '1', '--why', 'the door is new', ...WORDS);
  assert.match(await round(e, one), /B1 dispatched: 1 card/);
  assert.deepEqual(one.json('show', 'B1').cards, [2], 'the card dropped elsewhere meanwhile is not handed out');
}));

test('an engine stopped in the middle of a round leaves the rest to the next one, which starts nothing twice', withEnv(ON_TRIAL, async (e) => {
  const [one] = working(e, 'Paint the door', 'Oil the hinges', 'Wash the steps');
  one.ok('set', 'wip', '3', ...WORDS);
  one.ok('set', 'batch.max', '1', ...WORDS);
  const stop = new AbortController();
  const loop = engineLoop(one.dir, { signal: stop.signal });
  while (!fs.existsSync(path.join(one.dir, '.minions', 'local', 'agents', 'A1.json'))) await new Promise(setImmediate);
  stop.abort();
  await loop;
  const started = () => [...ctxOf(e, one).board().agents.values()].map((a) => a.ref);
  assert.ok(started().length < 3, 'the round was not over');
  await round(e, one);
  assert.equal(started().length, 3);
  assert.equal(new Set(started()).size, 3, 'one worker for each card');
}));
