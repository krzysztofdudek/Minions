// What a person put off, until when, by whom and with which words. It stands on the thing that waits, as "later", and for a pull request on the first card of
// its batch, as "later_merge". On the board each has a key of its own: q:, merge:, task:, change: or pruning: and the id of the thing.
import { idOf, labelOf } from './labels.mjs';

const untilSaid = (board, until) => (until?.card ? { ...until, card: labelOf(board, until.card) } : until);
const untilMeant = (board, until) => (until?.card ? { ...until, card: idOf(board, until.card) } : until);

export const laterText = (board, { until, words, ...rest }) => ({ person: null, words, until: untilSaid(board, until), ...rest });
const laterOf = (board, { person, until, words, n, at, by, put }) => ({ until: untilMeant(board, until), n, at, by, words, ...(put ? { put } : {}) });

export const laterSaid = (board, key) => (board.laters.has(key) ? laterText(board, board.laters.get(key)) : undefined);
export function laterMeant(board, key, held) {
  if (held) board.laters.set(key, laterOf(board, held));
}

// the card a pull request is told on: the one with the lowest number in its batch
export const cardOfBatch = (board, id) => {
  const cards = (board.batches.get(id)?.active ?? []).map((one) => board.cards.get(one)).filter(Boolean);
  return cards.length ? cards.reduce((a, b) => (b.no < a.no ? b : a)).id : null;
};
