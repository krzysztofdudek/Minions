// The words of a person behind something that was let in, agreed, put away or ended: one block, the same wherever it stands.
//
//   person   who said it, as the board names people
//   words    what they said, as they said it
//   at       when
//   answer   the question it answers, where it answers one
//
// Where no person stands behind it, an agent, a rule or the tool itself did it, and the block says so with by, and has no words.
const PEOPLE = new Set(['owner']);

const told = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null));

export const wordsText = ({ by, words, at, answer, ...rest }) => ({ ...told(PEOPLE.has(by) ? { person: by, words, at, answer } : { by, words, at, answer }), ...rest });

export const readWords = ({ person, by = person, words, at, answer, ...rest }) => ({ by, ...told({ words, at, answer }), ...rest });
