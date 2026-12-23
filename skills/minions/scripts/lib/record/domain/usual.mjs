// A thing told in fields: what is as it usually is stays out of its file, and what no list names is told to whoever writes the board.
import { plain } from './shapes.mjs';

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

// the fields of a thing that read otherwise than usual
export const unusual = (thing, usual) => Object.fromEntries(Object.keys(usual).filter((key) => thing[key] !== undefined && !same(thing[key], usual[key])).map((key) => [key, thing[key]]));

export const asUsual = (held, usual) => Object.fromEntries(Object.keys(usual).map((key) => [key, held[key] ?? usual[key]]));

const HEAD = ['id', 'kind_', 'no', 'first', 'n', 'at', 'by', 'words', 'via', 'alias', 'dup', 'numbered'];
const MAYBE = ['words', 'via', 'alias', 'dup', 'numbered'];

// what the making of a thing left on it
export function headOf(thing) {
  const { id, no, first, n, by, at } = thing;
  return { id, no, ...(first === no ? {} : { first }), n, at, by, ...Object.fromEntries(MAYBE.map((key) => [key, thing[key]])) };
}

export const madeOf = (held, kind_) => ({
  id: held.id, kind_, no: held.no, first: held.first ?? held.no, n: held.n, at: held.at, by: held.by, ...Object.fromEntries(MAYBE.filter((key) => held[key] !== undefined).map((key) => [key, held[key]])),
});

export function tellOdd(thing, known, unknown) {
  const odd = Object.keys(thing).filter((key) => thing[key] !== undefined && !HEAD.includes(key) && !known.includes(key));
  if (odd.length) unknown(`${thing.kind_} ${thing.id} has ${odd.join(', ')}, which the list of its fields does not name`);
  return Object.fromEntries(odd.map((key) => [key, thing[key]]));
}

export const alike = (a, b) => same(plain(a ?? null), plain(b ?? null));
