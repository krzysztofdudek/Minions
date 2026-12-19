import { changeCards, changeParts, fold } from './state.mjs';
import { doorOn, exempt, unbacked, nearestRequirements } from './door.mjs';
import { tenseOf } from './tree.mjs';
import { canBack } from './backing.mjs';
import { partText } from './changes.mjs';
import { cut, plural } from './util.mjs';

// What a release would ship that no text in force describes, read from the record at the gate and at the release. A change is either one that
// travels with cards (C<n>) or a requirement agreed with the cards cut to build it, which keeps its own number as its name. Only landings made
// after the rule that work stands under a requirement took hold count, so the first release under it can go out.

const workIn = (c) => !!(c.landed || c.done);
const workN = (c) => c.landed?.n ?? c.done?.n ?? 0;
const byNo = (x, y) => (typeof x.no === 'number' && typeof y.no === 'number' ? x.no - y.no : String(x.no).localeCompare(String(y.no)));

// the last release of a repository, other than the version written again
export function lastRelease(b, repo = null, version = null) {
  let last = null;
  for (const r of b.releases.values()) if ((r.repo ?? null) === (repo ?? null) && r.version !== version && (!last || r.n > last.n)) last = r;
  return last;
}

const afterRule = (b, cards) => !!b.doorStart && cards.some((c) => workN(c) > b.doorStart.n);

// the cards a requirement agreed with its cards is built by, when no change that travels with cards brings it; a card of such a change builds that change
function buildingCards(b, r, inChanges) {
  if (r.kind !== 'requirement' || !r.accepted || r.mark || !r.criteria.length || b.holdsOthers(r) || !canBack(b, r)) return null;
  if (b.onItsWay(r).some((w) => w.part?.what === 'new')) return null;
  const s = b.requirementState(r);
  if (s.delivered && s.by === 'tick') return null;
  const cards = s.cut.filter((c) => c.kind !== 'requirement' && !inChanges.has(c.id) && tenseOf(b, c, r) === 'builds').sort(byNo);
  return cards.length ? { cards, finished: ownCut(b, r) } : null;
}

const travellingCards = (b) => new Set([...b.changes.values()].filter((ch) => ch.travels && !ch.dropped && !ch.applied).flatMap((ch) => ch.cards));

// A requirement's own text is in force once the product does what it says: agreed, not pruned or stale, not a new requirement still on its way,
// and delivered, a holder of others, or cut with cutting finished and each card that builds it landed.
export function textInForce(b, r, inChanges = travellingCards(b)) {
  if (r.kind !== 'requirement' || !r.accepted || r.mark) return false;
  const stage = b.requirementStage(r);
  if (['pruned', 'proposed', 'stale'].includes(stage)) return false;
  if (b.onItsWay(r).some((w) => w.part?.what === 'new')) return false;
  if (stage === 'delivered' || b.holdsOthers(r)) return true;
  if (!ownCut(b, r)) return false;
  const x = buildingCards(b, r, inChanges);
  return !x || x.cards.every(workIn);
}

export function inForceTest(b) {
  const inChanges = travellingCards(b);
  const seen = new Map();
  return (r) => (seen.has(r.id) ? seen.get(r.id) : seen.set(r.id, textInForce(b, r, inChanges)).get(r.id));
}

// a change that came into force takes over the moment cutting finished; the requirement's own cutting finished when the first of them found it
function ownCut(b, r) {
  const turned = b.travellingOn(r).filter((ch) => ch.inForce && ch.was?.reqs?.has(r.id)).sort((x, y) => x.inForce.n - y.inForce.n);
  return turned.length ? turned[0].was.reqs.get(r.id).cutDone ?? r.cutDone ?? null : r.cutDone ?? null;
}

// every change and how far its cards are: the cards it lives by, those in the product, and the moment it came into force when it has
function changes(b) {
  const out = [];
  for (const ch of b.changes.values()) {
    if (!ch.travels || ch.dropped || ch.applied) continue;
    const { live, landed } = changeCards(b, ch);
    out.push({ key: `C:${ch.id}`, label: `C${ch.no}`, ch, req: b.cards.get(ch.on) ?? null, live, landed, inForce: ch.inForce ? ch.inForce.n : null, finished: !!ch.cut });
  }
  const inChanges = travellingCards(b);
  for (const r of b.cards.values()) {
    const x = buildingCards(b, r, inChanges);
    if (!x) continue;
    const landed = x.cards.filter(workIn);
    const whole = !!x.finished && landed.length === x.cards.length;
    out.push({ key: `R:${r.id}`, label: `requirement ${r.no}`, ch: null, req: r, live: x.cards, landed, inForce: whole ? Math.max(x.finished.n, ...landed.map(workN)) : null, finished: !!x.finished });
  }
  return out;
}

