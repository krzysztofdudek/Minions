import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withEnv, script, waitForGo, PATIENCE } from './helpers.mjs';
import { engineDriver } from '../lib/engine.mjs';
import { CODE_DIR } from '../lib/hub.mjs';
import { landLock } from '../lib/batches.mjs';
import { readJson, pidAlive } from '../lib/util.mjs';
import { raw, startHub, stopHub, until, home, board, windowsKill, eventsOf, agentsDone, HEAD, WORK, S } from './hub-drive-kit.mjs';

const codeDir = (e) => path.join(e.base, 'code', 'scripts');

// the hub runs from a copy of the code, so changing it here restarts no other test's hub
function codeCopy(e) {
  const dir = codeDir(e);
  fs.cpSync(CODE_DIR, dir, { recursive: true, filter: (f) => path.relative(CODE_DIR, f).split(path.sep)[0] !== 'tests' });
  return dir;
}

const hubPid = (h) => readJson(path.join(h, 'hub.json'), null)?.pid ?? null;
const pinged = async (url) => {
  try {
    return JSON.parse((await raw(url, '/ping')).body).pid;
  } catch {
    return null;
  }
};

async function changedHub(e, env = {}, worker = undefined) {
  const h = home(e, 'home', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const alpha = board(e, 'alpha', { worker });
  const code = codeCopy(e);
  const hub = await startHub(e, h, [], { script: path.join(code, 'minions.mjs'), env });
  await until('the hub drives alpha', () => engineDriver(alpha)?.parent === hub.child.pid);
  return { h, alpha, code, hub };
}

test('hub: a stop ends the first hub process too, when the stopped hub ends with exit code 1 as Windows ends a killed process', withEnv({ git: false }, async (e) => {
  const { h, code, hub } = await changedHub(e, windowsKill(e));
  try {
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    await until(() => `the hub restarts\nthe hub said:\n${hub.out()}`, async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid ? pid : null;
    });
  } finally {
    await stopHub(e, h, hub.child);
  }
  assert.equal(hub.child.exitCode, 0, 'the first hub process ends once the hub is stopped');
  assert.ok(!fs.existsSync(path.join(h, 'hub.json')));
}));

test('hub: when its code changes on disk, the hub restarts on it between rounds, serves on the same port and drives its boards again', withEnv({ git: false }, async (e) => {
  const { h, alpha, code, hub } = await changedHub(e);
  try {
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    const next = await until(() => `the hub restarts\nthe hub said:\n${hub.out()}`, async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid && engineDriver(alpha)?.parent === pid ? pid : null;
    });
    assert.match(hub.out(), /the hub's code changed: the hub restarts on it/);
    assert.equal(hub.child.exitCode, null, 'the first hub process stays and runs the new one');
    assert.ok(pidAlive(next));
  } finally {
    await stopHub(e, h, hub.child);
  }
  assert.ok(!fs.existsSync(path.join(h, 'hub.json')));
}));

test('hub: a hub whose code changed does not restart while a landing holds its lock, and restarts once it ends', withEnv({ git: false }, async (e) => {
  const { h, alpha, code, hub } = await changedHub(e);
  let release = () => {};
  try {
    release = landLock({ invalidate() {} }, alpha, { waitMs: 30000 });
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    await until(() => `the hub says it waits for the landing\nthe hub said:\n${hub.out()}`, () => /the hub's code changed: it restarts once nothing runs \(a landing runs in alpha\)/.test(hub.out()));
    await new Promise((r) => setTimeout(r, 5000));
    assert.equal(hubPid(h), hub.child.pid, 'the hub restarted while a landing held its lock');
    assert.equal(await pinged(hub.url), hub.child.pid);
    release();
    await until(() => `the hub restarts once the landing ends\nthe hub said:\n${hub.out()}`, async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid;
    });
  } finally {
    release();
    await stopHub(e, h, hub.child);
  }
}));

