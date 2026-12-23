import { lookEntry } from './lookplan.mjs';

// What a question is about, and what follows from it: which cards wait now, under which option work went on, and which cards its answer reaches.
// Asking, passing on, putting off, withdrawing and answering all ask here, so no part of a question counts in one of them and not in another.
// q is a question of the board, or a draft of one with the same fields. A question another one was passed to stands for both.

const FINISHED = ['done', 'delivered', 'dropped'];
export const waiting = (c) => !c.landed && !c.done && c.mark !== 'dropped';

// grounds of one kind in a scope each hold on their own; grounds of several kinds meet on one card, as they do in the rule, so they stay together
function scopeThings(scope) {
  const grounds = (scope ?? []).filter((s) => s.includes(':'));
  const of = (kind) => grounds.filter((s) => s.startsWith(`${kind}:`)).map((s) => s.slice(kind.length + 1));
  const kinds = new Set(grounds.map((s) => s.slice(0, s.indexOf(':'))));
  if (kinds.size > 1) return { cards: [], refs: [], tags: [], meets: [{ scope: grounds, meets: 'card' }] };
  return { cards: of('card').flatMap((s) => s.split(',')), refs: of('ref'), tags: of('tag'), meets: [] };
}

// the cards, references and tags the parts of one question name. A card that others are to wait for is named by no act: that wait changes nothing for it.
// What it shows, and what only its words name, is asked for when it is filed (saidOrShown), so that whoever asks says it in a part that holds
function namedByParts(b, q) {
  const acts = (q.acts ?? []).filter(Boolean);
  const scopes = [scopeThings(q.scope), ...acts.map((a) => scopeThings(a.scope))];
  return {
    cards: new Set([...(q.blocks ?? []), ...(q.card ? [q.card] : []), ...acts.flatMap((a) => a.cards ?? []), ...scopes.flatMap((s) => s.cards)]),
    refs: new Set([...(q.refs ?? []), ...scopes.flatMap((s) => s.refs)]),
    tags: new Set([...(q.series ? [q.series] : []), ...(q.tags ?? []), ...acts.flatMap((a) => (a.tag ? [a.tag] : [])), ...scopes.flatMap((s) => s.tags)]),
    meets: new Set(scopes.flatMap((s) => s.meets)),
  };
}

export function thingsOf(b, q) {
  return q.id ? b.m(`things:${q.id}`, () => namedByParts(b, q)) : namedByParts(b, q);
}

const none = (t) => !t.cards.size && !t.refs.size && !t.tags.size && !t.meets.size;

// the question and every one passed on to it
export function asOne(b, q) {
  const out = [q];
  for (const x of out) for (const { id } of x.passed ?? []) if (b.questions.has(id) && !out.some((y) => y.id === id)) out.push(b.questions.get(id));
  return out;
}

function join(list) {
  const all = (k) => new Set(list.flatMap((t) => [...t[k]]));
  return { cards: all('cards'), refs: all('refs'), tags: all('tags'), meets: all('meets') };
}

const goesOn = (q) => q.waits === 'option';

export function aboutOf(b, q) {
  const made = () => join(asOne(b, q).map((x) => thingsOf(b, x)));
  return q.id ? b.m(`about:${q.id}`, made) : made();
}

// whether the question itself, without what was passed on to it, is about the card
export function names(b, q, card) {
  return belongs(b, thingsOf(b, q), card);
}

export function namesNothing(b, q) {
  return none(aboutOf(b, q));
}

function heldThings(b, q) {
  // a question about finished work holds none of the cards it names, only what comes under its references and tags later
  const made = () => join(asOne(b, q).filter((x) => !goesOn(x)).map((x) => (x.finished ? { ...thingsOf(b, x), cards: new Set() } : thingsOf(b, x))));
  return q.id ? b.m(`holds:${q.id}`, made) : made();
}

// A card belongs to what a question is about as a rule on the same ground reaches it: named itself or come from a named card, or carrying the tag or the
// reference itself or through a requirement it came from. What waits, what was built under a choice and what an answer reaches all follow this one test.
const belongs = (b, t, c) => t.cards.has(c.id)
  || (t.cards.size > 0 && [...b.lineage(c)].some((id) => t.cards.has(id)))
  || [...t.tags].some((tag) => b.filterMatches(`tag:${tag}`, c)) || [...t.refs].some((r) => b.filterMatches(`ref:${r}`, c))
  || [...t.meets].some((d) => b.cardMeets(d, c));
