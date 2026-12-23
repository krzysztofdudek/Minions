import { changeCards, changeParts, changedSinceAgreed, changeWaits, isProposal, namesCriterion, newCriteria, partOn } from './state.mjs';
import { sameWords } from './rebase.mjs';
import { doorOn, exempt, isMatter, unbacked, nearestRequirements } from './door.mjs';
import { tenseOf } from './tree.mjs';
import { canBack } from './backing.mjs';
import { partText } from './changes.mjs';
import { boardNumbers } from './description.mjs';
import { cut, plural } from './util.mjs';
import { git } from './git.mjs';

// What a release would ship half built, unproven or unasked for, read from the record at the gate and at the release. A change is either one that
// travels with cards (C<n>) or a requirement agreed with the cards cut to build it, which keeps its own number as its name. Only landings made
// after the rule that work stands under a requirement took hold make a change half built, so the first release under it can go out; a requirement
// with work in the product and a criterion not proven holds whenever its work landed.

const workIn = (c) => !!(c.landed || c.done);
const workN = (c) => c.landed?.n ?? c.done?.n ?? 0;
const byNo = (x, y) => (typeof x.no === 'number' && typeof y.no === 'number' ? x.no - y.no : String(x.no).localeCompare(String(y.no)));

// the last release of a repository, other than the version written again
export function lastRelease(b, repo = null, version = null) {
  let last = null;
  for (const r of b.releases.values()) if (b.sameRepo(r.repo, repo) && r.version !== version && (!last || r.n > last.n)) last = r;
  return last;
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export const isVersion = (text) => VERSION.test(text);

const runs = (part) => part.match(/\d+|\D+/g) ?? [];
const order = (x, y) => (x < y ? -1 : x > y ? 1 : 0);

// by semantic versioning, except that digits inside an identifier count as a number too, so rc10 comes after rc9
function compareIdentifiers(a, c) {
  const x = runs(a);
  const y = runs(c);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const n = /^\d/.test(x[i]);
    const m = /^\d/.test(y[i]);
    const by = n && m ? order(BigInt(x[i]), BigInt(y[i])) : n !== m ? (n ? -1 : 1) : order(x[i], y[i]);
    if (by) return by;
  }
  return order(x.length, y.length);
}

function compareVersions(a, c) {
  const x = VERSION.exec(a);
  const y = VERSION.exec(c);
  for (let i = 1; i < 4; i++) {
    const by = order(BigInt(x[i]), BigInt(y[i]));
    if (by) return by;
  }
  // a pre-release comes before its own release
  if (!x[4] || !y[4]) return order(!x[4], !y[4]);
  const p = x[4].split('.');
  const q = y[4].split('.');
  for (let i = 0; i < Math.min(p.length, q.length); i++) {
    const by = compareIdentifiers(p[i], q[i]);
    if (by) return by;
  }
  return order(p.length, q.length);
}

const olderVersion = (a, c) => compareVersions(a, c) < 0;

// The moment a version tag stands for: the work its commit holds is before it, the first landing it does not hold is after it, and between the two
// the time of the tag decides.
function tagMoment(b, dir, repo, tag) {
  const held = new Set(git(dir, ['rev-list', `refs/tags/${tag.name}`], { allowFail: true }).out.split('\n'));
  const landed = [...b.cards.values()].filter((c) => c.landed?.commit && b.sameRepo(c.repo, repo)).map((c) => c.landed);
  const inTag = Math.max(0, ...landed.filter((x) => held.has(x.commit)).map((x) => x.n));
  const outside = Math.min(Infinity, ...landed.filter((x) => !held.has(x.commit)).map((x) => x.n));
  const moments = [...[...b.cards.values()].flatMap((c) => [c.landed ?? c.done, ...(c.held ?? []).map((x) => ({ n: x.from, at: x.at }))]), ...[...b.changes.values()].map((ch) => ch.inForce)];
  const inTime = Math.max(0, ...moments.filter((x) => x && Date.parse(x.at) < tag.until).map((x) => x.n));
  return Math.max(inTag, Math.min(inTime, outside - 1));
}

