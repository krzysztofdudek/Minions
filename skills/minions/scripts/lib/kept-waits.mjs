import { bearerOf, questionItem, sinceOf, waitOf } from './shown.mjs';
import { openItems } from './owed.mjs';
import { splitId } from './ids.mjs';
import { keepDone, unreadThings, unreadWords, waiting as atWork } from './about.mjs';
import { heldRests } from './matters.mjs';
import { ownTasks, ownerChanges, ownerIdeas, shownLooks } from './views.mjs';

// What a board that holds only what stands keeps with each thing that waits for a person: which kind of request it is, since when, and the title of the lead's thread
// that asked. The act that begins the waiting writes it, so a lead who takes the board over later does not become the one who asked. An answer adds what the person was
// shown, with its print, because the thing itself may read otherwise a moment later.
//
// What waited, stopped and waits again says since when it does (again), so whoever was told of it before is told once more, whatever else about it reads as it did. The
// act that brings it back writes that. A question stays on the board while the cards it holds are away, so its block says that it rests.

// each thing that waits, put off or not, by the id of what the block lies on: a pull request lies on the first card of its batch
function waiting(b) {
  const items = new Map();
  const add = (kind, it) => {
    const id = bearerOf(b, it);
    if (id && !items.has(id)) items.set(id, { kind, since: sinceOf(b, it) });
  };
  for (const x of b.prBatches().filter((y) => b.mergeWaitsOnOwner(y))) add('merge', { kind: 'merge', ref: x.id, since: b.lastLook(x).at });
  for (const { card } of shownLooks(b)) add('look', { kind: 'look', ref: card.id, since: card.landed.at });
  for (const c of ownerIdeas(b)) add(c.kind === 'requirement' ? 'requirement' : 'idea', { kind: 'idea', ref: c.id, since: c.at });
  for (const off of [false, true]) {
    for (const { card } of ownTasks(b, off)) add('task', { kind: 'task', ref: card.id, since: card.at });
    for (const ch of ownerChanges(b, off)) add('change', { kind: 'change', ref: ch.id, since: ch.at });
  }
  // one he answered in his own words is off his list, and goes on being the same request until a lead has read them
  for (const x of unreadThings(b)) if (x.kind_ === 'card') add(x.for === 'owner' ? 'task' : x.kind === 'requirement' ? 'requirement' : 'idea', { kind: x.for === 'owner' ? 'task' : 'idea', ref: x.id, since: x.at });
  for (const p of b.pendingPrunings()) add('pruning', { kind: 'change', ref: p.id, since: p.at });
  for (const d of openItems(b).filter((x) => !x.agreed)) add('text', { kind: 'text', ref: d.id, since: d.at });
  for (const q of b.questions.values()) add('question', questionItem(q));
  return items;
}

// A result to look at and a pull request to merge are worked out from the batch behind them, which only the machine that made it has. Any other machine keeps what
// the record says of them, until the card shows that it is over.
function unseenHere(b, id, { kind }) {
  const card = b.cards.get(id);
  if (!card || card.mark === 'dropped' || card.done) return false;
  if (kind === 'look') return !!card.landed && !b.batches.has(card.landed.batch) && !b.ownerLooked(card);
  return kind === 'merge' && !card.landed && !!card.batch && !b.batches.has(card.batch);
}

// a question that is on the board and waits for nobody: what it holds is dropped, parked or done
const rests = (b, q) => !q.answer && (q.to === 'lead' ? heldRests(b, q) : !b.awaitsAnswer(q));

// What comes back unchanged is a new request, so it says anew since when it waits and who asked. back: the acts end with one that may bring things back, and these are the
// ids of what was put off before it
function keepWaits(b, asks, back = null) {
  const items = waiting(b);
  for (const [id, had] of [...b.waits]) if (!items.has(id) && !unseenHere(b, id, had)) b.waits.delete(id);
  for (const [id, { kind, since }] of items) {
    const had = b.waits.get(id);
    const known = had?.kind === kind;
    const q = kind === 'question' ? b.questions.get(id) : null;
    if (known && q?.answer) continue;
    const rest = !!q && rests(b, q);
    const cameBack = known ? (had.rests && !rest) || (back?.has(id) && !putOff(b).has(id)) : !q && !!back && since < b.at;
    const again = cameBack ? b.at : known ? had.again : undefined;
    const same = known && had.since === since;
    if (same && had.again === again && !!had.rests === rest) continue;
    b.waits.set(id, { ...(same ? had : { kind, since, asks }), again, rests: rest || undefined });
  }
}

