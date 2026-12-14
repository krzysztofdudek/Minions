import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { withEnv, makeRepo, script, git, explainFailure } from './helpers.mjs';
import { engineDriver, engineLockDir } from '../lib/engine.mjs';
import { pidAlive } from '../lib/util.mjs';
import { S, WORKER, WAITS, state, rescanned, startHub, stopHub, until, home, board, column, eventsOf, agentsDone, hubsText } from './hub-drive-kit.mjs';

test('hub drives every board whose engine is on, each in an engine process of its own; a serve or a second hub refuses and names it; a stop leaves the engines on and a restart goes on', withEnv({ git: false }, explainFailure(async (e) => {
  const h1 = home(e, 'home1', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const h2 = home(e, 'home2', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const alpha = board(e, 'alpha', { worker: WAITS });
  const beta = board(e, 'beta');
  const off = board(e, 'quiet', { engine: false });
  e.ok(['add', '--tag', 'feature:work', 'alpha work', '--c', 'works', '--area', 'a', '--words', 'w'], { cwd: alpha });
  e.ok(['add', '--tag', 'feature:work', 'beta work', '--c', 'works', '--area', 'b', '--words', 'w'], { cwd: beta });
  e.ok(['add', '--tag', 'feature:work', 'quiet work', '--c', 'works', '--area', 'q', '--words', 'w'], { cwd: off });
  const hubs = [];
  const started = async (name, h) => {
    const one = await startHub(e, h);
    hubs.push({ name, ...one });
    return one;
  };
  let hub = await started('of home1', h1);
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
    const looked = (await state(hub.url)).boards;
    assert.deepEqual(['alpha', 'beta', 'quiet'].map((n) => looked.find((x) => x.name === n).engine.process), [da.pid, db.pid, null]);
    assert.deepEqual(eventsOf(off).filter((x) => x.do === 'batch.open'), []);

    const served = e.run(['serve', '--port', '0'], { cwd: beta, env: { MINIONS_HOME: h1 } });
    assert.equal(served.code, 0, served.all);
    assert.match(served.out, new RegExp(`^the hub at ${hub.url.replace(/[.]/g, '\\.')}b/[^/]+/ \\(pid ${hub.child.pid}\\) drives this board; nothing more is started$`, 'm'));
    assert.ok(!fs.existsSync(path.join(beta, '.minions', 'local', 'server.json')));

    const port = new URL(hub.url).port;
    const clash = e.run(['hub', '--port', port], { cwd: e.base, env: { MINIONS_HOME: h2 } });
    assert.equal(clash.code, 1, clash.all);
    assert.match(clash.err, new RegExp(`another hub runs on port ${port}: http://127\\.0\\.0\\.1:${port}/ \\(pid ${hub.child.pid}\\)`));
    const second = await started('of home2', h2);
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
    await until('the hub lets beta go', rescanned(hub, () => engineDriver(beta) === null));
    e.ok(['engine', 'on', '--words', 'again'], { cwd: beta });
    await until('the hub drives beta again', rescanned(hub, () => engineDriver(beta)?.parent === hub.child.pid));

    fs.writeFileSync(path.join(e.base, 'boards', 'release-alpha'), '');
    await until('alpha lands', () => column(e, alpha, 1) === 'done');
    assert.match(await stopHub(e, h1, hub.child), /^stopped the hub at \S+; every engine stays on in its record$/m);
    const stoppedHub = hub.child.pid;
    await until(() => {
      const lock = (d) => {
        const dir = engineLockDir(d);
        if (!fs.existsSync(dir)) return 'no lock';
        const files = fs.readdirSync(dir).map((f) => `${f}: ${(() => { try { return fs.readFileSync(path.join(dir, f), 'utf8').trim().replace(/\n/g, ' / '); } catch (x) { return x.code; } })()}`);
        return `lock [${files.join('; ')}]`;
      };
      const each = [alpha, beta].map((d) => `${path.basename(d)}: engine ${JSON.stringify(engineDriver(d))} · ${lock(d)}`).join('\n');
      return `the engines end with the hub and let go of their locks\n${each}\nthe stopped hub's process number ${stoppedHub} ${pidAlive(stoppedHub) ? 'is taken by a living process' : 'is free'}\nthe hub said:\n${hub.out()}`;
    }, () => [alpha, beta].every((d) => engineDriver(d) === null && !fs.existsSync(engineLockDir(d))));
    assert.equal(e.json(['board'], { cwd: alpha }).board.engine.on, true);
    assert.equal(e.json(['board'], { cwd: beta }).board.engine.on, true);
    assert.equal(e.json(['board'], { cwd: off }).board.engine.on, false);

    e.ok(['add', '--tag', 'feature:work', 'beta later', '--c', 'works', '--area', 'b2', '--words', 'w'], { cwd: beta });
    hub = await started('of home1, started again', h1);
    await until(() => {
      const last = eventsOf(beta).slice(-8).map((x) => `${x.do}${x.text ? `: ${x.text}` : ''}`).join(' | ');
      return `beta goes on after the restart\nbeta's engine: ${JSON.stringify(engineDriver(beta))}\nbeta's last events: ${last}\nthe hub said:\n${hub.out()}`;
    }, () => column(e, beta, 2) === 'done');
    assert.equal(engineDriver(alpha).parent, hub.child.pid);
  } catch (err) {
    err.message += `\n${hubsText(hubs)}`;
    throw err;
  } finally {
    fs.writeFileSync(path.join(e.base, 'boards', 'release-alpha'), '');
    await stopHub(e, h1, hub.child);
    await agentsDone([alpha, beta, off]);
  }
})));

test('a shared board names the machine that drives it; an engine on another machine does not drive it and names that machine; the owner\'s words move it', withEnv({ git: false }, async (e) => {
  const one = home(e, 'one', { machine: 'one' });
  const two = home(e, 'two', { machine: 'two', hub: { find: [path.join(e.base, 'boards', '*')] } });
  const dir = path.join(e.base, 'boards', 'shared');
  makeRepo(dir);
  const at = (h) => ({ cwd: dir, env: { MINIONS_HOME: h } });
  e.ok(['init', 'shared goal', '--shared', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`], at(one));
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'use the script'], at(one));
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on'], at(one));
  assert.match(e.ok(['engine', 'on', '--words', 'drive'], at(one)), /^engine on · driven on one: /m);
  assert.equal(eventsOf(dir).filter((x) => x.do === 'engine').pop().machine, 'one');
  e.ok(['add', '--tag', 'feature:work', 'shared work', '--c', 'works', '--area', 'a', '--words', 'w'], at(one));

  const away = e.ok(['_engine', '--once'], at(two));
  assert.match(away, /the engine of this shared board runs on one: this machine does not drive it; the session that leads the board moves it here \(engine on\)/);
  assert.deepEqual(eventsOf(dir).filter((x) => x.do === 'batch.open' || x.do === 'agent.start'), []);
  assert.equal(e.json(['board'], at(two)).board.engine.why, 'it runs on one');

  const hub = await startHub(e, two);
  try {
    const d = await state(hub.url);
    const b = d.boards[0];
    assert.equal(b.engine.elsewhere, 'one');
    assert.equal(b.lead.line, 'the engine on one');
    assert.equal(b.engine.process, null, 'the hub of another machine, having looked at the board, started no engine for it');
    assert.equal(engineDriver(dir), null, 'the hub of another machine does not drive it');

    assert.match(e.ok(['engine', 'on', '--words', 'move it here'], at(two)), /^engine on: moved here from one · driven on two: /m);
    assert.equal(eventsOf(dir).filter((x) => x.do === 'engine').pop().machine, 'two');
    await until('the hub of two drives it now', async () => {
      const p = (await state(hub.url)).boards[0].engine.process;
      return p && engineDriver(dir)?.pid === p && engineDriver(dir).parent === hub.child.pid;
    });
    await until('the work lands on two', () => column(e, dir, 1) === 'done');
    assert.match(e.ok(['_engine', '--once'], at(one)), /runs on two: this machine does not drive it/);
  } finally {
    await stopHub(e, two, hub.child);
    await agentsDone([dir]);
  }
}));

test('the hub records the end of an agent that ends after the engine was turned off, then stops the engine', withEnv({ git: false }, async (e) => {
  const h = home(e, 'home1', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const dir = board(e, 'off-late', { worker: WAITS });
  e.ok(['add', '--tag', 'feature:work', 'some work', '--c', 'works', '--area', 'a', '--words', 'w'], { cwd: dir });
  const flag = path.join(e.base, 'boards', 'release-off-late');
  const hub = await startHub(e, h);
  try {
    await until('a worker starts', () => eventsOf(dir).some((x) => x.do === 'agent.start'));
    e.ok(['engine', 'off'], { cwd: dir });
    fs.writeFileSync(flag, '');
    await until('its end is recorded', () => eventsOf(dir).some((x) => x.do === 'agent.end'));
    await until('the engine is stopped', rescanned(hub, () => engineDriver(dir) === null));
  } finally {
    fs.writeFileSync(flag, '');
    await stopHub(e, h, hub.child);
    await agentsDone([dir]);
  }
}));
