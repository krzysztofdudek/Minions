import { grown } from './tree.mjs';
import { median } from './util.mjs';

// What the rule that work stands under an agreed requirement costs, read from the record: the questions that reach the owner, how long a finding
// takes to reach Ready, and the texts the intake adds in his place beside those his words agree. Each is read for the last week, or since the rule
// took hold when that is nearer, beside the week before it took hold: a measure that rises against that week says the rule costs more than it gives.

const DAY = 24 * 3600 * 1000;
const WEEK = 7 * DAY;

function eventTimes(b) {
  const out = new Map();
  for (const e of b.events) out.set(e.n, Date.parse(e.at));
  return out;
}

const within = (w, ms) => Number.isFinite(ms) && ms >= w.from && ms < w.to;

function acceptedMs(c, times) {
  const a = c.accepted;
  if (!a) return NaN;
  return a.at ? Date.parse(a.at) : (times.get(a.n) ?? NaN);
}

function measure(b, w, times) {
  const days = Math.max((w.to - w.from) / DAY, 1 / 24);
  const questions = [...b.questions.values()].filter((q) => q.to === 'owner' && within(w, Date.parse(q.at))).length;
  const waits = [];
  const added = { intake: { requirements: 0, criteria: 0 }, words: { requirements: 0, criteria: 0 }, session: 0 };
  for (const c of b.cards.values()) {
    if (c.mark === 'dropped' || !c.accepted) continue;
    const at = acceptedMs(c, times);
    if (!within(w, at)) continue;
    if (c.kind === 'requirement') {
      if (c.accepted.told) added.intake.requirements++;
      else if (c.accepted.by === 'owner') added.words.requirements++;
      else if (c.accepted.rule === 'session') added.session++;
      continue;
    }
    if (grown(b, c)) waits.push(at - Date.parse(c.at));
  }
  for (const ch of b.changes.values()) {
    if (!ch.applied || !within(w, Date.parse(ch.applied.at))) continue;
    const n = Number(ch.applied.added) || 0;
    if (ch.applied.told) added.intake.criteria += n;
    else if (ch.applied.by === 'owner') added.words.criteria += n;
  }
  const perWeek = (n) => Math.round((n * 7 * 10) / days) / 10;
  return {
    from: new Date(w.from).toISOString(), to: new Date(w.to).toISOString(), days: Math.round(days * 10) / 10,
    questionsPerDay: Math.round((questions * 10) / days) / 10, questions,
    findingToReadyHours: waits.length ? Math.round(median(waits) / 360000) / 10 : null, findings: waits.length,
    perWeek: {
      intake: perWeek(added.intake.requirements + added.intake.criteria), words: perWeek(added.words.requirements + added.words.criteria), session: perWeek(added.session),
    },
    added,
  };
}

export function ruleCost(b, nowMs) {
  const times = eventTimes(b);
  const start = b.doorStart ? Date.parse(b.doorStart.at) : null;
  const now = { from: Math.min(Math.max(nowMs - WEEK, start ?? -Infinity), nowMs), to: nowMs };
  const before = start != null ? { from: start - WEEK, to: start } : { from: nowMs - 2 * WEEK, to: nowMs - WEEK };
  const a = measure(b, now, times);
  const p = measure(b, before, times);
  const rose = [];
  if (a.questionsPerDay > p.questionsPerDay) rose.push('questions');
  if (a.findingToReadyHours != null && p.findingToReadyHours != null && a.findingToReadyHours > p.findingToReadyHours) rose.push('finding to Ready');
  if (a.perWeek.intake > p.perWeek.intake) rose.push('added by the intake');
  return { since: b.doorStart?.at ?? null, now: a, before: p, rose };
}

const hours = (h) => (h == null ? 'none reached Ready' : h < 48 ? `${h} h` : `${Math.round(h / 2.4) / 10} days`);

export function ruleCostLines(c) {
  const head = c.since ? `since the rule took hold on ${c.since.slice(0, 10)}` : 'in the last week';
  return [
    `questions to the owner per day: ${c.now.questionsPerDay} ${head} · ${c.before.questionsPerDay} the week before`,
    `time from a finding to Ready (median): ${hours(c.now.findingToReadyHours)} · ${hours(c.before.findingToReadyHours)} the week before`,
    `added per week by the intake: ${c.now.perWeek.intake} (the week before ${c.before.perWeek.intake}) · agreed by his words: ${c.now.perWeek.words} (${c.before.perWeek.words}) · written from what the product does, to close a listed entry: ${c.now.perWeek.session} (${c.before.perWeek.session})`,
  ];
}

export function ruleCostText(c) {
  return `questions ${c.now.questionsPerDay}/day (${c.before.questionsPerDay}) · finding to Ready ${hours(c.now.findingToReadyHours)} (${hours(c.before.findingToReadyHours)}) · intake ${c.now.perWeek.intake}/week beside his words ${c.now.perWeek.words}/week (${c.before.perWeek.intake} and ${c.before.perWeek.words}) · closing listed entries ${c.now.perWeek.session}/week (${c.before.perWeek.session}), against the week before ${c.since ? 'the rule' : 'the last'}`;
}
