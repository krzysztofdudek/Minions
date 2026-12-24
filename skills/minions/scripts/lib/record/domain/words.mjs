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

// What a person answered in their own words, from the moment it is written down until a lead has recorded how it reads. It has the form of any answer (questions.mjs), and
// heard beside it names the act that wrote it down; chat: a lead heard it, so nobody says which person it was. print: that of what the person was shown, where the words do not say it
export const spokenText = ({ said, pick, words, taken, id, n, at, by, via, take }, print = null) => ({
  person: said?.person ?? null, at: said?.at ?? at, print: said?.print ?? print, pick, words, files: [], signed: null, read: null, refused: null, taken: taken?.at ?? null, used: null, done: null, doubt: null, held_for: null,
  heard: { id, n, at, by, via, take, chat: said ? undefined : true },
});

export const spokenMeant = ({ person, at, print, pick, words, taken, heard: { chat, take, ...act } }) => ({
  ...act, words, pick, said: chat ? null : { person, print, at }, ...(take ? { take } : {}), ...(taken ? { taken: { at: taken } } : {}),
});
