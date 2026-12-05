import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, makeRepo, script, git, commitFile, SCRIPT, PATIENCE } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { engineDriver } from '../lib/engine.mjs';
import { rootCtx } from '../lib/server.mjs';
import { standsOn } from '../lib/live.mjs';
import { machineStands, boardSummary } from '../lib/hub.mjs';
import { PRESETS } from '../lib/presets.mjs';

const S = JSON.stringify(SCRIPT);
const HEAD = `import fs from 'node:fs';\nimport path from 'node:path';\nimport { spawnSync } from 'node:child_process';\nconst m = (...a) => { const r = spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr); return r; };\nconst label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];\nconst git = (...a) => spawnSync('git', a, { stdio: 'ignore' });\n`;
const WORK = `const f = 'work-' + label + '.txt';
fs.writeFileSync(f, 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
m('report', label, '--done', 'all', '--note', 'see ' + f);
`;
const WORKER = HEAD + WORK;
const WAITS = `${HEAD}const flag = path.join(process.env.MINIONS_ROOT, '..', 'release-' + path.basename(process.env.MINIONS_ROOT));
for (const end = Date.now() + ${PATIENCE}; !fs.existsSync(flag) && Date.now() < end;) await new Promise((r) => setTimeout(r, 100));
${WORK}`;
const LIMITED = `${HEAD}const said = ${JSON.stringify("You've hit your weekly limit · resets 2am (Europe/Warsaw)")};
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: said }));
process.exit(1);
`;

function raw(url, p = '/') {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, path: p, headers: { host: u.host } }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.end();
  });
}

const state = async (url) => JSON.parse((await raw(url, '/state?scan')).body);

function startHub(e, home, extra = []) {
  const child = spawn(process.execPath, [SCRIPT, 'hub', '--port', '0', ...extra], { cwd: e.base, env: e.env({ MINIONS_HOME: home }) });
  let out = '';
  const got = new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n/m);
      if (m) resolve({ child, url: m[1], out: () => out });
    });
    child.on('close', (code) => reject(new Error(`hub ended with ${code}: ${out}`)));
  });
  return got;
}

async function stopHub(e, home, child) {
  if (child.exitCode != null || child.signalCode != null) return '';
  const closed = new Promise((r) => child.once('close', r));
  const r = e.run(['hub', '--stop'], { cwd: e.base, env: { MINIONS_HOME: home } });
  const late = setTimeout(() => child.kill('SIGKILL'), PATIENCE);
  await closed;
  clearTimeout(late);
  assert.equal(r.code, 0, r.all);
  return r.out;
}

async function until(what, fn, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

function home(e, name, settings = {}) {
  const dir = path.join(e.base, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings));
  return dir;
}

