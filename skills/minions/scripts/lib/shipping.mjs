import { changeCards, changeParts, fold, partOn } from './state.mjs';
import { doorOn, exempt, isMatter, unbacked, nearestRequirements } from './door.mjs';
import { tenseOf, linkN } from './tree.mjs';
import { canBack } from './backing.mjs';
import { partText } from './changes.mjs';
import { boardNumbers } from './description.mjs';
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
  const cards = s.cut.filter((c) => c.kind !== 'requirement' && !isMatter(c) && !inChanges.has(c.id) && tenseOf(b, c, r) === 'builds').sort(byNo);
  return cards.length ? { cards, finished: ownCut(b, r) ?? b.provenWith(r, s.cut.filter((c) => c.kind === 'requirement' || cards.includes(c))) } : null;
}

const travellingCards = (b) => new Set([...b.changes.values()].filter((ch) => ch.travels && !ch.dropped && !ch.applied).flatMap((ch) => ch.cards));

// A requirement's own text is in force once the product does what it says: agreed, not pruned or stale, not a new requirement still on its way,
// and delivered, a holder of others, proven before a card came under it to restore it, or cut with cutting finished and each card that builds it landed.
export function textInForce(b, r, inChanges = travellingCards(b)) {
  if (r.kind !== 'requirement' || !r.accepted || r.mark) return false;
  const stage = b.requirementStage(r);
  if (['pruned', 'proposed', 'stale'].includes(stage)) return false;
  if (b.onItsWay(r).some((w) => w.part?.what === 'new')) return false;
  if (stage === 'delivered' || b.holdsOthers(r)) return true;
  const x = buildingCards(b, r, inChanges);
  if (!ownCut(b, r) && !b.requirementState(r).cut.some((c) => c.kind !== 'requirement' && tenseOf(b, c, r) === 'restores')) return false;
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
  // a requirement about the form of the code gives the note no line, and a release names it among those it left out
  const unmarked = (list) => list.filter((x) => !x.req?.form);
  return {
    since: last?.version ?? null,
    changes: unmarked(inForce).map((x) => ({ x, cards: x.live.filter(workIn) })),
    partly: unmarked(over).map((x) => ({ x, cards: x.landed })),
    left: [...inForce, ...over].filter((x) => x.req?.form).map((x) => x.req),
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

// A version's section of the changelog is made from the leaves of the requirement tree, never from cards.
const isLeaf = (b, r) => r.kind === 'requirement' && !b.holdsOthers(r);
const retired = (b, r) => r.mark === 'dropped' || b.prunedBy(r).length > 0;

function boardAt(b, events, n) {
  const past = fold(events.filter((e) => e.n <= n));
  past.oracle = b.oracle;
  past.landing = b.landing;
  return past;
}

const editsInForce = (b, r) => b.travellingOn(r).filter((ch) => ch.inForce && partOn(ch, r).what === 'edit');

// the leaves a card serves: those it came from, and those a change it travels with brings or edits; a matter serves none, whatever it came from
function leavesOf(b, card) {
  if (isMatter(card)) return [];
  const changed = [...b.changes.values()].filter((ch) => ch.travels && !ch.dropped && ch.cards.includes(card.id))
    .flatMap((ch) => changeParts(ch)).filter((p) => p.what === 'new' || p.what === 'edit').map((p) => b.cards.get(p.on)).filter(Boolean);
  return [...new Set([...nearestRequirements(b, card), ...changed])].filter((r) => isLeaf(b, r));
}

// every card that serves a leaf, the dropped ones too
function servedBy(b) {
  const out = new Map();
  for (const c of b.cards.values()) if (c.kind !== 'requirement') for (const r of leavesOf(b, c)) out.set(r.id, [...(out.get(r.id) ?? []), c]);
  return (r) => out.get(r.id) ?? [];
}

// the moment cutting a leaf finished, whatever edits of its wording alone came after
function cutFinished(b, r) {
  let n = ownCut(b, r)?.n ?? null;
  for (const s of [...(r.cuts ?? [])].reverse()) {
    if (n != null && s.n >= n) continue;
    if (!s.worded) break;
    n = s.n;
  }
  return n;
}

// A requirement written down after the product already did what it says has its cutting finished before any card comes under it, so a card that
// comes later repairs it and never makes it new. A card cut before that moment and dropped for another way leaves the building to the later one.
function buildsFirst(b, r, card, served) {
  if (editsInForce(b, r).some((ch) => ch.cards.includes(card.id))) return false;
  const at = linkN(card, r);
  if (r.tickedDelivered && r.tickedDelivered.n < at) return false;
  const finished = cutFinished(b, r);
  if (finished == null && tenseOf(b, card, r) === 'restores') return false;
  return finished == null || served(r).some((c) => linkN(c, r) <= finished);
}

// a moment in a stretch of finished cutting when every card cut from the leaf by then was in the product
function wholeIn(b, r, { n, until }) {
  const cards = b.requirementState(r).cut.filter((c) => c.kind !== 'requirement');
  return [n, ...cards.filter(workIn).map(workN)].some((m) => {
    const cut = cards.filter((c) => linkN(c, r) <= m);
    return m >= n && m < until && cut.length > 0 && cut.every((c) => workIn(c) && workN(c) <= m);
  });
}

// An edit of a leaf's title or line for the owner alone changes the line and not what the product does. Work cut since the edit counts as more to build.
function standsReworded(b, r) {
  const last = r.cutDone ? null : r.cuts?.at(-1);
  if (!last?.worded || !r.accepted || r.mark) return false;
  const s = b.requirementState(r);
  if (s.changed || b.requirementStage(r) !== 'agreed' || b.onItsWay(r).some((w) => w.part?.what === 'new')) return false;
  return wholeIn(b, r, { n: last.n, until: Infinity }) && s.cut.every((c) => c.kind === 'defect' || linkN(c, r) <= last.until || workIn(c));
}

// The text of a leaf the product did at one moment of the record, null when the leaf was not in it. An open defect, a later edit or cutting opened
// again takes nothing out of the product; a leaf whose cards were all dropped never came into it.
function productText(b, r, inForce, served) {
  if (!r?.accepted || !isLeaf(b, r) || retired(b, r)) return null;
  const now = r.agreed?.text ?? '';
  if (b.requirementState(r).delivered || standsReworded(b, r)) return now;
  if (inForce(r) && (served(r).some(workIn) || !served(r).some((c) => c.mark === 'dropped'))) return now;
  const stretches = [...(r.cuts ?? []), ...(r.cutDone ? [{ n: r.cutDone.n, until: Infinity, text: now }] : [])];
  return stretches.reverse().find((s) => wholeIn(b, r, s))?.text ?? null;
}

// a title that names a card or a label of the board is written without it; a bare number at its end may count something, so it goes only when a card
// with that number serves the leaf
export function leafLine(b, r) {
  let text = r.title;
  for (const said of boardNumbers(text, b)) text = text.replace(said, '');
  const words = text.split(/\s+/).filter(Boolean);
  const serves = (c) => !!c && (c.id === r.id || leavesOf(b, c).includes(r));
  while (words.length > 1 && /^\d+$/.test(words.at(-1)) && serves(b.cardOf(words.at(-1)))) words.pop();
  return words.join(' ').replace(/\(\s*\)/g, '').replace(/\s+([,;:.)])/g, '$1').replace(/[\s,;:·]+$/, '').trim();
}

// the lines of a version's section: a leaf about the form of the code gives none, whichever way it changed
export function leafEntries(b, events, opts = {}) {
  return allLeafEntries(b, events, opts).filter((x) => !x.leaf.form);
}

// the leaves about the form of the code that the section or the note would have given a line: the release names them as left out
export function formLeftOut(b, events, { version = null, repo = null } = {}) {
  const sections = allLeafEntries(b, events, { version, repo }).filter((x) => x.leaf.form).map((x) => x.leaf);
  const notes = releaseNote(b, { version, repo }).left;
  return [...new Map([...sections, ...notes].map((r) => [r.id, r])).values()].sort(byNo);
}

function allLeafEntries(b, events, { version = null, repo = null } = {}) {
  const since = lastRelease(b, repo, version)?.n ?? 0;
  const past = since ? boardAt(b, events, since) : null;
  const here = (c) => (c.repo ?? null) === (repo ?? null);
  const inForce = inForceTest(b);
  const served = servedBy(b);
  const pastInForce = past && inForceTest(past);
  const pastServed = past && servedBy(past);
  const had = (r) => (past ? productText(past, past.cards.get(r.id), pastInForce, pastServed) : null);
  const groupOf = (r, cards) => {
    const did = had(r);
    if (!r.firstVersion && (!past || (did == null && cards.some((c) => buildsFirst(b, r, c, served))))) return 'added';
    const was = did ?? past?.cards.get(r.id)?.agreed?.text ?? null;
    const earlier = was != null ? was !== r.agreed?.text : editsInForce(b, r).some((ch) => ch.inForce.n > since);
    if (earlier) return 'changed';
    return cards.some((c) => c.kind === 'defect') ? 'fixed' : null;
  };
  // a retired leaf goes out of the repositories whose cards built it; one that no card built, out of its own
  const leftHere = (r) => {
    const built = pastServed(r).filter((c) => c.mark !== 'dropped' && workIn(c));
    return built.length ? built.some(here) : here(r);
  };
  const out = [];
  for (const r of b.cards.values()) {
    if (retired(b, r)) {
      if (had(r) != null && leftHere(r)) out.push({ group: 'removed', leaf: r, cards: [] });
      continue;
    }
    if (!isLeaf(b, r)) continue;
    const cards = served(r).filter((c) => c.mark !== 'dropped' && workIn(c) && workN(c) > since && here(c)).sort(byNo);
    const group = cards.length && (inForce(r) || standsReworded(b, r)) ? groupOf(r, cards) : null;
    if (group) out.push({ group, leaf: r, cards });
  }
  return out.sort((x, y) => byNo(x.leaf, y.leaf)).map((x) => ({ ...x, line: leafLine(b, x.leaf) }));
}

// the version each requirement first worked in: the first release of the repository that built it, or its own, with the product doing its text
export function firstWorked(b, events) {
  const out = new Map();
  for (const release of [...b.releases.values()].sort((x, y) => x.n - y.n)) {
    const past = boardAt(b, events, release.n);
    const inForce = inForceTest(past);
    const served = servedBy(past);
    const ofRelease = (c) => (c.repo ?? null) === (release.repo ?? null);
    for (const r of past.cards.values()) {
      if (out.has(r.id) || productText(past, r, inForce, served) == null) continue;
      const built = served(r).filter((c) => c.mark !== 'dropped' && workIn(c));
      if (built.length ? built.some(ofRelease) : ofRelease(r)) out.set(r.id, release.version);
    }
  }
  return out;
}

// the cards a version takes with it: those of its repository that came into the product after the version before; a matter never comes into it
export function shippedCards(b, { version = null, repo = null } = {}) {
  const since = lastRelease(b, repo, version)?.n ?? 0;
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement' && !isMatter(c) && !c.mark && workIn(c) && workN(c) > since && (c.repo ?? null) === (repo ?? null)).sort(byNo);
}

export function entryText(x) {
  return `${x.leaf.no} · ${x.group} · ${x.line}${x.cards.length ? ` · by ${x.cards.map((c) => c.no).join(' ')}` : ''}`;
}
