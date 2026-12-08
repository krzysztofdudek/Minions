import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { withEnv, SCRIPT } from './helpers.mjs';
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
  const body = await r.text();
  return { ms: performance.now() - t0, status: r.status, body };
};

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
    assert.equal((await get(url, 'state')).status, 200);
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

test('state: the page and its state answer every request within 200 ms for a minute, on a board of 2600 cards while work lands on it', withEnv({}, async (e) => {
  e.ok(['init', 'a board that takes a while', '--words', 'go']);
  const bulk = path.join(e.base, 'cards.json');
  fs.writeFileSync(bulk, JSON.stringify({ defaults: { area: 'ui', c: ['[see] ok'], plain: 'The owner sees each card on the board.' }, cards: Array.from({ length: 2600 }, (_, i) => ({ title: `card ${i + 1}` })) }));
  e.ok(['add', '--file', bulk]);
  await serving(e, async (url) => {
    const ready = async () => JSON.parse((await get(url, 'state')).body).columns.ready.length;
    const before = await ready();
    // the work lands from a process of its own, as the engine's does: a command run in this process would hold the thread that answers
    let landed = 0;
    let writing = true;
    const writer = (async () => {
      while (writing) {
        await sleep(3000);
        if (!writing) break;
        await new Promise((done, fail) => execFile(process.execPath, [SCRIPT, 'add', `landing ${landed + 1}`, '--c', '[see] ok', '--words', 'w'], { cwd: e.dir, env: e.env(), encoding: 'utf8' }, (err) => (err ? fail(err) : done())));
        landed += 1;
      }
    })();
    const slowest = [];
    const until = Date.now() + 60000;
    for (let i = 0; Date.now() < until; i += 1) {
      slowest.push((await get(url, i % 2 ? '/' : 'state')).ms);
      await sleep(50);
    }
    writing = false;
    await writer;
    const over = slowest.filter((ms) => ms > 200).length;
    assert.ok(landed >= 10, `only ${landed} changes landed in the minute`);
    assert.equal(over, 0, `${over} of ${slowest.length} requests took more than 200 ms (slowest ${Math.round(Math.max(...slowest))} ms)`);
    let after = await ready();
    for (let i = 0; i < 100 && after !== before + landed; i += 1) {
      await sleep(100);
      after = await ready();
    }
    assert.equal(after, before + landed, 'every change that landed shows on the board');
  });
}));
