import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withEnv, waitForGo, PATIENCE } from './helpers.mjs';
import { engineDriver } from '../lib/engine.mjs';
import { stopHub, until, eventsOf, HEAD, WORK, S } from './hub-drive-kit.mjs';
import { codeDir, hubPid, pinged, changedHub } from './hub-restart-kit.mjs';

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
