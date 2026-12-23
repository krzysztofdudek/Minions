// What a person is waited for with, and what they put off, on a thing that another line of the list writes: a card, a requirement, a change, a pruning. Each is
// a field of the file of that thing:
//
//   waits         { kind, since, asks, for }: that it waits for a person, since when, and which lead's thread asked. What the person is shown is worked out
//                 from the thing itself. One entry has one such block at most
//   later         until when a person put it off; later_merge: the same of the pull request of the batch in which the card has the lowest number
//   texts         on a matter: each text that goes out from it (texts.mjs)
import { cardOfBatch, laterMeant, laterText } from './put-offs.mjs';
import { filesOf, plain } from './shapes.mjs';

export const BESIDE_A_CARD = ['waits', 'later', 'later_merge', 'texts'];
export const BESIDE = ['waits', 'later'];

// part: whose things have the files. pairsOf(value, board) -> [id, what the field says]; hear(id, held, board) puts it back on the board
export const besideThe = (part, name, pairsOf, hear, empty) => ({
  write({ file }, value, { spell }, { board }) {
    const names = filesOf(file, board[part]);
    return pairsOf(value, board).filter(([id]) => names.has(id)).map(([id, held]) => [names.get(id), name, spell(plain(held), [part, id, name])]);
  },
  read(kind, files, { value, after }) {
    const held = [...files.values()].filter((one) => Object.hasOwn(one, name)).map((one) => [one.id, value(one[name])]);
    after((board) => { for (const [id, one] of held) hear(id, one, board); });
    return empty?.();
  },
  folder: true,
});

export const WAITS = (part) => besideThe(part, 'waits', (waits) => [...waits].map(([id, { kind, since, asks }]) => [id, { kind, since, asks, for: null }]), (id, { kind, since, asks }, board) => board.waits.set(id, { kind, since, asks }));

const PREFIX = { cards: 'task', changes: 'change', prunings: 'pruning' };
export const LATER = (part) => besideThe(
  part, 'later',
  (laters, board) => [...laters].filter(([key]) => key.startsWith(`${PREFIX[part]}:`)).map(([key, one]) => [key.slice(PREFIX[part].length + 1), laterText(board, one)]),
  (id, held, board) => laterMeant(board, `${PREFIX[part]}:${id}`, held),
);

const MERGE = 'merge:';
export const LATER_MERGE = besideThe(
  'cards', 'later_merge',
  (laters, board) => [...laters].filter(([key]) => key.startsWith(MERGE)).map(([key, one]) => [cardOfBatch(board, key.slice(MERGE.length)), { of: key.slice(MERGE.length), ...laterText(board, one) }]),
  (id, { of, ...held }, board) => laterMeant(board, `${MERGE}${of}`, held),
);

// what was put off of a thing that the board does not have
const HOLDER = { q: 'questions', task: 'cards', change: 'changes', pruning: 'prunings' };
const isHeld = (board, key) => {
  const [prefix, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  return prefix === 'merge' ? cardOfBatch(board, id) !== null : board[HOLDER[prefix]]?.has(id) ?? false;
};
export const LATER_OF_NOTHING = {
  write({ file }, laters, { spell }, { board }) {
    const odd = [...laters].filter(([key]) => !isHeld(board, key)).map(([key, one]) => ({ key, ...laterText(board, one) }));
    return odd.length ? [[file, 'later', spell(plain(odd), ['laters'])]] : [];
  },
  read({ file }, files, { value, after }) {
    const held = value(files.get(file)?.later ?? []);
    after((board) => { for (const { key, ...one } of held) laterMeant(board, key, one); });
    return new Map();
  },
  folder: false,
};