// The last version of a release: the newest version below the one being written, among the releases in the record and the version tags of the repository
export function lastVersion(b, { repo = null, version = null, dir = null } = {}) {
  const below = (v) => !version || olderVersion(v, version);
  let recorded = null;
  for (const r of b.releases.values()) {
    if (!b.sameRepo(r.repo, repo) || !below(r.version)) continue;
    if (!recorded || !olderVersion(r.version, recorded.version)) recorded = r;
  }
  const listed = dir ? git(dir, ['for-each-ref', '--format=%(refname:short) %(creatordate:unix)', 'refs/tags'], { allowFail: true }) : null;
  let tag = null;
  for (const line of listed?.ok ? listed.out.split('\n') : []) {
    const [name, seconds] = line.split(' ');
    // a tag of a pre-release does not count
    if (!isVersion(name) || name.includes('-') || !below(name)) continue;
    if (!tag || olderVersion(tag.name, name)) tag = { name, until: (Number(seconds) + 1) * 1000 };
  }
  if (!tag || (recorded && !olderVersion(recorded.version, tag.name))) return recorded ? { version: recorded.version, n: recorded.n } : null;
  return { version: tag.name.replace(/^v/, ''), n: tagMoment(b, dir, repo, tag) };
}

// the cards a requirement agreed with its cards is built by, when no change that travels with cards brings it; a card of such a change builds that change
function buildingCards(b, r, inChanges) {
  if (r.kind !== 'requirement' || !r.accepted || r.mark || !r.criteria.length || b.holdsOthers(r) || !canBack(b, r)) return [];
  if (b.onItsWay(r).some((w) => w.part?.what === 'new')) return [];
  return b.requirementState(r).cut.filter((c) => c.kind !== 'requirement' && !isMatter(c) && !inChanges.has(c.id) && tenseOf(b, c, r) === 'builds').sort(byNo);
}

// How far the text of a requirement came into the product, by the rule a change comes into force by: n, the moment each of its criteria was named by a landed
// card or met on the target, null while one is not or a card that names one is still to land; lacking, the criteria neither named nor met. A change that
// brought a criterion brought it in force; a defect still open takes nothing out of the product.
function entryOf(b, r, cards) {
  const items = b.ownProof(r).items;
  const names = (c, i) => namesCriterion(c, r, r.criteria[i]);
  const open = cards.some((c) => !workIn(c) && c.kind !== 'defect' && r.criteria.some((_, i) => names(c, i)));
  const changed = b.travellingOn(r).filter((ch) => ch.inForce);
  const broughtBy = r.criteria.map((c, i) => changed.find((ch) => b.saidSince(r, i) <= ch.inForce.n && newCriteria(b, ch).some((x) => x.req.id === r.id && sameWords(x.c, c))));
  const moments = r.criteria.map((_, i) => {
    if (broughtBy[i]) return broughtBy[i].inForce.n;
    const landed = cards.filter((c) => workIn(c) && names(c, i) && (c.brings || workN(c) > b.saidSince(r, i)));
    return landed.length ? Math.max(...landed.map(workN)) : items[i].once?.n ?? null;
  });
  const lacking = moments.flatMap((n, i) => (n == null ? [i] : []));
  if (open || lacking.length || !moments.length) return { n: null, lacking };
  // a criterion a change brought came in with that change, which has its own moment
  const own = moments.filter((_, i) => !broughtBy[i]);
  return { n: Math.max(...(own.length ? own : moments)), lacking };
}

const travellingCards = (b) => new Set([...b.changes.values()].filter((ch) => ch.travels && !ch.dropped && !ch.applied).flatMap((ch) => ch.cards));

