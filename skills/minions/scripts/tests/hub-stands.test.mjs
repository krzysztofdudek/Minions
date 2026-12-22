import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, git, commitFile, pagePiece } from './helpers.mjs';
import { rootCtx } from '../lib/server.mjs';
import { standsOn } from '../lib/live.mjs';
import { machineStands, boardSummary, stopCount, HUB_PAGE } from '../lib/hub.mjs';
import { PRESETS } from '../lib/presets.mjs';
import { LIMITED, home, board, eventsOf, agentsDone } from './hub-drive-kit.mjs';

test('each board and the machine say in one line what the work stands on now, and stale work is listed with its move', withEnv({ git: false }, async (e) => {
  const ctxOf = (dir) => rootCtx(dir);
  const stands = (dir) => standsOn(ctxOf(dir));

  const quiet = board(e, 'quiet', { engine: false });
  e.ok(['ask', '--scope', 'once', 'Which colour?', '--words', 'w'], { cwd: quiet });
  assert.equal(stands(quiet).on, 'owner');
  assert.equal(stands(quiet).line, 'the owner: the engine is off, 1 thing waits on the owner');

  const asks = board(e, 'asks');
  e.ok(['ask', '--scope', 'once', 'Which colour?', '--words', 'w'], { cwd: asks });
  e.ok(['ask', '--scope', 'once', 'Which size?', '--words', 'w'], { cwd: asks });
  assert.equal(stands(asks).line, 'the owner: 2 things');

  const outside = board(e, 'outside');
  e.ok(['ask', 'may the template change?', '--to', 'outside', '--who', 'Anna, finance', '--default', 'keep the old one', '--words', 'w'], { cwd: outside });
  assert.equal(stands(outside).on, 'outside');
  assert.equal(stands(outside).line, 'people outside: 1 question');

  const far = board(e, 'far');
  const other = makeRepo(path.join(e.base, 'other'));
  e.ok(['repo', 'add', 'other', other], { cwd: far });
  e.ok(['add', '--tag', 'feature:work', 'theirs', '--c', '[see] looks right', '--area', 'b', '--repo', 'other', '--words', 'w'], { cwd: far });
  fs.rmSync(path.join(far, '.minions', 'local', 'repos.json'));
  assert.equal(stands(far).on, 'away');
  assert.equal(stands(far).line, 'a place this machine cannot reach: other (1 card)');

  const idle = board(e, 'idle');
  assert.deepEqual([stands(idle).on, stands(idle).line], ['nothing', 'nothing: nothing is left to do']);

  const gates = board(e, 'gates');
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', gates, origin);
  git(gates, 'remote', 'add', 'origin', origin);
  git(gates, 'fetch', '-q', 'origin');
  e.ok(['engine', 'off'], { cwd: gates });
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests'], { cwd: gates });
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w'], { cwd: gates });
  const wt = e.ok(['dispatch', '1', '--by', 'w1'], { cwd: gates }).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'page.txt', 'the page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['engine', 'on', '--words', 'drive'], { cwd: gates });
  assert.equal(stands(gates).on, 'gates');
  assert.match(stands(gates).line, /^the gates of 1 pull request/);

  const stale = board(e, 'stale', { engine: false });
  e.ok(['set', 'stale', '0', '--words', 'w'], { cwd: stale });
  e.ok(['add', '--tag', 'feature:work', 'left alone', '--c', 'works', '--area', 's', '--words', 'w'], { cwd: stale });
  e.ok(['dispatch', '1', '--by', 'w1'], { cwd: stale });
  const left = stands(stale).stale;
  assert.deepEqual(left.map((x) => x.label), ['B1']);
  assert.match(left[0].move, / takeover B1 --worker <name> --why "…"$/);

  const broke = board(e, 'broke', { worker: LIMITED });
  e.ok(['set', 'runner.worker.output', 't3-json', '--words', 'w'], { cwd: broke });
  e.ok(['set', 'runner.worker.limit', PRESETS['t3-workflow'].limit, '--words', 'w'], { cwd: broke });
  e.ok(['set', 'attempts', '1', '--words', 'w'], { cwd: broke });
  e.ok(['add', '--tag', 'feature:work', 'some work', '--c', 'works', '--area', 'c', '--words', 'w'], { cwd: broke });
  e.ok(['_engine', '--once'], { cwd: broke });
  await agentsDone([broke]);
  e.ok(['_engine', '--once'], { cwd: broke });
  assert.equal(stands(broke).on, 'credit');
  assert.match(stands(broke).line, /^credit: agents cannot run for lack of credit or a usage limit since /);

  const boards = [quiet, asks, outside, far, idle, gates, stale, broke].map((d) => boardSummary(d));
  const m = machineStands(boards, 'box');
  assert.equal(m.on, 'credit');
  assert.equal(m.line, 'box stands on credit · holds 1 of 8 boards · also the owner: 3 things, the gates of 1 pull request, people outside: 1 question, a place this machine cannot reach');
  assert.match(m.head, /^(No agent|\d+ agents?) at work · 5 things wait on you · out of credit/);
  assert.doesNotMatch(m.head, /box/, 'the head line of the hub page names no machine');
  assert.deepEqual(m.stale.map((x) => [x.boardName, x.label]), [['stale', 'B1']]);
  const undriven = board(e, 'undriven');
  e.ok(['add', '--tag', 'feature:work', 'waits for a driver', '--c', 'works', '--area', 'u', '--words', 'w'], { cwd: undriven });
  assert.equal(stands(undriven).line, 'the owner: the engine is on, but nothing drives it');
  assert.equal(machineStands([boardSummary(undriven)], 'box').line, 'box stands on the owner: 1 board with the engine on that nothing drives');
  const empty = board(e, 'empty', { engine: false });
  assert.equal(stands(empty).line, 'nothing: the engine is off and nothing is left to do');
  const parked = board(e, 'parked', { engine: false });
  e.ok(['add', '--tag', 'feature:work', 'waits for the engine', '--c', 'works', '--area', 'p', '--words', 'w'], { cwd: parked });
  assert.equal(machineStands([boardSummary(empty), boardSummary(parked)], 'box').line, 'box stands on the owner: 1 board with work left and the engine off · holds 1 of 2 boards');
  fs.mkdirSync(path.join(undriven, '.minions', 'local'), { recursive: true });
  fs.writeFileSync(path.join(undriven, '.minions', 'local', 'server.json'), JSON.stringify({ pid: process.pid }));
  assert.equal(stands(undriven).line, 'nothing: work is starting');
  assert.equal(machineStands([boardSummary(undriven), boardSummary(empty)], 'box').line, 'box stands on nothing: work is starting on 1 board');

  const calm = machineStands(boards.filter((b) => b.name !== 'broke'), 'box');
  assert.equal(calm.line, 'box stands on the owner: 3 things · holds 2 of 7 boards · also the gates of 1 pull request, people outside: 1 question, a place this machine cannot reach');
}));

