import { memoryRecord } from './store.mjs';

// A place in memory where machines meet, each with a record in memory of its own. old holds the ages a record is given, and limit
// is how long a machine waits for an answer, in milliseconds.
export function memoryPlace({ old, limit }) {
  let line = [];
  let clones = 0;
  let trips = 0;
  let away = false;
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
    const remote = {
      bring() {
        if (!trip() || away) return { answer: 'away' };
        record.lay(line);
        return { answer: 'brought', tip: newest() };
      },
      handOver(from, to) {
        const under = record.lineTo(from);
        const whole = record.lineTo(to);
        if (!under || !whole || whole.length <= under.length || (whole[under.length - 1]?.[0] ?? null) !== from) return null;
        const inTime = trip();
        if (away) return { answer: 'away' };
        once.before();
        const when = once.lost();
        if (when === 'before') return { answer: 'unanswered' };
        const first = newest() === from;
        if (first && words === null) line = whole;
        if (when === 'after' || !inTime) return { answer: 'unanswered' };
        if (first && words === null) return { answer: 'taken' };
        // the look at the tip there, which tells the two apart
        trips++;
        return first ? { answer: 'refused', words } : { answer: 'late' };
      },
    };
    return { open: record.open, pass: record.pass, remote: () => remote };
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
      away = is;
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
