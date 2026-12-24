// What changes the plan as a whole, each in the form the specification gives it (03 The record.md, 3.7): a change of the text of requirements, and
// a pruning, which cuts something out of the product.
import { leavingLines } from './ended.mjs';
import { flat } from './shapes.mjs';
import { teller } from './told.mjs';
import { readWords, wordsText } from './words.mjs';

const NONE = undefined;
const block = (key) => ({ of: [key], write: (thing) => (thing[key] ? wordsText(thing[key]) : NONE), read: (x) => ({ [key]: readWords(x) }) });

// a map as the list of its entries, and an object whose keys are numbers of places as it stands
const entries = (map) => [...map];

const FIELDS = {
  what: null, on: null, summary: '', set: null, base: null, baseParts: null, after: null, parts: [], cards: [], travels: false, rules: [], scope: [], touched: null, argv: null, account: {}, ahead: [], quotes: null,
  agreed: null, held: null, his: false, awaitsProof: false, readAgain: null, rewrites: [], settle: null, inForce: null, was: null, outs: [], applied: null, dropped: null, over: null, tookOver: null,
};
const HOLDS = {
  s: 'what on base change after',
  o: 'set baseParts touched account agreed held settle inForce was applied dropped over tookOver',
  a: 'quotes argv',
  'o b n': 'readAgain',
};
const CHANGE = teller({
  holds: HOLDS,
  kind: 'change',
  fields: FIELDS,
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

// what of a part the line tells: which requirement, rule or pruning it was about
const LINE = { what: null, on: null, summary: '', parts: [], cards: [], travels: false, his: false, rules: [], quotes: null, inForce: null, applied: null, dropped: null, agreed: null, tookOver: null, over: null };
const partOf = ({ what, on = null, into = [], decision = null, pruning = null }) => ({ what, ...(on ? { on } : {}), ...(into?.length ? { into } : {}), ...(decision ? { decision } : {}), ...(pruning ? { pruning } : {}) });

function endOf(change) {
  if (change.over) return change.over;
  for (const how of ['dropped', 'applied', 'inForce']) if (change[how]) return { how, n: change[how].n, at: change[how].at };
  return null;
}

const ENDING = leavingLines({
  kind: 'change',
  fields: FIELDS,
  teller: CHANGE,
  line: { fields: LINE, holds: { ...HOLDS, a: `${HOLDS.a} parts`, 'o a': 'tookOver' }, forms: { agreed: block('agreed'), applied: block('applied'), dropped: block('dropped'), parts: { of: ['parts'], write: ({ parts }) => (parts.length ? parts.map(partOf) : NONE), read: (parts) => ({ parts }) } } },
  endOf,
  // the criteria a requirement took over from one that the change retired are not among those the change brought
  lineOf: (change, board) => ({ ...change, tookOver: change.tookOver ?? board.takenOver(change) }),
  files: (change, at) => `changes/${flat(at)}.json`,
  takes: (name) => /^changes\/(?:unnumbered\/)?[^/]+\.json$|^finished\/changes\/[^/]+\.jsonl$/.test(name),
  ended: /^finished\//,
  linesIn: (folder) => `finished/changes/${folder}.jsonl`,
  lineOnly: ['over', 'tookOver'],
  labelled: ['rules'],
});
export const CHANGES = ENDING.shape;
export const changeKept = ENDING.keptOf;
export const CHANGE_TELLS = ENDING.names;

// A proposal it closed when it was recorded says so on its own line, so the pruning tells only of the findings that fell under it, and of a proposal brought back since.
const closedBy = (board, pruning, { card, standing }) => {
  const its = card && standing ? board.cards.get(card) : null;
  return its?.mark === 'dropped' && its.prunedUnder === pruning.id;
};
const knock = (card) => ({ title: card.title, plain: null, why: null, kind: card.kind, from: null, card: card.id, breaks: null, beyond: false, argues: null, named: false, standing: true, by: card.markBy, n: card.markN, at: card.markAt });
// what a pruning closed, after the cards were read
export function closedCards(board) {
  for (const card of board.cards.values()) {
    const knocks = card.mark === 'dropped' && board.prunings.get(card.prunedUnder)?.knocks;
    if (knocks && !knocks.some((x) => x.card === card.id && x.n === card.markN)) knocks.push(knock(card));
  }
  for (const { knocks } of board.prunings.values()) knocks.sort((a, b) => a.n - b.n);
}
// what the board keeps of a pruning: of each card it closed which one it is and when, the rest is told by that card
export const pruningKept = (pruning) => ({ ...pruning, knocks: pruning.knocks.map((x) => (x.card && x.standing ? { card: x.card, n: x.n } : x)) });

export const PRUNING = teller({
  holds: { s: 'on what why group change', 'o s': 'until', a: 'outside quotes cuts reaches knocks', o: 'proposal accepted dropped lifted' },
  kind: 'pruning',
  fields: {
    on: null, branch: false, what: '', why: '', until: null, group: null, outside: null, change: null, quotes: null, proposed: false, proposal: null, accepted: null, dropped: null, lifted: null, cuts: null, knocks: [],
  },
  forms: {
    accepted: block('accepted'),
    dropped: block('dropped'),
    lifted: block('lifted'),
    knocks: { of: ['knocks'], write(pruning, board) {
      const left = pruning.knocks.filter((x) => !closedBy(board, pruning, x));
      return left.length ? left : NONE;
    }, read: (knocks) => ({ knocks }) },
    // the requirements it cuts out, each with the acts since which it did and did not
    reaches: { of: [], write: ({ cuts }) => (cuts instanceof Map ? entries(cuts) : NONE), read: (x) => ({ cuts: new Map(x) }) },
    // the entries of what is not in the tree that joined it, each with what was said of it
    cuts: { of: ['cuts'], write: ({ cuts }) => (Array.isArray(cuts) ? cuts : NONE), read: (x) => ({ cuts: x }) },
  },
});
