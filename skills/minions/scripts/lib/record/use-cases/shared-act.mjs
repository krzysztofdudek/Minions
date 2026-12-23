// One act on the record of a shared board, or none, which only looks: bring what is new at the place its machines meet in, make the
// write on the newest tip there, hand it over, and move the board's own tip only after it was taken. When another machine was first
// the act starts again from the newest state.
//
// The board's own line is what the place holds and, above it, the writes that wait: those made while the place was away. Each look
// that reaches the place sends them, together with the act of that look. As long as nobody else wrote they go in as they stand;
// otherwise each is done again on the newest state, and one that no longer fits is put aside. A waiting write whose ids stand in the
// line there went in before and is dropped.
//
// An act of two writes is one act here: both go over in one hand, and when it is done again both are made anew from the lines of the
// first, or neither is.
//
// Several writes go as one, but another command of this machine can send some of them again without the others. So what became of an
// act is told by its own ids in the line there and by nothing else, never by those of a write that was sent beside it.
//
// deed           null to look alone, or { decide, once }: decide(files) as act() takes it, whose write holds at least one line and
//                carries the same ids each time it runs, and once for an act that must happen only once, which is never written on
//                this machine alone.
// asked          what an earlier try of the same deed gave back as unanswered.
// Handed in, beside what act() takes: remote; redo(lines), which gives the decide of a waiting write from its lines, under the same
// ids; and putAside({ lines, why }), which keeps a write that no longer fits. It is called before the write leaves the board's line,
// so after a stop between the two it is called again for the same ids.
//
// Returns one of these, with tries, madeAgain: true when the line there was gone and was made again from the newest tip this machine
// had seen, and aside, the writes put aside, when there are any:
//   { tip }                     it stands at the place, in the write tip; of a look alone, the newest tip there.
//   { tip, waits: words }       it stands on this machine alone and is sent later; words say why the place was not reached.
//   { refused }                 it does not fit the newest state. Nothing of it is written, as in all that follow but unanswered.
//   { away: words }             the place was not reached, and the act cannot be made without it, or there was none to make.
//   { hostRefused: words }      the host said no several times, seconds apart, while nobody else wrote there: it does not take the act,
//                               or a write that waits here and goes before it.
//   { moved: { tip, known } }   the line there was moved back or written anew, without what this machine has seen there, and nothing was
//                               handed over on it.
//   { byHand: words }           somebody changed the line there without this tool; words name the write and the person, and nothing was
//                               handed over on it.
//   { gaveUp }                  others were first for as long as an act may take.
//   { unanswered: { from, to, ids }, words }   it was sent and nobody knows whether it went in: it is neither made nor refused until a
//                               later try of the same deed, given this as asked, finds its ids in the line there or makes it.
// unanswered also stands beside moved and byHand, when the deed had been sent before.
import { LONGEST_ACT, act, written } from './act.mjs';
import { patience } from './patience.mjs';

const NO_ANSWER = 'the writes were sent and no answer came';
// A host also says no while the push of another machine holds the branch, and the tip there is still the old one then. So its no is
// believed only when it stands after these pauses, in milliseconds.
const NO_PAUSES = [1_000, 2_000];

const idsOf = (lines) => lines.map(({ id }) => id);

// the lines of several writes, act by act: the second write of an act adds nothing to the lines of its first
function writesOf(lines) {
  const writes = new Map();
  for (const { tip, ...line } of lines) if (!line.second) writes.set(tip, [...(writes.get(tip) ?? []), line]);
  return [...writes.values()];
}

// the last write that carries all these ids among the lines of a line, null when there is none
function writeWith(ids, lines) {
  const tips = ids.map((id) => lines.findLast((line) => line.id === id)?.tip ?? null);
  return tips.includes(null) ? null : tips[0];
}

