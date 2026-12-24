// What a board asks of its past: the history of its record up to one tip, read when it is first asked for. A board that was read from that tip carries it.
//
// Handed in: store; tip; files, those of the board; boardAt(tip), the board as a tip has it, without what one machine keeps of its own; and boardWith(files), this board
// with these files.
//
//   tip              the write the board was read from
//   acts()           every act before this board was read, the oldest first, as far as its line tells it (lines.mjs)
//   writer(fact)     { person, machine } of the act that made a thing of another machine, which the board has by its fact (names.mjs), or null
//   frees(card)      { person, machine, at, n, words } of each act that took a card from the machine that held it, the oldest first
//   upTo(n)          { key, then }: the board after the act of this number, then() reading it, and a key that stays while the acts up to it do
//   whole(thing, board)   a thing of which the board has only the line, whole as it was when it ended, read for that board
//   brought          the texts of all that was asked whole, by the file each had
//
// and what gone.mjs tells of the things that have ended.
import { filesOfWhole, readThing } from '../domain/board.mjs';
import { actOf } from '../domain/lines.mjs';
import { actIn } from '../domain/names.mjs';
import { goneFrom } from './gone.mjs';

// the file went with the newest write that changed it, unless the number is another thing's by now
const NEAR = 2;

export function pastOf({ store, tip, files, boardAt, boardWith }) {
  let held = null;
  const written = () => (held ??= store.lines(null, tip));
  const lines = () => written().filter((line) => !line.second);
  const brought = new Map();
  const past = {
    tip,
    brought,
    acts: () => lines().map(actOf),
    writer(fact) {
      const { at, n } = actIn(fact);
      const line = lines().find((one) => one.n === n && one.at === at);
      return line ? { person: line.person, machine: line.machine } : null;
    },
    frees: ({ id }) => lines().filter(({ act, of }) => ['batch.cancel', 'card.carry'].includes(act) && of?.cards?.includes(id)).map(({ person, machine, at, n, words }) => ({ person, machine, at, n, words })),
    upTo(n) {
      const last = lines().findLast((line) => line.n <= n);
      // an act may stand in two writes, and the board after it is that of the second
      const then = last ? written().findLast((line) => line.id === last.id).tip : null;
      return { key: String(then), then: () => boardAt(then) };
    },
    whole(thing, board) {
      for (const most of [NEAR, Infinity]) {
        for (const file of filesOfWhole(thing)) {
          const text = store.versions(file, most, tip).find((version) => version.text && JSON.parse(version.text).id === thing.id)?.text;
          if (!text) continue;
          brought.set(file, text);
          return readThing(file, text, board);
        }
      }
      throw new Error(`the history of the board does not hold ${thing.id} as it was when it ended`);
    },
    // an act of this process may have moved the tip since
    ...goneFrom({ store, tip: () => past.tip, lines: written, files, boardWith }),
  };
  return past;
}
