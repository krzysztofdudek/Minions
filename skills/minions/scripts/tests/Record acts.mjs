// What an act of the tests does to a state of the record, as act() asks for it.
const next = (files) => JSON.parse(files.get('board.json') ?? '{"next":1}').next;

export const cardFile = (no) => `cards/${String(Math.floor(no / 100)).padStart(2, '0')}/${no}.json`;
export const questionFile = (no) => `questions/${Math.floor(no / 100)}/${no}.json`;
export const ruleFile = (no) => `rules/${Math.floor(no / 100)}/${no}.json`;

const lineOf = (person, id, act, more) => ({ id, person, machine: 'attic', at: '2031-03-10T09:00:00.000Z', act, words: null, ...more });

// a card with the next number of the board
export const fileCard = (title, person, more) => (files) => {
  const no = next(files);
  return {
    changes: new Map([['board.json', JSON.stringify({ next: no + 1 })], [cardFile(no), JSON.stringify({ no, title })]]),
    lines: [lineOf(person, `${person}-${title}`, `files ${no}`, more)],
  };
};

const card = (files, no) => JSON.parse(files.get(cardFile(no)) ?? 'null');
const missing = (no) => ({ refused: `there is no card ${no}` });
const changed = (file, value) => new Map([[file, JSON.stringify(value)]]);

// what each kind of act does: the changes and what its line says, or { refused }
const DOES = {
  set(files, { no, field, was, to }) {
    const now = card(files, no);
    if (!now) return missing(no);
    if (now[field] !== was) return { refused: `the ${field} of card ${no} reads "${now[field]}" now, and this act writes "${to}"` };
    return { changes: changed(cardFile(no), { ...now, [field]: to }), act: `writes the ${field} of ${no}` };
  },
  add(files, { no, list, item }) {
    const now = card(files, no);
    if (!now) return missing(no);
    return { changes: changed(cardFile(no), { ...now, [list]: [...(now[list] ?? []), item] }), act: `adds to the ${list} of ${no}` };
  },
  take(files, { no }, person) {
    const now = card(files, no);
    if (!now) return missing(no);
    if (now.by) return { refused: `card ${no} is held by ${now.by}` };
    return { changes: changed(cardFile(no), { ...now, by: person }), act: `takes ${no}` };
  },
  answer(files, { no, words }, person) {
    if (!files.has(questionFile(no))) return { refused: `question ${no} was answered with "${JSON.parse(files.get(ruleFile(no))).words}"` };
    return { changes: new Map([[questionFile(no), null], [ruleFile(no), JSON.stringify({ no, words, by: person })]]), act: `answers ${no}` };
  },
  // an answer is written into the question and the question goes, so its last version in the history holds the answer
  close(files, { no, words }, person) {
    if (!files.has(questionFile(no))) return { refused: `question ${no} is closed` };
    return { changes: changed(questionFile(no), { no, words, by: person }), after: new Map([[questionFile(no), null]]), act: `closes ${no}` };
  },
  end(files, { no, words }) {
    const now = card(files, no);
    if (!now) return missing(no);
    return { changes: changed(cardFile(no), { ...now, ending: words }), after: new Map([[cardFile(no), null]]), act: `ends ${no}` };
  },
};
const ONCE = ['take', 'answer', 'close'];

// An act of a shared board, as sharedAct() asks for it: does is { do, … }, and its line carries it, so that it can be done again.
export function deedOf(does, person, id = `${person}-${JSON.stringify(does)}`) {
  if (does.do === 'file') return { once: false, decide: (files) => fileCard(does.title, person, { id, does })(files) };
  return {
    once: ONCE.includes(does.do),
    decide(files) {
      const { refused, changes, after, act } = DOES[does.do](files, does, person);
      return refused === undefined ? { changes, after, lines: [lineOf(person, id, act, { does })] } : { refused };
    },
  };
}

export const redo = ([{ does, person, id }]) => deedOf(does, person, id).decide;
