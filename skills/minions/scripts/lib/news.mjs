import { isAbout } from './about.mjs';
import { isAttempt } from './state.mjs';
import { git } from './git.mjs';
import { cut, processCache } from './util.mjs';
import { targetOf } from './batches.mjs';
import { agentThread } from './runners.mjs';
import { writerId } from './store.mjs';
import { splitId } from './ids.mjs';
import { answerName, cameSince, editName, filesOfLanding, isFresh, overName, probeName, ruleName, textName } from './met.mjs';

export const NEWS_WAIT = 'something new: an answer that decides, a landed commit it waits on or that touches its files, an edit of the criteria or why of one of its cards by the owner or the lead, a change of the agreed text of a criterion one of its cards names, or a rule that starts or stops reaching one of its cards';

function batchesOf(b, ids) {
  const out = new Map();
  for (const id of ids) {
    const x = b.batches.get(id) ?? (b.reviews.get(id)?.kind === 'batch' ? b.batches.get(b.reviews.get(id).batch) : null);
    if (x) out.set(x.id, x);
  }
  return [...out.values()];
}

// a referral ("asked the owner: Q…") and a rewrite only pass the question on; the engine's own withdrawal decides nothing either
function decides(a) {
  return !!a && !a.points && !a.rewritten && a.by !== 'engine';
}

// the answers that reach these cards without a rule: the owner's stand among the rules, so only the others are printed beside the cards
export function ruleless(b, cards) {
  return [...b.questions.values()]
    .filter((q) => decides(q.answer) && q.answer.by !== 'owner' && cards.some((c) => isAbout(b, q, c)))
    .sort((x, y) => x.answer.n - y.answer.n);
}

export function rulelessLines(b, cards, qs = ruleless(b, cards)) {
  return qs.map((q) => {
    const on = cards.filter((c) => isAbout(b, q, c)).map((c) => c.no);
    const who = `${q.answer.by === 'lead' ? 'the lead' : q.answer.by}${q.answer.who ? `, given by ${q.answer.who}` : ''}`;
    return `- card ${on.join(' ')} · Q${q.no}: "${cut(q.text, 300)}" answered by ${who}: "${q.answer.text}"`;
  });
}

