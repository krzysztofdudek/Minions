// One act on the record: read the newest state, let the act say what it changes there, make that write and move the tip to it. When
// another write came first the act starts again from the newest state, so no write is lost and none is written over; when another
// write holds the tip the same move is tried again, and the store takes away a lock that belongs to nobody alive.
//
// decide(files)  what the act does to a state: { changes, lines } as the store takes them, or { refused } with why it does not fit.
//                It runs again for each new state, so it changes nothing but what it returns.
//                An act that must leave a state in the history and then change it again, as when a file is filled and then goes, adds
//                after: the changes of a second write on top of the first. The tip moves over both or over neither, and the second
//                write holds its own line for each line of the act, under the same id, marked second. The last of them says gone, what
//                went with that write, when the act gives it.
// Handed in: store, now() in milliseconds, pause(ms), and chance() from 0 to 1, which keeps two writers from meeting again and again.
//
// Returns { tip, tries } for an act that is in the record, { refused, tries } for one that does not fit, and { gaveUp, tries } when
// others were first or held the tip for as long as an act may take. Nothing is written in the last two.
import { patience } from './patience.mjs';

export const LONGEST_ACT = 120_000;

// without a line of its own the second write would pass on another machine for one made by hand
const secondOf = ({ id, person, machine, at, act: did, nos }, gone) => ({ id, person, machine, at, act: `finishes the act before: ${did}${gone ? `${GONE}${gone}` : ''}`, ...(nos && { nos }), words: null, second: true });

const GONE = ' · gone: ';
// what the second writes of these lines say went
export const goneIn = (lines) => lines.filter((line) => line.second && line.act.includes(GONE)).map((line) => line.act.slice(line.act.lastIndexOf(GONE) + GONE.length));

// the tip after the write or the two writes of an act on the tip from, null when the store holds that tip no more
export function written(store, from, { changes, lines, after, gone }) {
  const first = store.make({ from, changes, lines });
  if (first === null || after === undefined) return first;
  return store.make({ from: first, changes: after, lines: lines.map((line, i) => secondOf(line, i === lines.length - 1 ? gone : null)) });
}

export function act({ store, now, pause, chance }, decide, longest = LONGEST_ACT) {
  const goesOn = patience({ now, pause, chance }, longest);
  for (let tries = 1; ; tries++) {
    const { tip: from, files } = store.read();
    const { refused, ...write } = decide(files);
    if (refused !== undefined) return { refused, tries };
    const to = written(store, from, write);
    let answer = to === null ? 'late' : store.move(from, to);
    while (answer === 'locked' && goesOn()) answer = store.move(from, to);
    if (answer === 'moved') return { tip: to, tries };
    if (answer === 'locked') return { gaveUp: `another write held the record for ${longest / 1000} seconds: nothing is written`, tries };
    if (!goesOn()) return { gaveUp: `other writes came first for ${longest / 1000} seconds, ${tries} times: nothing is written`, tries };
  }
}
