// One act on the record: read the newest state, let the act say what it changes there, make that write and move the tip to it. When
// another write came first the act starts again from the newest state, so no write is lost and none is written over; when another
// write holds the tip the same move is tried again, and the store takes away a lock that belongs to nobody alive.
//
// decide(files)  what the act does to a state: { changes, lines } as the store takes them, or { refused } with why it does not fit.
//                It runs again for each new state, so it changes nothing but what it returns.
// Handed in: store, now() in milliseconds, pause(ms), and chance() from 0 to 1, which keeps two writers from meeting again and again.
//
// Returns { tip, tries } for an act that is in the record, { refused, tries } for one that does not fit, and { gaveUp, tries } when
// others were first or held the tip for as long as an act may take. Nothing is written in the last two.
export const LONGEST_ACT = 120_000;
const LONGEST_PAUSE = 500;

export function act({ store, now, pause, chance }, decide, longest = LONGEST_ACT) {
  const end = now() + longest;
  let misses = 0;
  const goesOn = () => {
    if (now() >= end) return false;
    misses += 1;
    pause(chance() * Math.min(LONGEST_PAUSE, 10 * 2 ** misses));
    return true;
  };
  for (let tries = 1; ; tries++) {
    const { tip: from, files } = store.read();
    const { refused, changes, lines } = decide(files);
    if (refused !== undefined) return { refused, tries };
    const to = store.make({ from, changes, lines });
    let answer = to === null ? 'late' : store.move(from, to);
    while (answer === 'locked' && goesOn()) answer = store.move(from, to);
    if (answer === 'moved') return { tip: to, tries };
    if (answer === 'locked') return { gaveUp: `another write held the record for ${longest / 1000} seconds: nothing is written`, tries };
    if (!goesOn()) return { gaveUp: `other writes came first for ${longest / 1000} seconds, ${tries} times: nothing is written`, tries };
  }
}
