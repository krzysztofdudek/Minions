// Boards made of the same acts in every order. Each act is done once by the command of the tool that does it, and what that command wrote is kept; an order
// is those lines laid one after another with numbers of their own and read as the tool reads a record, so thousands of orders take seconds.
//
//   const made = kept(e)            before the first act: what the board holds then is what every order starts from
//   made.act('dropped', () => …)    does the act and keeps what it wrote under that name
//   made.after(['dropped', …])      the board after these acts, in this order
//
// speak: the names of acts that are his words over the gaps of the board as it stands then, so their lines are written anew for each order.
import { fold } from '../lib/state.mjs';
import { heldEntries } from '../lib/shipping.mjs';
import { releasedOver, wordsOver } from '../lib/gaps.mjs';

// what the gate reads: held, over when his words let out all that would hold, none when nothing would
export function answer(b) {
  const { changes, unproven } = heldEntries(b);
  const own = new Set([...changes.holding, ...changes.over].map((x) => x.req?.id));
  const alone = unproven.filter((x) => !own.has(x.req.id));
  if (changes.holding.length || alone.some((x) => !releasedOver(b, x))) return 'held';
  return changes.over.length || alone.length ? 'over' : 'none';
}

function wordsNow(b) {
  const { changes, unproven } = heldEntries(b);
  return wordsOver(b, [...changes.holding, ...unproven.filter((x) => !releasedOver(b, x))]);
}

export function kept(e) {
  const read = () => e.events();
  const start = read();
  const acts = new Map();

  // an act that takes back a landing takes back the last one that stands in its order
  const lay = (events, name) => {
    const { lines, takes } = acts.get(name);
    let n = Math.max(...events.map((x) => x.n));
    const ids = new Map(lines.map((x, i) => [x.id, `order.${n + i + 1}`]));
    if (takes) {
      const gone = new Set(events.filter((x) => x.do === 'batch.revert').map((x) => x.batch));
      const last = events.findLast((x) => x.do === 'batch.land' && !gone.has(x.batch));
      if (!last) return events;
      ids.set(takes, last.batch);
    }
    const said = JSON.stringify(lines).replace(/"([^"\\]+)"/g, (whole, id) => (ids.has(id) ? JSON.stringify(ids.get(id)) : whole));
    return [...events, ...JSON.parse(said).map((x) => ({ ...x, n: ++n }))];
  };

  // his words are recorded only while something they can let out holds, as the command does
  const next = ({ events, board }, name) => {
    if (acts.get(name).speaks) {
      const changes = wordsNow(board);
      if (!changes.length) return { events, board };
      const said = lay(events, name).map((x, i) => (i >= events.length && x.do === 'gate.over' ? { ...x, changes } : x));
      return { events: said, board: fold(said) };
    }
    const laid = lay(events, name);
    return laid === events ? { events, board } : { events: laid, board: fold(laid) };
  };

  return {
    act(name, done, { speaks = false, only = () => true } = {}) {
      const before = read().length;
      done();
      const lines = read().slice(before).filter(only);
      if (!lines.length) throw new Error(`the act "${name}" wrote nothing`);
      acts.set(name, { lines, speaks, takes: lines.find((x) => x.do === 'batch.revert')?.batch ?? null });
    },
    start: () => ({ events: start, board: fold(start) }),
    next,
    after: (names) => names.reduce(next, { events: start, board: fold(start) }).board,
  };
}