// A requirement's own text is in force once the product does what it says: agreed as it reads, not pruned or stale, not a new requirement still on its way,
// and either without a criterion, proven at some moment since its text reads so, or each criterion of it named by a landed card or met on the target.
export function textInForce(b, r, inChanges = travellingCards(b)) {
  if (r.kind !== 'requirement' || !r.accepted || r.mark || changedSinceAgreed(r)) return false;
  const stage = b.requirementStage(r);
  if (['pruned', 'proposed', 'stale'].includes(stage)) return false;
  if (b.onItsWay(r).some((w) => w.part?.what === 'new')) return false;
  // with no criterion it promises nothing to prove, so his yes is all its text waits for
  if (!r.criteria.length || b.provenOnce(r)) return true;
  return entryOf(b, r, buildingCards(b, r, inChanges)).n != null;
}

export function inForceTest(b) {
  const inChanges = travellingCards(b);
  const seen = new Map();
  return (r) => (seen.has(r.id) ? seen.get(r.id) : seen.set(r.id, textInForce(b, r, inChanges)).get(r.id));
}

// every change and how far its cards are: the cards it lives by, those in the product, and the moment it came into force when it has
function changes(b) {
  const out = [];
  for (const ch of b.changes.values()) {
    if (!ch.travels || ch.dropped || ch.applied) continue;
    const { live, landed } = changeCards(b, ch);
    const lacking = ch.inForce ? [] : changeWaits(b, ch).lacking.map((x) => `criterion "${cut(x.c.text, 50)}" of requirement ${x.req.no}`);
    out.push({ key: `C:${ch.id}`, label: `C${ch.no}`, ch, req: b.cards.get(ch.on) ?? null, live, landed, inForce: ch.inForce ? ch.inForce.n : null, lacking });
  }
  const inChanges = travellingCards(b);
  for (const r of b.cards.values()) {
    const cards = buildingCards(b, r, inChanges);
    if (!cards.length) continue;
    const { n, lacking } = entryOf(b, r, cards);
    out.push({ key: `R:${r.id}`, label: `requirement ${r.no}`, ch: null, req: r, live: cards, landed: cards.filter(workIn), inForce: n, lacking: lacking.filter((i) => !cards.some((c) => !workIn(c) && namesCriterion(c, r, r.criteria[i]))).map((i) => `criterion ${i + 1}`) });
  }
  return out;
}

const inScopeOf = (inScope) => (x) => x.live.some(inScope) || (!!x.req && inScope(x.req));

// a change with some of its cards in the product and its text not in force yet: the release would ship behaviour no text in force describes
export function partlyLanded(b, inScope = () => true) {
  const there = inProduct(b);
  const standing = (x) => {
    const cards = x.ch ? b.cardsOf(x.ch.cards) : x.live;
    const landed = cards.filter((c) => there.has(c.id)).sort(byNo);
    return { ...x, landed, live: [...new Set([...x.live, ...landed])].sort(byNo) };
  };
  const after = (x) => !!b.doorStart && x.landed.some((c) => there.get(c.id) > b.doorStart.n);
  return changes(b).map(standing).filter((x) => x.inForce == null && x.landed.length && after(x) && inScopeOf(inScope)(x));
}

// the owner's words since the last release, the latest first
function* wordsSinceRelease(b) {
  const since = lastRelease(b)?.n ?? 0;
  for (const o of [...b.releasedOver].reverse()) {
    if (o.n <= since) return;
    yield o;
  }
}

// Where the work of each card stands on the target, and the moment it last got there. Every way a card leaves "landed":
// - the owner returns it: the card reads not landed, its commits stay;
// - it is put away, deferred, dropped or pruned: the card changes, its commits stay;
// - it is dispatched and lands again: the earlier commits stay under the new ones;
// - its batch is reverted: the commits leave the target, the only way that takes work out.
// So a batch that landed and was not reverted keeps the work of its cards in the product, whatever became of them since.
export function inProduct(b) {
  const out = new Map();
  const put = (id, n) => out.set(id, Math.max(n, out.get(id) ?? 0));
  for (const x of b.batches.values()) if (x.landed && !x.reverted && !b.broughtNothing(x)) for (const id of x.active) put(id, x.landed.n);
  // finished with no batch: nothing but the card says it, so dropping it takes that word back
  for (const c of b.cards.values()) if (c.done && !c.landed && c.mark !== 'dropped') put(c.id, c.done.n);
  return out;
}

