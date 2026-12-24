// What stood when an agent's turn started or a report was handed in, by name, so that later only what does not stand among it is new. A shared board numbers an act
// again when others wrote first, so there the number of an act does not say what stood before it. A board kept as the entries of its past has one order for all its
// acts, and there the number says it: the acts carry none of this.
import crypto from 'node:crypto';
import { isAbout } from './about.mjs';
import { agreedText, metBy } from './state.mjs';
import { git, revParse } from './git.mjs';
import { targetOf } from './batches.mjs';
import { isPresent } from './trial.mjs';
import { clockNow } from './clock.mjs';
import { processCache } from './util.mjs';

export const answerName = (q) => `answer ${q.id} ${q.answer.id}`;
export const editName = (c) => `edit ${c.editId}`;
export const overName = (w) => `over ${w.id} ${[w.landed?.commit ?? w.landed?.at, w.done?.at, w.mark ? w.markAt : null].map((x) => x ?? '-').join(' ')}`;
export const textName = (r) => `text ${r.id} ${crypto.createHash('sha256').update(agreedText(r)).digest('hex').slice(0, 12)}`;
export const ruleName = (id) => `rule ${id}`;
export const probeName = (id) => `probe ${id}`;

const isOver = (w) => !!w && !!(w.landed || w.done || w.mark);

// what can be new for a worker on the card
function standsAbout(b, c) {
  const names = [...b.questions.values()].filter((q) => q.answer && isAbout(b, q, c)).map(answerName);
  if (c.editId) names.push(editName(c));
  for (const id of c.after) if (isOver(b.cards.get(id))) names.push(overName(b.cards.get(id)));
  return names;
}

// a card nobody could reproduce is tried again also for another text of a requirement it is about, another rule or another probe
const standsAround = (b, c) => [...b.requirementsOf(c).map(textName), ...b.briefRules([c]).map(ruleName), ...c.probes.map(probeName)];

const targetTip = (ctx, repo, b = ctx.board()) => {
  const dir = ctx.repoDir(repo, { quiet: true });
  return dir ? revParse(dir, targetOf(b, repo).ref) : null;
};

const met = (ctx, b, repo, cards, namesOf) => ({ tip: targetTip(ctx, repo, b) ?? undefined, stood: Object.fromEntries(cards.map((c) => [c.id, namesOf(c)])) });

// what the act that starts a worker's turn, or takes it up again, carries. b: the board as the last look before the start saw it (appendStart in runners.mjs)
export function turnMet(ctx, ref, b) {
  const batch = isPresent(ctx.root) ? b.batches.get(ref) : null;
  if (!batch) return {};
  return { seen: metBy(b, batch, clockNow().toISOString()), met: met(ctx, b, batch.repo, b.cardsOf(batch.active), (c) => standsAbout(b, c)) };
}

// what a report carries for each card its worker could not reproduce
export function reportMet(ctx, batch, ids) {
  if (!ids.length || !isPresent(ctx.root)) return {};
  const b = ctx.board();
  return { met: Object.fromEntries(b.cardsOf(ids).map((c) => [c.id, met(ctx, b, batch.repo, [c], () => [...standsAbout(b, c), ...standsAround(b, c)])])) };
}

// whether what has this name is new for the card since `turn`; n: the act that brought it
export function isFresh(turn, c, name, n) {
  const stood = turn.met?.stood[c.id];
  return stood ? !stood.includes(name) : (n ?? 0) > turn.n;
}

const ranges = processCache();
// the commits that came into the target since `turn`, or null when git cannot tell and the order of the acts has to
export function cameSince(ctx, repo, turn) {
  const from = turn.met?.tip;
  const dir = from && ctx ? ctx.repoDir(repo, { quiet: true }) : null;
  const tip = dir ? targetTip(ctx, repo) : null;
  if (!tip) return null;
  const key = `${dir}\0${from}\0${tip}`;
  if (!ranges.has(key)) {
    const r = from === tip ? { ok: true, out: '' } : git(dir, ['rev-list', `${from}..${tip}`], { allowFail: true });
    ranges.set(key, r.ok ? new Set(r.out.split('\n').filter(Boolean)) : null);
  }
  return ranges.get(key);
}

const changed = processCache();
// the files a landing of another machine changed, which only its own batch holds by name
export function filesOfLanding(ctx, repo, commit) {
  const dir = ctx.repoDir(repo, { quiet: true });
  if (!dir) return null;
  const key = `${dir}\0${commit}`;
  if (!changed.has(key)) {
    const r = git(dir, ['diff', '--no-renames', '--name-only', `${commit}^1`, commit], { allowFail: true });
    changed.set(key, r.ok ? r.out.split('\n').filter(Boolean) : null);
  }
  return changed.get(key);
}
