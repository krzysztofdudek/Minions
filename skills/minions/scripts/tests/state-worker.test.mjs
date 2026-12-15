import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PerformanceObserver } from 'node:perf_hooks';
import { execFile } from 'node:child_process';
import { withEnv, SCRIPT, boardOf, until, explainFailure } from './helpers.mjs';
import { makeServer, STATE_MOMENT } from '../lib/server.mjs';
import { newestEventN } from '../lib/store.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the server runs in this process, so that the git calls of its worker thread can be read from a trace file
async function serving(e, fn) {
  const trace = path.join(e.base, 'git.trace');
  const prior = process.env.GIT_TRACE;
  process.env.GIT_TRACE = trace;
  const made = makeServer(e.dir, { allowHosts: [] });
  try {
    await new Promise((r) => made.server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${made.server.address().port}/`;
    const reads = () => (fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').split('\n').filter((l) => l.includes('for-each-ref')).length : 0);
    await fn(url, reads);
  } finally {
    made.server.closeAllConnections?.();
    made.state.close();
    made.changes.close();
    made.server.close();
    if (prior === undefined) delete process.env.GIT_TRACE;
    else process.env.GIT_TRACE = prior;
  }
}

const get = async (url, p) => {
  const t0 = performance.now();
  const r = await fetch(new URL(p, url));
  const answer = performance.now() - t0;
  const body = await r.text();
  const ms = performance.now() - t0;
  return { t0, ms, answer, read: ms - answer, status: r.status, body, headers: r.headers };
};

// a browser asks for the compressed copy of an answer, so the timed requests ask for it too; an answer is timed until all its bytes have arrived, and they are not decoded here: decoding them would put this process's own work, and the garbage it makes, inside the time of the requests after it
const sized = (url, p) => new Promise((resolve, reject) => {
  const t0 = performance.now();
  http.get(new URL(p, url), { headers: { 'accept-encoding': 'gzip, deflate, br' } }, (res) => {
    const answer = performance.now() - t0;
    let bytes = 0;
    res.on('data', (chunk) => { bytes += chunk.length; });
    res.on('end', () => {
      const ms = performance.now() - t0;
      resolve({ t0, ms, answer, read: ms - answer, status: res.statusCode, bytes, enc: res.headers['content-encoding'] ?? null });
    });
    res.on('error', reject);
  }).on('error', reject);
});

const land = (e, title) => new Promise((done, fail) => execFile(process.execPath, [SCRIPT, 'add', title, '--c', '[see] ok', '--words', 'w'], { cwd: e.dir, env: e.env(), encoding: 'utf8' }, (err) => (err ? fail(err) : done())));

const bigBoard = (e) => {
  e.ok(['init', 'a board that takes a while', '--words', 'go']);
  const bulk = path.join(e.base, 'cards.json');
  fs.writeFileSync(bulk, JSON.stringify({ defaults: { area: 'ui', c: ['[see] ok'], plain: 'The owner sees each card on the board.' }, cards: Array.from({ length: 2600 }, (_, i) => ({ title: `card ${i + 1}` })) }));
  e.ok(['add', '--file', bulk]);
};

// what the machine and this process did while the requests ran, so that a slow request on a CI machine names its cause:
// this thread held up (a gap in its own timer, a pause to collect garbage) or the machine busy with other work
function watching() {
  const gaps = [];
  const gcs = [];
  const loads = [];
  let last = performance.now();
  const tick = setInterval(() => {
    const now = performance.now();
    if (now - last > 50) gaps.push({ at: last, ms: now - last });
    last = now;
  }, 10);
  tick.unref();
  const busy = (cpus) => cpus.reduce((a, c) => a + c.times.user + c.times.nice + c.times.sys + c.times.irq, 0);
  const all = (cpus) => cpus.reduce((a, c) => a + Object.values(c.times).reduce((x, y) => x + y, 0), 0);
  let prev = { at: performance.now(), cpus: os.cpus(), own: process.cpuUsage() };
  const sample = setInterval(() => {
    const at = performance.now();
    const cpus = os.cpus();
    const own = process.cpuUsage();
    const total = all(cpus) - all(prev.cpus);
    const wall = (at - prev.at) * 1000;
    loads.push({ from: prev.at, to: at, machine: total > 0 ? (busy(cpus) - busy(prev.cpus)) / total : 0, own: wall > 0 ? (own.user + own.system - prev.own.user - prev.own.system) / wall : 0 });
    prev = { at, cpus, own };
  }, 250);
  sample.unref();
  const gc = new PerformanceObserver((list) => {
    for (const x of list.getEntries()) gcs.push({ at: x.startTime, ms: x.duration });
  });
  gc.observe({ entryTypes: ['gc'] });
  return {
    stop() {
      clearInterval(tick);
      clearInterval(sample);
      gc.disconnect();
    },
    during(t0, ms) {
      const within = (at) => at >= t0 && at <= t0 + ms;
      const gap = Math.max(0, ...gaps.filter((g) => within(g.at + g.ms)).map((g) => g.ms));
      const paused = gcs.filter((g) => within(g.at));
      const near = loads.filter((l) => l.to >= t0 && l.from <= t0 + ms + 250);
      const pct = (x) => `${Math.round(x * 100)}%`;
      const load = near.length ? `machine busy ${near.map((l) => pct(l.machine)).join('/')}, this process ${near.map((l) => pct(l.own)).join('/')} of one core` : 'no load sample';
      return `this thread's longest gap ${Math.round(gap)} ms, ${paused.length} garbage pauses of ${Math.round(paused.reduce((a, g) => a + g.ms, 0))} ms, ${load}`;
    },
    summary() {
      const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
      const machine = loads.map((l) => l.machine);
      return `over the minute: ${os.cpus().length} cores, the machine busy ${Math.round(mean(machine) * 100)}% on average and ${Math.round(Math.max(0, ...machine) * 100)}% at most, this process ${Math.round(mean(loads.map((l) => l.own)) * 100)}% of one core on average, this thread held up over 50 ms ${gaps.length} times (longest ${Math.round(Math.max(0, ...gaps.map((g) => g.ms)))} ms), ${gcs.length} garbage pauses (longest ${Math.round(Math.max(0, ...gcs.map((g) => g.ms)))} ms)`;
    },
  };
}

