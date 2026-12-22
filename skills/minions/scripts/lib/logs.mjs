import fs from 'node:fs';
import path from 'node:path';
import { localDir, writerId } from './store.mjs';
import { splitId } from './ids.mjs';
import { clockNow } from './clock.mjs';
import { ownerOnlyDir } from './util.mjs';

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

export function writeLog(root, name, text) {
  fs.writeFileSync(newLog(root, name), `${text}\n`, { mode: 0o600 });
}

export const reportLog = (batch, report) => `B${batch.first}.report-${report.n}.log`;
export const siftLog = (sift) => `sift-${sift.n}.log`;

// where the log of an entry stands for the one who reads: here with its file, on the machine that made it, or gone
export function logOf(ctx, x, name) {
  const days = ctx.board().config.get('log.days');
  const goes = goesOn(x.at, days);
  if (goes <= today()) return { gone: true, days, goes };
  const writer = x.writer ?? splitId(x.id)[0];
  if (writer !== writerId(ctx.root)) return { there: x.machine ?? 'the machine that made it', days, goes };
  return { file: findLog(ctx.root, name), days, goes };
}

export const goneText = (days) => `its log went after ${days} days`;

// a day's folder goes whole; logs from before the day folders are read by nothing and go by their age
export function sweepLogs(root, days) {
  const mark = path.join(logRoot(root), 'swept');
  const now = `${today()} ${days}`;
  try {
    if (fs.readFileSync(mark, 'utf8') === now) return;
  } catch {}
  ownerOnlyDir(logRoot(root));
  fs.writeFileSync(mark, now);
  for (const day of dayFolders(root)) {
    if (goesOn(day, days) <= today()) fs.rmSync(path.join(logRoot(root), day), { recursive: true, force: true });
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
