import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// the watch against a stand-in for T3's command line: the lists of runs and threads, each thread's and each run's own answer, and every start written down
const FAKE = (state) => `import fs from 'node:fs';
import path from 'node:path';
const state = ${JSON.stringify(state)};
const a = process.argv.slice(2);
fs.appendFileSync(path.join(state, 'starts.log'), a.slice(0, 2).join(' ') + '\\n');
const data = JSON.parse(fs.readFileSync(path.join(state, 'data.json'), 'utf8'));
const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
if (a[0] === 'workflow' && a[1] === 'list') say(data.runs);
else if (a[0] === 'thread' && a[1] === 'list') say(data.threads);
else if (a[0] === 'thread' && a[1] === 'show') say({ thread: data.threads.find((t) => t.threadId === a[2]) ?? null, messages: [{ role: 'assistant', text: 'checks are green' }] });
else if (a[0] === 'workflow' && a[1] === 'show') {
  const run = data.runs.find((r) => r.runId === a[2]);
  say({ run: run ?? null, steps: run?.steps ?? [] });
} else process.exit(1);
`;

// one start of the t3 command line costs about 0.35-0.45 s of CPU on Private (measured 2026-12-09); the budget counts the upper figure
const START_CPU_SECS = 0.45;
const WATCH = 30;
const SKIP = process.platform === 'win32' && 'the stand-in for t3 is a shell script';
const T3FLOW = new URL('../lib/t3flow.mjs', import.meta.url).href;

// every load is a module of its own, as each watcher is a process of its own with its own fallback timers
let loads = 0;
const load = () => import(`${T3FLOW}?instance=${++loads}`);

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 't3-watch-'));
  const state = path.join(base, 't3');
  const bin = path.join(base, 'bin');
  const project = path.join(base, 'repo');
  fs.mkdirSync(state);
  fs.mkdirSync(bin);
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(state, 't3.mjs'), FAKE(state));
  fs.writeFileSync(path.join(bin, 't3'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(state, 't3.mjs')}" "$@"\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter), MINIONS_ROOT: base };
  const runOf = (i, status) => ({ runId: `run-${i}`, status, detail: null, result: status === 'completed' ? { reply: 'checks are green', threadId: `thread-${i}` } : null, startedAt: '1970-01-01T00:00:00.000Z', endedAt: null, steps: [{ threadId: `thread-${i}` }] });
  const threadOf = (i, alive) => ({ threadId: `thread-${i}`, status: alive ? 'running' : 'completed', updatedAt: '1970-01-01T00:00:01.000Z', blockedOnThreadWait: false, pendingBackgroundTasks: alive ? [{ id: 'checks' }] : [] });
  return {
    base,
    project,
    env,
    runOf,
    threadOf,
    put(runs, threads) {
      fs.writeFileSync(path.join(state, 'data.json'), JSON.stringify({ runs, threads }));
    },
    starts() {
      return fs.existsSync(path.join(state, 'starts.log')) ? fs.readFileSync(path.join(state, 'starts.log'), 'utf8').trim().split('\n').filter(Boolean) : [];
    },
    cleanup() {
      fs.rmSync(base, { recursive: true, force: true });
    },
  };
}

test('t3-watch: seven agents at work for a minute start T3 four times, under 0.05 of a core', { skip: SKIP }, async () => {
  const w = setup();
  try {
    w.put(Array.from({ length: 7 }, (_, i) => w.runOf(i + 1, 'running')), Array.from({ length: 7 }, (_, i) => w.threadOf(i + 1, true)));
    const watchers = [];
    for (let i = 0; i < 7; i++) watchers.push(await load());
    for (let now = 0; now < 60000; now += 5000) {
      watchers.forEach((m, i) => {
        m.runWatch(w.env, w.project, { runId: `run-${i + 1}` }, WATCH, now);
        m.threadWatch(w.env, w.project, `thread-${i + 1}`, WATCH, now);
      });
    }
    const starts = w.starts();
    assert.deepEqual([...new Set(starts)].sort(), ['thread list', 'workflow list'], 'only the two lists are asked: one copy serves all seven');
    assert.equal(starts.length, 4, 'a copy every 30 seconds, each of two lists');
    assert.ok(starts.length * START_CPU_SECS / 60 < 0.05, `${starts.length} starts cost ${(starts.length * START_CPU_SECS / 60).toFixed(3)} of a core`);
  } finally {
    w.cleanup();
  }
});

