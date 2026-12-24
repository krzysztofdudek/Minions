// What a person put off, until when, by whom and with which words. It stands on the thing that waits, as "later", and for a pull request on the first card of
// its batch, as "later_merge". On the board each has a key of its own: q:, merge:, task:, change: or pruning: and the id of the thing.
import { idOf, labelOf } from './labels.mjs';

export const MERGE = 'merge:';

const untilSaid = (board, until) => (until?.card ? { ...until, card: labelOf(board, until.card) } : until);
const untilMeant = (board, until) => (until?.card ? { ...until, card: idOf(board, until.card) } : until);

export const laterText = (board, { until, words, ...rest }) => ({ person: null, words, until: untilSaid(board, until), ...rest });
const laterOf = (board, { person, until, words, n, at, by, put, answer }) => ({ until: untilMeant(board, until), n, at, by, words, ...(put ? { put } : {}), ...(answer ? { answer } : {}) });

export const laterSaid = (board, key) => (board.laters.has(key) ? laterText(board, board.laters.get(key)) : undefined);
export function laterMeant(board, key, held) {
  if (held) board.laters.set(key, laterOf(board, held));
}

// what was put off of the pull request of a batch that only another machine has, and the card it was read from
const READ_FROM = new WeakMap();
export function mergeMeant(board, key, card, held) {
  laterMeant(board, key, held);
  READ_FROM.set(board.laters.get(key), card);
}

// the card a pull request is told on: the one with the lowest number in its batch, or the one it was told on by the machine that has the batch
export function cardOfMerge(board, key) {
  const cards = (board.batches.get(key.slice(MERGE.length))?.active ?? []).map((one) => board.cards.get(one)).filter(Boolean);
  if (cards.length) return cards.reduce((a, b) => (b.no < a.no ? b : a)).id;
  const card = READ_FROM.get(board.laters.get(key));
  return board.cards.has(card) ? card : null;
}