// what a person put off and has not come back yet, by the id of what its block lies on
function putOff(b) {
  const out = new Set();
  for (const key of b.laters.keys()) {
    if (!b.laterOf(key)) continue;
    const [kind, ref] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    if (kind !== 'merge') out.add(ref);
    else if (b.batches.has(ref)) out.add(bearerOf(b, { kind, ref }));
  }
  return out;
}

// the acts that can bring back what waited before
const BACK = {
  'card.mark': (e) => e.state === 'open',
  'card.edit': (e) => !!e.set && 'tags' in e.set,
  'card.return': () => true,
  'batch.revert': () => true,
  tag: (e) => !!e.state && e.state !== 'parked',
  later: (e) => !!e.back,
};

// A tick waits for whoever leads the board to ask him for it, but not while he is asked, nor while a card filed for what he said is missing is at work. The end of either is
// kept with the card or the tag, because the question and the card leave the board.
function keepAsked(b) {
  const keep = (thing, at) => {
    if (at && thing?.criteria?.some((c) => c.by === 'owner') && !(thing.askedUntil >= at)) thing.askedUntil = at;
  };
  for (const q of b.questions.values()) {
    if (q.to === 'owner' && q.waits !== 'option') keep(q.series ? b.series.get(q.series) : b.cards.get(q.card), q.answer?.at ?? q.withdrawn?.at);
  }
  for (const c of b.cards.values()) {
    if (!c.tickAfter || atWork(c)) continue;
    const [kind, ref] = [c.tickAfter.slice(0, c.tickAfter.indexOf(':')), c.tickAfter.slice(c.tickAfter.indexOf(':') + 1)];
    keep((kind === 'tag' ? b.series : b.cards).get(ref), c.landed?.at ?? c.done?.at ?? c.markAt);
  }
}

// an act that gives a question its answer, by the questions it may give one to
const ANSWERS = {
  answer: (b, e) => {
    const q = b.questions.get(e.question);
    const lead = q?.lead ? b.leads.get(q.lead) : null;
    return [q, lead?.situation === 'stuck' ? b.questions.get(lead.ref) : null];
  },
  'answer.words': (b, e) => [b.questions.get(e.on)],
  fine: (b, e) => b.flagDoubts(e.ref).map((d) => d.question),
};

function keepShown(b, e) {
  for (const q of ANSWERS[e.do](b, e).filter((x) => x && !x.answer && !unreadWords(b, x) && b.waits.has(x.id))) {
    const { shown, print } = waitOf(b, b.loop, questionItem(q), null);
    Object.assign(b.waits.get(q.id), { shown, print });
  }
}

// what a review doubted stays settled by the answer of a question that has gone: this machine keeps the answer with the doubt
function keepOutcomes(b) {
  for (const x of b.entries.values()) {
    const q = x.outcome?.question && !x.outcome.gone ? b.questions.get(x.outcome.question) : null;
    if (q?.answer && !q.answer.points) x.outcome = { ...x.outcome, gone: { kind_: q.kind_, no: q.no, text: q.text, answer: { text: q.answer.text, by: q.answer.by, words: q.answer.words, n: q.answer.n, at: q.answer.at, rewritten: q.answer.rewritten } } };
  }
}

// a rule that an answer made says who gave it and to which wording
function keepSaid(b) {
  for (const d of b.decisions.values()) {
    const a = d.answers && !d.said ? b.questions.get(d.answers)?.answer : null;
    if (a) d.said = { person: a.said?.person ?? null, print: b.waits.get(d.answers)?.print ?? null };
  }
}

// which machines have a thread that leads the board: the one that wrote these acts says it of itself
function keepLeadThread(b, e, asks) {
  if (!e) return;
  const [writer] = splitId(e.id);
  if (asks) b.leadThreads.set(writer, asks);
  else b.leadThreads.delete(writer);
}

// the board taken further by these acts, with what waits on it as it stands after them; asks: the title of the thread that leads the board at this moment, or null
export function goOnWaiting(b, events, asks) {
  let from = 0;
  let back = null;
  for (const [i, e] of events.entries()) {
    const answers = !!ANSWERS[e.do];
    const brings = !!BACK[e.do]?.(e);
    if (!answers && !brings) continue;
    if (answers || i > from) {
      b.more(events.slice(from, i));
      keepWaits(b, asks);
    }
    if (answers) keepShown(b, e);
    from = i;
    if (!brings) continue;
    const off = putOff(b);
    if (i === events.length - 1) {
      back = off;
      break;
    }
    b.more([e]);
    keepWaits(b, asks, off);
    from = i + 1;
  }
  b.more(events.slice(from));
  keepLeadThread(b, events.at(-1), asks);
  keepDone(b);
  keepAsked(b);
  keepWaits(b, asks, back);
  keepSaid(b);
  keepOutcomes(b);
  return b.reused();
}