test('hub: a new hub whose code does not load is reported, and the same address serves again once the code loads', withEnv({ git: false }, async (e) => {
  const { h, alpha, code, hub } = await changedHub(e);
  const file = path.join(code, 'lib', 'engine.mjs');
  const good = fs.readFileSync(file, 'utf8');
  try {
    fs.writeFileSync(file, `${good}\nexport const broken = ;\n`);
    await until(() => `the hub reports the new hub's failure\nthe hub said:\n${hub.out()}`, () => /the hub ended with exit 1: it starts again once its code changes/.test(hub.out()));
    fs.writeFileSync(file, good);
    const next = await until(() => `the hub starts again once its code loads\nthe hub said:\n${hub.out()}`, async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid && engineDriver(alpha)?.parent === pid ? pid : null;
    });
    assert.match(hub.out(), /the hub's code changed: the hub starts again/);
    assert.equal(hub.child.exitCode, null, 'the first hub process stays and runs the new one');
    assert.ok(pidAlive(next));
  } finally {
    await stopHub(e, h, hub.child);
  }
  assert.ok(!fs.existsSync(path.join(h, 'hub.json')));
}));

test('hub: with reported batches always waiting to land, a hub whose code changed restarts after the landing it is in, lands the rest on the new code, and no agent is stopped or started twice', withEnv({ git: false }, async (e) => {
  const at = (name) => path.join(e.base, name);
  const go = (name) => fs.writeFileSync(at(name), '');
  // the agents hand in with the copy the hub runs from: the tool refuses another one whose code differs
  const worker = `${HEAD.replace(S, () => JSON.stringify(path.join(codeDir(e), 'minions.mjs')))}${waitForGo('@').replace('"@"', `path.join(${JSON.stringify(e.base)}, 'report-' + label)`)}${WORK}`;
  const { h, alpha, code, hub } = await changedHub(e, {}, worker);
  const all = ['B1', 'B2', 'B3', 'B4'];
  const checks = () => (fs.existsSync(at('checks')) ? fs.readFileSync(at('checks'), 'utf8').split('\n').filter(Boolean).map(Number) : []);
  const did = (what) => eventsOf(alpha).filter((x) => x.do === what);
  const said = (what) => () => `${what}\nchecks under hubs: ${checks().join(' ')}\nthe hub said:\n${hub.out()}`;
  try {
    // each landing check writes down the hub it ran under; the first one waits for the test
    script(e, 'ok.mjs', `import fs from 'node:fs';
const first = !fs.existsSync(${JSON.stringify(at('checks'))});
fs.appendFileSync(${JSON.stringify(at('checks'))}, JSON.parse(fs.readFileSync(${JSON.stringify(path.join(h, 'hub.json'))}, 'utf8')).pid + '\\n');
if (first) ${waitForGo(at('land'))}else ${waitForGo(at('land-rest'))}`);
    e.ok(['set', 'wip', '4', '--words', 'four'], { cwd: alpha });
    for (const a of ['a', 'b', 'c', 'd']) e.ok(['add', '--tag', 'feature:work', `card ${a}`, '--c', 'it works', '--area', a, '--words', 'w'], { cwd: alpha });
    await until(said('four agents work'), () => did('agent.start').length === 4);
    go('report-B1');
    await until(said('the engine lands B1'), () => checks().length === 1);
    go('report-B2');
    await until(said('B2 waits to land'), () => did('batch.report').length === 2);
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    await until(said('the hub waits for the landing'), () => /the hub's code changed: it restarts once nothing runs/.test(hub.out()));
    go('report-B3');
    await until(said('B3 reports while the engine is paused, and waits to land'), () => did('batch.report').length === 3);
    assert.equal(hubPid(h), hub.child.pid, 'the hub restarted during the landing');
    go('land');
    await until(said('the next landing starts'), () => checks().length === 2);
    assert.equal(checks()[0], hub.child.pid);
    assert.notEqual(checks()[1], hub.child.pid, said('the old hub went on to the next landing')());
    assert.equal(did('batch.land').length, 1, 'only the landing it was in ended before the restart');
    const b4 = did('batch.open').find((x) => x.no === 4).id;
    assert.ok(pidAlive(did('agent.start').find((a) => a.ref === b4).pid), 'the agent at work goes on over the restart');
    go('land-rest');
    go('report-B4');
    await until(said('every batch lands'), () => did('batch.land').length === 4);
    await agentsDone([alpha]);
    assert.equal(did('agent.start').length, 4, 'an agent was started twice');
    assert.ok(all.every((b) => fs.existsSync(path.join(alpha, `work-${b}.txt`))));
  } finally {
    for (const f of ['land', 'land-rest', ...all.map((b) => `report-${b}`)]) go(f);
    await stopHub(e, h, hub.child);
  }
}));

// a probe of the sweep: red until the work of B1 is on the target, then it passes at once until the test arms it; then it writes down the engine that started it and holds, the first ones until go, any started after go until end
const SWEPT = `import fs from 'node:fs';
const [armed, go, end, log] = process.argv.slice(2);
if (!fs.existsSync('work-B1.txt')) process.exit(1);
if (!fs.existsSync(armed)) process.exit(0);
fs.appendFileSync(log, process.env.MINIONS_STARTER.split('@')[0] + '\\n');
const wait = fs.existsSync(go) ? end : go;
for (const stop = Date.now() + ${PATIENCE}; !fs.existsSync(wait) && Date.now() < stop;) await new Promise((r) => setTimeout(r, 50));
`;

test('hub: a hub whose code changed while a standing probe sweep runs restarts once the probes it runs have ended, lands what waits, and sweeps again', withEnv({ git: false }, async (e) => {
  const at = (name) => path.join(e.base, name);
  const go = (name) => fs.writeFileSync(at(name), '');
  const worker = `${HEAD.replace(S, () => JSON.stringify(path.join(codeDir(e), 'minions.mjs')))}${waitForGo('@').replace('"@"', `path.join(${JSON.stringify(e.base)}, 'report-' + label)`)}${WORK}`;
  const { h, alpha, code, hub } = await changedHub(e, {}, worker);
  const atOnce = Math.max(1, os.availableParallelism() - 1);
  const probes = atOnce + 2;
  const did = (what) => eventsOf(alpha).filter((x) => x.do === what);
  const started = () => (fs.existsSync(at('swept')) ? fs.readFileSync(at('swept'), 'utf8').split('\n').filter(Boolean).map(Number) : []);
  const said = (what) => () => `${what}\nprobes started under engines: ${started().join(' ')}\ngates: ${JSON.stringify(did('gate'))}\nthe hub said:\n${hub.out()}`;
  try {
    e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing'], { cwd: alpha });
    e.ok(['set', 'wip', '4', '--words', 'four'], { cwd: alpha });
    e.ok(['add', '--tag', 'feature:work', 'card a', '--c', 'it works', '--area', 'a', '--words', 'w'], { cwd: alpha });
    await until(said('B1 is at work'), () => did('agent.start').length === 1);
    const dir = path.join(alpha, '.minions', 'probes', 'x');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'swept.mjs'), SWEPT);
    for (let k = 0; k < probes; k++) e.ok(['probe', '1', `node {probes}/x/swept.mjs "${at('armed')}" "${at('go')}" "${at('end')}" "${at('swept')}" ${k}`], { cwd: alpha });
    go('report-B1');
    await until(said('B1 lands'), () => did('batch.land').length === 1);
    go('armed');
    for (const a of ['b', 'c']) e.ok(['add', '--tag', 'feature:work', `card ${a}`, '--c', 'it works', '--area', a, '--words', 'w'], { cwd: alpha });
    await until(said('B2 and B3 are at work'), () => did('agent.start').length === 3);
    go('report-B2');
    await until(said('the sweep after B2 runs its probes'), () => started().length >= 1);
    const old = engineDriver(alpha).pid;
    fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
    await until(said('the hub waits for the sweep'), () => /the hub's code changed: it restarts once nothing runs/.test(hub.out()));
    go('report-B3');
    await until(said('B3 reports while the engine is paused, and waits to land'), () => did('batch.report').length === 3);
    go('go');
    await until(said('the hub restarts once the probes the sweep runs have ended'), async () => {
      const pid = hubPid(h);
      return pid && pid !== hub.child.pid && (await pinged(hub.url)) === pid && engineDriver(alpha)?.parent === pid ? pid : null;
    });
    const before = started().filter((p) => p === old).length;
    assert.ok(before <= atOnce, said(`the engine of the old hub went on with the sweep: ${before} of ${probes} probes started under it, ${atOnce} run at once`)());
    await until(said('B3 lands on the new hub before any sweep ends'), () => did('batch.land').length === 3);
    assert.ok(!did('gate').some((g) => g.runs.length && g.runs.length < probes), said('a stopped sweep recorded its gate')());
    go('end');
    await until(said('the sweep runs again on the new hub and records its gate'), () => did('gate').some((g) => g.state === 'green' && g.runs.length === probes));
    assert.ok(started().some((p) => p === engineDriver(alpha).pid), 'the sweep ran again under the engine of the new hub');
  } finally {
    for (const f of ['armed', 'go', 'end', 'report-B1', 'report-B2', 'report-B3']) go(f);
    await stopHub(e, h, hub.child);
  }
}));
