import { creditOut, creditLine, spell, clock } from './credit.mjs';
import { clockMs, clockNow } from './clock.mjs';
import { localDay, short, cut, plural } from './util.mjs';
import { leftAsMet } from './care.mjs';

const MINUTE = 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

export function remoteDown(b, repo) {
  if (!b.deliversPr(repo || null)) return null;
  return b.remotes.get(b.repoKey(repo)) ?? null;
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
    const waiting = b.openBatches().filter((x) => b.repoKey(x.repo) === repo && x.state === 'reported' && x.remote);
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

export function budgetUse(b, now = clockNow()) {
  const day = localDay(now);
  const today = [...b.agents.values()].filter((a) => localDay(a.at) === day && a.state !== 'limit');
  return { agents: { used: today.length, limit: b.config.get('budget.agents.day') } };
}

export const BUDGETS = ['agents'];

export function usedUp(u, k) {
  return u[k].limit != null && u[k].used >= u[k].limit;
}

export function budgetReached(b) {
  const u = budgetUse(b);
  return BUDGETS.find((k) => usedUp(u, k)) ?? null;
}

// Each stop the engine cannot move by itself is a wait with its name: nobody is asked, and it ends by itself once what it names changes.
function budget(b) {
  const k = b.engine.on ? budgetReached(b) : null;
  if (!k) return null;
  const u = budgetUse(b)[k];
  return {
    kind: 'budget', title: 'Daily budget used', stops: true, since: null, next: null, said: null,
    line: () => `the daily budget of ${k} is used (${u.used} of ${u.limit} today): the engine starts no agent until tomorrow, or until budget.${k}.day is raised`,
    short: () => `the daily budget of ${k} is used`,
  };
}

function runners(b) {
  return [...b.runnerFails.values()].map((f) => ({
    kind: 'runner', title: 'A runner cannot start', stops: true, since: f.at, next: null, said: f.said, role: f.role,
    line: (time) => `the ${f.role} runner could not start on ${b.label(f.ref)} at ${time(f.at, 'since')} ("${cut(f.said, 160)}"): the engine tries it again each round, and the wait ends once an agent of it starts or runner.${f.role} is changed`,
    short: (time) => `the ${f.role} runner could not start since ${time(f.at, 'since')}`,
  }));
}

function refused(b) {
  return [...b.pushes.entries()].filter(([, p]) => p.state === 'refused').map(([repo, p]) => ({
    kind: 'push', title: 'Push refused', stops: false, since: p.at, next: null, said: null, repo: repo || null,
    line: (time) => `${p.target ?? 'the target'}${repo ? ` of ${repo}` : ''} is not pushed since ${time(p.at, 'since')}: ${p.remote}/${p.branch}${p.theirs ? ` at ${short(p.theirs)}` : ''} holds commits it lacks, and the engine never forces a push; it pushes again once that branch holds nothing it lacks`,
    short: (time) => `${p.remote}/${p.branch} refused the push since ${time(p.at, 'since')}`,
  }));
}

function prsAsMet(b) {
  return b.openBatches().map((x) => [x, leftAsMet(b, x)]).filter(([, m]) => m).map(([x, m]) => ({
    kind: 'pr', title: 'Pull request as its visit left it', stops: false, since: m.since, next: null, said: null, batch: `B${x.no}`, key: `${x.id}:${m.seen.n}`,
    line: (time) => `the pull request of B${x.no} (${x.pr.url}) stands as its last visit found it at ${time(m.since, 'since')}: ${m.why}; no visit comes until its status changes or the owner answers a question about it, so whoever leads the board looks at it`,
    short: () => `B${x.no}'s pull request stands as its visit left it`,
  }));
}

function spentTries(b) {
  return b.openBatches().filter((x) => x.takeovers.length >= b.config.get('takeovers') && b.attemptsUsed(x) >= b.config.get('attempts')).map((x) => ({
    kind: 'tries', title: 'Tries used up', stops: false, since: x.lastBack?.at ?? null, next: null, said: null, batch: `B${x.no}`, ref: x.id, key: `${x.id}:${x.backs}:${x.takeovers.length}`,
    line: () => `B${x.no} (cards ${b.cardsOf(x.active).map((c) => c.no).join(' ')}) came back ${plural(x.backs, 'time')} after ${plural(x.takeovers.length, 'takeover')}: the engine starts nothing more on it, and whoever leads the board takes it over or cancels it`,
    short: () => `B${x.no} used its tries and takeovers`,
  }));
}

export function holds(b, nowMs = clockMs()) {
  return [credit(b, nowMs), budget(b), ...runners(b), ...remotes(b, nowMs), ...refused(b), ...prsAsMet(b), ...spentTries(b), gap(b, nowMs)].filter(Boolean);
}

// the waits the engine cannot move by itself, which the watch names to whoever leads the board
export const ENGINE_WAITS = ['budget', 'runner', 'pr', 'tries'];

export function holdLines(b) {
  return holds(b).map((h) => h.line(clock));
}

export function holdJson(h) {
  const { line, short, ...rest } = h;
  const place = (at, key) => `{${key}}`;
  return { ...rest, line: line(clock), short: short(clock), unzoned: line(place), unzonedShort: short(place) };
}
