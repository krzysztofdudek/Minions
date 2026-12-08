// Builds and packs the board of a server: the thread that answers requests never parses or packs one.
import crypto from 'node:crypto';
import { parentPort } from 'node:worker_threads';
import { rootCtx, stateSignature, aged } from './server.mjs';
import { boardJson, sinceState, withSince } from './views.mjs';
import { seriesState, cardState } from './live.mjs';
import { healthDetail } from './health.mjs';
import { realMs, testClock } from './clock.mjs';
import { Refusal } from './util.mjs';
import { packed, MOVING } from './wire.mjs';

// the moments of one build that are kept: a page keeps its moment for the whole visit, so a few are enough
const MOMENTS = 4;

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
  return enc === 'identity' ? json : packed(json, enc, MOVING);
}

// a board is serialised once for all three encodings
function packsOf(board) {
  const json = JSON.stringify(board);
  return { identity: json, br: packed(json, 'br', MOVING), gzip: packed(json, 'gzip', MOVING) };
}

// the build is redone when the board changed, when the server dropped it, or when it is older than the server allows
function ensure(job) {
  const sig = crypto.createHash('sha1').update(stateSignature(job.root, process.env)).digest('hex');
  if (record && record.sig === sig && record.drops === job.drops && realMs() - record.at < job.maxAge) return { rec: record, sig, built: false };
  const at = realMs();
  const ctx = rootCtx(job.root);
  const board = boardJson(ctx);
  record = { sig, at, drops: job.drops, ctx, base: board.board.since, moved: false, dayStart: { board, packs: null }, moments: new Map() };
  return { rec: record, sig, built: true };
}

// a moment changes only the parts that count from it: they are derived from the shared build, and kept for that moment.
// The derivation moves the shared board to the moment, so a detail read puts it back to the start of the day first.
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
  m.packs ??= packsOf(m.board);
  return { sig, same: false, at: rec.at, took: realMs() - t0, built, packs: m.packs };
}

function pack(job) {
  if (!record) throw new Error('the state is no longer held by its worker');
  const { m } = momentOf(record, job.since);
  return { body: packOf(m.board, job.age, job.enc) };
}

function detail(job) {
  const { rec, built } = ensure(job);
  if (rec.moved) {
    rec.ctx.board().lookFrom(Date.parse(rec.base));
    rec.moved = false;
  }
  try {
    const value = job.kind === 'tag' ? seriesState(rec.ctx, job.arg) : job.kind === 'card' ? cardState(rec.ctx, job.arg, { hubbed: job.hubbed }) : healthDetail(rec.ctx, job.arg);
    return { json: JSON.stringify(value), built };
  } catch (e) {
    if (e instanceof Refusal) return { refusal: e.message, built };
    throw e;
  }
}

parentPort.on('message', async (job) => {
  let reply;
  try {
    adopt(job);
    reply = job.kind === 'state' ? state(job) : job.kind === 'pack' ? pack(job) : detail(job);
  } catch (e) {
    reply = { error: e instanceof Error ? e.message : String(e) };
  }
  parentPort.postMessage({ id: job.id, ...reply });
  if (process.env.MEMDIAG) { const v = (await import('node:v8')).getHeapStatistics(); process.stderr.write(`DIAG worker ${job.kind} heap ${Math.round(v.used_heap_size/1048576)} total ${Math.round(v.total_heap_size/1048576)} ext ${Math.round(process.memoryUsage().external/1048576)} ab ${Math.round(process.memoryUsage().arrayBuffers/1048576)} rss ${Math.round(process.memoryUsage().rss/1048576)} packs ${reply.packs ? Object.values(reply.packs).map(x=>x.length).join(',') : ''}\n`); }
});