// the thing itself, without what came from it: a question ends with what it names, not with what grew out of it
const carriesTag = (b, c, tag) => c.tags.some((t) => t === tag || b.tagAncestors(t).includes(tag));
const isNamed = (b, t, c) => t.cards.has(c.id) || c.refs.some((r) => t.refs.has(r)) || [...t.tags].some((tag) => carriesTag(b, c, tag)) || [...t.meets].some((d) => b.cardMeets(d, c));

function listed(b, t, joins) {
  const more = none(t) ? [] : [...b.cards.values()].filter((c) => !t.cards.has(c.id) && joins(c));
  return [...b.cardsOf([...t.cards]), ...more.sort((x, y) => (x.no > y.no ? 1 : -1))];
}

// the cards that wait while it is open, one that comes to belong to it later included
export function cardsHeld(b, q) {
  const t = heldThings(b, q);
  const made = () => listed(b, t, (c) => waiting(c) && belongs(b, t, c));
  return q.id ? b.m(`held:${q.id}`, made) : made();
}

export function holds(b, q, card) {
  const t = heldThings(b, q);
  return t.cards.has(card.id) || (waiting(card) && belongs(b, t, card));
}

// work that was over before the question was asked is reached by it only when it is named itself
const overBefore = (q, c) => !waiting(c) && Math.max(c.landed?.n ?? 0, c.done?.n ?? 0, c.mark === 'dropped' ? c.markN ?? 0 : 0) < q.n;

// every card it is about, whether the card waits or its work goes on: the cards its answer reaches
export function cardsAbout(b, q) {
  const t = aboutOf(b, q);
  return listed(b, t, (c) => !overBefore(q, c) && belongs(b, t, c));
}

export function isAbout(b, q, card) {
  const t = aboutOf(b, q);
  return t.cards.has(card.id) || (!overBefore(q, card) && belongs(b, t, card));
}

// held: cards wait for the answer; option: work goes on under an option or a default; nothing: neither
export function meanwhileOf(b, q) {
  if (!none(heldThings(b, q))) return 'held';
  if (asOne(b, q).some((x) => x.default)) return 'option';
  return q.finished ? 'nothing' : q.waits;
}

const awaits = (q) => !!q && !q.answer && !q.withdrawn;

// whether the default a question was asked with is in force: until it is answered, and while the question it was passed on to is open
export function runsOnDefault(b, q) {
  return !!q.default && (awaits(q) || (!q.withdrawn && !!q.answer?.points && awaits(b.questions.get(q.answer.points))));
}

// the option of its own that a question's default is, 1 for a default given as text alone, and null when it is none of its options
const ownOption = (q) => q.meanwhile || q.options.indexOf(q.default) + 1 || (q.options.length ? null : 1);

// Every choice work went on with while the question was open: whose it is, its text, and the option of q that is the same choice, null when none is.
// For a question passed on, whoever passed it said which option that is; the words of two questions are never compared, since the same word may mean the opposite.
export function wentOnWith(b, q) {
  return asOne(b, q).filter((x) => x.default).map((x) => ({
    question: x, text: x.default, own: ownOption(x), option: x === q ? ownOption(q) : (q.passed ?? []).find((p) => p.id === x.id)?.same ?? null, allowed: x.allowed ?? null,
  }));
}

export function pickOwed(b, q) {
  return wentOnWith(b, q).length > 0;
}

const isFinished = (b, c) => FINISHED.includes(b.column(c));
const isOver = (b, landed) => (c) => isFinished(b, c) || (landed && !!c.landed);

function namedCards(b, q) {
  const t = aboutOf(b, q);
  return listed(b, t, (c) => isNamed(b, t, c));
}

// a question asked when everything it names was finished already is about finished work, so that work being finished does not end it
export function aboutFinished(b, q, { landed = q.to === 'lead' } = {}) {
  const cards = namedCards(b, q);
  return cards.length && cards.every(isOver(b, landed)) ? cards : null;
}

const tickActs = (q) => (q.acts ?? []).filter((a) => a?.do === 'tick');
const tickedTags = (q) => [...new Set([q.series, ...tickActs(q).map((a) => a.tag)].filter(Boolean))];

