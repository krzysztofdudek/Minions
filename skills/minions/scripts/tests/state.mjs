// What a test reads of a board that no command prints, taken from the functions the commands themselves use. Each value is worked out only when
// the test asks for it, and nothing is recorded.
import { parseArgs } from '../lib/args.mjs';
import { clockMs } from '../lib/clock.mjs';
import { Ctx } from '../lib/context.mjs';
import { deliveryJson, requirementText } from '../lib/cmd-board.mjs';
import { health } from '../lib/health.mjs';
import { budgetUse, holdLines, holds } from '../lib/holds.mjs';
import { clock, creditLine, creditOut } from '../lib/credit.mjs';
import { syncState } from '../lib/sync.mjs';
import { boardLead, enginePlan, handedList, stopState } from '../lib/live.mjs';
import { decidedWithout, PERIODS } from '../lib/sift.mjs';
import { leadMatters } from '../lib/matters.mjs';
import { dutyJson, openDuties } from '../lib/owed.mjs';
import { consoleThings } from '../lib/settle.mjs';
import { nowIso, pidAlive } from '../lib/util.mjs';
import { liveAgent, handHeld, holderName } from '../lib/moves.mjs';
import { leadSilence, leadThread } from '../lib/watch.mjs';
import * as views from '../lib/views.mjs';
import { actsOf } from './record.mjs';

const lazy = (fields) => {
  const out = {};
  for (const [name, read] of Object.entries(fields)) {
    let held;
    let done = false;
    Object.defineProperty(out, name, { enumerable: true, configurable: true, get: () => (done ? held : ((done = true), (held = plain(read())))) });
  }
  return out;
};
const place = (at, key) => `{${key}}`;
const hold = ({ line, short, ...rest }) => ({ ...rest, line: line(clock), short: short(clock), unzoned: line(place), unzonedShort: short(place) });
const plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// what the owner's list is made of, each part as the command `owner` takes it before it prints it
export function ownerState({ cwd, env, period = 'day' }) {
  const ctx = new Ctx({ args: parseArgs([], new Set()), cwd, env, stdin: () => '', command: 'owner' });
  const b = ctx.board();
  return lazy({
    waiting: () => views.ownerItems(ctx),
    own: () => views.ownJson(b),
    later: () => views.laterItems(b),
    to_write_up: () => views.writeUpItems(ctx),
    trace: () => views.traceItem(ctx),
    stale: () => views.staleOwner(b),
    unbuilt: () => views.unbuiltOwner(b),
    merges: () => views.merges(b),
    carried: () => views.carriedCards(b).map((c) => ({ no: c.no, title: c.title, ...views.carriedJson(c) })),
    outside: () => views.outsideItems(ctx),
    owed: () => openDuties(b).map((d) => dutyJson(b, d)),
    reviews: () => views.openReviewList(b),
    intake: () => views.intakeOf(ctx, b),
    holds: () => holdLines(b),
    credit: () => (creditOut(b) ? creditLine(b, creditOut(b)) : null),
    unsynced: () => (b.mode === 'shared' ? syncState(ctx) : null),
    decided: () => views.decidedJson(b),
    decided_without: () => decidedWithout(b, period, clockMs()),
    words: () => b.ownerSentences(b.since.n).map((g) => ({ words: g.words, what: views.actsText(g.what), covered: [...g.covered], via: g.via, at: g.at })),
    landed: () => [...b.batches.values()].filter((x) => x.landed && x.landed.n > b.since.n).map((x) => `B${x.no}`),
    health: () => health(ctx),
  });
}

