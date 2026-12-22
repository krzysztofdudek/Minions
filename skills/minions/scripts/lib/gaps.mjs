import { sameWords } from './rebase.mjs';
import { endingText } from './state.mjs';

// What of the product a release would ship with a gap, and whether the owner's words let that gap out. The gate, its counts, the entries it prints and
// the release note all ask here.

// the last release of a repository, other than the version written again
export function lastRelease(b, repo = null, version = null) {
  let last = null;
  for (const r of b.releases.values()) if ((r.repo ?? null) === (repo ?? null) && r.version !== version && (!last || r.n > last.n)) last = r;
  return last;
}

// The one answer to what of a requirement or a change is in the product: where the work of each card stands on the target, and the moment it last got there.
// Every way a card leaves "landed":
// - the owner returns it, or it is put away, deferred, dropped or pruned: the card changes, its commits stay;
// - it is dispatched and lands again: the earlier commits stay under the new ones;
// - its batch is reverted: the commits leave the target, the only way that takes work out, whatever else was said of the card before.
// A card that brought no commit of its own (its work was there already) is in the product as long as the card says it is finished.
export function inProduct(b) {
  return b.m('inProduct', () => {
    const out = new Map();
    const put = (id, n) => out.set(id, Math.max(n, out.get(id) ?? 0));
    for (const x of b.batches.values()) if (x.landed && !x.reverted && !b.broughtNothing(x)) for (const id of x.active) put(id, x.landed.n);
    for (const c of b.cards.values()) {
      const word = c.landed ?? (c.mark === 'dropped' ? null : c.done);
      if (word && word.n > revertedAt(b, c)) put(c.id, word.n);
    }
    return out;
  });
}

// the last moment a batch of the card was taken back out of the target
function revertedAt(b, card) {
  const last = b.m('revertedAt', () => {
    const out = new Map();
    for (const x of b.batches.values()) if (x.reverted) for (const id of x.active) out.set(id, Math.max(x.reverted.n, out.get(id) ?? 0));
    return out;
  });
  return last.get(card.id) ?? 0;
}

export const openCards = (b, x) => (x.live ?? []).filter((c) => !inProduct(b).has(c.id) && c.mark !== 'dropped');

const his = (x) => x.by === 'owner' || x.words != null;
const returnedSince = (card, n) => card.returns.some((r) => r.n > n);

// The gaps of an entry the gate holds on, each by a name of its own, with the question whether it is another gap than the one that stood at moment n:
// - work: a card's work in the product. New once it landed again, was returned or reverted, or he dropped its card;
// - card: a card of it still open. New once it was finished or dropped in between and came back;
// - proof: a criterion not proven. New once it was met in between, or its text changed;
// - unnamed: a criterion of a change that no card names. New by the same rule.
function gapsOf(b, x) {
  const out = new Map();
  const there = inProduct(b);
  for (const c of x.landed) out.set(`work ${c.id}`, (n) => there.get(c.id) > n || returnedSince(c, n) || revertedAt(b, c) > n || (c.mark === 'dropped' && c.markN > n && his({ by: c.markBy, words: c.markWords })));
  for (const c of openCards(b, x)) out.set(`card ${c.id}`, (n) => (c.reopenedN ?? 0) > n || returnedSince(c, n) || revertedAt(b, c) > n);
  for (const u of x.unproven ?? []) out.set(`proof ${x.req.id} ${u.text}`, (n) => b.metSince(x.req, u.index, n));
  for (const u of x.unnamed ?? []) out.set(`unnamed ${u.req.id} ${u.c.text}`, (n) => (u.part.what === 'new' ? b.metSince(u.req, u.req.criteria.findIndex((c) => sameWords(c, u.c)), n) : b.aheadMetSince(x.ch, u, n)));
  return out;
}

export const gapNames = (b, x) => [...gapsOf(b, x).keys()];

// a later word of his against the whole of an entry: its requirement returned, put away, taken out of the tree or agreed anew, or a rule that names the
// requirement or one of its cards. A rule with a wider ground speaks of more than this work, and one that only ends another sets nothing, so neither ends his words.
function wordAgainst(b, x, n) {
  const { req } = x;
  if (req && (returnedSince(req, n) || (req.markN ?? 0) > n || (req.demoted?.n ?? 0) > n)) return true;
  if (req && [...b.prunings.values()].some((p) => (p.accepted?.n ?? (p.proposed ? 0 : p.n)) > n && b.prunesCard(p, req))) return true;
  const ids = new Set([req, ...x.landed, ...(x.live ?? [])].filter(Boolean).map((c) => c.id));
  const names = (d) => (d.scope ?? []).some((f) => f.startsWith('card:') && f.slice(5).split(',').some((id) => ids.has(id)));
  const endsOnly = (d) => !!d.overturns && b.decisions.has(d.overturns) && d.text === endingText(b.decisions.get(d.overturns));
  return [...b.decisions.values()].some((d) => !d.pending && !endsOnly(d) && Math.max(d.n, (d.change && b.changes.get(d.change)?.inForce?.n) || 0) > n && his(d) && names(d));
}

// the owner's words since the last release, the latest first
function* wordsSinceRelease(b) {
  const since = lastRelease(b)?.n ?? 0;
  for (const o of [...b.releasedOver].reverse()) {
    if (o.n <= since) return;
    yield o;
  }
}

// The words of his that let an entry out, or null. They cover exactly the gaps that stood open when he said them, each for as long as it stays open without
// a break: a gap that closed and opened again is a new one, whatever its text, and any later word of his against the same work ends them.
export function releasedOver(b, x) {
  let gaps = null;
  for (const o of wordsSinceRelease(b)) {
    const said = o.changes.find((y) => y.key === x.key);
    if (!said) continue;
    gaps ??= gapsOf(b, x);
    if ([...gaps].every(([name, isNew]) => said.gaps.includes(name) && !isNew(o.n)) && !wordAgainst(b, x, o.n)) return o;
  }
  return null;
}

// whether he spoke over an entry since the last release, also when his words cover it no more
export function spokenOver(b, x) {
  return [...wordsSinceRelease(b)].some((o) => o.changes.some((y) => y.key === x.key));
}

export function commitsReleasedOver(b, commits) {
  if (!commits.length) return null;
  for (const o of wordsSinceRelease(b)) if (commits.every((h) => o.commits.includes(h))) return o;
  return null;
}