// words that release over a change or an unproven requirement as it stands: no card of it came into the product after them, and no other criterion lost its proof
export function releasedOver(b, x) {
  const there = inProduct(b);
  const moment = (card) => there.get(card.id) ?? workN(card);
  for (const o of wordsSinceRelease(b)) {
    const c = o.changes.find((y) => y.key === x.key);
    if (c && x.landed.every((card) => c.landed.includes(card.id) && moment(card) <= o.n) && (x.unproven ?? []).every((u) => c.unproven.includes(u.text))) return o;
  }
  return null;
}

export function commitsReleasedOver(b, commits) {
  if (!commits.length) return null;
  for (const o of wordsSinceRelease(b)) if (commits.every((h) => o.commits.includes(h))) return o;
  return null;
}

const cardsUnder = (b, r, there) => b.ledTo(r).filter((c) => c.kind !== 'requirement' && !isProposal(c) && !isMatter(c) && (c.mark !== 'dropped' || there.has(c.id)));

// The requirements of a release: each agreed one the scope reaches by its own tags or by a card's, one that only holds others standing for those under it.
export function releaseRequirements(b, inScope = () => true) {
  const out = new Map();
  const there = inProduct(b);
  const add = (r) => {
    if (out.has(r.id)) return;
    const cards = cardsUnder(b, r, there);
    out.set(r.id, { req: r, state: b.requirementState(r), cards, landed: cards.filter((c) => there.has(c.id)).sort(byNo) });
  };
  for (const r of [...b.cardsIn('agreed'), ...b.cardsIn('delivered')]) {
    if (!inScope(r) && !cardsUnder(b, r, there).some(inScope)) continue;
    if (!b.requirementState(r).holds) add(r);
    else for (const under of b.leavesUnder(r)) add(under);
  }
  return [...out.values()].sort((x, y) => byNo(x.req, y.req));
}

export function requirementStanding(b, rows) {
  const started = (x) => x.landed.length || x.cards.some((c) => ['doing', 'checking'].includes(b.column(c)));
  const open = rows.filter((x) => !x.state.delivered);
  return {
    waiting: open.filter((x) => !started(x)),
    inWork: open.filter((x) => started(x)),
    delivered: rows.filter((x) => x.state.delivered),
  };
}

function lacks(b, r, state, i, cards) {
  const naming = cards.filter((c) => !workIn(c) && c.mark !== 'dropped' && namesCriterion(c, r, r.criteria[i]));
  if (naming.length) return `waits for card ${naming.map((c) => (b.column(c) === 'parked' ? `${c.no}, put away` : c.no)).join(' ')}`;
  const c = r.criteria[i];
  if (c.by === 'see') return 'lacks the proof: a look by someone else';
  if (c.by === 'owner') return 'lacks the proof: your tick';
  const item = state.own.items[i];
  if (state.notMet?.some((x) => x.index === i)) return 'lacks the proof: its result fails on the target';
  return item?.untested ? 'lacks the proof: no result is named on it' : 'lacks the proof: no green result on the target';
}

// each requirement with work in the product and a criterion that is not proven, with what each such criterion lacks
export function unprovenWork(b, rows) {
  const out = [];
  for (const { req, state, cards, landed } of rows) {
    if (!landed.length || !state.lacks?.length) continue;
    out.push({ key: `R:${req.id}`, req, landed, unproven: state.lacks.map((i) => ({ index: i, text: req.criteria[i].text, lacks: lacks(b, req, state, i, cards) })) });
  }
  return out;
}

const cardText = (c) => `${c.no} (${cut(c.title, 50)})`;

