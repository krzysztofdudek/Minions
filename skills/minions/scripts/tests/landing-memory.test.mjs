import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import { commitFile, withEnv } from './helpers.mjs';
import { engineCtx, Tick } from '../lib/engine.mjs';
import { land } from '../lib/batches.mjs';
import { forgetEvents } from '../lib/store.mjs';
import { Board } from '../lib/state.mjs';

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function work(e, card, batch, change, probe) {
  const no = e.ok(['add', `card ${card}`, '--c', '[run] green', '--area', `a${card}`, ...(probe ? ['--probe', probe] : []), '--words', 'w']).match(/^(\d+) /m)[1];
  const wt = wtOf(e.ok(['dispatch', no]));
  change(wt);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
}

// a board with standing probes run at each landing and batches reported, ready to land
function ready(e, batches) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  work(e, 1, 'B1', (wt) => commitFile(wt, 'keep.txt', 'x\n', 'add keep.txt'), has('keep.txt'));
  e.ok(['land', 'B1']);
  for (let i = 2; i < 2 + batches; i++) work(e, i, `B${i}`, (wt) => commitFile(wt, `keep${i}.txt`, 'x\n', `add keep${i}.txt`), has(`keep${i}.txt`));
}

// live objects are counted, not the heap: on Node 20 a heap reading came out at zero or below for a board that holds tens of megabytes, so it cannot tell a held board from a freed one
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
  const ctx = engineCtx(e.dir, e.env());
  forgetEvents(e.dir);
  ctx.freeWhileWaiting = true;
  const waited = [];
  const before = ctx.beforeWait.bind(ctx);
  ctx.beforeWait = () => {
    before();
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
