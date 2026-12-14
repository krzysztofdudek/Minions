import { isAttempt } from './state.mjs';
import { callOfMark, namedOf } from './calls.mjs';
import { git } from './git.mjs';
import { targetOf } from './batches.mjs';
import { filesOf } from './turns.mjs';
import { agentThread } from './runners.mjs';
import { writerId } from './store.mjs';
import { splitId } from './ids.mjs';

export const NEWS_WAIT = 'something new: an answer that decides, a landed commit it waits on or that touches its files, or an edit of the criteria or why of one of its cards by the owner or the lead';

function batchesOf(b, ids) {
  const out = new Map();
  for (const id of ids) {
    const x = b.batches.get(id) ?? (b.reviews.get(id)?.kind === 'batch' ? b.batches.get(b.reviews.get(id).batch) : null);
    if (x) out.set(x.id, x);
  }
  return [...out.values()];
}

function about(q, set, cards) {
  return q.blocks.some((id) => set.has(id)) || set.has(q.card) || set.has(q.id) || (q.refs.length > 0 && cards.some((c) => c.refs.some((r) => q.refs.includes(r))));
}

// a referral ("asked the owner: Q…") and a rewrite only pass the question on; the engine's own withdrawal decides nothing either
export function decides(a) {
  return !!a && !a.points && !a.rewritten && a.by !== 'engine';
}

// the files a batch changes: those its conflicts named, and, where the engine can read the checkout, its branch against the target
const diffs = new Map();
export function changedFiles(ctx, batch) {
  const out = new Set(batch.backList.filter((f) => f.kind === 'conflict').flatMap(filesOf));
  if (!ctx || !batch.tip) return out;
  const b = ctx.board();
  const repo = batch.repo ?? null;
  const key = `${b.dir ?? ''}\0${repo ?? ''}\0${batch.tip}`;
  if (!diffs.has(key)) {
    const dir = ctx.repoDir(repo, { quiet: true });
    diffs.set(key, dir ? git(dir, ['diff', '--no-renames', '--name-only', `${targetOf(b, repo).ref}...${batch.tip}`], { allowFail: true }).out.split('\n').filter(Boolean) : []);
  }
  for (const f of diffs.get(key)) out.add(f);
  return out;
}

function landings(b, since) {
  const out = [];
  for (const x of b.batches.values()) {
    if (x.landed?.commit && x.landed.n > since) out.push({ x, n: x.landed.n, files: x.landed.files, how: 'landed' });
    if (x.reverted && x.reverted.n > since) out.push({ x, n: x.reverted.n, files: x.landed?.files ?? null, how: 'was reverted' });
  }
  return out.sort((p, q) => p.n - q.n);
}

function settledN(c) {
  return Math.max(c?.landed?.n ?? 0, c?.done?.n ?? 0, c?.mark ? c.markN ?? 0 : 0);
}

// What came since `since` that gives the next agent on these cards, batches or reviews something to work from, and nothing else:
// an answer about them that decides; a card they wait on, or one a lead named as what holds them, landing or being done; a landing that
// touches the files of one of their batches; an edit of the criteria or why of one of their cards by the owner or the lead; a word on a
// batch's conflict markers. `mine` names the agents whose own answers do not count: a lead that answers each time would otherwise be called without end.
export function newsSince(b, ids, since, { mine = () => false, ctx = null, named = [] } = {}) {
  const set = new Set([...ids, ...named.filter((id) => b.questions.has(id))]);
  const batches = batchesOf(b, ids);
  const cards = [...new Set([...ids, ...batches.flatMap((x) => x.active)])].map((id) => b.cards.get(id)).filter(Boolean);
  for (const x of batches) for (const id of x.active) set.add(id);
  for (const q of b.questions.values()) {
    const a = q.answer;
    if (!decides(a) || a.n <= since || !about(q, set, cards)) continue;
    if (mine(b.byId.get(a.id)?.agent)) continue;
    return { kind: 'answer', n: a.n, text: `the answer to Q${q.no}` };
  }
  for (const c of cards) if ((c.editN ?? 0) > since) return { kind: 'edit', n: c.editN, text: `an edit of card ${c.no}` };
  for (const x of batches) if ((x.markersFine?.n ?? 0) > since) return { kind: 'word', n: x.markersFine.n, text: `a word on the conflict markers of B${x.no}` };
  for (const c of cards) {
    for (const id of c.after) {
      const w = b.cards.get(id);
      if (settledN(w) > since) return { kind: 'target', n: settledN(w), text: `card ${w.no}, which card ${c.no} waits on, is done` };
    }
  }
  for (const id of named) {
    const w = b.cards.get(id);
    if (w && settledN(w) > since) return { kind: 'target', n: settledN(w), text: `card ${w.no}, which a lead named as what holds it, is ${w.mark === 'dropped' ? 'dropped' : 'done'}` };
    const x = b.batches.get(id);
    if (x?.landed && x.landed.n > since) return { kind: 'target', n: x.landed.n, text: `B${x.no}, which a lead named as what holds it, landed` };
  }
  if (!batches.length) return null;
  const on = new Set(batches.map((x) => x.on).filter(Boolean));
  const files = new Map(batches.map((x) => [x.id, changedFiles(ctx, x)]));
  for (const { x, n, files: landed, how } of landings(b, since)) {
    if (on.has(x.id)) return { kind: 'target', n, text: `B${x.no}, which it stands on, ${how}` };
    for (const y of batches) {
      if ((x.repo ?? null) !== (y.repo ?? null) || x.id === y.id) continue;
      const touched = landed ? landed.find((f) => files.get(y.id).has(f)) : null;
      if (landed ? touched : true) return { kind: 'target', n, text: `B${x.no} ${how}${touched ? `, which touches ${touched}` : ''}` };
    }
  }
  return null;
}

