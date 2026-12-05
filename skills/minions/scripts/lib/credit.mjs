import fs from 'node:fs';
import { PRESETS } from './presets.mjs';
import { cut } from './util.mjs';

const TAIL = 16 * 1024;
const RAN_MS = 60 * 1000;
const WORK = new Set(['batch.report', 'review.verdict', 'lead.close', 'run']);

function compile(pattern) {
  if (!pattern) return null;
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

export function limitIn(text, patterns) {
  const s = String(text ?? '');
  const at = patterns.map((p) => compile(p)?.exec(s)?.index).filter((i) => i != null);
  if (!at.length) return null;
  return cut(s.slice(Math.min(...at)).split(/"|\\n|\r?\n/)[0].trim(), 160);
}

export function limitInLog(file, pattern) {
  if (!pattern) return null;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, TAIL);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return limitIn(buf.toString('utf8'), [pattern]);
  } catch {
    return null;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}

export function knownLimits(b) {
  const out = new Set();
  for (const role of ['worker', 'reviewer', 'lead']) {
    const v = b.config.get(`runner.${role}.limit`);
    if (v) out.add(v);
  }
  for (const p of Object.values(PRESETS)) if (p.limit) out.add(p.limit);
  return [...out];
}

function ran(a, nowMs) {
  if (a.state === 'limit') return false;
  if (a.state === 'running') return nowMs - Date.parse(a.at) >= RAN_MS;
  return true;
}

export function creditOut(b, nowMs = Date.now()) {
  const agents = [...b.agents.values()];
  const limits = agents.filter((a) => a.state === 'limit' && a.endN != null).sort((x, y) => x.endN - y.endN);
  const last = limits[limits.length - 1];
  if (!last) return null;
  const lifted = (n) => agents.some((a) => a.n > n && ran(a, nowMs)) || b.events.some((e) => e.n > n && WORK.has(e.do) && e.by !== 'engine' && e.by !== 'owner');
  if (lifted(last.endN)) return null;
  let first = last;
  for (let i = limits.length - 2; i >= 0 && !lifted(limits[i].endN); i--) first = limits[i];
  const next = Date.parse(last.endAt) + b.config.get('credit.pause') * 60 * 1000;
  const trying = agents.find((a) => a.n > last.endN && a.state === 'running') ?? null;
  return { since: first.endAt, last, said: last.limit ?? null, next, trying };
}

export function clock(iso) {
  const d = new Date(iso);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function creditLine(b, c, nowMs = Date.now()) {
  const said = c.said ? `: "${c.said}"` : '';
  const then = c.trying ? `A${c.trying.no} tries now` : c.next > nowMs ? `the next try is due at ${clock(new Date(c.next).toISOString())}` : 'a try is due now';
  return `agents cannot run for lack of credit or a usage limit since ${clock(c.since)} (A${c.last.no} on ${b.label(c.last.ref)}${said}); ${then}`;
}
