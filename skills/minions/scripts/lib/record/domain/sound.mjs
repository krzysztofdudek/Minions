// Whether a file that every machine of a board gets reads: it is JSON, and each field the rest of the tool leans on holds its kind of value. A field nothing
// lists here is taken as it is. The tests write every board through this, so a kind that is wrong here is told there.
const THINGS = /^(cards|rules|questions|duties|changes|prunings|probes)\//;
const LETTER = { cards: '', rules: 'D', questions: 'Q', duties: 'O', changes: 'C', prunings: 'X', probes: 'P' };
const KIND = { cards: 'card', rules: 'decision', questions: 'question', duties: 'duty', changes: 'change', prunings: 'pruning', probes: 'probe' };

const TEXT = ['string'];
const NUMBER = ['number'];
const LIST = ['list'];
const OF_A_THING = { id: TEXT, no: ['number', 'string'], n: NUMBER, at: TEXT, by: TEXT, words: TEXT, title: TEXT, text: TEXT, plain: TEXT, why: TEXT, criteria: LIST, tags: LIST, refs: LIST, scope: LIST, cards: LIST, blocks: LIST };
const OF_THE_HEAD = { acts: NUMBER, goal: TEXT, at: TEXT };
const NEEDED = ['id', 'n'];

const kindOf = (value) => (Array.isArray(value) ? 'list' : typeof value);
// what JSON cannot say is spelled as an object of its own
const isSpelled = (value) => value !== null && typeof value === 'object' && Object.hasOwn(value, '~');

// why the file does not read, or null
export function unsound(name, text) {
  let held;
  try {
    if (name.endsWith('.jsonl')) {
      for (const line of text.trimEnd().split('\n')) JSON.parse(line);
      return null;
    }
    held = JSON.parse(text);
  } catch {
    return 'it is no JSON';
  }
  if (held === null || kindOf(held) !== 'object') return 'it holds no object';
  const thing = THINGS.test(name);
  const fields = thing ? OF_A_THING : name === 'board.json' ? OF_THE_HEAD : {};
  const missing = thing ? NEEDED.find((field) => held[field] == null) : undefined;
  if (missing) return `it has no field ${missing}`;
  for (const [field, kinds] of Object.entries(fields)) {
    const value = held[field];
    if (value != null && !isSpelled(value) && !kinds.includes(kindOf(value))) return `its field ${field} holds a ${kindOf(value)} and not a ${kinds.join(' or a ')}`;
  }
  return null;
}

// the number of the thing whose file this is, or null for a file of no one thing
export function thingOfFile(name) {
  const [, folder, no] = name.match(/^(\w+)\/\d+\/(\d+)\.json$/) ?? [];
  return folder in LETTER ? { kind: KIND[folder], no: Number(no), label: `${LETTER[folder]}${no}` } : null;
}
