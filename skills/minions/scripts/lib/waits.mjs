import fs from 'node:fs';
import { liveAgent } from './moves.mjs';
import { reportInFlight } from './batches.mjs';
import { landsAfter } from './turns.mjs';
import { twinToCancel, STOP_FREES } from './state.mjs';
import { threadChangedAt } from './runners.mjs';
import { commitInfo, uncommittedPaths } from './git.mjs';
import { pidAlive, plural } from './util.mjs';
import { clockMs } from './clock.mjs';
import { callState, coveringCalls, namedOf } from './calls.mjs';
import { Holders, HELD_COLUMNS } from './holders.mjs';
import { folderHolds } from './use.mjs';

export function howLong(ms) {
  const min = Math.floor(Math.max(0, ms) / 60000);
  if (min < 1) return 'under a minute';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
  return `${Math.floor(h / 24)} d${h % 24 ? ` ${h % 24} h` : ''}`;
}

function mtime(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

function checkoutSign(dir) {
  if (!dir || !fs.existsSync(dir)) return 0;
  const commit = (commitInfo(dir, 'HEAD')?.time ?? 0) * 1000;
  const changed = uncommittedPaths(dir).reduce((at, f) => Math.max(at, mtime(`${dir}/${f}`)), 0);
  return Math.max(commit, changed);
}

function unlanded(ctx, b) {
  const out = [];
  for (const x of b.openBatches()) {
    if (b.deliversPr(x.repo ?? null) || x.state !== 'reported' || ctx.awayBatch(x) || b.needsReview(x) || b.batchHold(x) || liveAgent(b, x.id) || reportInFlight(ctx.root, x.id) || landsAfter(ctx, x)) continue;
    const at = x.reports[x.reports.length - 1]?.at ?? x.at;
    out.push({ kind: 'unlanded', key: `unlanded:${x.id}`, ref: x.id, cards: [...x.active], since: at, what: `B${x.no} reported and not landed`, move: ctx.cmd(`land B${x.no}`) });
  }
  return out;
}

function stoppedTwice(ctx, b) {
  const out = [];
  for (const c of b.cards.values()) {
    const hold = b.stopHold(c);
    if (!hold || b.questionsOpen().some((q) => q.to === 'owner' && (q.blocks.includes(c.id) || q.card === c.id))) continue;
    out.push({
      kind: 'stopped', key: `stopped:${c.id}`, ref: c.id, cards: [c.id], since: hold.last.answer.at, what: `card ${c.no} stopped ${plural(hold.questions.length, 'time')} on a question (${hold.questions.map((q) => `Q${q.no}`).join(' ')}): it stays out of work until ${STOP_FREES}, and has waited`,
      move: ctx.cmd(`edit ${c.no} --add-c "<what the stops lacked>"`),
    });
  }
  return out;
}

function twins(ctx, b) {
  return b.twinBatches().map((t) => {
    const later = [...t.batches].sort((x, y) => x.n - y.n).pop();
    return {
      kind: 'twin', key: `twin:${t.card.id}`, ref: t.card.id, cards: [t.card.id], since: later.at, what: `card ${t.card.no} in ${t.batches.map((x) => `B${x.no}`).join(' and ')} at once`,
      move: ctx.cmd(`cancel B${twinToCancel(t).no} --why "…"`),
    };
  });
}

// a T3 thread that changed this recently is never silent, whatever agent.silent is set to
const THREAD_FRESH = 10 * 60000;

function silentAgents(ctx, b, nowMs) {
  const limit = b.config.get('agent.silent') * 60000;
  const out = [];
  for (const a of b.agents.values()) {
    if (a.state !== 'running' || !pidAlive(a.pid)) continue;
    if (a.role === 'lead' && b.leads.get(a.ref)?.situation === 'wait') continue;
    const x = b.batches.get(a.ref);
    // a command that waits for or uses a resource of this machine writes to no file while it waits: the table shows it at work
    const rv = b.reviews.get(a.ref);
    if ([x?.worktree, rv?.worktree].some((dir) => folderHolds(ctx.env, dir).length)) continue;
    const signs = [Date.parse(a.at), mtime(ctx.local('agents', `A${a.first}.log`))];
    if (x) {
      signs.push(Date.parse(x.lastEventAt ?? x.at));
      if (x.worktree && !x.here) signs.push(checkoutSign(x.worktree));
    }
    const files = Math.max(...signs.filter(Number.isFinite));
    if (nowMs - files < limit) continue;
    // a T3 thread writes to no file of the agent's log while it works, and a later run of it writes to none at all
    const changed = threadChangedAt(ctx, a) ?? 0;
    if (nowMs - changed < THREAD_FRESH) continue;
    const last = Math.max(files, changed);
    if (nowMs - last < limit) continue;
    out.push({
      kind: 'silent', key: `silent:${a.id}`, ref: a.id, cards: x ? [...x.active] : [], since: new Date(last).toISOString().replace(/\.\d+Z$/, 'Z'),
      what: `${b.label(a)} (${a.role}${a.ref ? ` on ${b.label(a.ref)}` : ''}) silent`, move: ctx.cmd(`log ${b.label(a)}`),
    });
  }
  return out;
}

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

// every open card for which Holders names nobody, one wait for each thing that stands: the cards behind it are in its wait, not in one of their own
function unheldCards(ctx, b, known, nowMs) {
  const holders = new Holders(ctx, { nowMs });
  const taken = new Set(known.filter((w) => !mayStay(w)).flatMap(waitIds));
  const byRoot = new Map();
  for (const col of HELD_COLUMNS) {
    for (const c of b.cardsIn(col)) {
      const h = holders.of(c);
      if (h.held) continue;
      const root = h.root ?? c.id;
      if (!byRoot.has(root)) byRoot.set(root, []);
      byRoot.get(root).push(c);
    }
  }
  const out = [];
  for (const [root, cards] of byRoot) {
    if (taken.has(root) || cards.some((c) => taken.has(c.id))) continue;
    const ent = b.entity(root);
    const h = ent.kind_ === 'batch' ? holders.batch(ent) : holders.of(ent);
    const own = ent.kind_ === 'batch' ? b.cardsOf(ent.active) : [ent];
    out.push({
      kind: 'unheld', key: `unheld:${root}`, ref: root, cards: [...new Set([...own, ...cards].map((c) => c.id))], since: iso(Math.max(...own.map((c) => holders.since(c)))),
      what: `${ent.kind_ === 'batch' ? `B${ent.no}` : `card ${ent.no} (${b.column(ent)})`} waits for ${h.text} and nobody brings it`, move: h.move ?? ctx.cmd(`show ${ent.kind_ === 'batch' ? `B${ent.no}` : ent.no}`),
    });
  }
  return out;
}

export function isCardWait(x) {
  return !!x.key?.startsWith('unheld:');
}

// what waits with nobody holding it, the longest first: the engine raises a lead for one once it has waited wait.limit minutes
export function unheldWaits(ctx, nowMs = clockMs()) {
  const b = ctx.board();
  const known = [...unlanded(ctx, b), ...stoppedTwice(ctx, b), ...twins(ctx, b), ...silentAgents(ctx, b, nowMs)];
  return timed(b, [...known, ...unheldCards(ctx, b, known, nowMs)], nowMs);
}

// the cards nobody holds that no lead works on and no open question or other card answers for
export function cardWaits(ctx, nowMs = clockMs()) {
  return unheldWaits(ctx, nowMs).filter((w) => isCardWait(w) && !calledOn(ctx.board(), w));
}

function calledOn(b, w) {
  const st = waitState(b, w);
  const on = st.open.map((l) => liveAgent(b, l.id)).find(Boolean);
  if (on) return `${b.label(on)}, a lead at work`;
  const q = b.questionsOpen().find((x) => st.open.some((l) => l.id === x.lead) || st.closed.some((l) => l.id === x.lead || l.outcome?.made === x.id));
  if (q) return `the owner, asked in Q${q.no}`;
  if (!st.held) return null;
  const made = st.closed.map((l) => b.entity(namedOf(l))).find(Boolean);
  return made ? `${made.kind_ === 'card' ? `card ${made.no}` : b.label(made)}, named by a lead` : 'the owner, who left it as it is';
}

// who holds the card, or that nobody does and what it waits for; null once the card is finished or put away
export function holderLine(ctx, card, nowMs = clockMs()) {
  const b = ctx.board();
  if (!HELD_COLUMNS.includes(b.column(card))) return null;
  const h = new Holders(ctx, { nowMs }).of(card);
  if (h.held) return { held: true, text: h.text };
  const w = unheldWaits(ctx, nowMs).find((x) => !mayStay(x) && waitIds(x).includes(card.id));
  const called = w ? calledOn(b, w) : null;
  return called ? { held: true, text: called } : { held: false, text: `nobody${w ? ` since ${w.since}` : ''}: it waits for ${h.text}` };
}

export function allWaits(ctx, nowMs = clockMs()) {
  const b = ctx.board();
  return unheldWaits(ctx, nowMs).filter((w) => !isCardWait(w) || !calledOn(b, w)).sort((x, y) => y.ms - x.ms);
}

function timed(b, all, nowMs) {
  const limit = b.config.get('wait.limit') * 60000;
  for (const w of all) {
    w.ms = nowMs - Date.parse(w.since);
    w.long = howLong(w.ms);
    w.over = w.ms >= limit;
    w.line = `${w.what} for ${w.long}`;
  }
  return all.sort((x, y) => y.ms - x.ms);
}

export function mentions(e, id) {
  if (e.id === id) return true;
  return Object.entries(e).some(([k, v]) => k !== 'id' && (v === id || (Array.isArray(v) && v.includes(id))));
}

export function failedCall(l) {
  return l.state === 'closed' && !!l.outcome?.failed;
}

// a silent agent still runs: a lead that looked may leave it as it is
export function mayStay(w) {
  return w.kind === 'silent';
}

export function waitIds(w) {
  return [...new Set([w.ref, ...w.cards])];
}

// a wait past its limit, or past it again since its last call closed, gets the next call
export function waitState(b, w, nowMs = clockMs()) {
  const named = [...b.leads.values()].filter((l) => l.situation === 'wait' && l.key === w.key && Date.parse(l.at) >= Date.parse(w.since));
  const ids = waitIds(w);
  const calls = [...named, ...coveringCalls(b, named, ids)].sort((x, y) => x.n - y.n);
  const st = callState(b, calls, ids);
  if (w.kind === 'stopped') return { ...st, spent: false, raise: w.over && st.raise && !st.closed.length };
  const closedAt = st.closed.reduce((at, l) => Math.max(at, Date.parse(l.closedAt)), 0);
  const due = w.over && nowMs - closedAt >= b.config.get('wait.limit') * 60000;
  return { ...st, raise: st.raise && due, spent: st.spent && (due || st.open.length > 0) };
}
