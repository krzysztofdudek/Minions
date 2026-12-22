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
    const remote = {
      bring() {
        if (!trip()) return { answer: 'away', words: `no answer within ${limit / 1000} s` };
        if (away !== null) return { answer: 'away', words: away };
        record.lay(line);
        const tip = newest();
        if (known !== null && !line.some(([one]) => one === known)) return { answer: 'moved', tip, known };
        known = tip;
        return { answer: 'brought', tip };
      },
      handOver(from, to) {
        const under = record.lineTo(from);
        const whole = record.lineTo(to);
        if (!under || !whole || whole.length <= under.length || (whole[under.length - 1]?.[0] ?? null) !== from) return null;
        const inTime = trip();
        if (away !== null) return { answer: 'away', words: away };
        once.before();
        const when = once.lost();
        if (when === 'before') return { answer: 'unanswered' };
        const first = newest() === from;
        if (first && words === null) line = whole;
        if (when === 'after' || !inTime) return { answer: 'unanswered' };
        if (first && words === null) {
          known = to;
          return { answer: 'taken' };
        }
        // the look at the tip there, which tells the two apart
        trips++;
        return first ? { answer: 'refused', words } : { answer: 'late' };
      },
    };
    return {
      open: record.open,
      pass: record.pass,
      remote: () => remote,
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
