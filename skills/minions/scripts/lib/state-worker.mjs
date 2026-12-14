// Builds and packs the board of a server: the thread that answers requests never parses or packs one.
// A server runs this module in two threads: one builds and packs the board, the other answers the details of a card, a tag, a health tile or the requirements.
import crypto from 'node:crypto';
import { parentPort } from 'node:worker_threads';
import { rootCtx, stateSignature, aged } from './server.mjs';
import { boardJson, sinceState, withSince } from './views.mjs';
import { seriesState, cardState } from './live.mjs';
import { healthDetail } from './health.mjs';
import { requirementsScreen } from './reqscreen.mjs';
import { impactOf } from './impact.mjs';
import { boardSummary } from './hub.mjs';
import { realMs, testClock } from './clock.mjs';
import { Refusal } from './util.mjs';
import { readEvents } from './store.mjs';
import { folding } from './state.mjs';
import { packed, MOVING } from './wire.mjs';

// the moments of one build that are kept: a page keeps its moment for the whole visit; fewer than the open pages hold makes every request rebuild its moment
const MOMENTS = 8;
// the longest a request for details waits behind the fold of a changed board
const SLICE_MS = 15;
// a board folded quicker than this is folded again before its details answer, so a small board shows each change at once
const QUICK_FOLD = 100;

// the one build of the board that every page shares
let record = null;

// the server that asks sets this thread's environment and clock, so that the paths, the settings and the dates are its own
function adopt(job) {
  for (const k of Object.keys(process.env)) if (!(k in job.env)) delete process.env[k];
  Object.assign(process.env, job.env);
  testClock.reset();
  testClock.shift(job.clockShift);
}

function packOf(board, age, enc) {
  const json = JSON.stringify(aged(board, age * 1000));
  return enc === 'identity' ? Buffer.from(json) : packed(json, enc, MOVING);
}

// the brotli form is packed only once a page asks for brotli: a client that takes plain bodies would otherwise cost this thread a brotli pack of every moment at each change
function packsOf(board, br) {
  const json = JSON.stringify(board);
  return br ? { identity: Buffer.from(json), br: packed(json, 'br', MOVING) } : { identity: Buffer.from(json) };
}

const sigOf = (job) => crypto.createHash('sha1').update(stateSignature(job.root, process.env, job.change)).digest('hex');
const current = (rec, sig, job) => !!rec && rec.sig === sig && rec.drops === job.drops && realMs() - rec.at < job.maxAge;

// the build is redone when the board changed, when the server dropped it, or when it is older than the server allows
function ensure(job) {
  const sig = sigOf(job);
  if (current(record, sig, job)) return { rec: record, sig, built: false };
  const at = realMs();
  // the build it replaces is let go first: the two together held twice the board while the new one was made
  record = null;
  const ctx = rootCtx(job.root);
  const board = boardJson(ctx);
  record = { sig, at, drops: job.drops, ctx, base: board.board.since, moved: false, dayStart: { board, packs: null }, moments: new Map() };
  return { rec: record, sig, built: true };
}

// a moment changes only the parts that count from it: they are derived from the shared build, and kept for that moment.
// The derivation moves the shared board to the moment, so a summary puts it back to the start of the day first.
function momentOf(rec, since) {
  if (since == null) return { m: rec.dayStart, fresh: false };
  const held = rec.moments.get(since);
  if (held) {
    rec.moments.delete(since);
    rec.moments.set(since, held);
    return { m: held, fresh: false };
  }
  if (rec.moments.size >= MOMENTS) rec.moments.delete(rec.moments.keys().next().value);
  rec.ctx.board().lookFrom(since);
  rec.moved = true;
  const m = { board: withSince(rec.dayStart.board, sinceState(rec.ctx)), packs: null };
  rec.moments.set(since, m);
  return { m, fresh: true };
}

// took is what the job cost the thread, its packs included: the server waits that long before it builds again
function state(job) {
  const t0 = realMs();
  const { rec, sig, built } = ensure(job);
  const { m, fresh } = momentOf(rec, job.since);
  if (!built && !fresh && job.have === sig) return { sig, same: true, at: rec.at, took: 0, built };
  m.packs ??= packsOf(m.board, job.br);
  return { sig, same: false, at: rec.at, took: realMs() - t0, built, packs: m.packs };
}

function summary(job) {
  const { rec, built } = ensure(job);
  if (rec.moved) {
    rec.ctx.board().lookFrom(Date.parse(rec.base));
    rec.moved = false;
  }
  return { json: JSON.stringify(boardSummary(job.root, job.arg, rec.ctx)), built };
}

function pack(job) {
  if (!record) throw new Error('the state is no longer held by its worker');
  const { m } = momentOf(record, job.since);
  return { body: packOf(m.board, job.age, job.enc) };
}

// the board the details are read from; a change folds it again in slices, and until that ends the details come from the one held
let reading = null;
let refolding = null;

async function sliced(steps) {
  let t = realMs();
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    if (realMs() - t >= SLICE_MS) {
      await new Promise((resolve) => setImmediate(resolve));
      t = realMs();
    }
  }
}

// a card's details ask for the column of every card in Ready and work out each card's column the first time, git included:
// that work is done here in steps, before the board is answered from
function* settling(b) {
  for (const c of b.cards.values()) {
    b.column(c);
    yield;
  }
}

function refold(job, sig) {
  refolding ??= (async () => {
    await new Promise((resolve) => setImmediate(resolve));
    const at = realMs();
    const ctx = rootCtx(job.root);
    // this thread keeps what it parsed of the record and reads only what was appended since
    const b = ctx.take(await sliced(folding(readEvents(job.root))));
    await sliced(settling(b));
    reading = { sig, at, took: realMs() - at, drops: job.drops, ctx };
  })().finally(() => {
    refolding = null;
  });
  return refolding;
}

function readable(job) {
  const sig = sigOf(job);
  const fresh = current(reading, sig, job);
  if (!fresh) refold(job, sig).catch(() => {});
  return fresh;
}

// one command writes several files of the record, so a fold that began while it wrote is already behind when it ends
const QUICK_TRIES = 3;

// details answer from the board held, marked as being rebuilt while it is older than the record; only the first fold after the server starts,
// and the fold of a small board, are waited for. A card or tag the held board does not have yet is answered as being built, never refused.
async function detail(job) {
  let fresh = readable(job);
  for (let tries = 0; !reading || (!fresh && reading.took < QUICK_FOLD && tries < QUICK_TRIES); tries++) {
    await refolding;
    fresh = readable(job);
  }
  const ctx = reading.ctx;
  try {
    const value = job.kind === 'tag' ? seriesState(ctx, job.arg) : job.kind === 'card' ? cardState(ctx, job.arg, { hubbed: job.hubbed }) : job.kind === 'requirements' ? requirementsScreen(ctx, job.arg) : job.kind === 'impact' ? impactOf(ctx, job.arg) : healthDetail(ctx, job.arg);
    return { json: JSON.stringify(value), rebuilding: !fresh };
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    return fresh ? { refusal: e.message } : { json: JSON.stringify({ building: true }), rebuilding: true };
  }
}

parentPort.on('message', async (job) => {
  let reply;
  try {
    adopt(job);
    if (job.kind === 'state') reply = state(job);
    else if (job.kind === 'pack') reply = pack(job);
    else if (job.kind === 'summary') reply = summary(job);
    else if (job.kind === 'warm') reply = { fresh: readable(job) };
    else reply = await detail(job);
  } catch (e) {
    reply = { error: e instanceof Error ? e.message : String(e) };
  }
  parentPort.postMessage({ id: job.id, ...reply });
});
