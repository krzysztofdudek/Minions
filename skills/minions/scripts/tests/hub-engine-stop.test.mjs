import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, commitFile, SCRIPT, PATIENCE } from './helpers.mjs';
import { engineDriver, engineLockDir } from '../lib/engine.mjs';
import { pidAlive, readJson } from '../lib/util.mjs';
import { rescanned, startHub, stopHub, until, home, board, windowsSignals, eventsOf, agentsDone } from './hub-drive-kit.mjs';

test('hub: where a signal ends a process outright, as on Windows, an engine the hub lets go of and the engines of a stopped hub still end their round and leave no lock behind', withEnv({ git: false }, async (e) => {
  const h = home(e, 'home', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const alpha = board(e, 'alpha');
  const beta = board(e, 'beta');
  const hub = await startHub(e, h, [], { env: windowsSignals(e) });
  const lockOf = (d) => (fs.existsSync(engineLockDir(d)) ? `a lock: ${fs.readdirSync(engineLockDir(d)).join(', ')}` : 'no lock');
  try {
    await until('the hub drives both boards', rescanned(hub, () => [alpha, beta].every((d) => engineDriver(d)?.parent === hub.child.pid)));
    const engine = engineDriver(beta).pid;
    e.ok(['engine', 'off'], { cwd: beta });
    await until(() => `the hub lets beta go and its engine lets go of its lock: ${lockOf(beta)}, engine ${pidAlive(engine) ? 'alive' : 'ended'}\nthe hub said:\n${hub.out()}`, rescanned(hub, () => !pidAlive(engine) && !fs.existsSync(engineLockDir(beta))));
    const left = engineDriver(alpha).pid;
    await stopHub(e, h, hub.child);
    await until(() => `the engine of the stopped hub ends and lets go of its lock: ${lockOf(alpha)}, engine ${pidAlive(left) ? 'alive' : 'ended'}`, () => !pidAlive(left) && !fs.existsSync(engineLockDir(alpha)));
  } finally {
    await stopHub(e, h, hub.child);
  }
}));

const SECONDS = 15000;
const opened = (dir) => eventsOf(dir).filter((x) => x.do === 'batch.open').length;
const landed = (dir) => eventsOf(dir).filter((x) => x.do === 'batch.land').length;

// a board whose engine lands B1 in its first round, held in the landing's check until go; more adds a card it could dispatch meanwhile
function landingBoard(e) {
  const dir = board(e, 'alpha', { engine: false });
  e.ok(['set', 'land.auto', 'false', '--words', 'wait'], { cwd: dir });
  e.ok(['add', '--tag', 'feature:work', 'first', '--c', '[run] green', '--area', 'a', '--words', 'w'], { cwd: dir });
  const wt = e.ok(['dispatch', '1'], { cwd: dir }).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'see a.txt'], { cwd: wt });
  e.ok(['set', 'land.auto', 'true', '--words', 'land'], { cwd: dir });
  const at = path.join(e.base, 'landing');
  const go = path.join(e.base, 'go');
  script(e, 'ok.mjs', `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(at)}, '');
for (const end = Date.now() + ${PATIENCE}; !fs.existsSync(${JSON.stringify(go)}) && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
`);
  e.ok(['engine', 'on', '--words', 'drive'], { cwd: dir });
  return { dir, landing: () => fs.existsSync(at), go: () => fs.writeFileSync(go, ''), more: () => e.ok(['add', '--tag', 'feature:work', 'next', '--c', 'it works', '--area', 'b', '--words', 'w'], { cwd: dir }) };
}

function startEngine(e, dir) {
  const child = spawn(process.execPath, [SCRIPT, '_engine', '--root', dir], { cwd: dir, env: e.env(), stdio: 'ignore' });
  return { child, ended: () => child.exitCode != null || child.signalCode != null };
}

test('hub: the engine of a hub stopped with SIGTERM during a landing ends within seconds of that landing, starts nothing more, and a new hub drives the board', withEnv({ git: false }, async (e) => {
  const h = home(e, 'home', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const { dir, landing, go, more } = landingBoard(e);
  const old = await startHub(e, h);
  let next = null;
  let engine = null;
  try {
    await until('the engine lands B1', landing);
    engine = engineDriver(dir).pid;
    old.child.kill('SIGTERM');
    await until('the stopped hub lets go of its record', () => process.platform === 'win32' || !fs.existsSync(path.join(h, 'hub.json')));
    more();
    next = await startHub(e, h);
    assert.equal(engineDriver(dir)?.pid, engine, 'the new hub waits for the landing');
    go();
    await until('the engine of the stopped hub ends', () => !pidAlive(engine), SECONDS);
    assert.equal(landed(dir), 1, 'the landing it was in is whole');
    await until('the new hub drives the board', rescanned(next, () => engineDriver(dir)?.parent === next.child.pid));
    await until('the new engine goes on with the next card', () => opened(dir) === 2);
    assert.ok(!old.out().includes('B2 dispatched'), old.out());
    await agentsDone([dir]);
  } finally {
    go();
    old.child.kill('SIGKILL');
    if (next) await stopHub(e, h, next.child);
    if (engine && pidAlive(engine)) process.kill(engine, 'SIGKILL');
  }
}));

test('engine: SIGTERM ends an idle engine within seconds, and it lets go of its lock', withEnv({ git: false }, async (e) => {
  const dir = board(e, 'alpha');
  const { child, ended } = startEngine(e, dir);
  try {
    await until('the engine ended its first round', () => {
      const r = readJson(path.join(dir, '.minions', 'local', 'engine.round.json'), null);
      return r && !r.busy;
    });
    child.kill('SIGTERM');
    await until('the engine ends', ended, SECONDS);
    if (process.platform !== 'win32') assert.ok(!fs.existsSync(engineLockDir(dir)));
  } finally {
    child.kill('SIGKILL');
  }
}));

test('engine: SIGTERM during a landing ends the engine after that landing, and it starts nothing more', { skip: process.platform === 'win32' }, withEnv({ git: false }, async (e) => {
  const { dir, landing, go, more } = landingBoard(e);
  const { child, ended } = startEngine(e, dir);
  try {
    await until('the engine lands B1', landing);
    child.kill('SIGTERM');
    more();
    go();
    await until('the engine ends', ended, SECONDS);
    assert.equal(landed(dir), 1);
    assert.equal(opened(dir), 1);
    assert.equal(readJson(path.join(dir, '.minions', 'local', 'engine.round.json'), null).busy, null);
    assert.ok(!fs.existsSync(engineLockDir(dir)));
  } finally {
    go();
    child.kill('SIGKILL');
  }
}));
