// The line of one act in the history of the record, as it stands: who, on which machine, when, what, the numbers of the things it is about, and the owner's words.
// A batch, a run, a review, an agent and a call of a lead have numbers of one machine alone, so an act about one of them names the cards it is for.
const FIELDS = ['id', 'card', 'question', 'decision', 'change', 'pruning', 'duty', 'probe', 'batch', 'review', 'agent', 'run', 'lead', 'ref', 'on', 'target'];
const LISTS = ['cards', 'prunings'];
// what was put off is named by its sort and its id
const PUT_OFF = /^(?:q|task|change|pruning):(.+)$/;
const OF_A_MACHINE = { batch: (x) => x.cards, review: (x) => [x.batch], run: (x) => [x.batch], agent: (x) => [x.ref], lead: (x) => [x.ref] };

function thingsOfAct(board, act) {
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

export const lineOfAct = (board, act, { person, machine }) => ({ id: act.id, n: act.n, person, machine, at: act.at, act: act.do, of: thingsOfAct(board, act), words: act.words ?? null });