// a worker's turn starts when it is raised and again each time it is told something in its own thread
export function turnStart(a) {
  return Math.max(a.n, a.resumedN ?? 0);
}

// the last worker that met the batch as it stands: one that ended its turn or reported. A worker that died before it could is retried as before
export function lastTurn(b, batch) {
  return [...b.agents.values()]
    .filter((a) => a.ref === batch.id && a.role === 'worker' && a.state !== 'running' && isAttempt(a) && (a.state === 'done' || batch.reports.some((r) => r.n > turnStart(a))))
    .sort((x, y) => turnStart(x) - turnStart(y))
    .pop() ?? null;
}

// a batch that came back or stopped gets its next worker only once something new came since its last worker's turn started;
// what its last worker can still be told in its own thread does not wait: that worker goes on there
export function waitsNews(b, batch, ctx = null) {
  if (batch.state !== 'back') return null;
  const last = lastTurn(b, batch);
  if (!last || newsSince(b, [batch.id], turnStart(last), { ctx })) return null;
  if (ctx && toldNews(ctx, batch)) return null;
  return { agent: last };
}

// a worker's own thread that can still be told something: its runner keeps threads, this machine raised it, and no telling found it gone
export function ownThread(ctx, a) {
  if (!ctx || a.gone || a.state === 'running' || splitId(a.id)[0] !== writerId(ctx.root)) return null;
  return agentThread(ctx, a);
}

// what the last worker of a returned batch is told in its own thread: the answers to its questions, what came new since its turn,
// and a return it has not met yet. It is told as many returns as the board allows attempts, as many as fresh workers it replaces
export function toldNews(ctx, batch) {
  const b = ctx.board();
  if (batch.state !== 'back') return null;
  const last = lastTurn(b, batch);
  if (!last || !ownThread(ctx, last)) return null;
  const since = turnStart(last);
  const answers = answersFor(b, batch, since);
  const news = newsSince(b, [batch.id], since, { ctx });
  const f = batch.lastBack;
  const back = f && f.n > since && !['question', 'markers'].includes(f.kind) && (last.told ?? 0) < b.config.get('attempts') ? f : null;
  return answers.length || news || back ? { agent: last, answers, news, back } : null;
}

// the news a resumed worker is told: the answers to the questions its batch stopped on
export function answersFor(b, batch, since) {
  const set = new Set(batch.active);
  const asked = new Set((batch.lastBack?.questions ?? []));
  return [...b.questions.values()].filter((q) => decides(q.answer) && q.answer.n > since && (asked.has(q.id) || q.blocks.some((id) => set.has(id)))).sort((x, y) => x.no - y.no);
}

// the calls on one thing wait for something new once one closed. The answers of the leads of these calls are not new
export function callsWait(b, calls, ids) {
  const leads = new Set(calls.map((l) => l.id));
  const runs = [...b.agents.values()].filter((a) => a.role === 'lead' && leads.has(a.ref));
  const since = Math.max(0, ...calls.map((l) => l.n), ...runs.map((a) => a.n));
  const mine = (mark) => !!mark && leads.has(callOfMark(b, mark));
  return !newsSince(b, ids, since, { mine, named: calls.map(namedOf).filter(Boolean) });
}
