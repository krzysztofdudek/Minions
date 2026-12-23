// What changes the plan as a whole, each in the form the specification gives it (13 Tests.md, "What a card looks like"): a change of the text of requirements, and
// a pruning, which cuts something out of the product.
import { teller } from './told.mjs';
import { readWords, wordsText } from './words.mjs';

const NONE = undefined;
const block = (key) => ({ of: [key], write: (thing) => (thing[key] ? wordsText(thing[key]) : NONE), read: (x) => ({ [key]: readWords(x) }) });

// a map as the list of its entries, and an object whose keys are numbers of places as it stands
const entries = (map) => [...map];

export const CHANGE = teller({
  kind: 'change',
  fields: {
    what: null, on: null, summary: '', set: null, base: null, baseParts: null, after: null, parts: [], cards: [], travels: false, rules: [], scope: [], touched: null, argv: null, account: {}, ahead: [], quotes: null,
    agreed: null, held: null, his: false, awaitsProof: false, readAgain: null, rewrites: [], settle: null, inForce: null, was: null, outs: [], applied: null, dropped: null,
  },
  forms: {
    agreed: block('agreed'),
    // the words it was filed with, which agree it once its account answers every candidate
    held: { of: ['held'], write: ({ held }) => (held ? wordsText({ by: 'owner', ...held }) : NONE), read(x) {
      const { by, words = null, ...held } = readWords(x);
      return { held: { words, ...held } };
    } },
    applied: block('applied'),
    dropped: block('dropped'),
    // what a revert of the landing that brought it into force puts back
    was: { of: ['was'], write: ({ was }) => (was ? { ...was, reqs: entries(was.reqs) } : NONE), read: (x) => ({ was: { ...x, reqs: new Map(x.reqs) } }) },
  },
});

export const PRUNING = teller({
  kind: 'pruning',
  fields: {
    on: null, branch: false, what: '', why: '', until: null, group: null, outside: null, change: null, quotes: null, proposed: false, proposal: null, accepted: null, dropped: null, lifted: null, cuts: null, knocks: [],
  },
  forms: {
    accepted: block('accepted'),
    dropped: block('dropped'),
    lifted: block('lifted'),
    // the requirements it cuts out, each with the acts since which it did and did not
    reaches: { of: [], write: ({ cuts }) => (cuts instanceof Map ? entries(cuts) : NONE), read: (x) => ({ cuts: new Map(x) }) },
    // the entries of what is not in the tree that joined it, each with what was said of it
    cuts: { of: ['cuts'], write: ({ cuts }) => (Array.isArray(cuts) ? cuts : NONE), read: (x) => ({ cuts: x }) },
  },
});
