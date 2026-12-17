import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { withEnv, explainFailure } from './helpers.mjs';
import { engineDriver } from '../lib/engine.mjs';
import { append, NEXT } from '../lib/store.mjs';
import { boardKey } from '../lib/boards.mjs';
import { raw, state, startHub, stopHub, until, home, board, column, hubsText } from './hub-drive-kit.mjs';

// the ceiling the specification sets for the engine and the hub (13 Tests)
const CEILING_MB = 500;
// the record of the busiest day this tool's own board has seen, about 28,000 events and 18 MB, with a landing through the engine every half hour
const HOURS = 12;
const EVENTS_AN_HOUR = 2400;
const LANDINGS_AN_HOUR = 2;
const SAMPLE_MS = process.platform === 'win32' ? 2000 : 500;

function rssOf(pids) {
  if (process.platform === 'linux') {
    return Promise.resolve(new Map(pids.map((pid) => {
      try {
        const kb = Number(fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/^VmRSS:\s+(\d+) kB$/m)?.[1]);
        return [pid, kb ? kb * 1024 : null];
      } catch {
        return [pid, null];
      }
    })));
  }
  const [cmd, args, parse] = process.platform === 'win32'
    ? ['powershell', ['-NoProfile', '-Command', `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.WorkingSet64)" }`], (n) => n]
    : ['ps', ['-o', 'pid=,rss=', '-p', pids.join(',')], (n) => n * 1024];
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (_, out) => {
      const got = new Map(pids.map((pid) => [pid, null]));
      for (const line of String(out ?? '').split('\n')) {
        const [pid, n] = line.trim().split(/\s+/).map(Number);
        if (got.has(pid) && n) got.set(pid, parse(n));
      }
      resolve(got);
    });
  });
}

// samples the hub and the engine that drives the board, whichever process that is at the moment
function sampler(hubPid, dir) {
  const peak = { hub: 0, engine: 0 };
  const seen = { hub: 0, engine: 0, engines: new Set() };
  let busy = false;
  const one = async () => {
    if (busy) return;
    busy = true;
    try {
      const enginePid = engineDriver(dir)?.pid ?? null;
      const got = await rssOf([hubPid, ...(enginePid ? [enginePid] : [])]);
      const h = got.get(hubPid);
      if (h) {
        peak.hub = Math.max(peak.hub, h);
        seen.hub++;
      }
      const g = enginePid ? got.get(enginePid) : null;
      if (g) {
        peak.engine = Math.max(peak.engine, g);
        seen.engine++;
        seen.engines.add(enginePid);
      }
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(one, SAMPLE_MS);
  return { peak, seen, one, stop: () => clearInterval(timer) };
}

// an hour of what the board records besides the work the engine lands: cards filed and edited, and checks run with their output
function anHour(dir, hour, cards) {
  const items = [];
  for (let i = 0; i < EVENTS_AN_HOUR; i++) {
    const k = i % 10;
    if (k < 3) {
      items.push({ do: 'card.add', no: NEXT, title: `a card filed in hour ${hour}, ${i}`, why: `what the reading found in hour ${hour}: ${'w'.repeat(400)}`, criteria: [{ text: `the case ${i} holds`, by: 'run' }], kind: 'defect', tags: [] });
    } else if (k < 6 && cards.length) {
      items.push((written) => {
        const id = written.findLast((x) => x.do === 'card.add')?.id ?? cards[i % cards.length];
        return { do: 'card.edit', card: id, set: { area: `area ${i % 40}` } };
      });
    } else {
      items.push({ do: 'run', no: NEXT, check: 'fast', cmd: 'node -e 0', repo: null, where: 'other', commit: null, dirty: false, state: 'done', exit: 0, secs: 1.2, tail: `run ${hour}.${i}\n${'t'.repeat(1400)}`, expect: 'pass' });
    }
  }
  const written = [];
  for (let at = 0; at < items.length; at += EVENTS_AN_HOUR / 4) written.push(...append(dir, { by: 'lead' }, items.slice(at, at + EVENTS_AN_HOUR / 4)));
  cards.push(...written.filter((x) => x.do === 'card.add').map((x) => x.id));
}

test('the engine and the hub, run through a day\'s worth of work on a test board, stay under a set memory ceiling', withEnv({ git: false }, explainFailure(async (e) => {
  const h = home(e, 'home', { hub: { find: [`${e.base}/boards/*`] } });
  const dir = board(e, 'day');
  e.ok(['set', 'wip', String(LANDINGS_AN_HOUR)], { cwd: dir });
  const hubs = [];
  const hub = await startHub(e, h);
  hubs.push({ name: 'of the day', ...hub });
  const key = boardKey(dir);
  const s = sampler(hub.child.pid, dir);
  try {
    await until('the hub drives the board', () => engineDriver(dir)?.parent === hub.child.pid);
    const cards = [];
    let landed = 0;
    for (let hour = 1; hour <= HOURS; hour++) {
      anHour(dir, hour, cards);
      const nos = [];
      for (let i = 0; i < LANDINGS_AN_HOUR; i++) {
        nos.push(e.ok(['add', '--tag', 'feature:work', `work of hour ${hour}, ${i}`, '--c', 'works', '--area', `hour ${hour} ${i}`, '--words', 'w'], { cwd: dir }).match(/^(\d+) /m)[1]);
      }
      await until(() => `the work of hour ${hour} lands\n${hubsText(hubs)}`, () => nos.every((no) => column(e, dir, no) === 'done'));
      landed += nos.length;
      assert.equal((await raw(hub.url, '/state?scan')).status, 200);
      assert.equal((await raw(hub.url, `/b/${key}/state`)).status, 200);
      await s.one();
    }
    assert.equal(landed, HOURS * LANDINGS_AN_HOUR);
    assert.ok(cards.length >= HOURS * EVENTS_AN_HOUR * 0.3, `the day filed ${cards.length} cards`);
    assert.equal((await state(hub.url)).boards.find((x) => x.name === 'day')?.engine?.process, engineDriver(dir)?.pid);
  } finally {
    s.stop();
    await stopHub(e, h, hub.child);
  }
  const mb = (n) => `${(n / 1024 / 1024).toFixed(0)} MB`;
  const said = `the hub peaked at ${mb(s.peak.hub)} over ${s.seen.hub} samples, the engine at ${mb(s.peak.engine)} over ${s.seen.engine} samples of ${s.seen.engines.size} process(es)`;
  console.log(said);
  assert.ok(s.seen.hub > HOURS && s.seen.engine > HOURS, `too few samples: ${said}`);
  assert.ok(s.peak.hub < CEILING_MB * 1024 * 1024, said);
  assert.ok(s.peak.engine < CEILING_MB * 1024 * 1024, said);
})));