// the files a batch changes: those its conflicts named, and, where the engine can read the checkout, its branch against the target
const diffs = processCache();
function changedFiles(ctx, batch) {
  const out = new Set(batch.tally.conflicted);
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

// what landed in the target of the repository since `turn`, or was taken out of it again, oldest first. Another machine's batch is known here by its cards alone
function landings(ctx, b, repo, turn) {
  const came = cameSince(ctx, repo, turn);
  const isNew = (x) => !!x?.commit && (came ? came.has(x.commit) : x.n > turn.n);
  const out = [];
  for (const x of b.batches.values()) {
    if (!b.sameRepo(x.repo, repo)) continue;
    if (isNew(x.landed)) out.push({ id: x.id, name: `B${x.no}`, n: x.landed.n, files: x.landed.files, how: 'landed' });
    if (x.reverted && (x.reverted.commit ? isNew(x.reverted) : x.reverted.n > turn.n)) out.push({ id: x.id, name: `B${x.no}`, n: x.reverted.n, files: x.landed?.files ?? null, how: 'was reverted' });
  }
  if (came?.size) {
    const elsewhere = new Map([...b.cards.values()].filter((c) => c.landed && !b.batches.has(c.landed.batch) && b.sameRepo(c.repo, repo) && isNew(c.landed)).map((c) => [c.landed.commit, c]));
    for (const [commit, c] of elsewhere) out.push({ id: c.landed.batch, name: `card ${c.no}`, n: c.landed.n, files: filesOfLanding(ctx, repo, commit), how: 'landed from another machine' });
  }
  return out.sort((p, q) => p.n - q.n);
}

function settledN(c) {
  return Math.max(c?.landed?.n ?? 0, c?.done?.n ?? 0, c?.mark ? c.markN ?? 0 : 0);
}

// a rule or an agreed text that reads otherwise, for the cards a batch holds now, than when the turn that saw `seen` started:
// a card that left the batch since says nothing, so what was seen is kept for each card
function changedSince(b, batches, seen) {
  if (!seen) return null;
  const held = b.cardsOf(batches.flatMap((x) => x.active)).filter((c) => seen[c.id]);
  for (const c of held) {
    if (b.namedAgreed(c).join('\n') !== seen[c.id].criteria.join('\n')) return { kind: 'text', text: `a change of the agreed text of a criterion card ${c.no} names` };
  }
  const then = new Set(held.flatMap((c) => seen[c.id].rules));
  const now = new Set(held.flatMap((c) => b.briefRules([c])));
  const came = [...now].find((id) => !then.has(id));
  if (came) return { kind: 'rule', text: `rule D${b.decisions.get(came).no}, which now reaches it` };
  const gone = [...then].find((id) => !now.has(id));
  return gone ? { kind: 'rule', text: `the end of rule ${b.label(gone)} for it` } : null;
}

// What came since `turn` that gives the next agent on these cards, batches or reviews something to work from, and nothing else:
// an answer about them that decides; a card they wait on landing or being done; a landing that touches the files of one of their
// batches; an edit of the criteria or why of one of their cards by the owner or the lead; a word on a batch's conflict markers;
// and, against what the turn saw, an agreed text a card names or a rule that reaches it.
// turn: { n, seen, met }, the act that started it, the rules and texts it saw, and what stood then where the acts have no order of their own (met.mjs)
export function newsSince(b, ids, turn, { ctx = null } = {}) {
  const set = new Set(ids);
  const batches = batchesOf(b, ids);
  const cards = [...new Set([...ids, ...batches.flatMap((x) => x.active)])].map((id) => b.cards.get(id)).filter(Boolean);
  for (const x of batches) for (const id of x.active) set.add(id);
  for (const q of b.questions.values()) {
    const a = q.answer;
    if (!decides(a) || !((set.has(q.id) && a.n > turn.n) || cards.some((c) => isAbout(b, q, c) && isFresh(turn, c, answerName(q), a.n)))) continue;
    return { kind: 'answer', n: a.n, text: `the answer to Q${q.no}` };
  }
  for (const c of cards) if (c.editN && isFresh(turn, c, editName(c), c.editN)) return { kind: 'edit', n: c.editN, text: `an edit of card ${c.no}` };
  const changed = changedSince(b, batches, turn.seen);
  if (changed) return changed;
  for (const x of batches) if ((x.markersFine?.n ?? 0) > turn.n) return { kind: 'word', n: x.markersFine.n, text: `a word on the conflict markers of B${x.no}` };
  for (const c of cards) {
    for (const id of c.after) {
      const w = b.cards.get(id);
      if (settledN(w) && isFresh(turn, c, overName(w), settledN(w))) return { kind: 'target', n: settledN(w), text: `card ${w.no}, which card ${c.no} waits on, is done` };
    }
  }
  if (!batches.length) return null;
  for (const y of batches) {
    const files = changedFiles(ctx, y);
    for (const { id, name, n, files: landed, how } of landings(ctx, b, y.repo, turn)) {
      if (y.on === id) return { kind: 'target', n, text: `${name}, which it stands on, ${how}` };
      if (id === y.id) continue;
      const touched = landed ? landed.find((f) => files.has(f)) : null;
      if (!landed || touched) return { kind: 'target', n, text: `${name} ${how}${touched ? `, which touches ${touched}` : ''}` };
    }
  }
  return null;
}

// a worker's turn starts when it is raised and again each time it is told something in its own thread
export function turnStart(a) {
  return Math.max(a.n, a.resumedN ?? 0);
}

// what newsSince compares with
export const turnOf = (a) => ({ n: turnStart(a), seen: a.seen, met: a.met });

// the last worker that met the batch as it stands: one that ended its turn or reported. A worker that died before it could is retried as before
function lastTurn(b, batch) {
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
  if (!last || newsSince(b, [batch.id], turnOf(last), { ctx })) return null;
  if (ctx && toldNews(ctx, batch)) return null;
  return { agent: last };
}

// a worker's own thread that can still be told something: its runner keeps threads, this machine raised it, and no telling found it gone
function ownThread(ctx, a) {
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
  const turn = turnOf(last);
  const answers = answersFor(b, batch, turn);
  const news = newsSince(b, [batch.id], turn, { ctx });
  const f = batch.lastBack;
  const back = f && f.n > turn.n && !['question', 'markers'].includes(f.kind) && (last.told ?? 0) < b.config.get('attempts') ? f : null;
  return answers.length || news || back ? { agent: last, answers, news, back } : null;
}

// the news a resumed worker is told: the answers to the questions its batch stopped on
function answersFor(b, batch, turn) {
  const cards = b.cardsOf(batch.active);
  const asked = new Set((batch.lastBack?.questions ?? []));
  return [...b.questions.values()].filter((q) => decides(q.answer) && cards.some((c) => (asked.has(q.id) || isAbout(b, q, c)) && isFresh(turn, c, answerName(q), q.answer.n))).sort((x, y) => x.no - y.no);
}

// a card its worker could not reproduce waits in Ready: the engine hands it out again only once something new came since that report.
// The batch that reported it lands the others right after, so that landing is nothing new
export function waitsUnreproduced(b, card, ctx = null) {
  const s = card.stuck;
  if (!s?.unreproduced || b.inOpenBatch(card)) return false;
  const turn = { n: s.n, met: s.met };
  if (newsSince(b, [card.id], turn, { ctx })) return false;
  if (landings(ctx, b, card.repo, turn).some((x) => x.id !== s.batch && x.how !== 'was reverted')) return false;
  if (b.requirementsOf(card).some((r) => isFresh(turn, card, textName(r), r.textN))) return false;
  if (b.briefRules([card]).some((id) => isFresh(turn, card, ruleName(id), b.decisions.get(id).n))) return false;
  return !card.probes.some((id) => isFresh(turn, card, probeName(id), b.probes.get(id).n));
}
