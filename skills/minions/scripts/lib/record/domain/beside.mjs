// What a person is waited for with, and what they put off, on a thing that another line of the list writes: a card, a requirement, a change, a pruning. Each is
// a field of the file of that thing:
//
//   waits         { kind, since, asks, again, for }: that it waits for a person, since when, which lead's thread asked, and when it was last brought back. What the person is shown is worked out
//                 from the thing itself. One entry has one such block at most
//   said          what they said to it in their own words, while no lead has recorded how it reads (words.mjs)
//   later         until when a person put it off; later_merge: the same of the pull request of the batch in which the card has the lowest number
//   texts         on a matter: each text that goes out from it (texts.mjs)
import { MERGE, cardOfMerge, laterMeant, laterText, mergeMeant } from './put-offs.mjs';
import { plain } from './shapes.mjs';
import { spokenMeant, spokenText } from './words.mjs';

// part: whose things have the files, and shape, which writes and reads these. pairsOf(value, board) -> [id, what the field says]; hear(id, held, board) puts it back
// on the board. What stands beside a thing that has ended went with its file, and is in the last one it had
export const besideThe = (part, shape, name, pairsOf, hear, empty) => ({
  write(kind, value, { spell }, { board, homes, wholes }) {
    const pieces = [];
    for (const [id, held] of pairsOf(value, board)) {
      const home = homes.get(id);
      if (home?.part !== part || (home.ends && !wholes)) continue;
      (home.ends ? wholes : pieces).push([home.file, name, spell(plain(held), [part, id, name])]);
    }
    return pieces;
  },
  read(kind, files, { value, after }) {
    const held = [...files.values()].filter((one) => Object.hasOwn(one, name)).map((one) => [one.id, value(one[name])]);
    after((board) => { for (const [id, one] of held) hear(id, one, board); });
    return empty?.();
  },
  folder: true,
  ...(shape.takes ? { takes: (file) => shape.takes(file) && !file.endsWith('.jsonl') } : {}),
});

export const WAITS = (part, shape) => besideThe(part, shape, 'waits', (waits) => [...waits].map(([id, { kind, since, asks, again }]) => [id, { kind, since, asks, again, for: null }]), (id, { kind, since, asks, again }, board) => board.waits.set(id, { kind, since, asks, again }));

export const SAID = (part, shape) => besideThe(part, shape, 'said', (spoken) => [...spoken].map(([id, one]) => [id, spokenText(one)]), (id, held, board) => board.spoken.set(id, spokenMeant(held)));

const PREFIX = { cards: 'task', changes: 'change', prunings: 'pruning' };
export const LATER = (part, shape) => besideThe(
  part, shape, 'later',
  (laters, board) => [...laters].filter(([key]) => key.startsWith(`${PREFIX[part]}:`)).map(([key, one]) => [key.slice(PREFIX[part].length + 1), laterText(board, one)]),
  (id, held, board) => laterMeant(board, `${PREFIX[part]}:${id}`, held),
);

export const LATER_MERGE = (shape) => besideThe(
  'cards', shape, 'later_merge',
  (laters, board) => [...laters].filter(([key]) => key.startsWith(MERGE)).map(([key, one]) => [cardOfMerge(board, key), { of: key.slice(MERGE.length), ...laterText(board, one) }]),
  (id, { of, ...held }, board) => mergeMeant(board, `${MERGE}${of}`, id, held),
);

// what was put off of a thing that the board does not have
const HOLDER = { q: 'questions', task: 'cards', change: 'changes', pruning: 'prunings' };
const isHeld = (board, key) => {
  const [prefix, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  return prefix === 'merge' ? cardOfMerge(board, key) !== null : board[HOLDER[prefix]]?.has(id) ?? false;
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
