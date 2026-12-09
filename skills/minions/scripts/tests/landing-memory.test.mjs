import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { runInNewContext } from 'node:vm';
import { commitFile, withEnv } from './helpers.mjs';
import { engineCtx, Tick } from '../lib/engine.mjs';
import { land } from '../lib/batches.mjs';
import { forgetEvents } from '../lib/store.mjs';
import { forgetProcessCaches } from '../lib/util.mjs';
import { Board } from '../lib/state.mjs';

v8.setFlagsFromString('--expose-gc');
const gc = globalThis.gc ?? runInNewContext('gc');
// the engine runs with the collector exposed, and its wait frees the board with two collections: the test process has the same
globalThis.gc ??= gc;
// a marking begun while the board was held keeps it through one collection, so the measure takes two
const heapAfterGc = () => {
  gc({ type: 'major', execution: 'sync', flavor: 'last-resort' });
  gc({ type: 'major', execution: 'sync', flavor: 'last-resort' });
  return v8.getHeapStatistics().used_heap_size;
};

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const MB = 1024 * 1024;
const spaces = () => v8.getHeapSpaceStatistics().map((s) => `${s.space_name.replace('_space', '')} ${Math.round(s.space_used_size / MB)}`).join(', ');
const layout = (e) => { const d = path.join(e.dir, '.minions', 'events'); return fs.readdirSync(d).map((f) => `${f} ${fs.statSync(path.join(d, f)).size}`).join(', '); };

function work(e, card, batch, change, probe) {
  const no = e.ok(['add', `card ${card}`, '--c', '[run] green', '--area', `a${card}`, ...(probe ? ['--probe', probe] : []), '--words', 'w']).match(/^(\d+) /m)[1];
  const wt = wtOf(e.ok(['dispatch', no]));
  change(wt);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
}

// a long board in a few events: runs whose output fills the heap the way 80,000 events do
function lengthen(e, count = 24) {
  const dir = path.join(e.dir, '.minions', 'events');
  const file = path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.jsonl')));
  const events = fs.readFileSync(file, 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l));
  let last = events.at(-1);
  let no = Math.max(...events.filter((x) => x.do === 'run').map((x) => x.no));
  const writer = last.id.slice(0, last.id.lastIndexOf('.'));
  let seq = Number(last.id.slice(last.id.lastIndexOf('.') + 1));
  const lines = [];
  for (let i = 0; i < count; i++) {
    last = { id: `${writer}.${++seq}`, n: last.n + 1, at: last.at, by: 'engine', do: 'run', no: ++no, check: 'fast', cmd: 'node -e 0', repo: null, where: 'other', commit: null, dirty: false, state: 'done', exit: 0, secs: 0, tail: `${i} ${'x'.repeat(MB)}`, expect: 'pass' };
    lines.push(JSON.stringify(last));
  }
  fs.appendFileSync(file, lines.join('\n') + '\n');
}

// a board with standing probes run at each landing and batches reported, ready to land
function ready(e, batches) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  work(e, 1, 'B1', (wt) => commitFile(wt, 'keep.txt', 'x\n', 'add keep.txt'), has('keep.txt'));
  e.ok(['land', 'B1']);
  for (let i = 2; i < 2 + batches; i++) work(e, i, `B${i}`, (wt) => commitFile(wt, `keep${i}.txt`, 'x\n', `add keep${i}.txt`), has(`keep${i}.txt`));
  lengthen(e);
}

// live objects are counted as well as the heap: on Node 20 a heap reading came out at zero or below for a board that holds tens of megabytes, so a heap reading alone cannot tell a held board from a freed one
// the record freezes its events as it reads them, so they are marked as they are parsed
class Read {}
const live = (ctor) => v8.queryObjects(ctor, { format: 'count' });
// the first search raises Node's experimental warning, whose stack keeps what was on it until the warning is printed: it is raised here, before any board exists
live(Read);
function marking(act) {
  const parse = JSON.parse;
  JSON.parse = (...a) => {
    const v = parse(...a);
    if (v && typeof v === 'object' && v.id && typeof v.n === 'number' && v.do) Object.setPrototypeOf(v, Read.prototype);
    return v;
  };
  try {
    return act();
  } finally {
    JSON.parse = parse;
  }
}

function landingWaits(e, act) {
  // a test that ran before in this process leaves its record in the process's caches; in process mode (MINIONS_TEST_PROCESSES) no command clears them, so this test starts without them
  forgetProcessCaches();
  const ctx = engineCtx(e.dir, e.env());
  forgetEvents(e.dir);
  const bare = heapAfterGc();
  const bareSpaces = spaces();
  ctx.board();
  const held = heapAfterGc() - bare;
  assert.ok(held > 20 * MB, `the board and its read of the record take ${Math.round(held / MB)} MB of heap (bare ${Math.round(bare / MB)} MB; spaces before ${bareSpaces}, after ${spaces()}; files ${layout(e)})`);
  ctx.invalidate();
  forgetEvents(e.dir);
  ctx.freeWhileWaiting = true;
  const at = [];
  const waited = [];
  const before = ctx.beforeWait.bind(ctx);
  ctx.beforeWait = () => {
    before();
    at.push(heapAfterGc() - bare);
    waited.push({ boards: live(Board), reads: live(Read) });
  };
  marking(() => act(ctx));
  assert.ok(waited.length > 0, 'the landing waited on its checks');
  for (const used of at) assert.ok(used < held / 4, `while a check runs the landing holds ${Math.round(used / MB)} MB of heap, against ${Math.round(held / MB)} MB for the board (bare ${Math.round(bare / MB)} MB; files ${layout(e)})`);
  for (const w of waited) {
    assert.equal(w.boards, 0, 'a wait lets go of the board the landing held');
    assert.equal(w.reads, 0, 'a wait lets go of the record the landing read');
  }
  return waited.length;
}

test('while its checks and probes run, a landing holds neither the board nor its read of the record', withEnv({}, (e) => {
  ready(e, 1);
  let r;
  const waits = landingWaits(e, (ctx) => {
    r = land(ctx, [...ctx.board().batches.values()].find((x) => x.no === 2), { auto: false });
  });
  assert.ok(r.landed, r.lines.join('\n'));
  assert.ok(waits >= 2, `the landing check and the probes each waited (${waits} waits)`);
}));

test('the landing lane holds no board while it lands batches together', withEnv({}, (e) => {
  ready(e, 2);
  e.ok(['set', 'land.auto', 'true', '--words', 'w']);
  const said = [];
  landingWaits(e, (ctx) => {
    const t = new Tick(ctx);
    for (const _ of t.lands({ sweeps: false })) said.push(...t.done.splice(0));
    said.push(...t.done.splice(0));
  });
  assert.match(said.join('\n'), /landed/, said.join('\n'));
}));
