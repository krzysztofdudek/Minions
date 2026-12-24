// A question, with the block of what waits for a person and, beside it, what they said:
//
//   waits    kind, since, asks: the title of the lead's thread that asked, for, instead: the question it was asked anew from; and one of
//              asked   while there is no answer: what its asker wrote. It never holds a sentence that the tool writes
//              shown   once there is one: everything the person was shown. What asked still says beside it is only what shown does not
//   said     the answer: person, at, print, pick, words, files, signed, read, refused, taken, used, done, doubt, held_for. The last word on each stands in "said" below
//              Words of his own that no lead has read stand here with no answer beside them, and heard names the act that wrote them down
//   answer   what the board made of it: its text, its reach, who wrote it down, the act of its option, the question it was passed to
//
// Beside them stands what moves while it waits: to, who, holds (cards, references, tags), goes_on (what is done meanwhile, and the sentence of the person that lets it),
// joined (the questions that were passed on to it) and later (put-offs.mjs).
import { idOf, idsOf, labelOf, labelsOf, scopeMeant, scopeSaid } from './labels.mjs';
import { actMeant, actSaid, shownAct, shownActMeant, unmarked } from './options.mjs';
import { laterMeant, laterSaid } from './put-offs.mjs';
import { moreOf } from './rules.mjs';
import { told } from './shapes.mjs';
import { spokenMeant, spokenText } from './words.mjs';
import { alike, asUsual, headOf, madeOf, tellOdd, unusual } from './usual.mjs';

const USUAL = { to: 'owner', who: null, finished: false, lead: null, review: null, about: null, detail: null, remark: null, read: null, refused: 0, unclear: null, withdrawn: undefined };
const PARTS = ['text', 'context', 'default', 'options', 'leads', 'previews', 'asked', 'acts', 'recommend', 'because', 'waits', 'meanwhile', 'allowed', 'look', 'blocks', 'refs', 'scope', 'card', 'series', 'tags', 'passed', 'rewrites', 'answer'];
// what the asker of a question to the owner wrote beside its five parts
const ASKED = ['short', 'details', 'weight', 'stands', 'stands_short', 'meanwhile', 'without', 'permanent', 'by'];

const some = (fields) => (Object.values(fields).some((value) => value !== undefined) ? fields : undefined);
const list = (items) => (items?.length ? items : undefined);
const given = (value) => value ?? undefined;

const optionsOf = (q, board) => q.options.map((choice, i) => ({
  choice, leads: given(q.leads[i]), act: q.acts[i] ? actSaid(board, q.acts[i], choice) : undefined, preview: given(q.previews[i]), recommended: q.recommend === i + 1 ? q.because ?? '' : undefined,
}));

function askedOf(q, board) {
  const outside = q.recommend != null && !q.options[q.recommend - 1];
  return {
    text: q.text, context: given(q.context), ...q.asked, options: list(optionsOf(q, board)), look: list(q.look), scope: q.scope ? q.scope.map((one) => scopeSaid(board, one)) : undefined,
    ...(outside || (q.recommend == null && q.because != null) ? { recommend: given(q.recommend), because: given(q.because) } : {}),
  };
}

// What was asked and does not stand in what was shown. parts: which of the parts that shown always has its asker wrote
function leftOf(q, asked, shown) {
  const options = asked.options?.map((o, i) => {
    const seen = shown.options[i] ?? {};
    const same = { choice: o.choice === seen.choice, leads: (o.leads ?? null) === seen.leads, preview: alike(o.preview, seen.preview), recommended: (o.recommended || null) === seen.recommended && o.recommended !== '', act: alike(o.act && [o.act].flat().map((x) => (x === 'accept' ? 'agree' : x)), unmarked(seen.act)?.map((x) => (x === 'accept' ? 'agree' : x))) };
    return Object.fromEntries(Object.entries(o).filter(([key, value]) => value !== undefined && !same[key]));
  });
  return some({
    parts: q.asked ? Object.keys(q.asked) : undefined, text: asked.text === shown.text ? undefined : asked.text, context: (asked.context ?? null) === shown.context ? undefined : asked.context ?? '',
    ...Object.fromEntries(Object.keys(q.asked ?? {}).filter((key) => !alike(q.asked[key], shown[key])).map((key) => [key, q.asked[key]])),
    options: options?.length === shown.options.length && options.every((o) => !Object.keys(o).length) ? undefined : options, look: asked.look, scope: asked.scope, recommend: asked.recommend, because: asked.because,
  });
}

