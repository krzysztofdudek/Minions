import { sameWords } from './rebase.mjs';
import { changeWaits, endingText } from './state.mjs';

// What of the product a release would ship with a gap, and whether the owner's words let that gap out. With his words the board keeps the list of the gaps he
// was shown, each as he saw it. The gate holds on every gap that does not stand on the list exactly so: another text, other tests, another reason or another
// landing make it another gap. A gap leaves the list in the write that closes it, so one that opens again is a new one, and nobody works out when it opened.

// The one answer to what of a requirement or a change is in the product: where the work of each card stands on the target, and the landing that last brought it.
// Every way a card leaves "landed":
// - the owner returns it, or it is put away, deferred, dropped or pruned: the card changes, its commits stay;
// - it is dispatched and lands again: the earlier commits stay under the new ones;
// - its batch is reverted: the commits leave the target, the only way that takes work out, whatever else was said of the card before.
// A card that brought no commit of its own (its work was there already) is in the product as long as the card says it is finished.
export function inProduct(b) {
  return b.m('inProduct', () => {
    const out = new Map();
    const reverted = new Map();
    const put = (id, n, batch) => { if (!(out.get(id)?.n > n)) out.set(id, { n, batch }); };
    for (const x of b.batches.values()) {
      if (x.reverted) for (const id of x.active) reverted.set(id, Math.max(x.reverted.n, reverted.get(id) ?? 0));
      else if (x.landed && !b.broughtNothing(x)) for (const id of x.active) put(id, x.landed.n, x.id);
    }
    for (const c of b.cards.values()) {
      const word = c.landed ?? (c.mark === 'dropped' ? null : c.done);
      if (word && word.n > (reverted.get(c.id) ?? 0)) put(c.id, word.n, word.batch ?? null);
    }
    return out;
  });
}

export const openCards = (b, x) => (x.live ?? []).filter((c) => !inProduct(b).has(c.id) && c.mark !== 'dropped');

function whyResult({ c, named, tests, untested }) {
  if (c.by === 'see') return 'a look by someone else';
  if (c.by === 'owner') return 'your tick';
  if (named?.broken || (tests ?? []).some((p) => p.last && p.last.exit !== 0)) return 'its result fails on the target';
  return untested ? 'no result is named on it' : 'no green result on the target';
}

// Everything a criterion that is not met lacks, told by itself alone: each open defect, and what its results lack. Each is a gap of its own, so words over
// one let out nothing that comes after them. The gap names a defect by its id: its number changes when a shared board gives it one, and it is only printed.
// A criterion of a card he sent back lacks its landing whatever its results say, so his words are the reason he is told. The gap itself stays the one of its
// result: his words over it still hold once that card is put away
const returnedWhy = (card) => {
  const back = card.returns.at(-1);
  return `${back?.by === 'owner' || back?.words ? 'you' : 'the lead'} sent its card back: "${back?.words ?? back?.why ?? ''}"`;
};

const lacksOf = (item) => [...(item.defects ?? []).map((d) => ({ defect: d })), ...(!item.defects || item.lacksResult ? [{ why: whyResult(item) }] : [])];

export const whyUnproven = (item) => (item.held ? returnedWhy(item.held) : lacksOf(item).map((x) => x.why ?? `defect ${x.defect.no} is open on it`).join(', and '));

const testsOn = (named, probes = []) => ({ check: named?.check ?? null, tests: named?.every ? 'every' : named?.tests ?? [], probes: probes.map((p) => p.id) });

const proofGaps = (b, req, item) => {
  const gap = { kind: 'proof', req: req.id, text: item.c.text, ...testsOn(req.named?.[item.index], b.testsOf(req, item.index)) };
  return lacksOf(item).map((x) => ({ ...gap, ...(x.defect ? { defect: x.defect.id } : { why: x.why }) }));
};

function unnamedGap(b, ch, { req, part, c }) {
  const named = part.what === 'new' ? req.named?.[req.criteria.findIndex((y) => sameWords(y, c))] : ch.ahead.find((y) => y.on === req.id && sameWords(y.c, c))?.named;
  return { kind: 'unnamed', req: req.id, text: c.text, ...testsOn(named) };
}

// The gaps of a change half landed or of a requirement not proven, each as he is shown it: a card's work in the product, a card of it still open, a criterion
// not proven, and a criterion of a change that no card names. Only heldEntries asks for them (shipping.mjs): what the gate holds on, what he is shown, what is
// kept with his words and what is looked up on the list are the gaps of its entries.
export function gapsOf(b, x) {
  const there = inProduct(b);
  return [
    ...x.landed.map((c) => ({ kind: 'work', card: c.id, batch: there.get(c.id).batch })),
    ...openCards(b, x).map((c) => ({ kind: 'card', card: c.id })),
    ...(x.unproven ?? []).flatMap((u) => proofGaps(b, x.req, b.ownProof(x.req).items[u.index])),
    ...(x.unnamed ?? []).map((u) => unnamedGap(b, x.ch, u)),
  ];
}

const asSeen = (gap) => JSON.stringify(gap);

// what his words over these entries let out, as the record keeps it: the gaps by the change or the requirement they are of
export function wordsOver(entries) {
  const lists = new Map();
  for (const x of entries) for (const { key, gaps } of x.of) lists.set(key, new Map([...(lists.get(key) ?? []), ...gaps.map((gap) => [asSeen(gap), gap])]));
  return [...lists].map(([key, list]) => ({ key, gaps: [...list.values()] }));
}

