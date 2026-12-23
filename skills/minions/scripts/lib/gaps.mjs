import { sameWords } from './rebase.mjs';
import { isMatter } from './door.mjs';
import { metAheadAfter } from './proofs.mjs';
import { changeParts, endingText } from './state.mjs';

// What of the product a release would ship with a gap, and whether the owner's words let that gap out. The gate, its counts and the entries it prints all ask here.

// The one answer to what of a requirement or a change is in the product: where the work of each card stands on the target, and the moment it last got there.
// Every way a card leaves "landed":
// - the owner returns it, or it is put away, deferred, dropped or pruned: the card changes, its commits stay;
// - it is dispatched and lands again: the earlier commits stay under the new ones;
// - its batch is reverted: the commits leave the target, the only way that takes work out, whatever else was said of the card before.
// A card that brought no commit of its own (its work was there already) is in the product as long as the card says it is finished.
export function inProduct(b) {
  return b.m('inProduct', () => {
    const out = new Map();
    const reverted = new Map();
    const put = (map, id, n) => map.set(id, Math.max(n, map.get(id) ?? 0));
    for (const x of b.batches.values()) {
      if (x.reverted) for (const id of x.active) put(reverted, id, x.reverted.n);
      else if (x.landed && !b.broughtNothing(x)) for (const id of x.active) put(out, id, x.landed.n);
    }
    for (const c of b.cards.values()) {
      const word = c.landed ?? (c.mark === 'dropped' ? null : c.done);
      if (word && word.n > (reverted.get(c.id) ?? 0)) put(out, c.id, word.n);
    }
    return out;
  });
}

export const openCards = (b, x) => (x.live ?? []).filter((c) => !inProduct(b).has(c.id) && c.mark !== 'dropped');

const his = (x) => x.by === 'owner' || x.words != null;

// The gaps of an entry the gate holds on, each by a name of its own: a card's work in the product, a card of it still open, a criterion not proven, and a
// criterion of a change that no card names. again: whether the gap closed after moment n, so that the one there now is another one.
function gapsOf(b, x) {
  const at = (req, c) => req.criteria.findIndex((y) => sameWords(y, c));
  const metAgain = (req, index) => (n) => index < 0 || b.metAfter(req, index, n) || b.saidSince(req, index) > n;
  return [
    ...x.landed.map((c) => ({ name: `work ${c.id}`, again: () => false })),
    ...openCards(b, x).map((c) => ({ name: `card ${c.id}`, again: (n) => (c.marks ?? []).some((m) => m.state === 'dropped' && m.n > n) })),
    ...(x.unproven ?? []).map((u) => ({ name: `proof ${x.req.id} ${u.text}`, again: metAgain(x.req, u.index) })),
    ...(x.unnamed ?? []).map((u) => ({ name: `unnamed ${u.req.id} ${u.c.text}`, again: u.part.what === 'new' ? metAgain(u.req, at(u.req, u.c)) : (n) => metAheadAfter(b, x.ch, u, n) })),
  ];
}

// every card whose work an entry was ever about, whatever became of it since: one reverted, dropped or moved elsewhere too
function cardsEver(b, x) {
  const brought = x.ch ? [] : (broughtTo(b).get(x.req.id) ?? []);
  const cards = [...x.landed, ...(x.live ?? []), ...b.cardsOf([...(x.ch ? x.ch.cards : []), ...brought]), ...(x.ch ? [] : b.ledTo(x.req))];
  return [...new Set(cards)].filter((c) => c.kind !== 'requirement' && !isMatter(c));
}

const broughtTo = (b) => b.m('broughtTo', () => {
  const out = new Map();
  for (const x of b.batches.values()) for (const [id, { list }] of x.brought ?? []) for (const { req } of list) out.set(req, [...(out.get(req) ?? []), id]);
  return out;
});

const batchesOf = (b) => b.m('batchesOf', () => {
  const out = new Map();
  for (const x of b.batches.values()) if (x.landed || x.reverted) for (const id of x.active) out.set(id, [...(out.get(id) ?? []), x]);
  return out;
});