const inScopeOf = (inScope) => (x) => x.live.some(inScope) || (!!x.req && inScope(x.req));

// a change with some of its cards in the product and its text not in force yet: the release would ship behaviour no text in force describes
export function partlyLanded(b, inScope = () => true) {
  return changes(b).filter((x) => x.inForce == null && x.landed.length && afterRule(b, x.landed) && inScopeOf(inScope)(x));
}

// the owner's words since the last release that release over a change as it stands: none of its cards came into the product after them
export function releasedOver(b, x) {
  const since = lastRelease(b)?.n ?? 0;
  for (const o of [...b.releasedOver].reverse()) {
    if (o.n <= since) break;
    const c = o.changes.find((y) => y.key === x.key);
    if (c && x.landed.every((card) => c.landed.includes(card.id))) return o;
  }
  return null;
}

const cardText = (c) => `${c.no} (${cut(c.title, 50)})`;

function changeTitle(b, x) {
  if (!x.ch) return `${x.label} (${cut(x.req.title, 60)})`;
  return `${x.label} (${cut(partText(b, { what: x.ch.what, on: x.ch.on, set: x.ch.set }), 70)})`;
}

export function partlyLine(b, x) {
  const left = x.live.filter((c) => !workIn(c));
  return `${changeTitle(b, x)} · being changed, ${x.landed.length} of ${x.live.length} card${x.live.length === 1 ? '' : 's'} landed${x.finished ? '' : ', cutting not finished'} · in the product: ${x.landed.map(cardText).join(', ')}${left.length ? ` · waits for ${left.map((c) => c.no).join(' ')}` : ''}`;
}

// landed work with nothing behind it: a card that landed after the rule took hold, not released yet, with no agreed requirement that can back it;
// a card under a change partly landed is named with that change, not here
export function landedUnbackedWork(b, inScope = () => true) {
  if (!b.doorStart || !doorOn(b)) return [];
  const partly = new Set(partlyLanded(b, inScope).flatMap((x) => x.live.map((c) => c.id)));
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement' && c.mark !== 'dropped' && !exempt(c) && c.landed && c.landed.n > b.doorStart.n && !c.released && inScope(c) && !partly.has(c.id) && unbacked(b, c, { light: true })).sort(byNo);
}

// the entries of the two lists split by the ratchet: those a landing opened after the rule took hold hold the release, the older ones refuse nothing
export function splitOutside(b, entries) {
  const start = b.doorStart;
  const taken = b.outsideTaken;
  const fresh = (e) => {
    if (!start) return false;
    if (e.opened === null) return false;
    if (e.opened === undefined) return !!taken && (taken.n ?? 0) > start.n;
    return (e.opened.n ?? 0) > start.n;
  };
  return { fresh: entries.filter(fresh), older: entries.filter((e) => !fresh(e)) };
}

export function olderTrend(b, count) {
  const parts = [`${count} now`];
  const rel = lastRelease(b);
  if (rel?.outsideOld != null) parts.push(`${rel.outsideOld} at ${rel.version}`);
  if (b.doorStart?.outsideOld != null) parts.push(`${b.doorStart.outsideOld} when the rule took hold on ${b.doorStart.at.slice(0, 10)}`);
  return parts.join(' · ');
}

// The note: the changes that came into force since the last release, each with the cards that brought it, and the parts of a change partly
// landed that his words released over.
export function releaseNote(b, { version = null, repo = null } = {}) {
  const last = lastRelease(b, repo, version);
  const since = last?.n ?? 0;
  const all = changes(b).filter((x) => (x.req?.repo ?? null) === (repo ?? null));
  const inForce = all.filter((x) => x.inForce != null && x.inForce > since).sort((x, y) => x.inForce - y.inForce);
  const over = all.filter((x) => x.inForce == null && x.landed.length && releasedOver(b, x));
  return {
    since: last?.version ?? null,
    changes: inForce.map((x) => ({ x, cards: x.live.filter(workIn) })),
    partly: over.map((x) => ({ x, cards: x.landed })),
  };
}