test('an engine\'s claim of a shared board fills only a record that names no machine, and never outranks the owner\'s words', withEnv({ git: false }, (e) => {
  const one = home(e, 'one', { machine: 'one' });
  const dir = board(e, 'claimed', { engine: false, shared: true });
  const events = path.join(dir, '.minions', 'events');
  const write = (id, n, by, more) => fs.writeFileSync(path.join(events, `${id}.jsonl`), `${JSON.stringify({ id: `${id}.1`, n, at: '2026-12-05T10:00:00Z', by, do: 'engine', ...more })}\n`);
  const machine = () => {
    const x = rootCtx(dir).board().engine;
    return [x.on, x.machine];
  };
  const top = Math.max(...eventsOf(dir).map((x) => x.n));
  write('aaaaaaaa', top + 1, 'owner', { on: true });
  write('bbbbbbbb', top + 4, 'engine', { on: true, machine: 'one' });
  assert.deepEqual(machine(), [true, 'one']);
  write('cccccccc', top + 2, 'owner', { on: true, machine: 'two' });
  assert.deepEqual(machine(), [true, 'two']);
  assert.match(e.ok(['_engine', '--once'], { cwd: dir, env: { MINIONS_HOME: one } }), /runs on two/);
  write('cccccccc', top + 2, 'owner', { on: false });
  assert.deepEqual(machine(), [false, null]);
}));

test('the machine line and a board count the owner\'s own tasks as the hub\'s list does: one number for what waits on him', withEnv({ git: false }, async (e) => {
  const mixed = board(e, 'mixed', { engine: false });
  e.ok(['ask', '--scope', 'once', 'Which colour?', '--words', 'w'], { cwd: mixed });
  e.ok(['add', 'Send the letter yourself', '--for', 'owner', '--plain', 'The letter only goes out when you send it.', '--words', 'w'], { cwd: mixed });
  const summary = boardSummary(mixed);
  assert.equal(summary.waiting, 2, 'the list holds the question and the task');
  assert.equal(summary.stands.counts.owner, summary.waiting);
  assert.equal(summary.stands.line, 'the owner: the engine is off, 2 things wait on the owner');
  const m = machineStands([summary], 'box');
  assert.match(m.head, /2 things wait on you/);
  assert.equal(m.counts.owner, summary.items.length);

  const only = board(e, 'only', { engine: false });
  e.ok(['add', 'Post the cheque', '--for', 'owner', '--plain', 'Only you can post it.', '--words', 'w'], { cwd: only });
  const alone = boardSummary(only);
  assert.equal(alone.stands.counts.owner, 1);
  assert.equal(alone.stands.on, 'owner');
}));

