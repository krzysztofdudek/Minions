import fs from 'node:fs';
import path from 'node:path';
import { localDir, tidyRecord } from './store.mjs';
import { clockNow } from './clock.mjs';
import { topLevel } from './git.mjs';
import { ownerOnlyDir, readJson, samePath } from './util.mjs';
import { readMessages } from './agentlog.mjs';

const DAY = /^\d{4}-\d\d-\d\d$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const today = () => clockNow().toISOString().slice(0, 10);
const goesOn = (at, days) => new Date(Date.parse(at.slice(0, 10)) + days * DAY_MS).toISOString().slice(0, 10);

const logRoot = (root) => localDir(root, 'log');

function dayFolders(root) {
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
function stillNeeded(root, b, a, text) {
  const batch = b.batches.get(a.ref);
  const review = b.reviews.get(a.ref);
  const lead = b.leads.get(a.ref);
  if (batch ? b.isOpenBatch(batch) : review ? b.isOpenReview(review) : lead?.state === 'open') return true;
  // the checkout of a repository the board no longer names is one no sweep can reach
  const repo = (batch ?? review ?? lead)?.repo;
  const aroundBoard = b.sameRepo(repo, null) && samePath(topLevel(root) ?? '', root);
  if (repo && !aroundBoard && !readJson(localDir(root, 'repos.json'), {})[repo]) return false;
  return !a.checkout && /"(threadId|runId)":"/.test(text) && !/"minions":"checkout"[^\n]*"state":"(removed|none)"/.test(text);
}

const agentLogs = (b) => new Map([...b.agents.values()].map((a) => [`A${a.first}`, a]));

export function writeLog(root, name, text) {
  fs.writeFileSync(newLog(root, name), `${text}\n`, { mode: 0o600 });
}

export const reportLog = (batch, report) => `B${batch.first}.report-${report.n}.log`;
export const siftLog = (sift) => `sift-${sift.n}.log`;

// the day the log of an entry goes, from the record alone so that every machine says the same: counted from its verdict or its end,
// and for one still at work from its start, but never earlier than tomorrow
function goesDay(x, days) {
  const goes = goesOn(x.endAt ?? x.at, days);
  return x.state === 'running' && goes <= today() ? goesOn(today(), 1) : goes;
}

// where the log of an entry stands for the one who reads: here with its file, or gone
export function logOf(ctx, x, name) {
  const days = ctx.board().config.get('log.days');
  const made = x.verdict ?? x;
  const goes = goesDay(made, days);
  if (goes <= today()) return { gone: true, days, goes };
  const file = findLog(ctx.root, name);
  return file ? { file, days, goes } : { days, goes };
}

// where the log of the work on a card lies when another machine did it: that machine, where the card names it, and the day the log goes there
export function logElsewhere(b, card) {
  const { holder } = card;
  const days = b.config.get('log.days');
  const goes = goesDay({ at: (holder ? { at: holder.since } : card.landed ?? card.done ?? card).at, state: holder ? 'running' : 'done' }, days);
  return { there: holder?.machine ?? 'the machine that made it', goes, gone: goes <= today(), days };
}

export const goneText = (days) => `its log went after ${days} days`;

// what is said of a number this machine gave to something of its log that has gone, or null
export function forgottenText(b, named) {
  const { kind, no } = named;
  const last = ['batch', 'run', 'review', 'agent', 'lead'].includes(kind) ? Math.max(0, ...[...b.nos[kind].keys()].filter(Number.isInteger)) : 0;
  return Number.isInteger(no) && no > 0 && no <= last && !b.findLabel(named) ? goneText(b.config.get('log.days')) : null;
}

// what has ended and still has something of its own on this machine's disk: a checkout nobody took away yet, or an agent somebody has to ask for one
function standing(root, b, agents) {
  const withCheckout = [...b.batches.values(), ...b.reviews.values()].filter((x) => x.worktree && !x.here && !x.borrowed && fs.existsSync(x.worktree));
  return new Set([...withCheckout, ...[...agents.values()].filter((a) => fs.existsSync(keptFile(root, a.first)))].map(({ id }) => id));
}

const sweptFile = (root) => path.join(logRoot(root), 'swept');
const sweptMark = (days) => `${today()} ${days}`;

// the logs are swept once a day, and again when the days they are kept change
export function sweepDue(root, days) {
  try {
    return fs.readFileSync(sweptFile(root), 'utf8') !== sweptMark(days);
  } catch {
    return true;
  }
}

// a day's folder goes whole, but for the log of a run or an agent whose day has not come; what an agent is still needed for is taken out of its log first.
// The record is tidied the same day, but for a board that begins its first
export function sweepLogs(root, b) {
  const days = b.config.get('log.days');
  if (!sweepDue(root, days)) return;
  const begins = !fs.existsSync(sweptFile(root));
  ownerOnlyDir(logRoot(root));
  fs.writeFileSync(sweptFile(root), sweptMark(days));
  const agents = agentLogs(b);
  const own = [...[...agents.values()].map((a) => [`A${a.first}.log`, a]), ...[...b.runs.values()].map((r) => [`R${r.first}.log`, r])];
  const staying = new Set(own.filter(([, x]) => goesDay(x, days) > today()).map(([name]) => name));
  for (const day of dayFolders(root).reverse()) {
    if (goesOn(day, days) > today()) continue;
    const dir = path.join(logRoot(root), day);
    let names = [];
    try { names = fs.readdirSync(dir); } catch {}
    for (const n of names) {
      if (staying.has(n)) continue;
      const a = agents.get(n.replace(/\.log$/, ''));
      if (a) {
        const kept = distil(textOf(keptFile(root, a.first)) + textOf(path.join(dir, n)));
        if (kept && stillNeeded(root, b, a, kept)) {
          ownerOnlyDir(localDir(root, 'agents'));
          fs.writeFileSync(keptFile(root, a.first), kept, { mode: 0o600 });
        }
      }
      fs.rmSync(path.join(dir, n), { force: true });
    }
    try { fs.rmdirSync(dir); } catch {}
  }
  for (const a of agents.values()) {
    const file = keptFile(root, a.first);
    if (a.state !== 'running' && fs.existsSync(file) && !stillNeeded(root, b, a, agentText(root, a))) fs.rmSync(file, { force: true });
  }
  if (!begins) tidyRecord(root, { isPast: (day) => goesOn(day, days) <= today(), stays: standing(root, b, agents) });
}