export function boardState({ cwd, env }) {
  const ctx = new Ctx({ args: parseArgs([], new Set()), cwd, env, stdin: () => '', command: 'next' });
  const b = ctx.board();
  const cfg = b.config;
  const col = (name) => b.cardsIn(name).map((c) => views.cardJson(ctx, c));
  const doing = () => b.openBatches().map((x) => {
    const agent = liveAgent(b, x.id) ?? [...b.agents.values()].filter((a) => a.ref === x.id).pop() ?? null;
    return {
      batch: `B${x.no}`, session: handHeld(b, x) ? holderName(b, x) : null, worker: x.worker, state: x.state, agent: agent ? `A${agent.no}` : null,
      alive: !!(agent && agent.state === 'running' && pidAlive(agent.pid)), attempt: Math.max(1, b.attemptsUsed(x)), worktree: x.worktree, bring: x.bring, pr: x.pr?.url ?? null,
      checks: x.pr ? b.lastLook(x)?.gates ?? null : null, cards: b.cardsOf(x.active).map((c) => views.cardJson(ctx, c)),
    };
  });
  const last = (name, sorted, n) => ({ count: sorted.length, latest: sorted.slice(...n).map((c) => views.cardJson(ctx, c)) });
  // a board read from a record of what stands holds no acts: they are what the record was told up to the moment this state was read
  const acts = () => (b.past ? actsOf(ctx.root).filter((x) => x.n <= b.n) : b.events);
  return lazy({
    n: () => b.n,
    record: () => acts(),
    words: () => b.ownerWords(b.since.n),
    said: () => acts().flatMap((e) => {
      if (e.do === 'batch.report') return [`${b.label(e.batch)} reported by ${/^w\d+$/.test(e.by) ? 'worker ' : ''}${e.by}`];
      if (e.do === 'batch.stand') return [`${b.label(e.agent)} stood down on ${b.label(e.batch)}: ${e.carrier ?? 'its carrier'} carries it`];
      if (e.do === 'lead.open') return [`L${e.no} ${e.situation}`];
      if (e.do !== 'batch.land') return [];
      const how = { show: 'shown', record: 'recorded', report: 'finished by its report' }[e.result] ?? `landed at ${String(e.commit).slice(0, 7)}`;
      return [`${b.label(e.batch)} ${how}`];
    }),
    at: () => nowIso(),
    board: () => ({
      goal: b.goal, root: ctx.root, loop: b.loop, mode: cfg.get('mode'), intake: cfg.get('intake'), engineTags: b.engineTags(), leadThread: leadThread(ctx), silence: leadSilence(ctx), target: b.target,
      landCheck: cfg.landCheck(), push: cfg.get('push.branch'), lead: boardLead(ctx), engine: { on: !!b.engine.on }, stop: stopState(ctx), wip: cfg.get('wip'), attempts: cfg.get('attempts'), since: b.since.at, budget: budgetUse(b), holds: holds(b).map(hold), unsynced: b.mode === 'shared' ? syncState(ctx) : null,
    }),
    columns: () => ({
      ideas: col('ideas'), ready: col('ready'), doing: doing(), carried: views.carriedCards(b).map((c) => views.cardJson(ctx, c)), checking: col('checking'),
      done: last('done', b.cardsIn('done').sort((x, y) => (y.landed?.n ?? y.done?.n ?? 0) - (x.landed?.n ?? x.done?.n ?? 0)), [0, 30]),
      parked: last('parked', b.cardsIn('parked'), [-10]),
    }),
    requirements: () => views.requirementRows(b).map((x) => ({
      ...views.cardJson(ctx, x.card), plain: x.card.plain ?? null, column: b.column(x.card), line: requirementText(b, x.card), done: x.done, seen: x.seen, delivered: x.delivered,
      delivered_by: x.state.by, delivery: deliveryJson(x.state), changed: x.state.changed, cut: x.cut.map((c) => ({ no: c.no, title: c.title, column: b.column(c) })),
    })),
    next: () => enginePlan(ctx),
    order: () => b.wholeOrder().map((c) => c.no),
    titles: () => Object.fromEntries([...b.cards.values()].map((c) => [c.no, c.title])),
    own: () => views.ownJson(b),
    outside: () => views.outsideItems(ctx),
    stale: () => views.staleOwner(b),
    unbuilt: () => views.unbuiltOwner(b),
    later: () => views.putOffItems(b),
    merges: () => views.merges(b),
    handed: () => handedList(ctx),
    owed: () => openDuties(b).map((d) => dutyJson(b, d)),
    waiting: () => views.ownerItems(ctx).filter((it) => it.kind !== 'task'),
    agents: () => [...b.agents.values()].map((a) => ({
      label: `A${a.no}`, by: a.by === 'engine' ? 'engine' : 'session', role: a.role, on: b.label(a.ref), model: a.model, state: a.state, at: a.at, alive: a.state === 'running' && pidAlive(a.pid),
      name: b.batches.get(a.ref)?.worker && a.role === 'worker' ? b.batches.get(a.ref).worker : a.role === 'reviewer' ? b.reviews.get(a.ref)?.reviewer ?? null : null,
      cards: views.refCards(b, a.ref).map((c) => c.no), secs: a.secs ?? Math.round((clockMs() - Date.parse(a.at)) / 1000),
    })),
    reviews: () => views.openReviewList(b),
    known: () => b.allKnownRed().map((k) => ({ check: k.check, probe: k.probe ? b.label(k.probe) : null, repo: k.repo, target: b.branchOf(k.repo), card: k.card.no, run: k.run ? b.label(k.run) : null, since: k.commit })),
    away: () => views.awayCards(ctx).map((x) => ({ repo: x.repo, cards: x.cards.map((c) => c.no), since: x.cards.map((c) => c.at).sort()[0] })),
    settle: () => consoleThings(ctx).map((t) => ({ kind: t.kind, line: t.line, cards: t.cards.map((c) => c.no) })),
    matters: () => leadMatters(ctx).map((x) => ({ kind: x.kind, line: x.line, cmd: x.cmd, cards: x.cards.map((c) => c.no) })),
    health: () => Object.fromEntries(Object.entries(health(ctx)).map(([k, { cmd, ...v }]) => [k, v])),
    intake: () => views.intakeOf(ctx, b),
    decided: () => views.decidedJson(b),
    decidedWithout: () => Object.fromEntries(Object.keys(PERIODS).map((p) => [p, decidedWithout(b, p, clockMs())])),
  });
}
