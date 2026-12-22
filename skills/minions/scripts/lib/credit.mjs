import fs from 'node:fs';
import { PRESETS } from './presets.mjs';
import { readMessages } from './agentlog.mjs';
import { cut } from './util.mjs';
import { clockMs } from './clock.mjs';

const TAIL = 16 * 1024;
// one JSON record can be long, and a record cut at the front cannot be read
const RECORDS = 1024 * 1024;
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

function platformOf({ output }) {
  return output === 't3-json' ? 't3' : null;
}

export function limitOf(config, role, runner) {
  const key = `runner.${role}.limit`;
  // a board that took its preset before this setting existed has no such key; a key set to nothing means no limit
  if (key in config.raw) return config.get(key) || null;
  return platformOf(runner) === 't3' ? PRESETS['t3-workflow'].limit : null;
}

function parsed(raw) {
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? o : null;
  } catch {
    return null;
  }
}

const FINAL = {
  t3: { is: (o) => 'status' in o || 'error' in o, said: (o) => String(o.error?.message ?? o.error ?? '') },
};

// T3 ends a turn that ran out of credit under it as cut short, with no thread
const CUT_SHORT = "the agent's turn was cut short";

// a log also holds what the agent read and ran, which can quote the limit sentence: only the platform's own words count
function platformSaid(platform, text) {
  const { is, said } = FINAL[platform];
  const records = readMessages('t3-json', text).items.map((m) => m.raw);
  const objects = records.map(parsed);
  const threaded = objects.some((o) => typeof o?.threadId === 'string' && o.threadId !== '');
  const last = objects.filter((o) => o && is(o)).pop();
  return { said: last ? said(last) : records.filter((r) => !r.trim().startsWith('{')).join('\n'), threaded };
}

function tail(file, max) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, max);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return { text: buf.toString('utf8'), whole: len === size };
  } finally {
    fs.closeSync(fd);
  }
}

export function limitInLog(file, runner) {
  if (!runner?.limit) return null;
  const platform = platformOf(runner);
  try {
    const { text, whole } = tail(file, platform ? RECORDS : TAIL);
    if (!platform) return limitIn(text, [runner.limit]);
    const { said, threaded } = platformSaid(platform, whole ? text : text.slice(text.indexOf('\n') + 1));
    return limitIn(said, threaded ? [runner.limit] : [runner.limit, CUT_SHORT]);
  } catch {
    return null;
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

function ran(a, without, nowMs) {
  if (a.state === without) return false;
  if (a.state === 'running') return nowMs - Date.parse(a.at) >= RAN_MS;
  return true;
}

export function spell(b, state, nowMs = clockMs()) {
  const agents = [...b.agents.values()];
  const ended = agents.filter((a) => a.state === state && a.endN != null).sort((x, y) => x.endN - y.endN);
  const last = ended[ended.length - 1];
  if (!last) return null;
  const lifted = (n) => agents.some((a) => a.n > n && ran(a, state, nowMs)) || b.events.some((e) => e.n > n && WORK.has(e.do) && e.by !== 'engine' && e.by !== 'owner');
  if (lifted(last.endN)) return null;
  let first = last;
  for (let i = ended.length - 2; i >= 0 && !lifted(ended[i].endN); i--) first = ended[i];
  const trying = agents.find((a) => a.n > last.endN && a.state === 'running') ?? null;
  return { first, last, trying };
}

export function creditOut(b, nowMs = clockMs()) {
  const s = spell(b, 'limit', nowMs);
  if (!s) return null;
  const next = Date.parse(s.last.endAt) + b.config.get('credit.pause') * 60 * 1000;
  return { since: s.first.endAt, last: s.last, said: s.last.limit ?? null, next, trying: s.trying };
}

export function clock(iso) {
  const d = new Date(iso);
  const p = (x) => String(x).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const zone = off ? `UTC${off < 0 ? '-' : '+'}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}` : 'UTC';
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())} ${zone}`;
}

export function creditLine(b, c, nowMs = clockMs(), time = (iso) => clock(iso)) {
  const said = c.said ? `: "${c.said}"` : '';
  const then = c.trying ? `A${c.trying.no} tries now` : c.next > nowMs ? `the next try is due at ${time(new Date(c.next).toISOString(), 'next')}` : 'a try is due now';
  return `agents cannot run for lack of credit or a usage limit since ${time(c.since, 'since')} (A${c.last.no} on ${b.label(c.last.ref)}${said}); ${then}`;
}