// What a question asks him to tick, when it names nothing else: a tag as a whole, or cards, each with the criteria the options tick (null for the whole
// card) and whether sending it back decides the question too. Whom the answer will hold for is not what is asked, so --scope counts for nothing here.
export function asksTick(b, q) {
  if (q.passed.length || goesOn(q)) return null;
  const t = namedByParts(b, { ...q, scope: null });
  if (t.refs.size || t.meets.size || !(t.tags.size || t.cards.size) || (t.tags.size && t.cards.size)) return null;
  if (t.tags.size) return [...t.tags].every((tag) => tickedTags(q).includes(tag)) ? { tags: [...t.tags], cards: [] } : null;
  if (q.to !== 'owner') return null;
  const cards = [...t.cards].map((id) => {
    const acts = tickActs(q).filter((a) => a.cards?.includes(id));
    if (!acts.length && q.card !== id) return null;
    const back = q.card === id || (q.acts ?? []).some((a) => a?.do === 'return' && a.cards.includes(id));
    return { id, criteria: acts.length && acts.every((a) => a.index != null) ? acts.map((a) => a.index) : null, back };
  });
  return cards.every(Boolean) ? { tags: [], cards } : null;
}

// the cards that make it a question about nothing any more: all it names were finished since it was asked; landed: work that has landed counts as finished
export function overSince(b, q, { landed = false } = {}) {
  if (meanwhileOf(b, q) === 'option' || goesOn(q) || asOne(b, q).some((x) => x.finished)) return null;
  // the tick of a tag is asked about once its cards are done, so their end does not end the question
  if (tickedTags(q).some((tag) => b.tagTickOwed(tag))) return null;
  const cards = namedCards(b, q);
  return cards.length && cards.every(isOver(b, landed)) ? cards : null;
}

// the grounds of the rule his answer makes: its cards, its tags and its references, each kind a rule of its own, since kinds in one rule narrow it.
// A rule he was asked to agree the reach of stands first, and only what it does not reach takes another.
export function ruleGrounds(b, q) {
  const { cards, refs, tags, meets } = join(asOne(b, q).map((x) => namedByParts(b, { ...x, scope: null })));
  const asked = q.scope && !q.scope.includes('once') ? { id: '', n: Infinity, scope: q.scope, boundary: false, meets: 'card' } : null;
  const reach = asked ? b.decisionReach(asked) : null;
  const toWorkers = !!reach && (reach.roles.includes('all') || reach.roles.includes('worker'));
  // a scope of several kinds reaches only the cards they meet on, so it covers neither a whole tag nor every card of a reference
  const covers = (kind, list) => toWorkers && reach.filters.every((s) => s.startsWith(`${kind}:`)) && (!reach.filters.length || list.some((x) => reach.filters.includes(`${kind}:${x}`)));
  const onTags = [...tags].filter((t) => !covers('tag', [t, ...b.tagAncestors(t)])).map((t) => `tag:${t}`);
  const onRefs = [...refs].filter((r) => !covers('ref', [r])).map((r) => `ref:${r}`);
  const more = [...onTags, ...onRefs];
  const lone = [...cards].filter((id) => {
    const c = b.cards.get(id);
    return c && !(asked && b.reaches(asked, 'worker', [c])) && !more.some((f) => b.filterMatches(f, c));
  });
  const grounds = [lone.length ? [`card:${lone.join(',')}`] : [], onTags, onRefs, ...[...meets].map((d) => d.scope)].filter((g) => g.length);
  if (asked) return [q.scope, ...grounds];
  return grounds.length ? grounds : [['once']];
}

