// A rule in force, or one that waits as a part of a change: its text, whom it reaches, until when, and the words of the person behind it. One that has ended
// leaves no file (leaving.mjs).
//
//   reach     whom and what it holds for, cards by their numbers; until: the moment, the tag or the card it ends with
//   said      the words behind it: who, which, when, and the answer they came from as [item, print]; the print says which wording was answered
//   replaces, overturns, over, answers, about, change, pending   other things of the board, by their labels
import { idOf, idsOf, labelOf, labelsOf, scopeMeant, scopeSaid } from './labels.mjs';
import { MADE_HOLDS, holding } from './holds.mjs';
import { told } from './shapes.mjs';
import { asUsual, headOf, madeOf, tellOdd, unusual } from './usual.mjs';

const USUAL = { accepts: null, boundary: false, meets: null, imported: null, inForceN: undefined, quotes: undefined };
const NAMED = ['about', 'overturns', 'change', 'pending'];
const ELSEWHERE = ['text', 'scope', 'replaces', 'until', 'answers', 'over', 'ended', 'said', ...NAMED];

const PLAIN_END = /^(date|tag):/;
const isCard = (until) => typeof until === 'string' && until !== '' && !PLAIN_END.test(until);
const endSaid = (board, until) => (isCard(until) ? scopeSaid(board, `card:${until}`) : until);
const endMeant = (board, until) => (isCard(until) ? scopeMeant(board, until).slice('card:'.length) : until);

function tell(rule, board, unknown) {
  const { words, at, ...head } = headOf(rule);
  const { text, scope, replaces, until, answers, over, ended, said } = rule;
  return {
    ...head, text, reach: scope.map((one) => scopeSaid(board, one)), until: endSaid(board, until) ?? undefined,
    said: { person: said?.person ?? null, words: words ?? null, at, answer: answers ? [labelOf(board, answers), said?.print ?? null] : null },
    ...(replaces.length ? { replaces: labelsOf(board, replaces) } : {}), ...(over.length ? { over: labelsOf(board, over) } : {}),
    ...Object.fromEntries(NAMED.filter((key) => rule[key]).map((key) => [key, labelOf(board, rule[key])])),
    ...unusual(rule, USUAL), ...(ended ? { ended: { ...ended, by: labelOf(board, ended.by) } } : {}),
    more: moreOf(tellOdd(rule, [...ELSEWHERE, ...Object.keys(USUAL)], unknown)),
  };
}

export const moreOf = (odd) => (Object.keys(odd).length ? odd : undefined);

function hear(held, board) {
  const { said: { person, words, at, answer }, ended } = held;
  return {
    text: held.text, scope: held.reach.map((one) => scopeMeant(board, one)), replaces: idsOf(board, held.replaces ?? []), until: endMeant(board, held.until) ?? null,
    answers: answer ? idOf(board, answer[0]) : null, over: idsOf(board, held.over ?? []), ended: ended ? { ...ended, by: idOf(board, ended.by) } : null,
    ...Object.fromEntries(NAMED.map((key) => [key, held[key] ? idOf(board, held[key]) : null])),
    ...asUsual(held, USUAL), ...madeOf({ ...held, words: words ?? undefined, at }, 'decision'),
    ...(person || answer?.[1] ? { said: { person, print: answer?.[1] ?? null } } : {}), ...held.more,
  };
}

const HOLDS = holding({
  'o s': 'until',
  s: 'text about overturns change pending accepts meets',
  a: 'replaces over quotes',
  as: 'reach',
  b: 'boundary',
  o: 'said ended more',
  n: 'inForceN',
  'o s': 'imported',
});
export const RULES = told({ kind_: 'decision', tell, hear, holds: { ...MADE_HOLDS, ...HOLDS } });
