// A text that goes out from a matter: what it says, where and to whom, the yes of the person to exactly that text, and when and where it went out. It stands in the
// file of its matter, in the list "texts". What is owed to another system when cards move comes from no matter, so it has a file of its own.
import { besideThe } from './beside.mjs';
import { labelsOf, idsOf, labelOf, idOf } from './labels.mjs';
import { moreOf } from './rules.mjs';
import { before, told } from './shapes.mjs';
import { spokenMeant, spokenText } from './words.mjs';
import { asUsual, headOf, madeOf, tellOdd, unusual } from './usual.mjs';

const USUAL = { system: null, moment: null, ref: null, line: null, state: 'open', closed: null };
const OF_A_MATTER = { place: '', to: '', out: null, edited: undefined, anew: undefined };
const KNOWN = [...Object.keys(USUAL), ...Object.keys(OF_A_MATTER), 'text', 'cards', 'card', 'agreed', 'asked'];

function tell(one, board, unknown = () => {}) {
  const { agreed } = one;
  const waits = board.waits.get(one.id);
  return {
    ...headOf(one), text: one.text, ...(one.cards.length ? { cards: labelsOf(board, one.cards) } : {}), ...unusual(one, USUAL),
    ...(one.card ? { card: labelOf(board, one.card), place: one.place, to: one.to, ...(one.asked ? { asked: one.asked } : {}), agreed: agreed ? { person: agreed.answer?.person ?? null, words: agreed.words, at: agreed.at, answer: agreed.answer ?? null, by: agreed.by, n: agreed.n } : null, out: one.out, edited: one.edited, anew: one.anew } : {}),
    waits: waits ? { kind: waits.kind, since: waits.since, asks: waits.asks, again: waits.again, for: null } : undefined, said: board.spoken.has(one.id) ? spokenText(board.spoken.get(one.id)) : undefined, more: moreOf(tellOdd(one, KNOWN, unknown)),
  };
}

function hear(held, board) {
  const { agreed, waits, said } = held;
  if (said) board.spoken.set(held.id, spokenMeant(said));
  if (waits) board.waits.set(held.id, { kind: waits.kind, since: waits.since, asks: waits.asks, again: waits.again });
  return {
    text: held.text, cards: idsOf(board, held.cards ?? []), ...asUsual(held, USUAL), ...madeOf(held, 'duty'),
    ...(held.card ? { card: idOf(board, held.card), place: held.place, to: held.to, ...(held.asked ? { asked: held.asked } : {}), agreed: agreed ? { by: agreed.by, words: agreed.words, n: agreed.n, at: agreed.at, ...(agreed.answer ? { answer: agreed.answer } : {}) } : null, out: held.out, ...(held.edited ? { edited: held.edited } : {}), ...(held.anew ? { anew: held.anew } : {}) } : {}), ...held.more,
  };
}

const ofMatter = (board) => (one) => !!one.card && board.cards.has(one.card);

const besideCards = (shape) => besideThe('cards', shape, 'texts', (texts, board) => {
  const lists = new Map();
  for (const one of [...texts.values()].filter(ofMatter(board))) lists.set(one.card, [...lists.get(one.card) ?? [], tell(one, board)]);
  return [...lists];
}, () => {});

const owed = told({ kind_: 'duty', tell, hear });

export const OWED = { ...owed, write: (kind, map, speller, at) => owed.write(kind, new Map([...map].filter(([, one]) => !ofMatter(at.board)(one))), speller, at) };

export function TEXTS(shape) {
  const beside = besideCards(shape);
  return {
    folder: true,
    ...(beside.takes ? { takes: beside.takes } : {}),
    write(kind, texts, speller, at) {
      for (const [id, one] of [...texts].filter(([, x]) => ofMatter(at.board)(x) && at.homes.has(x.card))) {
        speller.stands(one, ['duties', id]);
        tell(one, at.board, at.unknown);
      }
      return beside.write(kind, texts, speller, at);
    },
    read(kind, files, reader, put, board) {
      const found = [...files.values()].flatMap((one) => reader.value(one.texts ?? [])).map((held) => {
        const thing = { id: held.id, kind_: 'duty', no: held.no, n: held.n };
        reader.after((whole) => Object.assign(thing, hear(held, whole)));
        return thing;
      });
      const all = [...board.duties.values(), ...found].sort(before);
      board.duties.clear();
      for (const one of all) board.duties.set(one.id, one);
    },
  };
}