// the cards, references and tags its words name or it shows to look at; a tag may be a plain word, so only one written with a family, or called a tag, is its name
export function saidOrShown(b, q) {
  const look = (q.look ?? []).map(lookEntry);
  const text = [q.text, q.context, q.because, ...q.options.flatMap((o) => [o.choice, o.leads])].filter(Boolean).join('\n');
  const says = (name) => new RegExp(`(?<![\\p{L}\\p{N}_-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_-])`, 'iu').test(text);
  const cards = [...text.matchAll(/(?<![\p{L}\p{N}_])(?:cards?|requirements?)\s+#?(\d+)|(?<![\p{L}\p{N}_]|(?:pull request|merge request|issue|PR|MR) )#(\d+)/giu)].map((m) => b.find('card', Number(m[1] ?? m[2]))?.id).filter(Boolean);
  const refs = [...new Set([...b.cards.values()].flatMap((c) => c.refs))].filter(says);
  const tags = b.seriesTags().filter((t) => (t.includes(':') ? says(t) : says(`tag ${t}`) || says(`tag:${t}`)));
  return {
    cards: new Set([...cards, ...look.filter((l) => l.exhibit).map((l) => b.find('card', Number(l.exhibit.slice(0, l.exhibit.indexOf('/'))))?.id).filter(Boolean)]),
    refs: new Set(refs),
    tags: new Set([...tags, ...look.filter((l) => l.plan).map((l) => l.plan)]),
    meets: new Set(),
  };
}

export function thingsText(b, t) {
  return [...b.cardsOf([...t.cards]).map((c) => `card ${c.no}`), ...[...t.refs].map((r) => `the reference ${r}`), ...[...t.tags].map((x) => `the tag ${x}`), ...[...t.meets].map((d) => `the cards of ${b.scopeCardNumbers(d.scope).join(' ')}`)];
}

// the command that answers it, which its own check lets through once the words in quotes are filled in
export function answerArgs(b, q, { pick = pickOwed(b, q) ? '<n>|none' : null, text = '…' } = {}) {
  return `answer Q${q.no} "${text}"${pick ? ` --pick ${pick}` : ''}${q.to === 'outside' ? ' --who "…"' : ''}`;
}

// the tick an answer was given about came, was taken back to work, or was asked about and answered anew
function tickOver(b, q) {
  const { n } = q.answer;
  const about = (x) => (q.series ? x.series === q.series : x.card === q.card);
  if ([...b.questions.values()].some((x) => x !== q && x.to === 'owner' && about(x) && x.answer?.by === 'owner' && !x.answer.rewritten && x.answer.n > n)) return true;
  if (q.series) return b.tagInClosedBranch(q.series) || b.tagTickedAfter(q.series, n);
  const card = b.cards.get(q.card);
  return !card || card.mark === 'dropped' || card.returns.some((r) => r.n > n) || b.cardTickedAfter(card, null, n);
}

export const filedFrom = (b, q) => [...b.cards.values()].filter((c) => c.from === q.id);

// A remark stays filed until its pull request is closed. A machine that does not have the batch goes by the cards of the question.
function remarkOpen(b, q) {
  const batch = b.batches.get(q.remark.batch);
  return batch ? b.isOpenBatch(batch) : namedCards(b, q).some((c) => !isOver(b, true)(c));
}

// What somebody still has to do with a question that was answered. It leaves the record when nothing is left, and whoever acts on an answer asks here:
//   hear     whoever leads the board has not been told
//   act      what the picked option does was not done, or nobody said which option his words mean
//   tick     his words did not tick what he was asked about: a card for what is missing is not filed, or not finished
//   undo     work went on under another option, and no card is filed for what must be undone
//   remark   the pull request that holds the remark is open
export function leftToDo(b, q) {
  const left = q.remark && remarkOpen(b, q) ? ['remark'] : [];
  const a = q.answer;
  if (!a || a.rewritten || a.points) return left;
  if (a.take && !a.taken && !a.relayed) left.push('hear');
  if (['open', 'refused'].includes(a.act)) left.push('act');
  if (!a.owes?.length) return left;
  const filed = filedFrom(b, q);
  if (a.owes.includes('tick') && !tickOver(b, q) && (!filed.length || !filed.every((c) => isFinished(b, c)))) left.push('tick');
  if (a.owes.includes('undo') && !filed.length) left.push('undo');
  return left;
}

// what an answer leaves to do beside its act, at the moment it is given: undo as whoever records it says
export function owedBy(b, q, { by, undo }) {
  const card = q.card ? b.cards.get(q.card) : null;
  const tick = by === 'owner' && q.to === 'owner' && (q.series ? b.tagTickOwed(q.series) : !!card?.criteria.some((c, i) => c.by === 'owner' && !card.ticks.has(i) && !card.ticks.has('all')));
  return [...(tick ? ['tick'] : []), ...(undo ? ['undo'] : [])];
}