function timingText(timed, watched, landings) {
  const worst = (key) => Math.round(Math.max(...timed.map((t) => t[key])));
  const slow = timed.filter((t) => t.ms > 200).sort((a, b) => b.ms - a.ms);
  const ranLanding = (t) => landings.filter((l) => l.began <= t.t0 + t.ms && l.ended >= t.t0);
  const shown = slow.length ? slow.slice(0, 20) : [...timed].sort((a, b) => b.ms - a.ms).slice(0, 5);
  const lines = shown.map((t) => {
    const ran = ranLanding(t).map((l) => `a landing ran from ${Math.round(l.began - t.t0)} to ${Math.round(l.ended - t.t0)} ms after the request began, spawning it held this thread ${Math.round(l.spawned - l.began)} ms`);
    return `  ${t.ask}: ${Math.round(t.ms)} ms in all, sending the answer ${Math.round(t.answer)} ms, reading the table ${Math.round(t.read)} ms (${t.size} bytes, packed as ${t.enc ?? 'nothing'}); ${watched.during(t.t0, t.ms)}; ${ran.length ? ran.join('; ') : 'no landing ran during it'}`;
  });
  if (slow.length > 20) lines.push(`  and ${slow.length - 20} more`);
  const overlapped = slow.filter((t) => ranLanding(t).length).length;
  const heading = slow.length ? 'requests over 200 ms, slowest first:' : 'no request over 200 ms; the five slowest:';
  return [`over the minute, sending the answer took at most ${worst('answer')} ms and reading the table at most ${worst('read')} ms`, watched.summary(), `${landings.length} landings, spawning one held this thread at most ${Math.round(Math.max(0, ...landings.map((l) => l.spawned - l.began)))} ms`, `${overlapped} of ${slow.length} requests over 200 ms ran while a landing ran`, heading, ...lines].join('\n');
}

test('newestEventN: the highest number is read from what was appended since the last call, and a line still being written waits', withEnv({}, (e) => {
  const events = path.join(e.dir, '.minions', 'events');
  fs.mkdirSync(events, { recursive: true });
  const file = path.join(events, 'a.jsonl');
  const seen = new Map();
  assert.equal(newestEventN(e.dir, seen), 0);
  fs.writeFileSync(file, '{"id":"a1","n":1,"do":"x"}\n');
  assert.equal(newestEventN(e.dir, seen), 1);
  fs.appendFileSync(file, '{"id":"a2","n":5,"do":"x"}\n{"id":"a3","n":9,');
  assert.equal(newestEventN(e.dir, seen), 5);
  fs.appendFileSync(file, '"do":"x"}\n');
  assert.equal(newestEventN(e.dir, seen), 9);
  fs.writeFileSync(file, '{"id":"b1","n":2,"do":"x"}\n');
  assert.equal(newestEventN(e.dir, seen), 2);
  const shared = path.join(e.dir, '.minions', 'local', 'shared', 'events');
  fs.mkdirSync(shared, { recursive: true });
  fs.writeFileSync(path.join(shared, 'b.jsonl'), '{"id":"c1","n":12,"do":"x"}\n');
  assert.equal(newestEventN(e.dir, seen), 12);
}));