function changeTitle(b, x) {
  if (!x.ch) return `${x.label} (${cut(x.req.title, 60)})`;
  return `${x.label} (${cut(partText(b, { what: x.ch.what, on: x.ch.on, set: x.ch.set }), 70)})`;
}

export function partlyLine(b, x) {
  const left = x.live.filter((c) => !x.landed.includes(c) && c.mark !== 'dropped');
  return `${changeTitle(b, x)} · being changed, ${x.landed.length} of ${x.live.length} card${x.live.length === 1 ? '' : 's'} landed${x.lacking.length ? `, and no card names ${x.lacking.join(', ')}` : ''} · in the product: ${x.landed.map(cardText).join(', ')}${left.length ? ` · waits for ${left.map((c) => c.no).join(' ')}` : ''}`;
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

// what a requirement held at a version: the text the product did then, and the text agreed then
const heldAt = (r, last) => (last ? r.held?.findLast((x) => x.from <= last.n) ?? null : null);

const sameText = (was, r) => !!was && was.agreed === (r.agreed?.text ?? null) && was.criteria.length === r.criteria.length && was.criteria.every((c, i) => c.text === r.criteria[i].text);

// The note: the changes that came into force since the last release, each with the cards that brought it, and the parts of a change partly
// landed that his words released over.
export function releaseNote(b, { version = null, repo = null, last = lastRelease(b, repo, version) } = {}) {
  const since = last?.n ?? 0;
  const all = changes(b).filter((x) => b.sameRepo(x.req?.repo, repo));
  // defects alone repaired what the product did already
  // delivered at the last version and reading the same since: whatever came after repaired it
  const repaired = (r) => sameText(heldAt(r, last), r) && heldAt(r, last).did != null;
  const inForce = all.filter((x) => x.inForce != null && x.inForce > since && (x.ch || (x.live.some((c) => c.kind !== 'defect') && !repaired(x.req)))).sort((x, y) => x.inForce - y.inForce);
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

export function unprovenLines(b, x) {
  return [
    `requirement ${x.req.no} (${cut(x.req.title, 60)}) · in the product: ${x.landed.map(cardText).join(', ')}`,
    ...x.unproven.map((u) => `  criterion ${u.index + 1} "${cut(u.text, 60)}" · ${u.lacks}`),
  ];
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

// A requirement written down after the product already did what it says is not made new by the cards that come later: a defect repairs it, a card filed after
// it was proven restores it, and one that builds a change of its text builds that text.
function buildsFirst(b, r, card) {
  return card.kind !== 'defect' && !b.travellingOn(r).some((ch) => partOn(ch, r).what === 'edit' && ch.cards.includes(card.id)) && tenseOf(b, card, r) !== 'restores';
}

// The text of a leaf the product does, null when the leaf is not in it: the agreed one once it is in force, and until then the last one that was. An open
// defect or a later edit takes nothing out of the product.
export function productText(b, r, inForce = (x) => textInForce(b, x)) {
  if (!r?.accepted || !isLeaf(b, r) || retired(b, r)) return null;
  return inForce(r) ? r.agreed?.text ?? '' : r.did ?? null;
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
export function leafEntries(b, opts = {}) {
  return allLeafEntries(b, opts).filter((x) => !x.leaf.form);
}

// the leaves about the form of the code that the section or the note would have given a line: the release names them as left out
export function formLeftOut(b, opts = {}) {
  const sections = allLeafEntries(b, opts).filter((x) => x.leaf.form).map((x) => x.leaf);
  const notes = releaseNote(b, opts).left;
  return [...new Map([...sections, ...notes].map((r) => [r.id, r])).values()].sort(byNo);
}

function allLeafEntries(b, { version = null, repo = null, last = lastRelease(b, repo, version) } = {}) {
  const since = last?.n ?? 0;
  const here = (c) => b.sameRepo(c.repo, repo);
  const inForce = inForceTest(b);
  const served = servedBy(b);
  const groupOf = (r, cards) => {
    const was = heldAt(r, last);
    const did = was?.did ?? null;
    if (!r.firstVersion && (!last || (did == null && cards.some((c) => buildsFirst(b, r, c))))) return 'added';
    const text = did ?? was?.agreed ?? null;
    const earlier = text != null ? text !== r.agreed?.text : editsInForce(b, r).some((ch) => ch.inForce.n > since);
    if (earlier) return 'changed';
    return cards.some((c) => c.kind === 'defect') ? 'fixed' : null;
  };
  const out = [];
  for (const r of b.cards.values()) {
    if (retired(b, r)) {
      const was = heldAt(r, last);
      if (was?.did != null && was.repos.some((x) => b.sameRepo(x, repo))) out.push({ group: 'removed', leaf: r, cards: [] });
      continue;
    }
    if (!isLeaf(b, r)) continue;
    const cards = served(r).filter((c) => c.mark !== 'dropped' && workIn(c) && workN(c) > since && here(c)).sort(byNo);
    const group = cards.length && inForce(r) ? groupOf(r, cards) : null;
    if (group) out.push({ group, leaf: r, cards });
  }
  return out.sort((x, y) => byNo(x.leaf, y.leaf)).map((x) => ({ ...x, line: leafLine(b, x.leaf) }));
}

// the repository a card names, or the one its batch does; none for what belongs to the product
function namedRepo(b, c) {
  const taken = b.batchOf(c);
  return c.repoGiven ?? (taken && taken.state !== 'cancelled' ? taken.repo ?? null : null);
}

// the repositories a leaf is in: those whose cards built it; one that no card built, in its own
function reposOf(b, r) {
  const from = new Set([r.id]);
  for (const id of from) for (const c of b.ledTo(b.cards.get(id))) if (c.kind !== 'requirement') from.add(c.id);
  for (const ch of b.travellingOn(r)) for (const id of ch.cards) from.add(id);
  const built = b.cardsOf([...from]).filter((c) => c.kind !== 'requirement' && c.mark !== 'dropped' && workIn(c) && leavesOf(b, c).includes(r));
  return [...new Set((built.length ? built : [r]).map((c) => namedRepo(b, c)))];
}

// What the product does under each of these requirements since this write: the text it does, the text agreed, and the repositories it is in. A write that
// changed none of it adds nothing.
export function keepHeld(b, reqs, { n: from, at }) {
  const inForce = inForceTest(b);
  for (const r of reqs) {
    const did = productText(b, r, inForce);
    const now = { from, at, did, agreed: r.agreed?.text ?? null, criteria: r.criteria, repos: did == null ? [] : reposOf(b, r) };
    const was = r.held?.at(-1);
    if (!was || was.did !== did || was.agreed !== now.agreed || was.criteria !== r.criteria || was.repos.join() !== now.repos.join()) (r.held ??= []).push(now);
  }
}

// the version a release is the first of for the requirements the product does in its repository; a version may be written again
export function keepWorked(b, { version, repo }) {
  for (const r of b.proofs.requirements) {
    const now = r.held?.at(-1);
    if (r.worked?.version === version && b.sameRepo(r.worked.repo, repo)) r.worked = null;
    if (!r.worked && now?.did != null && now.repos.some((x) => b.sameRepo(x, repo))) r.worked = { version, repo };
  }
}

// the version a requirement first worked in; one moved from another board keeps the version it had there
export const firstWorked = (r) => r.firstVersion ?? r.worked?.version;

// the cards a version takes with it: those of its repository that came into the product after the version before; a matter never comes into it
export function shippedCards(b, { version = null, repo = null, last = lastRelease(b, repo, version) } = {}) {
  const since = last?.n ?? 0;
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement' && !isMatter(c) && !c.mark && workIn(c) && workN(c) > since && b.sameRepo(c.repo, repo)).sort(byNo);
}

export function entryText(x) {
  return `${x.leaf.no} · ${x.group} · ${x.line}${x.cards.length ? ` · by ${x.cards.map((c) => c.no).join(' ')}` : ''}`;
}
