import { creditOut, creditLine, spell, clock } from './credit.mjs';
import { clockMs } from './clock.mjs';

const MINUTE = 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

export function remoteDown(b, repo) {
  if (!b.deliversPr(repo || null)) return null;
  return b.remotes.get(repo ?? '') ?? null;
}

export function remoteTryDue(b, down) {
  return Date.parse(down.at) + b.config.get('remote.pause') * MINUTE;
}

export function unreachable(b, repo) {
  const down = remoteDown(b, repo);
  return down ? `${down.remote} to be reachable` : null;
}

function credit(b, nowMs) {
  const c = creditOut(b, nowMs);
  if (!c) return null;
  return {
    kind: 'credit', title: 'Agents cannot run', stops: true, since: c.since, next: iso(c.next), said: c.said,
    line: (time) => creditLine(b, c, nowMs, time),
    short: (time) => `no credit or usage left since ${time(c.since, 'since')}`,
  };
}

function remotes(b, nowMs) {
  if (!b.deliversAnyPr()) return [];
  return [...b.remotes.entries()].filter(([repo]) => b.deliversPr(repo || null)).map(([repo, down]) => {
    const next = remoteTryDue(b, down);
    const waiting = b.openBatches().filter((x) => (x.repo ?? '') === repo && x.state === 'reported' && x.remote);
    const where = repo ? ` in ${repo}` : '';
    const held = waiting.length ? `; ${waiting.map((x) => `B${x.no}`).join(' ')} waits to be checked` : '';
    return {
      kind: 'remote', title: 'Remote unreachable', stops: true, since: down.since, next: iso(next), said: down.said, repo: repo || null,
      line: (time) => `${down.remote}${where} cannot be reached since ${time(down.since, 'since')} ("${down.said}")${held}; ${next > nowMs ? `the next try is due at ${time(iso(next), 'next')}` : 'a try is due now'}`,
      short: (time) => `${down.remote}${where} cannot be reached since ${time(down.since, 'since')}`,
    };
  });
}

function gap(b, nowMs) {
  const s = spell(b, 'gap', nowMs);
  if (!s?.last.gap) return null;
  const { from, to } = s.last.gap;
  const then = s.trying ? `A${s.trying.no} runs now` : 'the engine starts it again';
  return {
    kind: 'gap', title: 'Back after a gap', stops: false, since: from, next: null, to, said: null,
    line: (time) => `the engine made no round from ${time(from, 'since')} to ${time(to, 'to')}: A${s.last.no} on ${b.label(s.last.ref)} ended across that gap and counts as no attempt; ${then}`,
    short: (time) => `no round from ${time(from, 'since')} to ${time(to, 'to')}`,
  };
}

export function holds(b, nowMs = clockMs()) {
  return [credit(b, nowMs), ...remotes(b, nowMs), gap(b, nowMs)].filter(Boolean);
}

export function holdLines(b) {
  return holds(b).map((h) => h.line(clock));
}

export function holdJson(h) {
  const { line, short, ...rest } = h;
  const place = (at, key) => `{${key}}`;
  return { ...rest, line: line(clock), short: short(clock), unzoned: line(place), unzonedShort: short(place) };
}
