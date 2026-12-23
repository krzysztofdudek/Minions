// What a requirement holds of its criteria: whether each is met, since when, on which commit and by what, and what took it away. It stands in the file of the
// requirement and is written only when a criterion turns: that a criterion still holds is read from the results of its tests (results.mjs).
//
//   now     one for each criterion, in their order; aside: those of words the requirement had and may say again, each with its words
//   n       since when it says these words, and what is told only where it is so: born, back, runs, move, mended, taken, returned, judged, repairs (proofs.mjs says what each is)
//   marks   the first result that counted for it, where that is another one than the results say: the first of the stretch in which its tests pass
//   metAt, lostAt   the act that met it and the act that took it away, with the commit, the check and the cards
//
// What a criterion shares with the text of its requirement, its words and its place, is not told again.
import { mentionOf } from './runs.mjs';
import { plain } from './shapes.mjs';

const EMPTY = Object.freeze({ born: null, back: 0, runs: 0, move: null, mended: 0, judged: 0 });
const PROBE = 'probe';
const CHECK = 'check';

const only = (fields, usual) => Object.fromEntries(Object.entries(fields).filter(([key, value]) => value !== usual[key]));
const listed = (fields) => Object.fromEntries(Object.entries(fields).filter(([, list]) => list.length));
const frozen = (value) => (value ? Object.freeze(value) : null);

// Which results a mark is of, and the first of those results, which a mark mostly says again: the tests named on the criterion now, a command, a whole check, or
// other tests than it names now, whose results may lie on another machine only.
function ofMark(board, req, index, key) {
  const named = req.named?.[index];
  const x = named ? board.resultsOf(req, named) : null;
  // the results of a requirement that was dropped are kept by the machine that has them
  if (x?.key === key && req.mark !== 'dropped') return { of: {}, start: x };
  if (board.probes.has(key)) return { of: { [PROBE]: key }, start: board.probes.get(key).greens };
  if (!key.includes('\0')) return { of: { [CHECK]: key }, start: board.proofs.whole.get(`${board.repoKey(req.repoGiven)}\0${key}`) };
  return { of: { tests: key }, start: null };
}

const startOf = (start) => ({ first: start?.first ?? null, once: start ? start.once ?? start.first : null });

function markText(board, req, index, [key, mark]) {
  const { of, start } = ofMark(board, req, index, key);
  const usual = startOf(start);
  return { ...of, ...Object.fromEntries(['first', 'once'].filter((which) => mark[which] !== usual[which]).map((which) => [which, mentionOf(board, mark[which])])) };
}

function readMark(board, req, index, find, { probe, check, tests, first, once }) {
  const key = probe ?? check ?? tests ?? board.resultsOf(req, req.named[index]).key;
  const usual = startOf(ofMark(board, req, index, key).start);
  return [key, { first: first ? find(first) : usual.first, once: once ? find(once) : usual.once }];
}

// A look that a review gave names the act of its verdict and not the review, which lies on the machine that asked for it.
const lookText = ({ by, note, given, n, at, commit, tip, waits, card }) => ({ by, note, ...(given === n ? {} : { given }), n, at, commit, tip, ...listed({ waits }), card });
const readLook = (board, { by, note, n, given = n, at, commit, tip, waits = [], card }) => ({ by, note, review: [...board.reviews.values()].find((r) => r.verdict?.n === given)?.id ?? null, given, n, at, commit, tip, waits: Object.freeze(waits), card });

// the act that turned a criterion, with what it did under a name of its own: this is no act, only what such a one said
const turnText = (act) => act && (({ do: what, ...rest }) => ({ ...rest, what }))(act);
const readTurn = (held) => held && (({ what, n, at, ...rest }) => Object.freeze({ n, at, do: what, ...rest }))(held);