test('a pull request still in care is no thing waiting on the owner: the hub list, its board tile and the machine line count alike, and the gates stay a count of their own', withEnv({ git: false }, async (e) => {
  const care = board(e, 'care');
  const origin = path.join(e.base, 'care-origin.git');
  git(e.base, 'clone', '-q', '--bare', care, origin);
  git(care, 'remote', 'add', 'origin', origin);
  git(care, 'fetch', '-q', 'origin');
  e.ok(['engine', 'off'], { cwd: care });
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests'], { cwd: care });
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w'], { cwd: care });
  const wt = e.ok(['dispatch', '1', '--by', 'w1'], { cwd: care }).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'page.txt', 'the page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['ask', '--scope', 'once', 'Which colour?', '--words', 'w'], { cwd: care });
  e.ok(['add', 'Send the letter yourself', '--for', 'owner', '--plain', 'The letter only goes out when you send it.', '--words', 'w'], { cwd: care });
  const summary = boardSummary(care);
  assert.equal(summary.stands.counts.gates, 1);
  assert.equal(summary.stands.counts.owner, 2);
  assert.equal(summary.items.length, 2);
  assert.equal(summary.stops, 1, 'the engine is off with work left, which the first screen lists as a stop');
  assert.equal(summary.waiting, 3);
  assert.match(machineStands([summary], 'box').head, /3 things wait on you/);
}));

test('what stops a board is counted by the tool as the first screen lists it: a board tile, the machine line and the first screen give one number', withEnv({ git: false }, async (e) => {
  const source = fs.readFileSync(HUB_PAGE, 'utf8').replace(/\r\n/g, '\n');
  const stopItems = new Function(`${['ms', 'sessionLeads', 'stopItems'].map((n) => pagePiece(source, n)).join('\n')}\nreturn stopItems;`)();
  const ready = [{ no: 1, title: 'a', blocked: false, unshaped: false }];
  const doing = [{ no: 2, title: 'b' }];
  const hold = (kind, stops) => ({ kind, stops });
  const cases = [
    { engine: { on: false }, lead: null, ready, doing: [], holds: [] },
    { engine: { on: false }, lead: null, ready: [], doing, holds: [] },
    { engine: { on: false }, lead: null, ready: [], doing: [], holds: [] },
    { engine: { on: false }, lead: null, ready: [{ ...ready[0], blocked: true }, { ...ready[0], unshaped: true }], doing: [], holds: [] },
    { engine: { on: false }, lead: 'session', ready, doing, holds: [] },
    { engine: { on: true }, lead: 'engine', ready, doing, holds: [] },
    { engine: { on: true }, lead: 'engine', ready, doing, holds: [hold('credit', true)] },
    { engine: { on: true }, lead: 'engine', ready, doing, holds: [hold('credit', false), hold('remote', true)] },
    { engine: { on: false }, lead: null, ready, doing, holds: [hold('credit', true)] },
  ];
  for (const t of cases) {
    const L = { st: { board: { engine: t.engine, engineAt: null, holds: t.holds } }, lead: { who: t.lead }, ready: t.ready, doing: [{ cards: t.doing }] };
    assert.equal(stopCount(t), stopItems(L).length, JSON.stringify(t));
  }

  const off = board(e, 'off', { engine: false });
  e.ok(['add', '--tag', 'feature:work', 'waits for the engine', '--c', 'works', '--area', 'p', '--words', 'w'], { cwd: off });
  e.ok(['ask', '--scope', 'once', 'Which colour?', '--words', 'w'], { cwd: off });
  const summary = boardSummary(off);
  assert.equal(summary.items.length, 1);
  assert.equal(summary.waiting, 2, 'the question and the engine that is off with work left, as the first screen lists them');
  assert.match(machineStands([summary], 'box').head, /2 things wait on you/);
}));

test('a board that holds only proposed tasks of the owner says they wait on him in its machine line, its head and its count, with the engine on or off', withEnv({ git: false }, (e) => {
  for (const [name, engine] of [['proposed-off', false], ['proposed-on', true]]) {
    const dir = board(e, name, { engine });
    e.ok(['add', 'Post the cheque', '--for', 'owner', '--plain', 'Only you can post it.', '--why', 'the account'], { cwd: dir });
    e.ok(['add', 'Sign the lease', '--for', 'owner', '--plain', 'Only you can sign it.', '--why', 'the flat'], { cwd: dir });
    const summary = boardSummary(dir);
    assert.deepEqual(summary.items.map((x) => [x.kind, x.proposed]), [['task', true], ['task', true]]);
    assert.equal(summary.waiting, 2);
    assert.equal(summary.stands.counts.owner, 2);
    const m = machineStands([summary], 'box');
    assert.equal(m.line, 'box stands on the owner: 2 things', name);
    assert.equal(m.head, 'No agent at work · 2 things wait on you', name);
  }
}));