test('state: the git side of the page is read once per moment, and requests in one moment share one answer', withEnv({}, async (e) => {
  e.ok(['init', 'state it', '--words', 'go']);
  e.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
  await serving(e, async (url, reads) => {
    await boardOf(async () => JSON.parse((await get(url, 'state')).body));
    const first = reads();
    assert.ok(first >= 1);
    const burst = () => Promise.all(Array.from({ length: 20 }, () => get(url, 'state')));
    const answers = await burst();
    assert.ok(answers.every((x) => x.status === 200));
    assert.ok(reads() - first <= 1, `${reads() - first} git reads for 20 requests in one moment`);
    assert.equal(new Set(answers.map((x) => JSON.parse(x.body).at)).size, 1, 'the 20 requests in one moment share one answer');
    await sleep(STATE_MOMENT + 300);
    const before = reads();
    assert.ok((await burst()).every((x) => x.status === 200));
    assert.ok(reads() - before <= 1, `${reads() - before} git reads for 20 requests in another moment`);
  });
}));

test('state: the page and its state, compressed as a browser receives them, answer every request within 200 ms for a minute, on a board of 2600 cards while work lands on it', withEnv({}, explainFailure(async (e, t) => {
  bigBoard(e);
  await serving(e, async (url) => {
    const ready = async () => (await boardOf(async () => JSON.parse((await get(url, 'state')).body))).columns.ready.length;
    const before = await ready();
    // the work lands from a process of its own, as the engine's does: a command run in this process would hold the thread that answers
    let landed = 0;
    let writing = true;
    const landings = [];
    const writer = (async () => {
      while (writing) {
        await sleep(3000);
        if (!writing) break;
        const began = performance.now();
        const landing = land(e, `landing ${landed + 1}`);
        const spawned = performance.now();
        await landing;
        landings.push({ began, spawned, ended: performance.now() });
        landed += 1;
      }
    })();
    // the page, the board it loads, and a visit that opened at one of six moments no page holds: each of them within the minute
    const asks = ['/', 'state', ...[1, 2, 3, 4, 5, 6].map((h) => `state?since=${encodeURIComponent(new Date(Date.now() - h * 3600e3).toISOString())}`)];
    const slowest = [];
    const timed = [];
    const statuses = [];
    const watched = watching();
    const end = Date.now() + 60000;
    for (let i = 0; Date.now() < end; i += 1) {
      const ask = asks[i % asks.length];
      const r = await sized(url, ask);
      slowest.push(r.ms);
      timed.push({ ask, t0: r.t0, ms: r.ms, answer: r.answer, read: r.read, size: r.bytes, enc: r.enc });
      statuses.push(r.status);
      await sleep(50);
    }
    watched.stop();
    writing = false;
    await writer;
    const over = slowest.filter((ms) => ms > 200).length;
    // a green run prints its numbers too: a pass on a quiet machine tells nothing, and a pass on a busy one shows the margin
    const timing = timingText(timed, watched, landings);
    for (const line of timing.split('\n')) t.diagnostic(line);
    assert.ok(landed >= 10, `only ${landed} changes landed in the minute`);
    assert.ok(statuses.every((s) => s === 200), 'every request answered');
    assert.equal(over, 0, `${over} of ${slowest.length} requests took more than 200 ms (slowest ${Math.round(Math.max(...slowest))} ms)\n${timing}`);
    let after = await ready();
    for (let i = 0; i < 100 && after !== before + landed; i += 1) {
      await sleep(100);
      after = await ready();
    }
    assert.equal(after, before + landed, 'every change that landed shows on the board');
  });
})));

test('state: a board that is still being built is answered at once with a notice, and with the board once it is built', withEnv({}, async (e) => {
  e.ok(['init', 'a board that is built in a moment', '--words', 'go']);
  e.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
  await serving(e, async (url) => {
    const first = await get(url, 'state');
    assert.equal(first.status, 200);
    assert.ok(first.ms <= 200, `the first answer took ${Math.round(first.ms)} ms`);
    assert.equal(JSON.parse(first.body).building, true);
    const board = await boardOf(async () => JSON.parse((await get(url, 'state')).body));
    assert.equal(board.columns.ready.length, 1);
  });
}));

test('state: a moment with no state yet is answered at once from the board held, marked as being rebuilt, and is then answered from its own state', withEnv({}, async (e) => {
  bigBoard(e);
  await serving(e, async (url) => {
    await boardOf(async () => JSON.parse((await get(url, 'state')).body));
    await land(e, 'landing one');
    const moment = `state?since=${encodeURIComponent(new Date(Date.now() - 3600e3).toISOString())}`;
    const asked = await get(url, moment);
    assert.equal(asked.status, 200);
    assert.ok(asked.ms <= 200, `a moment with no state yet took ${Math.round(asked.ms)} ms`);
    await until('the moment is answered from its own state', async () => !(await get(url, moment)).headers['x-minions-rebuilding']);
    const own = await get(url, moment);
    assert.equal(own.status, 200);
    assert.ok(JSON.parse(own.body).columns, 'the state of the moment is the board');
  });
}));