// one gap can stand under a change and under a requirement, and never changes
const asShown = (gap) => Object.freeze({ ...gap, ...Object.fromEntries(['tests', 'probes'].filter((k) => Array.isArray(gap[k])).map((k) => [k, Object.freeze([...gap[k]])])) });

export function takeWords(b, { changes = [], commits = [], ...e }) {
  const words = Object.freeze({ by: e.by, words: e.words ?? null, n: e.n, at: e.at });
  for (const { key, gaps = [] } of changes) {
    const list = b.letOut.get(key) ?? b.letOut.set(key, new Map()).get(key);
    for (const gap of gaps) list.set(asSeen(gap), { gap: asShown(gap), words });
  }
  for (const commit of commits) b.commitsLetOut.set(commit, words);
}

const lastOf = (said) => (!said.length || said.includes(null) ? null : said.reduce((last, words) => (words.n > last.n ? words : last)));

// the words of his that let an entry out, or null: every gap of it has to stand on the list as he saw it
export const releasedOver = (b, of) => lastOf(of.flatMap(({ key, gaps }) => gaps.map((gap) => b.letOut.get(key)?.get(asSeen(gap))?.words ?? null)));

export const commitsReleasedOver = (b, commits) => lastOf(commits.map((h) => b.commitsLetOut.get(h) ?? null));

const his = (x) => x.by === 'owner' || x.words != null;

// whether a rule of his that names one of these begins to hold with this write. A rule with a wider ground speaks of more than this work, and one that only ends
// another sets nothing.
function rulesOn(b, e, ids) {
  const now = e.do === 'decision' && !e.change ? [b.decisions.get(e.id)] : [...b.changes.values()].filter((ch) => ch.inForce?.n === e.n).flatMap((ch) => ch.was.rules.map((x) => b.decisions.get(x.decision)));
  const names = (d) => (d.scope ?? []).some((f) => f.startsWith('card:') && f.slice(5).split(',').some((id) => ids(id)));
  return now.some((d) => d && his(d) && names(d) && !(b.decisions.has(d.overturns) && d.text === endingText(b.decisions.get(d.overturns))));
}

// Whether this write ends his words over a whole entry: work of a card of it lands or is taken back, he speaks against it, its requirement is returned, put away or
// taken out of scope, or a repository its work is in is released.
function ends(b, e, { req, ch, list }) {
  const works = [...list.values()].flatMap(({ gap }) => (gap.kind === 'work' ? [b.cards.get(gap.card)] : []));
  const batch = b.batches.get(e.batch);
  const itsCard = (id) => (ch ? ch.cards.includes(id) : !!b.cards.get(id)?.from_cards.includes(req.id) || !!batch?.brought?.get(id)?.list.some((y) => y.req === req.id));
  const named = [e.card, ...(Array.isArray(e.cards) ? e.cards : [])];
  if (ch?.inForce || ch?.dropped) return true;
  // he chose to take back out what landed of it
  if (ch?.settle?.way === 'revert' && ch.settle.n === e.n) return true;
  if ([...b.prunings.values()].some((p) => p.cuts?.get(req.id)?.at(-1)?.n === e.n)) return true;
  if (rulesOn(b, e, (id) => id === req.id || itsCard(id))) return true;
  switch (e.do) {
    case 'batch.land':
    case 'batch.revert': return !!batch?.cards.some(itsCard);
    case 'card.done': return named.some((id) => itsCard(id) && !b.cards.get(id).landed);
    case 'card.return': return named.includes(req.id) || named.some(itsCard);
    case 'card.demote': return named.includes(req.id);
    // a card the lead tidies away says nothing for him
    case 'card.mark': return named.includes(req.id) || (e.state === 'dropped' && his(e) && works.some((c) => named.includes(c.id)));
    case 'release': return works.some((c) => b.sameRepo(c.repoGiven, e.repo));
    default: return false;
  }
}

const keepOnly = (list, stands) => { for (const [seen, { gap }] of list) if (!stands(gap, seen)) list.delete(seen); };

// Takes off the list what this write closed. moved: a write that can turn a change on its way.
export function keepWords(b, e, moved) {
  if (e.do === 'release' && b.sameRepo(e.repo, null)) b.commitsLetOut.clear();
  for (const [key, list] of b.letOut) {
    const ch = key.startsWith('C:') ? b.changes.get(key.slice(2)) : null;
    const req = b.cards.get(ch ? ch.on : key.slice(2));
    if (ends(b, e, { req, ch, list })) {
      b.letOut.delete(key);
      continue;
    }
    const unnamed = ch && (moved || e.do === 'config') ? new Set(changeWaits(b, ch).lacking.map((x) => asSeen(unnamedGap(b, ch, x)))) : null;
    keepOnly(list, (gap, seen) => {
      if (gap.kind === 'unnamed') return !unnamed || unnamed.has(seen);
      const card = gap.kind === 'card' ? b.cards.get(gap.card) : null;
      return !card || (card.mark !== 'dropped' && (ch ? ch.cards : card.from_cards).includes(ch ? card.id : req.id));
    });
  }
}

// the same for the criteria of a requirement that may read otherwise after this write; met: which of them are met
export function keepUnproven(b, req, own, met) {
  const list = b.letOut.get(`R:${req.id}`);
  if (!list) return;
  const now = new Set(own.items.filter((x) => !met[x.index]).flatMap((x) => proofGaps(b, req, x)).map(asSeen));
  keepOnly(list, (gap, seen) => gap.kind !== 'proof' || now.has(seen));
}
