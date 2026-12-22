import { lookEntry } from './lookplan.mjs';

// What a question is about, and what follows from it: which cards wait now, under which option work went on, and which cards its answer reaches.
// Asking, passing on, putting off, withdrawing and answering all ask here, so no part of a question counts in one of them and not in another.
// q is a question of the board, or a draft of one with the same fields. A question another one was passed to stands for both.

const FINISHED = ['done', 'delivered', 'dropped'];
const same = (x, y) => String(x).trim().toLowerCase() === String(y).trim().toLowerCase();
const waiting = (c) => !c.landed && !c.done && c.mark !== 'dropped';

function scopeThings(scope) {
  const of = (kind) => (scope ?? []).filter((s) => s.startsWith(`${kind}:`)).map((s) => s.slice(kind.length + 1));
  const cards = of('card').flatMap((s) => s.split(','));
  // a scope with a card and a tag or a reference meets on that card alone
  return { cards, tags: cards.length ? [] : of('tag'), refs: cards.length ? [] : of('ref') };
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
  };
}

export function thingsOf(b, q) {
  return q.id ? b.m(`things:${q.id}`, () => namedByParts(b, q)) : namedByParts(b, q);
}

const none = (t) => !t.cards.size && !t.refs.size && !t.tags.size;

// the question and every one passed on to it
export function asOne(b, q) {
  const out = [q];
  for (const x of out) for (const id of x.passed ?? []) if (b.questions.has(id) && !out.some((y) => y.id === id)) out.push(b.questions.get(id));
  return out;
}

function join(list) {
  const all = (k) => new Set(list.flatMap((t) => [...t[k]]));
  return { cards: all('cards'), refs: all('refs'), tags: all('tags') };
}

const goesOn = (q) => q.waits === 'option';

export function aboutOf(b, q) {
  const made = () => join(asOne(b, q).map((x) => thingsOf(b, x)));
  return q.id ? b.m(`about:${q.id}`, made) : made();
}

// whether the question itself, without what was passed on to it, names the card
export function names(b, q, card) {
  const t = thingsOf(b, q);
  return t.cards.has(card.id) || carries(b, t, card);
}

export function namesNothing(b, q) {
  return none(aboutOf(b, q));
}

function heldThings(b, q) {
  const made = () => join(asOne(b, q).filter((x) => !goesOn(x)).map((x) => thingsOf(b, x)));
  return q.id ? b.m(`holds:${q.id}`, made) : made();
}

const carriesTag = (b, c, tag) => c.tags.some((t) => t === tag || b.tagAncestors(t).includes(tag));
const carries = (b, t, c) => c.refs.some((r) => t.refs.has(r)) || [...t.tags].some((tag) => carriesTag(b, c, tag));

function listed(b, t, joins) {
  const more = t.refs.size || t.tags.size ? [...b.cards.values()].filter((c) => !t.cards.has(c.id) && joins(c) && carries(b, t, c)) : [];
  return [...b.cardsOf([...t.cards]), ...more.sort((x, y) => (x.no > y.no ? 1 : -1))];
}

// the cards that wait while it is open, one that comes to carry its reference or its tag later included
export function cardsHeld(b, q) {
  return listed(b, heldThings(b, q), waiting);
}

export function holds(b, q, card) {
  const t = heldThings(b, q);
  return t.cards.has(card.id) || (waiting(card) && carries(b, t, card));
}

// work that was over before the question was asked is reached by it only when it is named itself
const overBefore = (q, c) => !waiting(c) && Math.max(c.landed?.n ?? 0, c.done?.n ?? 0, c.mark === 'dropped' ? c.markN ?? 0 : 0) < q.n;

// every card it is about, whether the card waits or its work goes on: the cards its answer reaches
export function cardsAbout(b, q) {
  return listed(b, aboutOf(b, q), (c) => !overBefore(q, c));
}

export function isAbout(b, q, card) {
  const t = aboutOf(b, q);
  return t.cards.has(card.id) || (!overBefore(q, card) && carries(b, t, card));
}

// held: cards wait for the answer; option: work goes on under an option or a default; nothing: neither
export function meanwhileOf(b, q) {
  if (!none(heldThings(b, q))) return 'held';
  return asOne(b, q).some((x) => x.default) ? 'option' : q.waits;
}

const awaits = (q) => !!q && !q.answer && !q.withdrawn;

// whether the default a question was asked with is in force: until it is answered, and while the question it was passed on to is open
export function runsOnDefault(b, q) {
  return !!q.default && (awaits(q) || (!q.withdrawn && !!q.answer?.points && awaits(b.questions.get(q.answer.points))));
}

