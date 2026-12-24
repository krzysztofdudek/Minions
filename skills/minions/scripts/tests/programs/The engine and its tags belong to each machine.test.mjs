import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { git, makeRepo, script, until, withEnv } from '../board.mjs';
import { pidAlive } from '../../lib/util.mjs';
import { POSIX } from '../Say kit.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';

const sent = (origin) => git(origin, 'log', '-p', '--all', '--format=%B');

// two clones with a runner each; the card of requirement 1 carries the tag feature:alpha, that of requirement 2 feature:beta
function twoMachines(e) {
  const shop = makeRepo(path.join(e.base, 'shop'));
  const worker = `${script(e, 'worker.mjs', 'setTimeout(() => {}, 600000);\n')} {prompt}`;
  const made = sharedBoard(e, ['one', 'two'], (m) => {
    m.ok('repo', 'add', 'shop', shop);
    m.ok('set', 'product', 'shop', ...WORDS);
    for (const [tag, what] of [['feature:alpha', 'The door shuts'], ['feature:beta', 'The window opens']]) {
      m.ok('tag', tag, '--title', tag, ...WORDS);
      e.leaf(what, '[run] it works', ['--tag', tag], { cwd: m.dir });
    }
  });
  const [one, two] = made.machines;
  two.ok('repo', 'add', 'shop', shop);
  for (const m of made.machines) m.ok('set', 'runner.worker.cmd', worker, ...WORDS);
  return { ...made, one, two };
}

const agentsOf = (m) => m.json('list', 'agents').agents;
const round = (m) => m.ok('_engine', '--once');
const pidOf = (m, label) => Number(m.ok('show', label).match(/ · pid (\d+)/)[1]);
const columns = (m) => m.json('list', 'cards').cards.filter((c) => c.kind !== 'requirement').map((c) => [c.title, c.column]);

test('An engine with no tag set takes nothing. Tags set on one clone change nothing on another and stand in no file that is sent.', POSIX, withEnv(ON_TRIAL, (e) => {
  const { origin, one, two } = twoMachines(e);
  two.ok('engine', 'on', ...WORDS);
  assert.doesNotMatch(round(two), /card opened|started on/);
  assert.match(two.ok('next'), /engine tags: none · the engine and the lead take nothing/);
  assert.deepEqual(agentsOf(two), []);

  one.ok('set', 'engine.tags', 'feature:alpha', ...WORDS);
  two.ok('sync');
  assert.equal(two.json('config')['engine.tags'] ?? null, null);
  assert.doesNotMatch(round(two), /card opened|started on/);

  two.ok('set', 'engine.tags', 'feature:beta', ...WORDS);
  assert.deepEqual(one.json('config')['engine.tags'], ['feature:alpha']);
  assert.match(round(two), /A1 worker w1 started on B1/);
  two.files('paint it', '--tag', 'feature:alpha');
  assert.match(two.ok('next'), /^cards: .*1 outside this machine's tags/m);
  assert.deepEqual(columns(two), [['The window opens (criterion 1)', 'doing']]);
  two.ok('sync');
  one.ok('sync');
  assert.deepEqual(one.json('config')['engine.tags'], ['feature:alpha']);
  assert.doesNotMatch(sent(origin), /engine\.tags/);
  two.ok('stop', '--hard', ...WORDS);
}));

test('`engine on` and `engine off` change only the clone they run on; `stop --hard` stops the agents and the rounds of every clone at its next sync, and `start` starts them again.', POSIX, withEnv(ON_TRIAL, async (e) => {
  const { origin, one, two } = twoMachines(e);
  one.ok('set', 'engine.tags', 'feature:alpha', ...WORDS);
  two.ok('set', 'engine.tags', 'feature:beta', ...WORDS);
  assert.match(two.ok('engine', 'on', '--words', 'this computer of mine drives'), /^engine on on this machine: /m);
  assert.doesNotMatch(sent(origin), /this computer of mine drives/);
  one.ok('sync');
  assert.match(round(one), /^(?![\s\S]*started on)/);
  one.ok('engine', 'on', ...WORDS);
  assert.match(round(one), /worker w1 started on B1/);
  round(two);
  two.ok('engine', 'off', '--why', 'a quiet evening on this computer');
  one.ok('sync');
  two.ok('sync');
  assert.match(one.ok('next'), /the engine is on/);
  assert.match(two.ok('next'), /the engine is off.*a quiet evening/);
  assert.doesNotMatch(sent(origin), /a quiet evening/);
  two.ok('engine', 'on', ...WORDS);
  one.ok('sync');
  two.ok('sync');

  const theirs = agentsOf(two).find((a) => a.state === 'running');
  const pid = pidOf(two, theirs.label);
  assert.ok(pidAlive(pid));
  assert.match(one.ok('stop', '--hard', ...WORDS), /every other clone of this board stops its agents at its next sync/);
  assert.ok(pidAlive(pid), 'nothing reaches into the other machine');
  assert.match(two.ok('sync'), /the board is stopped: stopped A\d+ here/);
  await until('the agent of the other clone is stopped', () => !pidAlive(pid), 20000);
  round(two);
  assert.deepEqual(agentsOf(two).filter((a) => a.state === 'running'), []);
  assert.doesNotMatch(round(two), /started on/);

  one.ok('start', ...WORDS);
  two.ok('sync');
  assert.match(round(two), /worker w\d+ started on B\d+/);
  const again = agentsOf(two).find((a) => a.state === 'running');
  assert.ok(again && again.label !== theirs.label);
  two.ok('stop', '--hard', ...WORDS);
  one.ok('sync');
}));
