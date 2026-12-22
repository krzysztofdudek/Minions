import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, SCRIPT, PATIENCE, PROCESSES, ruledByLead } from './helpers.mjs';
import { testClock } from '../lib/clock.mjs';

const HOUR = 60 * 60000;

// Runs in a process of its own: it reads the state of each moment through one cache, builds each moment from scratch,
// adds a card with the tool and reads both again. The clock is frozen, so one record reads the same state every time.
// The cache builds in a worker thread, which has a clock of its own: every worker of this process starts with the same frozen clock.
const PROBE = `
const [root, server, views, cli, moments] = process.argv.slice(2);
const frozen = Date.now();
Date.now = () => frozen;
const { createRequire, syncBuiltinESMExports } = await import('node:module');
const { pathToFileURL } = await import('node:url');
const threads = createRequire(import.meta.url)('node:worker_threads');
const Thread = threads.Worker;
threads.Worker = class extends Thread {
  constructor(file, options = {}) {
    // On Windows the loader reads a drive path as a URL whose scheme is the drive letter, so the worker's file goes in as a file URL.
    const href = file instanceof URL ? file.href : pathToFileURL(String(file)).href;
    super('Date.now = () => ' + frozen + '; import(' + JSON.stringify(href) + ');', { ...options, eval: true });
  }
};
syncBuiltinESMExports();
const { stateCache, rootCtx } = await import(server);
const { boardJson } = await import(views);
const { execFileSync } = await import('node:child_process');
const strip = (state) => {
  const s = JSON.parse(JSON.stringify(state));
  delete s.at;
  for (const b of s.columns.doing) delete b.secs;
  for (const a of s.agents) delete a.secs;
  return JSON.parse(JSON.stringify(s));
};
const sinces = JSON.parse(moments).map((m) => (m == null ? null : Date.parse(m)));
const cache = stateCache(root);
const fromCache = async () => {
  const out = [];
  for (const since of sinces) out.push(strip(await cache.state(since)));
  return out;
};
const fromScratch = () => sinces.map((since) => {
  const ctx = rootCtx(root);
  if (since != null) ctx.since = since;
  return strip(boardJson(ctx));
});
const got1 = await fromCache();
const builds1 = cache.builds();
const want1 = fromScratch();
execFileSync(process.execPath, [cli, 'add', 'a later card', '--c', 'it works', '--area', 'a', '--words', 'a later card'], { cwd: root, env: process.env, stdio: 'pipe' });
const got2 = await fromCache();
const builds2 = cache.builds();
const want2 = fromScratch();
cache.close();
process.stdout.write(JSON.stringify({ builds1, builds2, got1, want1, got2, want2 }));
`;

test('a page gets the state of its own moment; every page shares one build of the record, and a change builds it once more', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  const now = Date.now();
  testClock.shift(-3 * HOUR);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'first card', '--c', 'it works', '--area', 'a', '--words', 'w']);
  testClock.shift(2 * HOUR);
  e.ok(['tag', 'rel', '--title', 'Release', '--words', 'track it']);
  e.ok(['edit', '1', '--tag', 'rel', '--words', 'put it in the release']);
  ruledByLead(e, 'workers read the card first', ['worker']);
  testClock.shift(HOUR / 2);
  e.ok(['add', 'second card', '--c', 'it works', '--area', 'a', '--words', 'a second card']);
  testClock.reset();
  const moments = [now - 4 * HOUR, now - 2 * HOUR, now - 45 * 60000, now].map((ms) => new Date(ms).toISOString());
  const probe = path.join(e.base, 'scripts', 'page-moments.mjs');
  fs.mkdirSync(path.dirname(probe), { recursive: true });
  fs.writeFileSync(probe, PROBE);
  const r = spawnSync(process.execPath, [
    probe, e.dir,
    new URL('../lib/server.mjs', import.meta.url).href,
    new URL('../lib/views.mjs', import.meta.url).href,
    SCRIPT,
    JSON.stringify([...moments, null]),
  ], { cwd: e.dir, env: e.env(), encoding: 'utf8', timeout: PATIENCE });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.got1, out.want1);
  assert.deepEqual(out.got2, out.want2);
  assert.equal(out.builds1, 1, 'five moments read one build of the record');
  assert.equal(out.builds2, 2, 'a change builds the record once more, and every moment reads that build');
  assert.notDeepEqual(out.want1[0].words, out.want1[2].words, 'the owner words of a moment count from that moment');
  assert.notDeepEqual(out.want1[0].decided, out.want1[2].decided, 'the decisions of a moment count from that moment');
  assert.notDeepEqual(out.want1[0].plan.changes, out.want1[2].plan.changes, 'what changed in the plan counts from the moment');
}));