function board(e, name, { worker = WORKER, engine = true, shared = false } = {}) {
  const dir = path.join(e.base, 'boards', name);
  makeRepo(dir);
  e.ok(['init', `${name} goal`, '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`, ...(shared ? ['--shared'] : [])], { cwd: dir });
  e.ok(['set', 'runner.worker.cmd', `${script(e, `${name}-worker.mjs`, worker)} {prompt}`, '--words', 'use the script'], { cwd: dir });
  if (engine) e.ok(['engine', 'on', '--words', 'drive'], { cwd: dir });
  return dir;
}

const column = (e, dir, no) => e.json(['show', String(no)], { cwd: dir }).column;
const eventsOf = (dir) => fs.readdirSync(path.join(dir, '.minions', 'events')).flatMap((f) => fs.readFileSync(path.join(dir, '.minions', 'events', f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));

async function agentsDone(dirs) {
  await until('agents end', () => dirs.every((d) => {
    const ev = eventsOf(d);
    return ev.filter((x) => x.do === 'agent.start').every((a) => ev.some((x) => x.do === 'agent.end' && x.agent === a.id) || !pidAlive(a.pid));
  }));
}

test('hub drives every board whose engine is on, each in an engine process of its own; a serve or a second hub refuses and names it; a stop leaves the engines on and a restart goes on', withEnv({ git: false }, async (e) => {
  const h1 = home(e, 'home1', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const h2 = home(e, 'home2', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const alpha = board(e, 'alpha', { worker: WAITS });
  const beta = board(e, 'beta');
  const off = board(e, 'quiet', { engine: false });
  e.ok(['add', 'alpha work', '--c', 'works', '--area', 'a', '--words', 'w'], { cwd: alpha });
  e.ok(['add', 'beta work', '--c', 'works', '--area', 'b', '--words', 'w'], { cwd: beta });
  e.ok(['add', 'quiet work', '--c', 'works', '--area', 'q', '--words', 'w'], { cwd: off });
  let hub = await startHub(e, h1);
  try {
    await until('beta lands', () => column(e, beta, 1) === 'done');
    assert.notEqual(column(e, alpha, 1), 'done', 'alpha\'s worker still waits, and beta landed meanwhile');
    const da = engineDriver(alpha);
    const db = engineDriver(beta);
    assert.equal(da.via, 'hub');
    assert.equal(da.parent, hub.child.pid);
    assert.equal(db.parent, hub.child.pid);
    assert.notEqual(da.pid, db.pid, 'each board has an engine process of its own');
    assert.equal(engineDriver(off), null, 'a board whose engine is off is not driven');
    assert.deepEqual(eventsOf(off).filter((x) => x.do === 'batch.open'), []);

    const served = e.run(['serve', '--port', '0'], { cwd: beta, env: { MINIONS_HOME: h1 } });
    assert.equal(served.code, 0, served.all);
    assert.match(served.out, new RegExp(`^the hub at ${hub.url.replace(/[.]/g, '\\.')}b/[^/]+/ \\(pid ${hub.child.pid}\\) drives this board; nothing more is started$`, 'm'));
    assert.ok(!fs.existsSync(path.join(beta, '.minions', 'local', 'server.json')));

    const port = new URL(hub.url).port;
    const clash = e.run(['hub', '--port', port], { cwd: e.base, env: { MINIONS_HOME: h2 } });
    assert.equal(clash.code, 1, clash.all);
    assert.match(clash.err, new RegExp(`another hub runs on port ${port}: http://127\\.0\\.0\\.1:${port}/ \\(pid ${hub.child.pid}\\)`));
    const second = await startHub(e, h2);
    try {
      const d = await state(second.url);
      for (const name of ['alpha', 'beta']) {
        const b = d.boards.find((x) => x.name === name);
        assert.equal(b.engine.driver.here, false);
        assert.equal(b.engine.driver.pid, hub.child.pid);
        assert.match(b.engine.driver.text, /^the hub at http:\/\/127\.0\.0\.1:\d+\/b\/\S+\/ \(pid \d+\)$/);
      }
      assert.equal(engineDriver(alpha).parent, hub.child.pid);
    } finally {
      await stopHub(e, h2, second.child);
    }

    const status = e.ok(['hub', '--status'], { cwd: e.base, env: { MINIONS_HOME: h1 } });
    assert.match(status, /^holds 3 boards, drives 2 · /m);
    assert.match(status, /^- alpha: driven by this hub · stands on nothing: 1 agent at work$/m);
    assert.match(status, /^- quiet: engine off · stands on the owner: the engine is off$/m);
    assert.match(status, /stands on nothing: 1 agent at work$/m);

    e.ok(['engine', 'off'], { cwd: beta });
    await until('the hub lets beta go', () => engineDriver(beta) === null);
    e.ok(['engine', 'on', '--words', 'again'], { cwd: beta });
    await until('the hub drives beta again', () => engineDriver(beta)?.parent === hub.child.pid);

    fs.writeFileSync(path.join(e.base, 'boards', 'release-alpha'), '');
    await until('alpha lands', () => column(e, alpha, 1) === 'done');
    assert.match(await stopHub(e, h1, hub.child), /^stopped the hub at \S+; every engine stays on in its record$/m);
    await until('the engines end with the hub', () => engineDriver(alpha) === null && engineDriver(beta) === null);
    assert.equal(e.json(['board'], { cwd: alpha }).board.engine.on, true);
    assert.equal(e.json(['board'], { cwd: beta }).board.engine.on, true);
    assert.equal(e.json(['board'], { cwd: off }).board.engine.on, false);

    e.ok(['add', 'beta later', '--c', 'works', '--area', 'b2', '--words', 'w'], { cwd: beta });
    hub = await startHub(e, h1);
    await until('beta goes on after the restart', () => column(e, beta, 2) === 'done');
    assert.equal(engineDriver(alpha).parent, hub.child.pid);
  } finally {
    fs.writeFileSync(path.join(e.base, 'boards', 'release-alpha'), '');
    await stopHub(e, h1, hub.child);
    await agentsDone([alpha, beta, off]);
  }
}));

test('a shared board names the machine that drives it; an engine on another machine does not drive it and names that machine; the owner\'s words move it', withEnv({ git: false }, async (e) => {
  const one = home(e, 'one', { machine: 'one' });
  const two = home(e, 'two', { machine: 'two', hub: { find: [path.join(e.base, 'boards', '*')] } });
  const dir = path.join(e.base, 'boards', 'shared');
  makeRepo(dir);
  const at = (h) => ({ cwd: dir, env: { MINIONS_HOME: h } });
  e.ok(['init', 'shared goal', '--shared', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`], at(one));
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'use the script'], at(one));
  assert.match(e.ok(['engine', 'on', '--words', 'drive'], at(one)), /^engine on · driven on one: /m);
  assert.equal(eventsOf(dir).filter((x) => x.do === 'engine').pop().machine, 'one');
  e.ok(['add', 'shared work', '--c', 'works', '--area', 'a', '--words', 'w'], at(one));

  const away = e.ok(['_engine', '--once'], at(two));
  assert.match(away, /the engine of this shared board runs on one: this machine does not drive it; the owner's words move it here/);
  assert.deepEqual(eventsOf(dir).filter((x) => x.do === 'batch.open' || x.do === 'agent.start'), []);
  assert.equal(e.json(['board'], at(two)).board.engine.why, 'it runs on one');

  const hub = await startHub(e, two);
  try {
    const d = await state(hub.url);
    const b = d.boards[0];
    assert.equal(b.engine.elsewhere, 'one');
    assert.equal(b.lead.line, 'the engine on one');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(engineDriver(dir), null, 'the hub of another machine does not drive it');

    assert.match(e.ok(['engine', 'on', '--words', 'move it here'], at(two)), /^engine on: moved here from one · driven on two: /m);
    assert.equal(eventsOf(dir).filter((x) => x.do === 'engine').pop().machine, 'two');
    await until('the hub of two drives it now', () => engineDriver(dir)?.parent === hub.child.pid);
    await until('the work lands on two', () => column(e, dir, 1) === 'done');
    assert.match(e.ok(['_engine', '--once'], at(one)), /runs on two: this machine does not drive it/);
  } finally {
    await stopHub(e, two, hub.child);
    await agentsDone([dir]);
  }
}));

test('each board and the machine say in one line what the work stands on now, and stale work is listed with its move', withEnv({ git: false }, async (e) => {
  const ctxOf = (dir) => rootCtx(dir);
  const stands = (dir) => standsOn(ctxOf(dir));

  const quiet = board(e, 'quiet', { engine: false });
  e.ok(['ask', 'Which colour?', '--words', 'w'], { cwd: quiet });
  assert.equal(stands(quiet).on, 'owner');
  assert.equal(stands(quiet).line, 'the owner: the engine is off, 1 thing waits on the owner');

  const asks = board(e, 'asks');
  e.ok(['ask', 'Which colour?', '--words', 'w'], { cwd: asks });
  e.ok(['ask', 'Which size?', '--words', 'w'], { cwd: asks });
  assert.equal(stands(asks).line, 'the owner: 2 things');

  const outside = board(e, 'outside');
  e.ok(['ask', 'may the template change?', '--to', 'outside', '--who', 'Anna, finance', '--default', 'keep the old one', '--words', 'w'], { cwd: outside });
  assert.equal(stands(outside).on, 'outside');
  assert.equal(stands(outside).line, 'people outside: 1 question');

  const far = board(e, 'far');
  const other = makeRepo(path.join(e.base, 'other'));
  e.ok(['repo', 'add', 'other', other], { cwd: far });
  e.ok(['add', 'theirs', '--c', '[see] looks right', '--area', 'b', '--repo', 'other', '--words', 'w'], { cwd: far });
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
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w'], { cwd: gates });
  const wt = e.ok(['dispatch', '1', '--by', 'w1'], { cwd: gates }).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'page.txt', 'the page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['engine', 'on', '--words', 'drive'], { cwd: gates });
  assert.equal(stands(gates).on, 'gates');
  assert.match(stands(gates).line, /^the gates of 1 pull request/);

  const stale = board(e, 'stale', { engine: false });
  e.ok(['set', 'stale', '0', '--words', 'w'], { cwd: stale });
  e.ok(['add', 'left alone', '--c', 'works', '--area', 's', '--words', 'w'], { cwd: stale });
  e.ok(['dispatch', '1', '--by', 'w1'], { cwd: stale });
  const left = stands(stale).stale;
  assert.deepEqual(left.map((x) => x.label), ['B1']);
  assert.match(left[0].move, / takeover B1 --worker <name> --why "…"$/);

  const broke = board(e, 'broke', { worker: LIMITED });
  e.ok(['set', 'runner.worker.output', 'claude-stream', '--words', 'w'], { cwd: broke });
  e.ok(['set', 'runner.worker.limit', PRESETS.claude.limit, '--words', 'w'], { cwd: broke });
  e.ok(['set', 'attempts', '1', '--words', 'w'], { cwd: broke });
  e.ok(['add', 'some work', '--c', 'works', '--area', 'c', '--words', 'w'], { cwd: broke });
  e.ok(['_engine', '--once'], { cwd: broke });
  await agentsDone([broke]);
  e.ok(['_engine', '--once'], { cwd: broke });
  assert.equal(stands(broke).on, 'credit');
  assert.match(stands(broke).line, /^credit: agents cannot run for lack of credit or a usage limit since /);

  const boards = [quiet, asks, outside, far, idle, gates, stale, broke].map((d) => boardSummary(d));
  const m = machineStands(boards, 'box');
  assert.equal(m.on, 'credit');
  assert.equal(m.line, 'box stands on credit · holds 1 of 8 boards · also the owner: 3 things, the gates of 1 pull request, people outside: 1 question, a place this machine cannot reach');
  assert.deepEqual(m.stale.map((x) => [x.boardName, x.label]), [['stale', 'B1']]);
  const undriven = board(e, 'undriven');
  e.ok(['add', 'waits for a driver', '--c', 'works', '--area', 'u', '--words', 'w'], { cwd: undriven });
  assert.equal(stands(undriven).line, 'the owner: the engine is on, but nothing drives it');
  assert.equal(machineStands([boardSummary(undriven)], 'box').line, 'box stands on the owner: 1 board with the engine on that nothing drives');
  const empty = board(e, 'empty', { engine: false });
  assert.equal(stands(empty).line, 'nothing: the engine is off and nothing is left to do');
  const parked = board(e, 'parked', { engine: false });
  e.ok(['add', 'waits for the engine', '--c', 'works', '--area', 'p', '--words', 'w'], { cwd: parked });
  assert.equal(machineStands([boardSummary(empty), boardSummary(parked)], 'box').line, 'box stands on the owner: 1 board with work left and the engine off · holds 1 of 2 boards');
  fs.mkdirSync(path.join(undriven, '.minions', 'local'), { recursive: true });
  fs.writeFileSync(path.join(undriven, '.minions', 'local', 'server.json'), JSON.stringify({ pid: process.pid }));
  assert.equal(stands(undriven).line, 'nothing: work is starting');
  assert.equal(machineStands([boardSummary(undriven), boardSummary(empty)], 'box').line, 'box stands on nothing: work is starting on 1 board');

  const calm = machineStands(boards.filter((b) => b.name !== 'broke'), 'box');
  assert.equal(calm.line, 'box stands on the owner: 3 things, 1 board with work left and the engine off · holds 3 of 7 boards · also the gates of 1 pull request, people outside: 1 question, a place this machine cannot reach');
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

test('the hub records the end of an agent that ends after the engine was turned off, then stops the engine', withEnv({ git: false }, async (e) => {
  const h = home(e, 'home1', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const dir = board(e, 'off-late', { worker: WAITS });
  e.ok(['add', 'some work', '--c', 'works', '--area', 'a', '--words', 'w'], { cwd: dir });
  const flag = path.join(e.base, 'boards', 'release-off-late');
  const hub = await startHub(e, h);
  try {
    await until('a worker starts', () => eventsOf(dir).some((x) => x.do === 'agent.start'));
    e.ok(['engine', 'off'], { cwd: dir });
    fs.writeFileSync(flag, '');
    await until('its end is recorded', () => eventsOf(dir).some((x) => x.do === 'agent.end'));
    await until('the engine is stopped', () => engineDriver(dir) === null);
  } finally {
    fs.writeFileSync(flag, '');
    await stopHub(e, h, hub.child);
    await agentsDone([dir]);
  }
}));