function mergedOf(left, shown) {
  if (!shown) return left;
  const options = (left?.options ?? shown.options).map((_, i) => {
    const { choice, leads, act, preview, recommended } = shown.options[i] ?? {};
    return { choice, leads, act: unmarked(act), preview, recommended: recommended ?? undefined, ...left?.options?.[i] };
  });
  return { text: shown.text, context: shown.context, ...Object.fromEntries((left?.parts ?? []).map((key) => [key, shown[key]])), ...left, ...(left?.context === '' ? { context: null } : {}), options };
}

const shownSaid = (shown, q, board) => ({ ...shown, options: shown.options.map((o, i) => ({ ...o, act: shownAct(board, o.act, q.acts[i]) })) });
const shownMeant = (shown, board) => ({ ...shown, options: shown.options.map((o) => ({ ...o, act: shownActMeant(board, o.act) })) });

// how a lead read his words: as the option of this number, as these rules, or as a question back, asked anew as this one
const readOf = (a, board) => (Array.isArray(a.read) ? labelsOf(board, a.read) : a.read ?? (a.spoken && a.rewritten ? labelOf(board, a.rewritten) : null));

function saidOf(q, waits, board) {
  const a = q.answer;
  const open = a.act === 'open' || a.act === 'refused' || !!q.asked?.permanent;
  const { taken = null, heard, ...said } = a.spoken ? spokenText(a.spoken, waits?.print) : { person: a.said?.person ?? null, at: a.said?.at ?? a.at, print: a.said?.print ?? waits?.print ?? null, pick: a.pick ?? null, words: a.words ?? null, files: [], signed: null };
  return { ...said, read: readOf(a, board), refused: a.refused ?? null, taken: a.taken?.at ?? taken, used: null, done: open ? null : a.at, doubt: null, held_for: null, heard };
}

const PASSED = ['rewritten', 'points', 'relayed'];
const answerOf = (a, board) => ({
  id: a.id, n: a.n, at: a.at, by: a.by, via: given(a.via), who: given(a.who), text: a.text, reach: list(a.scope.map((one) => scopeSaid(board, one))), act: given(a.act), in_place: a.heldThen || undefined, over: a.over,
  ...(a.spoken ? { option: given(a.pick), words: given(a.words), carried: a.taken ? true : undefined } : {}), take: a.take, owes: a.owes, filed: a.filed, ruled: a.ruled, settled: a.settled, elsewhere: a.said ? true : undefined, ...Object.fromEntries(PASSED.filter((key) => a[key]).map((key) => [key, labelOf(board, a[key])])),
});

function answerMeant(held, board) {
  const { said, answer: a } = held;
  return {
    text: a.text, scope: (a.reach ?? []).map((one) => scopeMeant(board, one)), by: a.by, words: (said.heard ? a.words : said.words) ?? undefined, via: a.via, who: a.who ?? null, n: a.n, at: a.at, id: a.id,
    ...(a.settled ? { settled: true } : { pick: said.heard ? a.option ?? null : said.pick, act: a.act ?? null, heldThen: !!a.in_place, refused: said.refused }),
    ...(a.over ? { over: true } : {}),
    ...(said.heard ? { spoken: spokenMeant(said) } : {}), ...(readMeant(said, a, board)),
    ...(a.elsewhere ? { said: { person: said.person, print: said.print, at: said.at } } : {}), ...(a.take ? { take: true } : {}), ...(a.owes ? { owes: a.owes } : {}), ...(a.filed ? { filed: true } : {}), ...(a.ruled ? { ruled: true } : {}),
    ...Object.fromEntries(PASSED.filter((key) => a[key]).map((key) => [key, idOf(board, a[key])])), ...(said.taken && (!said.heard || a.carried) ? { taken: { at: said.taken } } : {}),
  };
}