function slotFields(board, req, slot, index) {
  return {
    n: slot.n, ...only({ born: slot.born, back: slot.back, runs: slot.runs, move: slot.move, mended: slot.mended, judged: slot.judged }, EMPTY),
    ...listed({ taken: slot.taken, returned: slot.returned, repairs: slot.repairs, marks: [...slot.marks].map((mark) => markText(board, req, index, mark)), looks: slot.looks.map(lookText) }),
    met: slot.met, ...(slot.ok === slot.met ? {} : { ok: slot.ok }),
    ...only({ metAt: turnText(slot.metAt), lostAt: turnText(slot.lostAt) }, { metAt: null, lostAt: null }),
  };
}

function readSlot(board, req, find, c, index, held) {
  const { n, born, back, runs, move, mended, judged, taken = [], returned = [], repairs = [], marks = [], looks = [], met, ok = met, metAt, lostAt } = { ...EMPTY, metAt: null, lostAt: null, ...held };
  for (const act of [metAt, lostAt]) frozen(act?.cards);
  return {
    req: req.id, c, n, born: frozen(born), back, runs, move: frozen(move), mended, taken, returned, judged, repairs,
    marks: new Map(marks.map((mark) => readMark(board, req, index, find, mark))), looks: looks.map((look) => readLook(board, look)), ok, met, metAt: readTurn(metAt), lostAt: readTurn(lostAt),
  };
}

// the criteria, the acts that said them and the agreed text that the values were made for; made anew at the next act that reaches them when these are others by now
const madeFor = ({ criteria, said, agreed }) => ({ criteria, said, agreed });
const isCurrent = (p, req) => p.criteria === req.criteria && p.said === req.said && p.agreed === req.agreed;

export const STANDING = {
  write(p, req, { spell, place }, board) {
    const current = isCurrent(p, req);
    const slotText = (list, slot, index) => {
      const text = spell(plain(slotFields(board, req, slot, list === 'now' ? index : null)), [...place, list, index]);
      const words = current && list === 'now' && slot.c === req.criteria[index] ? null : spell(slot.c, [...place, list, index, 'c']);
      return words === null ? text : `{"c":${words},${text.slice(1)}`;
    };
    const list = (name) => (p[name].length ? [`${JSON.stringify(name)}:[${p[name].map((slot, i) => slotText(name, slot, i)).join()}]`] : []);
    const then = current ? [] : [`"madeFor":${spell(madeFor(p), [...place, 'madeFor'])}`];
    return `{${[...then, ...list('now'), ...list('aside'), `"proven":${JSON.stringify(p.proven ?? null)}`].join()}}`;
  },
  // the marks name what the results and the commands hold, so those have to stand
  last: true,
  read(held, req, board, find) {
    const { criteria, said, agreed } = held.madeFor ?? req;
    const slots = (name) => (held[name] ?? []).map(({ c, ...rest }, i) => readSlot(board, req, find, c ?? criteria[i], name === 'now' ? i : null, rest));
    return { criteria, said, agreed, now: slots('now'), aside: slots('aside'), ...(held.proven === null ? {} : { proven: held.proven }) };
  },
};

const ofProbe = ({ id }) => ({ probe: id });

// what the command of a probe showed last on the target
export const LAST_RUN = {
  write: (run, probe, { spell, place }, board) => spell(plain(mentionOf(board, run, ofProbe(probe))), place),
  read: (held, probe, board, find) => find(held, ofProbe(probe)),
};

// Why it guards no longer. The batch that mended what it showed is known to the machine that landed it, so here stands only that it was mended.
export const RETIRED = {
  write: (retired, probe, { spell, place }) => spell({ ...retired, mended: retired.mended ? true : null }, place),
  read: (held) => held,
};

// the last time it passed there, and since when it does
export const GREEN_RUN = {
  write: ({ green, first }, probe, { spell, place }, board) => spell(plain({ ...mentionOf(board, green, ofProbe(probe)), ...(first === green ? {} : { since: mentionOf(board, first, ofProbe(probe)) }) }), place),
  read(held, probe, board, find) {
    const green = find(held, ofProbe(probe));
    return { green, first: held.since ? find(held.since, ofProbe(probe)) : green };
  },
};
