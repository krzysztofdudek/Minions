import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import { runInNewContext } from 'node:vm';
import { commitFile, withEnv } from './board.mjs';
import { board, sentBack, mend, PASSES } from './Mended findings kit.mjs';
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

function work(e, card, batch, change, probe) {
  const no = String(e.card(`card ${card}`, '[run] green', ['--area', `a${card}`, ...(probe ? ['--probe', probe] : []), '--words', 'w']));
  const wt = wtOf(e.ok(['dispatch', no]));
  change(wt);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
}

// a board with probes of landed cards and batches reported, ready to land
function ready(e, batches) {
  e.board('the goal', e.passing('node -e 0'));
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  work(e, 1, 'B1', (wt) => commitFile(wt, 'keep.txt', 'x\n', 'add keep.txt'), has('keep.txt'));
  e.ok(['land', 'B1']);
  for (let i = 2; i < 2 + batches; i++) work(e, i, `B${i}`, (wt) => commitFile(wt, `keep${i}.txt`, 'x\n', `add keep${i}.txt`), has(`keep${i}.txt`));
}

// the board and its record are counted as live objects, not measured in heap bytes: on Node 20 a heap reading came out at zero or below for a board that holds tens of megabytes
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
  marking(() => ctx.board());
  heapAfterGc();
  const held = { boards: live(Board), reads: live(Read) };
  assert.ok(held.boards > 0 && held.reads > 0, `the board and its read of the record are not counted while held (${held.boards} boards, ${held.reads} events)`);
  ctx.invalidate();
  forgetEvents(e.dir);
  ctx.freeWhileWaiting = true;
  const waited = [];
  const before = ctx.beforeWait.bind(ctx);
  ctx.beforeWait = () => {
    before();
    heapAfterGc();
    waited.push({ boards: live(Board), reads: live(Read) });
  };
  marking(() => act(ctx));
  assert.ok(waited.length > 0, 'the landing waited on its checks');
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

function landsWaiting(e) {
  let r;
  const waits = landingWaits(e, (ctx) => {
    r = land(ctx, [...ctx.board().batches.values()].find((x) => x.no === 1), { auto: false });
  });
  assert.ok(r.landed, r.lines.join('\n'));
  assert.ok(waits >= 2, `the landing check and what shows the defect each waited (${waits} waits)`);
}

test('while the result that showed a finding runs, a landing holds neither the board nor its read of the record', withEnv({}, (e) => {
  board(e);
  mend(sentBack(e, 'result'), PASSES);
  landsWaiting(e);
}));

test('while the failing test a defect card names runs, a landing holds neither the board nor its read of the record', withEnv({}, (e) => {
  board(e);
  const leaf = e.leaf('pages are safe', "[see] nobody sees another one's page");
  const card = e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', 'the page is safe', '--words', 'mend it']).match(/^(\d+) /m)[1];
  const wt = wtOf(e.ok(['dispatch', card]));
  commitFile(wt, 'page.txt', 'closed\n', 'close the page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  landsWaiting(e);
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
