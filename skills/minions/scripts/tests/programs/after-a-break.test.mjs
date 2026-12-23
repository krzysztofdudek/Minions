import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PATIENCE, SCRIPT, commitFile, git, makeRepo, track, withEnv } from '../board.mjs';
import { cloneRepo } from '../helpers.mjs';
import { forgetProcessCaches, pidAlive } from '../../lib/util.mjs';
import { LEAD_SEND, makeLeadSender } from '../../lib/leadthread.mjs';
import { engineCtx, engineLoop, engineTick } from '../../lib/engine.mjs';
import { HEAD, runner } from '../engine-kit.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';

// a worker that writes down each of its turns, stops on a question in the first one and ends the others without a report
const ASKS_ONCE = `${HEAD}const inCode = fs.existsSync('stock.txt');
if (inCode && !fs.existsSync('door.txt')) {
  fs.writeFileSync('door.txt', 'red\\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'the door');
}
const turns = path.join(process.env.MINIONS_ROOT, '..', 'turns.txt');
fs.appendFileSync(turns, label + '\\n');
if (fs.readFileSync(turns, 'utf8') === label + '\\n') {
  const [card] = JSON.parse(spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'show', label, '--json'], { encoding: 'utf8' }).stdout).cards;
  const file = path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { [card]: { state: 'stuck', note: 'Which colour is the door?', ...(inCode ? {} : { doc: 'The door as it stands.' }) } } }));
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

test('a landing of another machine that touches the files of a returned batch starts one turn on it, and one that touches others none', withEnv(ON_TRIAL, async (e) => {
  const code = makeRepo(path.join(e.base, 'code'));
  commitFile(code, 'stock.txt', 'shoes\n', 'the stock');
  const shopOf = (m) => path.join(e.base, `shop of ${m.name}`);
  let byHand;
  const { machines: [one, two] } = sharedBoard(e, ['one', 'two'], (m) => {
    m.ok('repo', 'add', 'shop', cloneRepo(code, shopOf(m)));
    for (const [name, value] of [['product', 'shop'], ['worktrees', path.join(e.base, 'trees', '{name}')], ['engine.tags', 'feature:work'], ['runner.worker.cmd', runner(e, 'worker.mjs', ASKS_ONCE)]]) m.ok('set', name, value, ...WORDS);
    m.ok('tag', 'feature:work', '--title', 'The work', ...WORDS);
    e.card('Paint the door', '[see] it is red', ['--tag', 'feature:work'], { cwd: m.dir });
    byHand = ['Wash the window', 'Mend the door'].map((title) => e.card(title, `[see] ${title} is done`, [], { cwd: m.dir }));
    m.ok('engine', 'on', ...WORDS);
  });
  two.ok('repo', 'add', 'shop', cloneRepo(code, shopOf(two)));
  await round(e, one);
  await round(e, one);
  one.ok('answer', 'Q1', 'red');
  await round(e, one);
  await round(e, one);
  assert.equal(turnsOf(one).length, 2, 'its worker has met all there is');
  two.ok('sync');
  const turnsAfter = async (no, file) => {
    const [, batch, checkout] = two.ok('dispatch', String(no)).match(/^(B\d+) open: .* · (.+)$/m);
    commitFile(checkout, file, 'new\n', `${no}: ${file}`);
    e.ok(['report', batch, '--done', 'all'], { cwd: checkout, env: { MINIONS_WORKTREES: undefined } });
    git(shopOf(one), 'pull', '-q', '--ff-only', shopOf(two), 'main');
    for (let i = 0; i < 3; i++) await round(e, one);
    return turnsOf(one).length;
  };
  assert.equal(await turnsAfter(byHand[0], 'window.txt'), 2);
  assert.equal(await turnsAfter(byHand[1], 'door.txt'), 3);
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

// what a watch started now tells: the words that name its new things, or nothing when it ends with none
function watch(e, dir) {
  const child = track(spawn(process.execPath, [SCRIPT, 'watch', '--for', '0.01', '--json'], { cwd: dir, env: e.env(), stdio: ['ignore', 'pipe', 'inherit'] }));
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  return new Promise((resolve) => child.once('close', () => resolve(JSON.parse(out).new.map((x) => x.line.match(/the (door|gate|roof|step|lamp)/)?.[1] ?? x.line).sort())));
}

const ask = (what) => ['ask', '--scope', 'once', `Which colour is the ${what}?`, '--context', 'It is not said.', '--option', 'red => it is seen', '--option', 'grey => it is quiet', '--recommend', '1', '--because', 'guests look for it', '--nothing-waits'];

test('a watch and the lead thread each tell once what stands after a break, and nothing that ended meanwhile; what ended and came back is told again', withEnv(ON_TRIAL, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-lead']);
  const sends = [];
  let at = 0;
  let idea;
  // a hub started anew each time, so that it knows only what is written down
  const hub = async () => {
    const before = sends.length;
    at += 2 * 60 * LEAD_SEND.idleLookMs;
    await makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push(message), { ok: true, said: '' }), now: () => at }).pass([e.dir]);
    // among several things an idea is named by its number alone
    return sends.slice(before).flatMap((m) => m.split('\n')).map((l) => (l.startsWith(`owner · ${idea} `) ? 'step' : l.match(/^owner · .*the (door|gate|roof|lamp)/)?.[1])).filter(Boolean).sort();
  };
  for (const what of ['door', 'gate', 'roof']) e.ok(ask(what));
  idea = e.ok(['add', 'Mend the step', '--result', 'record', '--c', '[see] ok', '--plain', 'Nobody trips over the step.']).match(/^(\d+) /m)[1];
  e.ok(['withdraw', 'Q2', '--why', 'there is no gate', ...WORDS]);
  assert.deepEqual(await watch(e, e.dir), ['door', 'roof', 'step']);
  assert.deepEqual(await hub(), ['door', 'roof', 'step'], 'the thread keeps a mark of its own');
  assert.deepEqual(await Promise.all([watch(e, e.dir), hub()]), [[], []]);
  e.ok(['drop', idea, '--why', 'the step is new']);
  e.clock.shift(5000);
  e.ok(['reopen', idea, '--why', 'it is not']);
  e.ok(ask('lamp'));
  assert.deepEqual(await Promise.all([watch(e, e.dir), hub()]), [['lamp', 'step'], ['lamp', 'step']]);
  assert.deepEqual(await Promise.all([watch(e, e.dir), hub()]), [[], []]);
}));

test('a watch that slept looks at the shared record first: it tells nothing that another machine ended, and nothing twice when its own acts take new numbers', withEnv(ON_TRIAL, async (e) => {
  const { machines: [one, two] } = sharedBoard(e, ['one', 'two']);
  two.ok(...ask('door'));
  one.ok('sync');
  one.goesAway();
  one.ok(...ask('gate'));
  assert.deepEqual(await watch(e, one.dir), ['door', 'gate']);
  two.ok('withdraw', 'Q1', '--why', 'there is no door', ...WORDS);
  two.ok(...ask('roof'));
  two.ok(...ask('step'));
  two.ok('withdraw', 'Q3', '--why', 'there is no step', ...WORDS);
  two.ok(...ask('lamp'));
  one.comesBack();
  assert.equal(one.json('watch', 'thread', 'thread-lead').waiting, 3, 'a thread named now is told of none of what waits, on whichever machine it was asked');
  assert.deepEqual(await watch(e, one.dir), ['lamp', 'roof']);
  assert.deepEqual(await watch(e, one.dir), []);
}));