export function noteLines(b, note) {
  const out = [];
  const label = (x) => changeTitle(b, x);
  const cards = (list) => list.map((card) => `    ${card.no} · ${cut(card.title, 70)}`);
  out.push(`came into force since ${note.since ?? 'the start'}: ${note.changes.length ? plural(note.changes.length, 'change') : 'nothing'}`);
  for (const y of note.changes) out.push(`  ${label(y.x)}${y.x.req?.plain ? `: ${y.x.req.plain}` : ''}`, ...cards(y.cards));
  if (note.partly.length) {
    out.push(`partly landed, released over by the owner's words: ${plural(note.partly.length, 'change')}; the earlier text stays in force, and only these parts are in the product`);
    for (const y of note.partly) out.push(`  ${label(y.x)} · ${y.x.landed.length} of ${y.x.live.length} landed`, ...cards(y.cards));
  }
  return out;
}

export function noteJson(b, note) {
  const change = (y) => ({ change: y.x.ch ? `C${y.x.ch.no}` : null, requirement: y.x.req?.no ?? null, title: y.x.req?.title ?? null, plain: y.x.req?.plain ?? null, landed: y.x.landed.length, of: y.x.live.length, cards: y.cards.map((card) => card.no) });
  return { since: note.since, changes: note.changes.map(change), partly: note.partly.map(change) };
}

// A version's section of the changelog is made from the leaves of the requirement tree, never from cards: each leaf that a card landed since the
// last version brought gives one line, in Added when it was not delivered at that version, in Changed when it was delivered under an earlier agreed
// text, in Fixed when it was delivered and a defect brought it; each leaf retired since gives one in Removed. The board as it stood at the last
// version is folded again from the record up to that release.
const isLeaf = (b, r) => r.kind === 'requirement' && !b.holdsOthers(r);
const retired = (b, r) => r.mark === 'dropped' || b.prunedBy(r).length > 0;
const deliveredOn = (b, r) => !!r && isLeaf(b, r) && !!r.accepted && !retired(b, r) && b.requirementState(r).delivered;

function boardAt(b, events, n) {
  if (!n) return null;
  const past = fold(events.filter((e) => e.n <= n));
  past.oracle = b.oracle;
  past.landing = b.landing;
  return past;
}

// the leaves a card serves: those it came from, and those a change it travels with adds or changes
function leavesOf(b, card) {
  const out = new Map();
  for (const r of nearestRequirements(b, card)) out.set(r.id, r);
  for (const ch of b.changes.values()) {
    if (!ch.travels || ch.dropped || !ch.cards.includes(card.id)) continue;
    for (const p of changeParts(ch)) {
      const r = (p.what === 'new' || p.what === 'edit') && b.cards.get(p.on);
      if (r) out.set(r.id, r);
    }
  }
  return [...out.values()].filter((r) => isLeaf(b, r));
}

// a line of the changelog names no card and no board label: a title that ends in the numbers of cards, or holds a label, is written without them
export function leafLine(b, r) {
  const nos = new Set([...b.cards.values()].map((c) => String(c.no)));
  const words = r.title.replace(/\b[BCDPV]\d+\b/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  while (words.length > 1 && nos.has(words.at(-1))) words.pop();
  return words.join(' ');
}

export function leafEntries(b, events, { version = null, repo = null } = {}) {
  const last = lastRelease(b, repo, version);
  const since = last?.n ?? 0;
  const past = boardAt(b, events, since);
  const inForce = inForceTest(b);
  const brought = new Map();
  for (const c of b.cards.values()) {
    if (c.kind === 'requirement' || c.mark === 'dropped' || !workIn(c) || workN(c) <= since || (c.repo ?? null) !== (repo ?? null)) continue;
    for (const r of leavesOf(b, c)) {
      if (!r.accepted || retired(b, r) || !inForce(r)) continue;
      if (!brought.has(r.id)) brought.set(r.id, { leaf: r, cards: [] });
      brought.get(r.id).cards.push(c);
    }
  }
  const out = [];
  for (const { leaf, cards } of brought.values()) {
    const was = past?.cards.get(leaf.id) ?? null;
    const group = !deliveredOn(past, was) ? 'added' : was.agreed?.text !== leaf.agreed?.text ? 'changed' : cards.some((c) => c.kind === 'defect') ? 'fixed' : null;
    if (group) out.push({ group, line: leafLine(b, leaf), leaf, cards: cards.sort(byNo) });
  }
  if (past) {
    for (const r of b.cards.values()) {
      if (r.kind !== 'requirement' || !retired(b, r) || (r.repo ?? null) !== (repo ?? null)) continue;
      if (deliveredOn(past, past.cards.get(r.id))) out.push({ group: 'removed', line: leafLine(b, r), leaf: r, cards: [] });
    }
  }
  return out.sort((x, y) => byNo(x.leaf, y.leaf));
}

export function entryText(x) {
  return `${x.leaf.no} · ${x.group} · ${x.line}${x.cards.length ? ` · by ${x.cards.map((c) => c.no).join(' ')}` : ''}`;
}
