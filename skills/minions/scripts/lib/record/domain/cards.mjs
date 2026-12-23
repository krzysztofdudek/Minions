// The cards of a board and its requirements, each in the form the specification gives it (13 Tests.md, "What a card looks like"):
//
//   cards/28/2816.json          a card that has not ended, a matter too
//   requirements/15/1549.json   a requirement
//
// A file tells a field only where it is not as every new card has it, so what is written is what somebody did. FIELDS has them all, each with what it is
// for a new card; one that is not there is written all the same and told to whoever writes the board, which in the tests is an error.
//
// What only one machine knows of a card, the texts of its reports and the verdicts on it, lies in a file of that machine (HERE).
import { before, fileNames, inOrder, plain } from './shapes.mjs';
import { STANDING } from './criteria.mjs';
import { same, teller } from './told.mjs';
import { readWords, wordsText } from './words.mjs';

// what a report said of the card and which verdicts looked at it: known to the machine that has them
const KNOWN_HERE = { proof: null, stuck: null, verdicts: [] };
export const HERE = Object.freeze(Object.keys(KNOWN_HERE));

// Every field of a card on the board, with what it is for a new one.
const FIELDS = {
  title: '', kind: 'task', why: null, plain: null, criteria: [], doc: null, docN: null, class: 'standard', classGiven: false, difficulty: 'ordinary', area: null, tags: [], repo: null, repoGiven: null,
  for: null, needs: [], result: null, on: null, out: null, pick: null, window: null, rank: null, priority: null,
  from: null, from_cards: [], linked: {}, caused_by: [], related: [], far_from: [], far_related: [], after: [], refs: [], about: [], quotes: null, remark: null, imported: null, source: null, firstVersion: null,
  breaks: null, redTest: null, passed: null, redFiled: false, seen: null, beyond: false, argues: null, stops: null, finding: false, selfNamed: false, cut: false, findings: [],
  thing: null, accepted: null, shelved: null, unshownWork: null, demoted: null, handedBack: null, mark: null, markWhy: null, markBy: null, markWords: null, markAt: null, markN: null, twinOf: null, prunedUnder: null,
  brings: null, whence: null, said: null, named: null, aside: null, probes: [], agreed: null, textN: null, untouched: null, reread: null, retired: null, form: null, did: null, didN: null, held: null, standing: null,
  batch: null, carried: null, holder: null, landed: null, done: null, released: null, sees: [], ticks: [], tickN: {}, tickWhen: {}, exhibits: [], items: [], returns: [], resetN: 0, backN: 0, editN: null,
};
const AGREED = ['title', 'plain', 'criteria', 'doc'];
const textNow = (card) => Object.fromEntries(AGREED.map((key) => [key, card[key] ?? null]));

const NONE = undefined;

// The forms of the fields that are told in another way than the board has them, by the name in the file: from which fields of the card, and back to them.
const FORMS = {
  accepted: { of: ['accepted'], write: ({ accepted }) => (accepted ? ruled(accepted) : NONE), read: (x) => ({ accepted: readRuled(x) }) },
  shelved: { of: ['shelved'], write: ({ shelved }) => (shelved ? ruled(shelved) : NONE), read: (x) => ({ shelved: readRuled(x) }) },
  demoted: { of: ['demoted'], write: ({ demoted }) => (demoted ? { ...demoted, was: ruled(demoted.was) } : NONE), read: (x) => ({ demoted: { ...x, was: readRuled(x.was) } }) },
  // The text it was agreed by is told only where the requirement reads otherwise by now.
  agreed: {
    of: ['agreed'],
    write(card, board) {
      if (!card.agreed) return NONE;
      const { text, parts, said, ...x } = card.agreed;
      const now = textNow(card);
      const other = Object.fromEntries(AGREED.filter((key) => !same(parts[key], now[key])).map((key) => [key, parts[key] ?? null]));
      return { ...wordsText(x), ...(said === null ? { said } : same(said, card.said) ? {} : { said }), ...(Object.keys(other).length ? { reads: other } : {}), ...(text === board.textAgreed(parts) ? {} : { text }) };
    },
    read({ reads = {}, text, said, ...x }, card, board) {
      const parts = { ...textNow(card), ...reads };
      return { agreed: { text: text ?? board.textAgreed(parts), parts, said: said === undefined ? card.said : said, ...readWords(x) } };
    },
  },
  // put away, with why and by whom; dropped is told the same way until its line is written
  parked: { of: ['mark', 'markWhy', 'markBy', 'markWords', 'markAt', 'markN'], write: (card) => (card.mark === 'deferred' ? markText(card) : NONE), read: (x) => readMark('deferred', x) },
  dropped: { of: [], write: (card) => (card.mark === 'dropped' ? markText(card) : NONE), read: (x) => readMark('dropped', x) },
  broughtBack: { of: [], write: (card) => (!card.mark && card.markN != null ? markText(card) : NONE), read: (x) => readMark(null, x) },
  // each tick of a criterion, by its place from 1, or of all of them
  ticks: {
    of: ['ticks', 'tickN', 'tickWhen'],
    write: ({ ticks, tickN, tickWhen }) => (ticks.size ? [...ticks].map((which) => ({ of: which === 'all' ? which : which + 1, ...(tickWhen[which] ?? { n: tickN[which] }) })) : NONE),
    read(list) {
      const all = list.map(({ of, ...x }) => [of === 'all' ? of : of - 1, x]);
      return { ticks: new Set(all.map(([which]) => which)), tickN: Object.fromEntries(all.map(([which, { n }]) => [which, n])), tickWhen: Object.fromEntries(all.filter(([, x]) => x.at !== undefined)) };
    },
  },
  // who joined it to each card it came from, where that is not whoever filed it with the card
  linked: {
    of: ['linked'],
    write(card) {
      const other = Object.entries(card.linked ?? {}).filter(([, x]) => !same(x, filedWith(card)));
      return other.length ? Object.fromEntries(other) : NONE;
    },
    read: (x) => ({ linked: x }),
  },
  // which of the criteria it names each of its own criteria is: the place of the requirement in brings and of the criterion there, or the tests of the fault it mends
  whence: {
    of: ['whence'],
    write: ({ whence, brings }) => whence?.map((from) => {
      if (!from.point) return { test: from.test };
      const leaf = brings.findIndex((x) => x.ref === from.ref && x.points.includes(from.point));
      return leaf < 0 ? { ref: from.ref, point: from.point } : { leaf, point: brings[leaf].points.indexOf(from.point) };
    }),
    read: (list, card) => ({ whence: list.map(({ leaf, ...from }) => (leaf === undefined ? from : { ref: card.brings[leaf].ref, point: card.brings[leaf].points[from.point] })) }),
  },
  // Who holds it: the machine and the clone whose batch has it, or who carries it with no batch. Which person that is no entry of a board says yet.
  held: {
    of: ['holder', 'carried'],
    write(card, board) {
      const batch = board.inOpenBatch(card) ? board.batchOf(card) : null;
      const at = batch ? { batch: batch.id, clone: batch.id.slice(0, batch.id.lastIndexOf('.')), machine: batch.machine ?? board.machineOf(batch.id.slice(0, batch.id.lastIndexOf('.'))), since: batch.at } : card.holder;
      return at || card.carried ? { ...at, ...(card.carried ? { carried: card.carried } : {}) } : NONE;
    },
    read({ carried = null, ...at }, card, board) {
      return { carried, holder: at.batch && !board.batches.has(at.batch) ? at : null };
    },
  },
  // the texts it had while the product did another one, each with what the product did then
  earlier: { of: ['held'], write: ({ held }) => held ?? NONE, read: (x) => ({ held: x }) },
};

