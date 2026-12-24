// The line of an act in the history of the board: who made it, on which machine, when and with which words, and the few facts of it that a command asks of the
// past, which TOLD names for each act. What an act did to the board stands in the files of its write and is not said again here.
//
// An agent's name means nothing on another machine, so the line of its act says that an agent made it.
const TOLD = {
  'card.edit': ['card'],
  'card.accept': ['cards'],
  'card.agree': ['cards'],
  'card.consider': ['card', 'cards'],
  'card.mark': ['cards'],
  'card.rank': ['card', 'cards'],
  'card.priority': ['card', 'cards'],
  'card.return': ['card'],
  tag: ['tag', 'declare', 'title', 'state', 'parent', 'why', 'criteria'],
  tick: ['tag', 'index'],
};
const AN_AGENT = 'agent';

// The numbers of the things an act is about, as a person names them. A batch, a run, a review, an agent and a call of a lead have numbers of one machine alone,
// so an act about one of them names the cards it is for.
const FIELDS = ['id', 'card', 'question', 'decision', 'change', 'pruning', 'duty', 'probe', 'batch', 'review', 'agent', 'run', 'lead', 'ref', 'on', 'target', 'overturns'];
const LISTS = ['cards', 'prunings', 'replaces', 'over'];
// what was put off is named by its sort and its id
const PUT_OFF = /^(?:q|task|change|pruning):(.+)$/;
const OF_A_MACHINE = { batch: (x) => x.cards, review: (x) => [x.batch], run: (x) => [x.batch], agent: (x) => [x.ref], lead: (x) => [x.ref] };

function numbersOf(board, act) {
  const found = new Set();
  const seen = new Set();
  const look = (id) => {
    const thing = typeof id === 'string' && !seen.has(id) ? board.entity(id) : null;
    seen.add(id);
    if (!thing) return;
    const through = OF_A_MACHINE[thing.kind_];
    if (through) through(thing).forEach(look);
    else found.add(board.label(thing));
  };
  for (const field of FIELDS) look(act[field]);
  // a report says of its cards by their ids, and its batch already names them
  for (const list of LISTS) if (Array.isArray(act[list])) act[list].forEach(look);
  for (const item of Array.isArray(act.items) ? act.items : []) look(String(item).match(PUT_OFF)?.[1]);
  return [...found];
}

// board: the one the act leaves; who, machine: the person and the machine of the write; isAgent(name); work: the act is an edit by the worker whose batch has the card, as its report makes one
export function lineOf(event, { board, person = null, machine, isAgent = () => false, work = false }) {
  const by = isAgent(event.by) ? AN_AGENT : event.by;
  const of = Object.fromEntries((TOLD[event.do] ?? []).filter((key) => key in event).map((key) => [key, event[key]]));
  return { id: event.id, n: event.n, person: person ?? by, machine, at: event.at, act: event.do, nos: numbersOf(board, event), words: event.words ?? null, by, ...(Object.keys(of).length ? { of } : {}), ...(work ? { work } : {}) };
}

// the act as the questions of a board ask it of an entry, from its line
export const actOf = ({ id, n, at, by, person, act, words, of = {}, work = false }) => ({ id, n, at, by: by ?? person, do: act, ...(words == null ? {} : { words }), ...of, ...(work ? { work } : {}) });
