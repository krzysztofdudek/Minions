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
const repoOf = (x) => x.repo ?? null;

// The gaps of an entry the gate holds on, each by a name of its own: a card's work in the product, a card of it still open, a criterion not proven, and a
// criterion of a change that no card names.
function gapsOf(b, x) {
  const naming = (req, c) => req.criteria.findIndex((y) => sameWords(y, c));
  return [
    ...x.landed.map((card) => ({ name: `work ${card.id}`, card, closed: () => [] })),
    ...openCards(b, x).map((card) => ({ name: `card ${card.id}`, card, open: true, closed: () => [] })),
    ...(x.unproven ?? []).map((u) => ({ name: `proof ${x.req.id} ${u.text}`, req: x.req, c: x.req.criteria[u.index], closed: (from) => b.metMoments(x.req, u.index, from) })),
    ...(x.unnamed ?? []).map((u) => ({ name: `unnamed ${u.req.id} ${u.c.text}`, req: u.req, c: u.c, closed: (from) => (u.part.what === 'new' ? b.metMoments(u.req, naming(u.req, u.c), from) : b.aheadMetMoments(x.ch, u, from)) })),
  ];
}

// every moment a change on its way came into force or was taken back out
const cameIn = (ch) => [...(ch.outs ?? []).flatMap((o) => [o.n, o.out.n]), ...(ch.inForce ? [ch.inForce.n] : [])];

function prunedAt(b, p) {
  const ch = p.change ? b.changes.get(p.change) : null;
  return (ch ? cameIn(ch) : p.accepted ? [p.accepted.n] : p.proposal ? [] : [p.n]).map((n) => ({ n, what: 'out of scope' }));
}

// what became of the work of a card, in the acts themselves: whatever it is marked or reads as now, none of them is undone by a later one
function actsOnCard(b, { card, open }) {
  const out = card.returns.map((r) => ({ n: r.n, what: 'returned' }));
  for (const x of b.batches.values()) {
    if (!x.active.includes(card.id)) continue;
    if (x.landed) out.push({ n: x.landed.n, what: 'landed' });
    if (x.reverted) out.push({ n: x.reverted.n, what: 'reverted' });
  }
  if (card.finishedN) out.push({ n: card.finishedN, what: 'finished' });
  // an open card that is dropped is no gap any more; dropping one whose work is in says something of the work only when he says it
  for (const m of card.marks ?? []) if (m.state === 'dropped' && (open || his(m))) out.push({ n: m.n, what: 'dropped' });
  for (const p of b.prunings.values()) if (p.on === card.id) out.push(...prunedAt(b, p));
  return out;
}

function actsOnText(b, { req, c }) {
  const out = [{ n: b.saidSince(req, req.criteria.findIndex((y) => sameWords(y, c))), what: 'worded' }];
  for (const t of req.reworded ?? []) if (sameWords(t.c, c)) out.push({ n: t.n, what: 'worded' });
  return out;
}

// What was said and done about the whole of an entry: its requirement returned, marked, taken out of the tree or changed, a rule of his that names it or one
// of its cards, and a release of a repository its work is in. A rule with a wider ground speaks of more than this work, one that only ends another sets
// nothing, and a release of another repository ships none of it.
function actsOnEntry(b, x, { version = null } = {}) {
  const { req } = x;
  const out = [];
  if (req) {
    for (const r of req.returns) out.push({ n: r.n, what: 'returned' });
    for (const m of req.marks ?? []) out.push({ n: m.n, what: 'marked' });
    if (req.demoted) out.push({ n: req.demoted.n, what: 'marked' });
    for (const p of b.prunings.values()) if (b.prunesCard(p, req)) out.push(...prunedAt(b, p));
    for (const ch of b.changes.values()) if (ch.travels && ch !== x.ch && b.changesText(ch, req)) out.push(...cameIn(ch).map((n) => ({ n, what: 'changed' })));
  }
  const ids = new Set([req, ...x.landed, ...(x.live ?? [])].filter(Boolean).map((c) => c.id));
  for (const d of b.decisions.values()) {
    const old = d.overturns ? b.decisions.get(d.overturns) : null;
    if (!his(d) || (old && d.text === endingText(old))) continue;
    if (!(d.scope ?? []).some((f) => f.startsWith('card:') && f.slice(5).split(',').some((id) => ids.has(id)))) continue;
    const ch = d.change ? b.changes.get(d.change) : null;
    out.push(...(ch ? cameIn(ch) : [d.n]).map((n) => ({ n, what: 'ruled' })));
  }
  const repos = new Set(x.landed.map(repoOf));
  for (const r of b.releases.values()) if (repos.has(repoOf(r)) && r.version !== version) out.push({ n: r.n, what: 'released' });
  return out;
}

const inOrder = (list) => list.sort((p, q) => p.n - q.n || !!q.words - !!p.words);

// Everything that matters to one gap, in the order it happened: his words over it, and each act that ends them. A gap is closed at every moment its proof
// stood, so one that closed and opened again has such a moment between.
function momentsOf(b, x, gap, whole) {
  const words = b.releasedOver.filter((o) => o.changes.some((y) => y.key === x.key && y.gaps.includes(gap.name))).map((o) => ({ n: o.n, what: 'words', words: o }));
  if (!words.length) return [];
  const acts = [...(gap.card ? actsOnCard(b, gap) : actsOnText(b, gap)), ...whole];
  return inOrder([...words, ...acts, ...gap.closed(words[0].n).map((n) => ({ n, what: 'closed' }))]);
}

// the words of his that cover a gap now: the last ones nothing came after that ends them
const covering = (moments) => (moments.at(-1)?.words ? moments.at(-1).words : null);

// The words of his that let an entry out, or null: they cover it only when they cover every gap of it. The gate, its counts, the entries it prints and the
// release note read this answer and work out none of their own. version: the release being written again, which ends no words said for it.
export function releasedOver(b, x, opts = {}) {
  if (!b.releasedOver.some((o) => o.changes.some((y) => y.key === x.key))) return null;
  const whole = actsOnEntry(b, x, opts);
  let last = null;
  for (const gap of gapsOf(b, x)) {
    const words = covering(momentsOf(b, x, gap, whole));
    if (!words) return null;
    if (!last || words.n > last.n) last = words;
  }
  return last;
}

// what his words over these entries let out, as the record keeps it: a requirement half landed and not proven is one item under one key
export function wordsOver(b, entries) {
  const items = new Map();
  for (const x of entries) {
    const item = items.get(x.key) ?? { key: x.key, gaps: [] };
    item.gaps = [...new Set([...item.gaps, ...gapsOf(b, x).map((gap) => gap.name)])];
    items.set(x.key, item);
  }
  return [...items.values()];
}

// whether he spoke over an entry since its work was last released, also when his words cover it no more
export function spokenOver(b, x, opts = {}) {
  const released = Math.max(0, ...actsOnEntry(b, x, opts).filter((a) => a.what === 'released').map((a) => a.n));
  return b.releasedOver.some((o) => o.n > released && o.changes.some((y) => y.key === x.key));
}

// the commits no card brought are those of the record's own repository, so a release of that one ends his words over them
export function commitsReleasedOver(b, commits) {
  if (!commits.length) return null;
  const released = lastRelease(b)?.n ?? 0;
  return b.releasedOver.findLast((o) => o.n > released && commits.every((h) => o.commits.includes(h))) ?? null;
}
