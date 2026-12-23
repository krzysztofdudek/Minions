// How a file of every machine names a thing of the board: by its number, as a person says it: 12 a card, Q12 a question, D12 a rule. One that has no number of its
// own, or whose number another holds too, is named by its id, and a thing that has gone keeps the name it had.
const LETTER = { card: '', question: 'Q', decision: 'D', duty: 'O', change: 'C', pruning: 'X', probe: 'P' };
const KIND = new Map(Object.entries(LETTER).map(([kind, letter]) => [letter, kind]));
const LABEL = /^([A-Z]?)(\d+)$/;

export function labelOf(board, id) {
  if (typeof id !== 'string') return id;
  const thing = board.entity(id);
  const letter = LETTER[thing?.kind_];
  return letter !== undefined && Number.isInteger(thing.no) && board.nos[thing.kind_].get(thing.no) === id ? `${letter}${thing.no}` : id;
}

// the id of what a label names, or the label of what has gone
export function idOf(board, label) {
  const [, letter, no] = String(label).match(LABEL) ?? [];
  return board.nos[KIND.get(letter)]?.get(Number(no)) ?? label;
}

export const labelsOf = (board, ids) => ids.map((id) => labelOf(board, id));
export const idsOf = (board, labels) => labels.map((label) => idOf(board, label));

// a scope or an end that names cards by their ids: card:<id>,<id>
const CARDS = /^card:(.+)$/;
const namingCards = (turn) => (board, text) => {
  const [, cards] = String(text ?? '').match(CARDS) ?? [];
  return cards ? `card:${cards.split(',').map((one) => turn(board, one)).join()}` : text;
};
export const scopeSaid = namingCards(labelOf);
export const scopeMeant = namingCards(idOf);

// a field of a thing that names others by their ids
export const NAMES = {
  write: (ids, thing, { spell, place }, board) => spell(labelsOf(board, ids), place),
  read: (labels, thing, board) => idsOf(board, labels),
};
