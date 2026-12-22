// One act on the record of a shared board, or none, which only looks: bring what is new at the place its machines meet in, make the
// write on the newest tip there, hand it over, and move the board's own tip only after it was taken. When another machine was first
// the act starts again from the newest state.
//
// The board's own line is what the place holds and, above it, the writes that wait: those made while the place was away. Each look
// that reaches the place sends them. As long as nobody else wrote they go in as they stand; otherwise each is done again on the
// newest state, and one that no longer fits is put aside. A waiting write whose ids stand in the line there went in before and is dropped.
//
// deed           null to look alone, or { decide, once }: decide(files) as act() takes it, whose lines carry the same ids each time
//                it runs, and once for an act that must happen only once, which is never written on this machine alone.
// asked          what an earlier try of the same deed gave back as unanswered.
// Handed in, beside what act() takes: remote; redo(lines), which gives the decide of a waiting write from its lines; and
// putAside({ lines, why }), which keeps a write that no longer fits. It is called before the write leaves the board's line, so after
// a stop between the two it is called again for the same ids.
//
// Returns one of these, with tries, madeAgain: true when the line there was gone and was made again from the newest tip this machine
// had seen, and aside, the writes put aside, when there are any:
//   { tip }                     it stands at the place, in the write tip; of a look alone, the newest tip there.
//   { tip, waits: words }       it stands on this machine alone and is sent later; words say why the place was not reached.
//   { refused }                 it does not fit the newest state. Nothing of it is written, as in all that follow but unanswered.
//   { away: words }             the place was not reached, and the act cannot be made without it, or there was none to make.
//   { hostRefused: words }      the host takes no write, for a reason of its own.
//   { moved: { tip, known } }   the line there was moved back or written anew, without what this machine has seen there, and nothing was
//                               handed over on it; with unanswered beside it when an earlier try of the deed had been.
//   { gaveUp }                  others were first for as long as an act may take.
//   { unanswered: { from, to, ids }, words }   it was sent and nobody knows whether it went in: it is neither made nor refused until a
//                               later try of the same deed, given this as asked, finds its ids in the line there or makes it.
import { LONGEST_ACT, act } from './act.mjs';
import { patience } from './patience.mjs';

const NO_ANSWER = 'the writes were sent and no answer came';

// the lines of several writes, write by write
function writesOf(lines) {
  const writes = new Map();
  for (const { tip, ...line } of lines) writes.set(tip, [...(writes.get(tip) ?? []), line]);
  return [...writes.values()];
}

const idsOf = (lines) => new Set((lines ?? []).map(({ id }) => id));
const isIn = (ids, lines) => lines.some(({ id }) => ids.has(id));

export function sharedAct({ store, remote, redo, putAside, ...hands }, deed, { asked = null, longest = LONGEST_ACT } = {}) {
  const end = hands.now() + longest;
  const goesOn = patience(hands, longest);
  const more = {};
  let tries = 0;
  // handed over, with no answer yet: { from, to, ids } and what is true once it went in, { outcome, aside }
  let open = asked && { ...asked, outcome: { tip: asked.to }, aside: [] };
  // what became of the deed, once it stands at the place and only waiting writes are left to send
  let done = null;
  const putAsideIds = new Set();
  const unanswered = () => ({ unanswered: { from: open.from, to: open.to, ids: open.ids } });
  const answer = (said) => ({ ...said, tries, ...more });

  // the writes on the line of own that are neither at the place, up to the tip there, nor put aside
  function waitingOn(own, there) {
    const ids = idsOf(store.lines(own, there));
    return writesOf(store.lines(there, own)).filter((lines) => !isIn(ids, lines) && !isIn(putAsideIds, lines));
  }

  // the write to hand over on the tip there: what waits here and then the deed
  function plan(there) {
    const { tip: own } = store.read();
    const arrived = store.lines(own, there);
    const left = waitingOn(own, there);
    const aside = [];
    let tip = there;
    if (left.length > 0 && arrived.length === 0) tip = own;
    else for (const lines of left) {
      const { refused, ...write } = redo(lines)(store.read(tip).files);
      if (refused === undefined) tip = store.make({ from: tip, ...write });
      else aside.push({ lines, why: refused });
    }
    let outcome = done;
    if (deed && !done) {
      const { refused, ...write } = deed.decide(store.read(tip).files);
      if (refused === undefined) tip = store.make({ from: tip, ...write });
      outcome = refused === undefined ? { tip } : { refused };
    }
    return { from: there, to: tip, ids: [...idsOf(store.lines(there, tip))], outcome: outcome ?? { tip }, aside };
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
      for (const { id } of write.lines) putAsideIds.add(id);
    }
    if (aside.length > 0) more.aside = [...(more.aside ?? []), ...aside];
    open = null;
    if (follow(tip)) return outcome;
    done = outcome;
    return goesOn() ? null : outcome;
  }

  // the place cannot be asked any further
  function alone(words) {
    if (done) return done;
    if (open?.outcome.refused !== undefined) return open.outcome;
    if (!deed) return { away: words };
    if (deed.once) return open ? { ...unanswered(), words } : { away: words };
    // when what was sent went in after all, its ids tell the next look so
    const { tries: _, ...made } = act({ store, ...hands }, deed.decide, Math.max(0, Math.ceil((end - hands.now()) / 1000)) * 1000);
    return made.tip === undefined ? made : { ...made, waits: words };
  }

  function late() {
    if (goesOn()) return null;
    if (open) return alone(NO_ANSWER);
    return done ?? { gaveUp: `other machines came first for ${longest / 1000} seconds, ${tries} times: nothing is written` };
  }

  function hand(next) {
    const said = remote.handOver(next.from, next.to);
    // a sweep took what was sent long ago: it is made anew
    if (said === null) {
      open = null;
      return late();
    }
    if (said.answer === 'taken') return arrive(next.to, next);
    // a no to what was sent before says nothing of the first time
    if (said.answer === 'refused' && !open) return done ?? { hostRefused: said.words };
    if (said.answer === 'away' || said.answer === 'refused') return alone(said.words);
    if (said.answer === 'late') return late();
    open = next;
    return goesOn() ? null : alone(NO_ANSWER);
  }

  // the line there is gone: this machine puts there what it has seen of it
  function makeAgain(known) {
    const said = remote.handOver(null, known);
    if (said?.answer === 'taken') more.madeAgain = true;
    if (said?.answer === 'refused') return done ?? { hostRefused: said.words };
    if (said?.answer === 'away') return alone(said.words);
    return late();
  }

  function round() {
    const seen = remote.bring();
    if (seen.answer === 'away') return alone(seen.words);
    if (seen.answer === 'moved') return seen.tip === null ? makeAgain(seen.known) : { moved: { tip: seen.tip, known: seen.known }, ...(open && unanswered()) };
    const { tip: there } = seen;
    if (open) {
      if (isIn(new Set(open.ids), store.lines(open.from, there) ?? [])) return arrive(there, open);
      if (there === open.from) return hand(open);
      open = null;
    }
    const next = plan(there);
    return next.to === there ? arrive(there, next) : hand(next);
  }

  for (;;) {
    tries += 1;
    const said = round();
    if (said) return answer(said);
  }
}