// Every choice work went on with while the question was open: whose it is, its text, and the option of q that is the same choice.
// 1 stands for a default given as text alone, -1 for a choice none of the options is, which no pick keeps.
export function wentOnWith(b, q) {
  return asOne(b, q).filter((x) => x.default).map((x) => {
    const own = x === q && x.meanwhile;
    const at = own || q.options.findIndex((o) => same(o, x.default)) + 1;
    return { question: x, text: x.default, option: at || (q.options.length ? -1 : 1), allowed: x.allowed ?? null };
  });
}

export function pickOwed(b, q) {
  return wentOnWith(b, q).length > 0;
}

const isFinished = (b, c) => FINISHED.includes(b.column(c));
const isOver = (b, landed) => (c) => isFinished(b, c) || (landed && !!c.landed);

// a question asked when everything it names was finished already is about finished work, so that work being finished does not end it
export function aboutFinished(b, q) {
  const cards = listed(b, aboutOf(b, q), () => true);
  return cards.length && cards.every(isOver(b, q.to === 'lead')) ? cards : null;
}

// the cards that make it a question about nothing any more: all it names were finished since it was asked; landed: work that has landed counts as finished
export function overSince(b, q, { landed = false } = {}) {
  if (meanwhileOf(b, q) === 'option' || goesOn(q) || asOne(b, q).some((x) => x.finished)) return null;
  const t = aboutOf(b, q);
  const cards = listed(b, { ...t, tags: new Set() }, () => true);
  if (!cards.length || !cards.every(isOver(b, landed)) || cardsHeld(b, q).some(waiting)) return null;
  return cards;
}

// the grounds of the rule his answer makes: its cards, its tags and its references, each kind a rule of its own, since kinds in one rule narrow it.
// A rule he was asked to agree the reach of stands first, and only what it does not reach takes another.
export function ruleGrounds(b, q) {
  const { cards, refs, tags } = join(asOne(b, q).map((x) => thingsOf(b, { ...x, id: null, scope: null })));
  const asked = q.scope && !q.scope.includes('once') ? { id: '', n: Infinity, scope: q.scope, boundary: false, meets: 'card' } : null;
  const wide = !!asked && !b.decisionReach(asked).filters.length && b.reaches(asked, 'worker', []);
  const onTags = [...tags].filter((t) => !wide && !(asked && [t, ...b.tagAncestors(t)].some((x) => asked.scope.includes(`tag:${x}`)))).map((t) => `tag:${t}`);
  const onRefs = [...refs].filter((r) => !wide && !asked?.scope.includes(`ref:${r}`)).map((r) => `ref:${r}`);
  const more = [...onTags, ...onRefs];
  const lone = [...cards].filter((id) => {
    const c = b.cards.get(id);
    return c && !(asked && b.reaches(asked, 'worker', [c])) && !more.some((f) => b.filterMatches(f, c));
  });
  const grounds = [lone.length ? [`card:${lone.join(',')}`] : [], onTags, onRefs].filter((g) => g.length);
  if (asked) return [q.scope, ...grounds];
  return grounds.length ? grounds : [['once']];
}

// the cards, references and tags its words name or it shows to look at; a tag may be a plain word, so only one written with a family, or called a tag, is its name
export function saidOrShown(b, q) {
  const look = (q.look ?? []).map(lookEntry);
  const text = [q.text, q.context, q.because, ...q.options.flatMap((o) => [o.choice, o.leads])].filter(Boolean).join('\n');
  const says = (name) => new RegExp(`(?<![\\p{L}\\p{N}_-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_-])`, 'iu').test(text);
  const cards = [...text.matchAll(/(?<![\p{L}\p{N}_])(?:cards?|requirements?)\s+#?(\d+)|(?<![\p{L}\p{N}_])#(\d+)/giu)].map((m) => b.find('card', Number(m[1] ?? m[2]))?.id).filter(Boolean);
  const refs = [...new Set([...b.cards.values()].flatMap((c) => c.refs))].filter(says);
  const tags = b.seriesTags().filter((t) => (t.includes(':') ? says(t) : says(`tag ${t}`) || says(`tag:${t}`)));
  return {
    cards: new Set([...cards, ...look.filter((l) => l.exhibit).map((l) => b.find('card', Number(l.exhibit.slice(0, l.exhibit.indexOf('/'))))?.id).filter(Boolean)]),
    refs: new Set(refs),
    tags: new Set([...tags, ...look.filter((l) => l.plan).map((l) => l.plan)]),
  };
}

export function thingsText(b, t) {
  return [...b.cardsOf([...t.cards]).map((c) => `card ${c.no}`), ...[...t.refs].map((r) => `the reference ${r}`), ...[...t.tags].map((x) => `the tag ${x}`)];
}

// the command that answers it, which its own check lets through once the words in quotes are filled in
export function answerArgs(b, q, { pick = pickOwed(b, q) ? '<n>|none' : null, text = '…' } = {}) {
  return `answer Q${q.no} "${text}"${pick ? ` --pick ${pick}` : ''}${q.to === 'outside' ? ' --who "…"' : ''}`;
}
