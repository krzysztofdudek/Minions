import fs from 'node:fs';
import path from 'node:path';
import { localDir, writerId } from './store.mjs';
import { splitId } from './ids.mjs';
import { clockNow } from './clock.mjs';
import { ownerOnlyDir } from './util.mjs';
import { readMessages } from './agentlog.mjs';

const DAY = /^\d{4}-\d\d-\d\d$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const today = () => clockNow().toISOString().slice(0, 10);
export const goesOn = (at, days) => new Date(Date.parse(at.slice(0, 10)) + days * DAY_MS).toISOString().slice(0, 10);

const logRoot = (root) => localDir(root, 'log');

export function dayFolders(root) {
  try {
    return fs.readdirSync(logRoot(root)).filter((n) => DAY.test(n)).sort().reverse();
  } catch {
    return [];
  }
}

export function findLog(root, name) {
  for (const day of dayFolders(root)) {
    const file = path.join(logRoot(root), day, name);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

export function newLog(root, name) {
  ownerOnlyDir(logRoot(root));
  return path.join(ownerOnlyDir(path.join(logRoot(root), today())), name);
}

// where the log of this name is, or where it starts
export function logPath(root, name) {
  return findLog(root, name) ?? newLog(root, name);
}

export function agentLogPath(root, a) {
  return logPath(root, `A${a.first}.log`);
}

const keptFile = (root, no) => localDir(root, 'agents', `A${no}.kept`);

function textOf(file, limit = Infinity) {
  try {
    return fs.statSync(file).size > limit ? '' : fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

// what the tool reads of an agent's log to act on: what outlived the log, then the log itself
export function agentText(root, a, limit) {
  const log = findLog(root, `A${a.first}.log`);
  return textOf(keptFile(root, a.first)) + (log ? textOf(log, limit) : '');
}

// the thread and the run an agent works in, and what the tool itself wrote about it
function distil(text) {
  const lines = [];
  for (const m of readMessages('t3-json', text).items) {
    let o;
    try {
      o = JSON.parse(m.raw);
    } catch {
      continue;
    }
    if (o?.minions) lines.push(JSON.stringify(o));
    else if (o?.threadId || o?.runId) lines.push(JSON.stringify({ threadId: o.threadId, runId: o.runId, status: o.status, error: o.error }));
  }
  return lines.length ? `${lines.join('\n')}\n` : '';
}

// an agent is still asked for its thread while its batch, review or lead is open, and for its checkout until the sweep is done with it
function stillNeeded(b, a, text) {
  const batch = b.batches.get(a.ref);
  if (batch ? b.isOpenBatch(batch) : b.reviews.has(a.ref) ? !b.reviews.get(a.ref).verdict : b.leads.get(a.ref)?.state === 'open') return true;
  return !a.checkout && /"(threadId|runId)":"/.test(text) && !/"minions":"checkout"[^\n]*"state":"(removed|none)"/.test(text);
}

const ownAgents = (root, b) => new Map([...b.agents.values()].filter((a) => splitId(a.id)[0] === writerId(root)).map((a) => [`A${a.first}`, a]));

export function writeLog(root, name, text) {
  fs.writeFileSync(newLog(root, name), `${text}\n`, { mode: 0o600 });
}

export const reportLog = (batch, report) => `B${batch.first}.report-${report.n}.log`;
export const siftLog = (sift) => `sift-${sift.n}.log`;

// where the log of an entry stands for the one who reads: here with its file, on the machine that made it, or gone
export function logOf(ctx, x, name) {
  const days = ctx.board().config.get('log.days');
  const gone = (goes) => (goes <= today() ? { gone: true, days, goes } : null);
  const made = x.verdict?.writer ? x.verdict : x;
  const writer = made.writer ?? splitId(x.id)[0];
  if (writer !== writerId(ctx.root)) return gone(goesOn(made.at, days)) ?? { there: made.machine ?? 'the machine that made it', days, goes: goesOn(made.at, days) };
  // a log that is here goes by the folder it lies in: a resumed agent starts a new one, and one still being written stays
  const file = findLog(ctx.root, name);
  if (file) return { file, days, goes: goesOn(path.basename(path.dirname(file)), days) };
  return gone(goesOn(made.at, days)) ?? { days, goes: goesOn(made.at, days) };
}

export const goneText = (days) => `its log went after ${days} days`;

// a day's folder goes whole, but for a log still being written; what an agent is still needed for is taken out of its log first.
// Logs from before the day folders are read by nothing and go by their age
export function sweepLogs(root, b) {
  const days = b.config.get('log.days');
  const mark = path.join(logRoot(root), 'swept');
  const now = `${today()} ${days}`;
  try {
    if (fs.readFileSync(mark, 'utf8') === now) return;
  } catch {}
  ownerOnlyDir(logRoot(root));
  fs.writeFileSync(mark, now);
  const agents = ownAgents(root, b);
  const running = new Set([...agents].filter(([, a]) => a.state === 'running').map(([no]) => `${no}.log`));
  for (const r of b.runs.values()) if (r.state === 'running' && splitId(r.id)[0] === writerId(root)) running.add(`R${r.first}.log`);
  for (const day of dayFolders(root).reverse()) {
    if (goesOn(day, days) > today()) continue;
    const dir = path.join(logRoot(root), day);
    let names = [];
    try { names = fs.readdirSync(dir); } catch {}
    for (const n of names) {
      if (running.has(n)) continue;
      const a = agents.get(n.replace(/\.log$/, ''));
      if (a) {
        const kept = distil(textOf(keptFile(root, a.first)) + textOf(path.join(dir, n)));
        if (kept && stillNeeded(b, a, kept)) {
          ownerOnlyDir(localDir(root, 'agents'));
          fs.writeFileSync(keptFile(root, a.first), kept, { mode: 0o600 });
        }
      }
      fs.rmSync(path.join(dir, n), { force: true });
    }
    try { fs.rmdirSync(dir); } catch {}
  }
  for (const [no, a] of agents) {
    const file = keptFile(root, a.first);
    if (a.state !== 'running' && fs.existsSync(file) && !stillNeeded(b, a, agentText(root, a))) fs.rmSync(file, { force: true });
  }
  for (const kind of ['runs', 'agents']) {
    const dir = localDir(root, kind);
    let names = [];
    try { names = fs.readdirSync(dir); } catch {}
    for (const n of names) {
      if (!/^[RA][a-z0-9-]+\.log$/.test(n)) continue;
      try {
        const file = path.join(dir, n);
        if (fs.statSync(file).mtimeMs + days * DAY_MS <= clockNow().getTime()) fs.rmSync(file, { force: true });
      } catch {}
    }
  }
}
