// Builds and packs the boards of a server: the thread that answers requests never parses or packs one.
import crypto from 'node:crypto';
import { parentPort } from 'node:worker_threads';
import { rootCtx, stateSignature, aged } from './server.mjs';
import { boardJson } from './views.mjs';
import { seriesState, cardState } from './live.mjs';
import { healthDetail } from './health.mjs';
import { realMs, testClock } from './clock.mjs';
import { Refusal } from './util.mjs';
import { packed, MOVING } from './wire.mjs';

// the boards built here, by the since they were built for: a state is aged and packed from its board for any second
const boards = new Map();
const KEEP = 4;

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

// the server asks for every build of a moment it holds, in the order it keeps its moments: a moment it still holds must find its board here
function touch(key) {
  const board = boards.get(key);
  boards.delete(key);
  boards.set(key, board);
}

function state(job) {
  const key = job.since ?? null;
  const sig = crypto.createHash('sha1').update(stateSignature(job.root, process.env)).digest('hex');
  if (sig === job.have && !job.force && boards.has(key)) {
    touch(key);
    return { sig, same: true };
  }
  const at = realMs();
  const ctx = rootCtx(job.root);
  if (job.since != null) ctx.since = job.since;
  const board = boardJson(ctx);
  const packs = { identity: packOf(board, 0, 'identity'), br: packOf(board, 0, 'br'), gzip: packOf(board, 0, 'gzip') };
  const took = realMs() - at;
  boards.delete(key);
  boards.set(key, board);
  if (boards.size > KEEP) boards.delete(boards.keys().next().value);
  return { sig, same: false, at, took, packs };
}

function pack(job) {
  const board = boards.get(job.since ?? null);
  if (!board) throw new Error('the state is no longer held by its worker');
  return { body: packOf(board, job.age, job.enc) };
}

function detail(job) {
  const ctx = rootCtx(job.root);
  try {
    const value = job.kind === 'tag' ? seriesState(ctx, job.arg) : job.kind === 'card' ? cardState(ctx, job.arg, { hubbed: job.hubbed }) : healthDetail(ctx, job.arg);
    return { json: JSON.stringify(value) };
  } catch (e) {
    if (e instanceof Refusal) return { refusal: e.message };
    throw e;
  }
}

parentPort.on('message', (job) => {
  let reply;
  try {
    adopt(job);
    reply = job.kind === 'state' ? state(job) : job.kind === 'pack' ? pack(job) : detail(job);
  } catch (e) {
    reply = { error: e instanceof Error ? e.message : String(e) };
  }
  parentPort.postMessage({ id: job.id, ...reply });
});