const readMeant = ({ read }, a, board) => (read === null || a.rewritten ? {} : { read: Array.isArray(read) ? idsOf(board, read) : read });

function tell(q, board, unknown) {
  const { at, ...head } = headOf(q);
  const waits = board.waits.get(q.id);
  const asked = askedOf(q, board);
  return {
    ...head,
    waits: {
      kind: 'question', since: at, asks: waits ? waits.asks : undefined, again: waits?.again, rests: waits?.rests, for: null, instead: q.rewrites ? labelOf(board, q.rewrites) : undefined,
      ...(waits?.shown ? { shown: shownSaid(waits.shown, q, board), asked: leftOf(q, asked, shownSaid(waits.shown, q, board)) } : { asked }),
    },
    ...(q.answer ? { said: saidOf(q, waits, board), answer: answerOf(q.answer, board) } : board.spoken.has(q.id) ? { said: spokenText(board.spoken.get(q.id), waits?.print) } : {}),
    holds: some({ cards: list(labelsOf(board, q.blocks)), refs: list(q.refs), tags: list(q.tags), card: q.card ? labelOf(board, q.card) : undefined, tick_of: given(q.series) }),
    goes_on: some({ how: given(q.waits), option: given(q.meanwhile), text: given(q.default), words: given(q.allowed) }),
    joined: list(q.passed.map(({ id, same }) => ({ question: labelOf(board, id), same }))),
    later: laterSaid(board, `q:${q.id}`), ...unusual(q, USUAL), more: moreOf(tellOdd(q, [...PARTS, ...Object.keys(USUAL)], unknown)),
  };
}

function hear(held, board) {
  const { waits, holds = {}, goes_on: goesOn = {}, joined = [] } = held;
  const shown = waits.shown ? shownMeant(waits.shown, board) : null;
  const asked = mergedOf(waits.asked, waits.shown);
  const options = asked.options ?? [];
  const recommended = options.findIndex((o) => o.recommended !== undefined);
  const wrote = ASKED.filter((key) => asked[key] !== undefined && (!shown || waits.asked?.parts?.includes(key)));
  if (waits.asks !== undefined) board.waits.set(held.id, { kind: 'question', since: waits.since, asks: waits.asks, again: waits.again, rests: waits.rests, ...(shown ? { shown, print: held.said.print } : {}) });
  laterMeant(board, `q:${held.id}`, held.later);
  if (held.said && !held.answer) board.spoken.set(held.id, spokenMeant(held.said));
  return {
    text: asked.text, context: asked.context ?? null, default: goesOn.text ?? null, options: options.map((o) => o.choice), leads: options.map((o) => o.leads ?? null), previews: options.map((o) => o.preview ?? null),
    asked: wrote.length ? Object.fromEntries(wrote.map((key) => [key, asked[key]])) : null, acts: options.map((o) => (o.act ? actMeant(board, o.act, o.choice) : null)),
    recommend: recommended < 0 ? asked.recommend ?? null : recommended + 1, because: recommended < 0 ? asked.because ?? null : options[recommended].recommended || null,
    waits: goesOn.how ?? null, meanwhile: goesOn.option ?? null, allowed: goesOn.words ?? null, look: asked.look ?? [], blocks: idsOf(board, holds.cards ?? []), refs: holds.refs ?? [],
    scope: asked.scope ? asked.scope.map((one) => scopeMeant(board, one)) : null, card: holds.card ? idOf(board, holds.card) : null, series: holds.tick_of ?? null, tags: holds.tags ?? [],
    passed: joined.map(({ question, same }) => ({ id: idOf(board, question), same })), answer: held.answer ? answerMeant(held, board) : null, ...asUsual(held, USUAL),
    ...madeOf({ ...held, at: waits.since }, 'question'), ...(waits.instead ? { rewrites: idOf(board, waits.instead) } : {}), ...held.more,
  };
}

export const QUESTIONS = told({ kind_: 'question', tell, hear });
