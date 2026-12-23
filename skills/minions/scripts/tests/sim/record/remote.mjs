import { memoryRecord } from './store.mjs';

// A place in memory where machines meet, each with a record in memory of its own. old holds the ages a record is given, and limit
// is how long a machine waits for an answer, in milliseconds.
export function memoryPlace({ old, limit }) {
  let line = [];
  let clones = 0;
  let trips = 0;
  let away = null;
  let words = null;
  let lost = null;
  let slow = 0;
  let before = null;
  let unreached = false;
  let byHand = 0;

  const newest = () => line.at(-1)?.[0] ?? null;
  const once = {
    before() {
      const run = before;
      before = null;
      run?.();
    },
    lost() {
      const when = lost;
      lost = null;
      return when;
    },
  };

  function clone() {
    const record = memoryRecord(old, `machine-${++clones}`);
    // one way there and back: false when the machine stopped waiting
    const trip = () => {
      trips++;
      record.pass(Math.min(slow, limit));
      return slow <= limit;
    };
    let known = null;
    // when a look was killed while it noted what it saw, by the clock of the machine
    let clock = 0;
    let cut = null;
    const note = (tip) => {
      if (cut !== null && clock - cut <= old.lock) return false;
      cut = null;
      known = tip;
      return true;
    };
    const remote = {
      bring() {
        if (!trip()) return { answer: 'away', words: `no answer within ${limit / 1000} s` };
        if (away !== null) return { answer: 'away', words: away };
        record.lay(line);
        const tip = newest();
        if (known !== null && !line.some(([one]) => one === known)) return { answer: 'moved', tip, known };
        if (tip === known) return { answer: 'brought', tip };
        const foreign = line.slice(line.findIndex(([one]) => one === known) + 1).find(([, write]) => write.byHand !== undefined);
        if (foreign) return { answer: 'foreign', write: foreign[0], by: foreign[1].byHand };
        return note(tip) ? { answer: 'brought', tip } : { answer: 'locked' };
      },
      handOver(from, to) {
        const under = record.lineTo(from);
        const whole = record.lineTo(to);
        if (!under || !whole || whole.length <= under.length || (whole[under.length - 1]?.[0] ?? null) !== from) return null;
        const inTime = trip();
        if (away !== null) return { answer: 'away', words: away };
        if (unreached) {
          unreached = false;
          return { answer: 'away', words: 'the connection broke' };
        }
        once.before();
        const when = once.lost();
        if (when === 'before') return { answer: 'unanswered' };
        const first = newest() === from;
        if (first && words === null) line = whole;
        if (when === 'after' || !inTime) return { answer: 'unanswered' };
        if (first && words === null) return { answer: note(to) ? 'taken' : 'unanswered' };
        // the look at the tip there, which tells the two apart
        trips++;
        return first ? { answer: 'refused', words } : { answer: 'late' };
      },
    };
    return {
      open: record.open,
      pass(ms) {
        clock += ms;
        record.pass(ms);
      },
      remote: () => remote,
      cutLook() {
        cut = clock;
      },
      force(tip) {
        line = record.lineTo(tip);
      },
    };
  }

  return {
    clone,
    first(run) {
      before = run;
    },
    unreached(is = true) {
      unreached = is;
    },
    byHand(person, changes) {
      const files = new Map([...(line.at(-1)?.[1].files ?? []), ...Object.entries(changes)]);
      line = [...line, [`by hand ${++byHand}`, { from: newest(), files, lines: [], since: 0, byHand: person }]];
      return newest();
    },
    refuse(said) {
      words = said;
    },
    away(is) {
      away = is ? 'the place is not there' : null;
    },
    deny(said) {
      away = said;
    },
    lose(when) {
      lost = when;
    },
    slow(ms) {
      slow = ms;
    },
    trips: () => trips,
  };
}