test('t3-watch: a thread that ends is seen by a lingering watcher within 35 seconds of its end, and its last word is given', { skip: SKIP }, async () => {
  const w = setup();
  try {
    w.put([w.runOf(1, 'running')], [w.threadOf(1, true)]);
    const m = await load();
    let now = 0;
    let ended = null;
    const clock = {
      now: () => now,
      sleep(ms) {
        now += ms;
        if (ended === null && now >= 40000) {
          ended = now;
          w.put([w.runOf(1, 'completed')], [w.threadOf(1, false)]);
        }
      },
    };
    const reply = m.lingers(w.env, w.project, 'thread-1', WATCH, clock);
    assert.equal(reply, 'checks are green');
    assert.ok(ended !== null, 'the thread ended during the watch');
    assert.ok(now - ended <= 35000, `seen ${(now - ended) / 1000} seconds after its end`);
  } finally {
    w.cleanup();
  }
});

test('t3-watch: a run that ends is seen by a following watcher within 35 seconds of its end', { skip: SKIP }, async () => {
  const w = setup();
  try {
    w.put([w.runOf(1, 'running')], [w.threadOf(1, true)]);
    const m = await load();
    let now = 0;
    let ended = null;
    const clock = {
      now: () => now,
      sleep(ms) {
        now += ms;
        if (ended === null && now >= 40000) {
          ended = now;
          w.put([w.runOf(1, 'completed')], [w.threadOf(1, true)]);
        }
      },
    };
    const followed = m.followRun(w.env, w.project, w.runOf(1, 'running'), WATCH, clock);
    assert.equal(followed.lost, null);
    assert.equal(followed.last.status, 'completed');
    assert.ok(now - ended <= 35000, `seen ${(now - ended) / 1000} seconds after its end`);
  } finally {
    w.cleanup();
  }
});

test('t3-watch: a watcher that finds a copy being taken reads it as it stands and asks T3 nothing; it takes it itself once the taking is too old', { skip: SKIP }, async () => {
  const w = setup();
  try {
    w.put([w.runOf(1, 'running')], [w.threadOf(1, true)]);
    const m = await load();
    fs.mkdirSync(path.dirname(m.copyPath(w.env, w.project)), { recursive: true });
    fs.writeFileSync(m.copyPath(w.env, w.project), JSON.stringify({
      at: 0,
      taking: 34000,
      runs: { 'run-1': w.runOf(1, 'running') },
      threads: { 'thread-1': { alive: true, status: 'running', updatedAt: null } },
    }));
    const hit = m.threadWatch(w.env, w.project, 'thread-1', WATCH, 35000);
    assert.equal(hit.alive, true);
    assert.deepEqual(w.starts(), []);
    m.threadWatch(w.env, w.project, 'thread-1', WATCH, 55000);
    assert.deepEqual(w.starts(), ['workflow list', 'thread list']);
  } finally {
    w.cleanup();
  }
});

test('t3-watch: a thread is asked of T3 about its last change once per --every seconds, and a run keeps its thread', { skip: SKIP }, async () => {
  const w = setup();
  try {
    w.put([w.runOf(1, 'running')], [w.threadOf(1, true)]);
    const m = await load();
    assert.equal(m.threadIdOfRun(w.env, 'run-1'), 'thread-1');
    assert.equal(m.threadIdOfRun(w.env, 'run-1'), 'thread-1');
    assert.deepEqual(w.starts(), ['workflow show']);
    assert.equal(m.threadUpdatedAt(w.env, 'thread-1', WATCH, 0), '1970-01-01T00:00:01.000Z');
    m.threadUpdatedAt(w.env, 'thread-1', WATCH, 10000);
    assert.equal(w.starts().length, 2, 'an answer kept for 30 seconds is not asked again');
    m.threadUpdatedAt(w.env, 'thread-1', WATCH, 31000);
    assert.deepEqual(w.starts(), ['workflow show', 'thread show', 'thread show']);
  } finally {
    w.cleanup();
  }
});

test('t3-watch: the copy goes when its waiter drops it, and the sweep takes the copies nobody wrote for ten minutes', { skip: SKIP }, async () => {
  const w = setup();
  try {
    w.put([w.runOf(1, 'running')], [w.threadOf(1, true)]);
    const m = await load();
    m.threadWatch(w.env, w.project, 'thread-1', WATCH, 0);
    assert.ok(fs.existsSync(m.copyPath(w.env, w.project)));
    m.dropCopy(w.env, w.project);
    assert.ok(!fs.existsSync(m.copyPath(w.env, w.project)), 'the copy goes with its waiter');
    const folder = path.dirname(m.copyPath(w.env, w.project));
    const stale = path.join(folder, 'left-by-a-killed-watcher.json');
    const fresh = path.join(folder, 'written-just-now.json');
    fs.writeFileSync(stale, '{}');
    fs.writeFileSync(fresh, '{}');
    const past = new Date(Date.now() - 11 * 60000);
    fs.utimesSync(stale, past, past);
    assert.deepEqual(m.staleWatchCopies(w.base), [stale]);
  } finally {
    w.cleanup();
  }
});