export function sharedAct({ store, remote, redo, putAside, ...hands }, deed, { asked = null, longest = LONGEST_ACT } = {}) {
  const end = hands.now() + longest;
  const goesOn = patience(hands, longest);
  const more = {};
  let tries = 0;
  // the deed was handed over in this write and no answer came: { from, to, ids }
  let open = asked;
  // what became of the deed, once that is known and only waiting writes are left to send
  let done = null;
  // the deed does not fit the newest state that was seen, or it did
  let refusal = null;
  let fitted = false;
  let noes = { from: undefined, count: 0 };
  let makingAgain = false;
  const putAsideIds = new Set();
  const unanswered = () => open && { unanswered: { from: open.from, to: open.to, ids: open.ids } };

  const linesFrom = (tip, to) => store.lines(tip, to) ?? store.lines(null, to);

  // the writes on the line of own that are neither at the place, up to the tip there, nor put aside
  function waitingOn(own, there) {
    const arrived = store.lines(own, there);
    return writesOf(store.lines(there, own)).filter((lines) => writeWith(idsOf(lines), arrived) === null && !idsOf(lines).every((id) => putAsideIds.has(id)));
  }

  // the tip after a write on tip, or why it does not fit there
  function made(tip, decide, ids = null) {
    const { refused, ...write } = decide(store.read(tip).files);
    if (refused !== undefined) return { refused };
    const own = idsOf(write.lines);
    // without its ids nobody could tell later whether it went in
    if (own.length === 0 || (ids && ids.join('\n') !== own.join('\n'))) throw new Error(`an act of a shared board keeps the ids of its lines: ${ids?.join(', ') ?? 'it had none'} became ${own.join(', ') || 'none'}`);
    return { tip: written(store, tip, write), ids: own };
  }

  // the writes to hand over on the tip there: what waits here and then the deed, whose ids they name
  function plan(there) {
    const { tip: own } = store.read();
    const left = waitingOn(own, there);
    const aside = [];
    let tip = there;
    if (left.length > 0 && store.lines(own, there).length === 0) tip = own;
    else for (const lines of left) {
      const again = made(tip, redo(lines), idsOf(lines));
      if (again.refused === undefined) tip = again.tip;
      else aside.push({ lines, why: again.refused });
    }
    if (!deed || done) return { from: there, to: tip, ids: [], outcome: done ?? { tip }, aside };
    const { refused, tip: to, ids } = made(tip, deed.decide);
    fitted = refused === undefined;
    refusal = fitted ? null : { refused };
    return fitted ? { from: there, to, ids, outcome: { tip: to }, aside } : { from: there, to: tip, ids: [], outcome: refusal, aside };
  }

  // Moves the board's own tip to a tip that is at the place. False when writes stand on the own line that are not at the place: another
  // command of this machine added them meanwhile.
  function follow(tip) {
    for (;;) {
      const { tip: own } = store.read();
      if (own === tip) return true;
      if (waitingOn(own, tip).length > 0) return false;
      const moved = store.move(own, tip);
      if (moved === 'moved') return true;
      // the next look moves it when another write holds it for all this time
      if (moved === 'locked' && !goesOn()) return true;
    }
  }

  // what is true once the tip is at the place; null when there is more to send
  function arrive(tip, { outcome, aside }) {
    for (const write of aside) {
      putAside(write);
      for (const id of idsOf(write.lines)) putAsideIds.add(id);
    }
    if (aside.length > 0) more.aside = [...(more.aside ?? []), ...aside];
    open = null;
    if (follow(tip)) return outcome;
    if (deed) done = outcome;
    return goesOn() ? null : outcome;
  }

  // the place cannot be asked any further
  function alone(words) {
    if (done ?? refusal) return done ?? refusal;
    if (!deed) return { away: words };
    // another look of this machine may have brought it
    const brought = open && writeWith(open.ids, linesFrom(open.from));
    if (brought) return { tip: brought };
    if (!deed.once) {
      // when what was sent went in after all, its ids tell the next look so
      const { tries: _, ...own } = act({ store, ...hands }, deed.decide, Math.max(0, Math.ceil((end - hands.now()) / 1000)) * 1000);
      if (own.tip !== undefined) return { ...own, waits: words };
      // the own line is older than what was seen there, so its no to an act that fitted there says nothing
      if (!open && !(own.refused !== undefined && fitted)) return own;
    }
    return open ? { ...unanswered(), words } : { away: words };
  }

  function again(why) {
    if (goesOn()) return null;
    if (open) return alone(NO_ANSWER);
    return done ?? refusal ?? { gaveUp: `${why} for ${longest / 1000} seconds, ${tries} times: nothing is written` };
  }
  const late = () => again('other machines came first');

  function hostSaysNo(from, words) {
    if (done) return done;
    noes = { from, count: noes.from === from ? noes.count + 1 : 1 };
    const ms = NO_PAUSES[noes.count - 1];
    if (ms !== undefined && hands.now() + ms < end) {
      hands.pause(ms);
      return null;
    }
    // a no to what was sent before says nothing of the first time
    return open ? alone(words) : refusal ?? { hostRefused: words };
  }

  function hand(next) {
    const said = remote.handOver(next.from, next.to);
    // a sweep took what was sent long ago: it is made anew
    if (said === null) {
      open = null;
      return late();
    }
    if (said.answer === 'taken') return arrive(next.to, next);
    if (said.answer === 'refused') return hostSaysNo(next.from, said.words);
    if (said.answer === 'away') return alone(said.words);
    if (said.answer === 'late') return late();
    if (next.ids.length > 0) open = { from: next.from, to: next.to, ids: next.ids };
    return goesOn() ? null : alone(NO_ANSWER);
  }

  // the line there is gone: this machine puts there what it has seen of it
  function makeAgain(known) {
    const said = remote.handOver(null, known);
    if (said?.answer === 'refused') return hostSaysNo(null, said.words);
    if (said?.answer === 'away') return alone(said.words);
    makingAgain = said?.answer === 'taken' || said?.answer === 'unanswered';
    return late();
  }

  function round() {
    const seen = remote.bring();
    if (seen.answer === 'away') return alone(seen.words);
    if (seen.answer === 'locked') return again('another command of this machine was looking there');
    if (seen.answer === 'foreign') {
      return { byHand: `the write ${seen.write} on the branch of the board was made by hand by ${seen.by}, not by a command, so nothing goes on until it is taken off that branch; make its change with a command then`, ...unanswered() };
    }
    if (seen.answer === 'moved') return seen.tip === null ? makeAgain(seen.known) : { moved: { tip: seen.tip, known: seen.known }, ...unanswered() };
    const { tip: there } = seen;
    if (makingAgain) more.madeAgain = true;
    if (open) {
      const tip = writeWith(open.ids, linesFrom(open.from, there));
      if (tip !== null) done = { tip };
      if (tip !== null || there !== open.from) open = null;
    }
    // while the tip there is the one it was sent on, the same write may still go in: only the same is sent again
    const next = open ? { ...open, outcome: { tip: open.to }, aside: [] } : plan(there);
    return next.to === there ? arrive(there, next) : hand(next);
  }

  for (;;) {
    tries += 1;
    const said = round();
    if (said) return { ...said, tries, ...more };
  }
}