const ruled = ({ rule, ...x }) => wordsText({ ...x, ...(rule === x.by ? {} : { rule }) });
const readRuled = (x) => ({ rule: x.person ?? x.by, ...readWords(x) });
const filedWith = ({ by, n, at }) => ({ by, n, at });
const markText = ({ markWhy, markBy, markWords, markAt, markN }) => ({ ...wordsText({ by: markBy, words: markWords, at: markAt }), ...(markWhy == null ? {} : { why: markWhy }), n: markN });
function readMark(mark, x) {
  const { by, words: said = null, at, why = null, n } = readWords(x);
  return { mark, markWhy: why, markBy: by, markWords: said, markAt: at, markN: n };
}

const namedThere = (whence) => Object.fromEntries(whence.map((from, i) => [i, from.point ? from.point.named : from.test]).filter(([, tests]) => tests));

const IMPLIED = {
  // it has a form that needs the whole board
  standing: () => true,
  repoGiven: (card) => card.repo === card.repoGiven,
  docN: (card) => card.docN === card.n,
  named: (card) => !!card.whence && same(card.named, namedThere(card.whence)),
};

const TELLER = teller({
  kind: 'card',
  fields: FIELDS,
  forms: FORMS,
  here: KNOWN_HERE,
  implied: (key, card) => !!IMPLIED[key]?.(card),
  settle(card, said, read) {
    if (read === 'fields') {
      if (!Object.hasOwn(said, 'repoGiven')) card.repoGiven = card.repo;
      if (card.doc && !Object.hasOwn(said, 'docN')) card.docN = card.n;
      return;
    }
    card.ticks = new Set(card.ticks);
    card.linked = Object.fromEntries(card.from_cards.map((from) => [from, card.linked[from] ?? filedWith(card)]));
    if (card.whence && !card.named) card.named = namedThere(card.whence);
  },
});

// a field of the card that is null though the others would give it a value
const NOT_SO = { repoGiven: (card) => card.repo != null && card.repoGiven == null, docN: (card) => !!card.doc && card.docN == null };

const FILE = /^(?:cards|requirements)\/(?:\d+|unnumbered)\/[^/]+\.json$/;

export const CARDS = {
  folder: true,
  takes: (name) => FILE.test(name),
  write({ part, place }, map, { fields, spell, stands }, { board, unknown }) {
    const named = fileNames();
    return inOrder({ part }, map).flatMap(([id, card]) => {
      const odd = TELLER.odd(card);
      if (odd.length) unknown(`${part} > ${id} has ${odd.join(', ')}, which the list of its fields does not name`);
      const name = `${card.kind === 'requirement' ? 'requirements' : 'cards'}/${named(card)}.json`;
      stands(card, [...place, id]);
      const view = plain({ ...TELLER.tell(card, board), ...Object.fromEntries(Object.entries(NOT_SO).filter(([, isSo]) => isSo(card)).map(([key]) => [key, null])) });
      const pieces = fields(view, [...place, id, 'told']).map(([key, text]) => [name, key, text]);
      if (card.standing) pieces.push([name, 'standing', STANDING.write(card.standing, card, { spell, place: [...place, id, 'standing'] }, board)]);
      return pieces;
    });
  },
  read(kind, files, { value, after }, put, board) {
    const cards = [...files.values()].map((content) => {
      const { standing = null, ...view } = value(content);
      const card = TELLER.read(view, board);
      if (standing) after((whole, find) => { card.standing = STANDING.read(standing, card, whole, find); }, true);
      return card;
    });
    return new Map(cards.sort(before).map((card) => [card.id, card]));
  },
};
