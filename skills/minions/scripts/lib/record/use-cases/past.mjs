// What a board asks of its past: the history of its record up to one tip, read when it is first asked for. A board that was read from that tip carries it.
//
// Handed in: store; tip; boardAt(tip), the board as a tip has it, without what one machine keeps of its own; has(file), whether the board it was read from
// has this file; and boardWith(files), this board with these files more, each name with its text.
//
//   tip              the write the board was read from
//   lastBy(ms)       the number of the last act that is over by this moment
//   acts()           every act before this board was read, the oldest first, as far as its line tells it (lines.mjs)
//   upTo(n)          { key, then }: the board after the act of this number, then() reading it, and a key that stays while the acts up to it do
//   whole(thing, board)   a thing of which the board has only the line, whole as it was when it ended, read for that board
//   brought          the texts of all that was asked whole, by the file each had
//   gone()           what the second writes say left the record without a line of its own, and textOf(file), the last text of such a file, null when there is none
//   withGone(label)  this board with a question, a rule or a text that has gone, each rule that ended it or was ended by it, and what ended those, as they stood
//                    last, or null when there was none of that number
import { filesOfWhole, readThing } from '../domain/board.mjs';
import { fileOfLabel } from '../domain/leaving.mjs';
import { actOf } from '../domain/lines.mjs';
import { goneIn } from './act.mjs';

// the file went with the newest write that changed it, unless the number is another thing's by now
const NEAR = 2;

export function pastOf({ store, tip, boardAt, has, boardWith }) {
  let held = null;
  const written = () => (held ??= store.lines(null, tip));
  const lines = () => written().filter((line) => !line.second);
  const brought = new Map();
  const past = {
    tip,
    brought,
    lastBy: (ms) => lines().reduce((n, line) => (Date.parse(line.at) + 1000 <= ms ? Math.max(n, line.n) : n), 0),
    acts: () => lines().map(actOf),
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
    gone: () => goneIn(written()),
    // an act of this process may have moved the tip since
    textOf: (file) => (past.tip === null ? null : store.versions(file, NEAR, past.tip).find((one) => typeof one.text === 'string')?.text ?? null),
    withGone(label) {
      const back = new Map();
      const put = (name) => {
        const file = name ? fileOfLabel(name) : null;
        const text = file && !has(file) && !back.has(file) ? past.textOf(file) : null;
        if (text === null) return;
        back.set(file, text);
        const { ended, overturns } = JSON.parse(text);
        [ended?.by, overturns].forEach(put);
      };
      put(label);
      return back.size ? boardWith(back) : null;
    },
  };
  return past;
}