// the moments of what was done with the work of a card, and of what he said against it
function actsOnCard(b, card) {
  const batches = batchesOf(b).get(card.id) ?? [];
  // dropping a card says something against work only when that work was in; one the lead tidies away says nothing for him
  const wasIn = (n) => batches.some((x) => x.landed?.n < n && !(x.reverted?.n < n)) || card.finishedN < n;
  return [
    ...card.returns.map((r) => r.n),
    ...batches.flatMap((x) => [x.landed?.n, x.reverted?.n]),
    card.finishedN,
    ...(card.marks ?? []).filter((m) => m.state === 'dropped' && his(m) && wasIn(m.n)).map((m) => m.n),
  ];
}

// every moment a change on its way came into force or was taken back out
const cameIn = (ch) => [...ch.outs.flatMap((o) => [o.n, o.out.n]), ch.inForce?.n];

function actsOnRequirement(b, x) {
  const { req } = x;
  return [
    ...req.returns.map((r) => r.n),
    ...(req.marks ?? []).map((m) => m.n),
    req.demoted?.n,
    ...[...b.prunings.values()].flatMap((p) => (p.cuts?.get(req.id) ?? []).map((y) => y.n)),
    ...[...b.changes.values()].filter((ch) => ch.travels && ch !== x.ch && changeParts(ch).some((p) => p.on === req.id && p.what !== 'rule')).flatMap(cameIn),
  ];
}

// his rules that name the requirement or a card of it. A rule with a wider ground speaks of more than this work, and one that only ends another sets nothing.
function rulesOn(b, ids) {
  const names = (d) => (d.scope ?? []).some((f) => f.startsWith('card:') && f.slice(5).split(',').some((id) => ids.has(id)));
  const endsOnly = (d) => b.decisions.has(d.overturns) && d.text === endingText(b.decisions.get(d.overturns));
  return [...b.decisions.values()].filter((d) => his(d) && names(d) && !endsOnly(d)).flatMap((d) => (b.changes.has(d.change) ? cameIn(b.changes.get(d.change)) : [d.n]));
}

// The last moment something ended his words over the whole of an entry: its work landed or was taken back, he spoke against it, its requirement was returned,
// put away or changed, or a repository its work is in was released. Read from what happened, whatever a card or a requirement reads as now.
function endedAt(b, x) {
  const cards = cardsEver(b, x);
  const ids = new Set([x.req?.id, ...cards.map((c) => c.id)]);
  const releases = [...b.releases.values()].filter((r) => x.landed.some((c) => b.sameRepo(c.repo, r.repo)));
  const rewrites = x.ch ? [...x.ch.rewrites.map((r) => r.n), x.ch.settle?.n] : [];
  const acts = [...cards.flatMap((c) => actsOnCard(b, c)), ...(x.req ? actsOnRequirement(b, x) : []), ...rewrites, ...rulesOn(b, ids), ...releases.map((r) => r.n)];
  return acts.reduce((last, n) => Math.max(last, n ?? 0), 0);
}

// The words of his that let an entry out, or null: they cover it only when they cover every gap of it. They cover a gap that stood open when he said them for as
// long as it stays open without a break, until something ends them. The gate, its counts and the entries it prints read this answer and work out none of their own.
export function releasedOver(b, x) {
  const said = b.releasedOver.flatMap((o) => o.changes.filter((y) => y.key === x.key).map(({ gaps }) => ({ o, gaps })));
  if (!said.length) return null;
  const ended = endedAt(b, x);
  let last = null;
  for (const gap of gapsOf(b, x)) {
    const words = said.findLast(({ gaps }) => gaps.includes(gap.name))?.o;
    if (!words || words.n < ended || gap.again(words.n)) return null;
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

// the commits no card brought are those of the record's own repository, so a release of that one ends his words over them
export function commitsReleasedOver(b, commits) {
  if (!commits.length) return null;
  const released = Math.max(0, ...[...b.releases.values()].filter((r) => b.sameRepo(r.repo, null)).map((r) => r.n));
  return b.releasedOver.findLast((o) => o.n > released && commits.every((h) => o.commits.includes(h))) ?? null;
}
