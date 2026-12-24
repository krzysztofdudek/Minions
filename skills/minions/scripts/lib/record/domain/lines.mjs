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
  'card.carry': ['cards'],
  'batch.cancel': ['cards'],
  tag: ['tag', 'declare', 'title', 'state', 'parent', 'why', 'criteria'],
  tick: ['tag', 'index'],
};
const AN_AGENT = 'agent';

// who, machine: the person and the machine of the write; isAgent(name); work: the act is an edit by the worker whose batch has the card, as its report makes one
export function lineOf(event, { person = null, machine, isAgent = () => false, work = false }) {
  const by = isAgent(event.by) ? AN_AGENT : event.by;
  const of = Object.fromEntries((TOLD[event.do] ?? []).filter((key) => key in event).map((key) => [key, event[key]]));
  return { id: event.id, n: event.n, person: person ?? by, machine, at: event.at, act: event.do, words: event.words ?? null, by, ...(Object.keys(of).length ? { of } : {}), ...(work ? { work } : {}) };
}

// the act as the questions of a board ask it of an entry, from its line
export const actOf = ({ id, n, at, by, person, act, words, of = {}, work = false }) => ({ id, n, at, by: by ?? person, do: act, ...(words == null ? {} : { words }), ...of, ...(work ? { work } : {}) });
