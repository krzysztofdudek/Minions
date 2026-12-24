// How a file tells a thing field by field: each only where it is not as it is for a new thing of its kind, so what is written is what somebody did.
//
//   fields   every field such a thing may have on the board, with what it is for a new one
//   forms    what is told in another way than the board has it, by its name in the file: { of, write, read }. of: the fields it stands for;
//            write(thing, board) -> what the file says, undefined for nothing; read(said, thing, board) -> the fields it gives back
//   here     fields that only one machine knows, which stand in a file of that machine
//   implied(key, thing) -> whether the file need not say this field, since settle(thing, said) works it out from the others
//
// A field that no list names is written all the same and told to whoever writes the board, which in the tests is an error.
import { MADE_HOLDS, holding, kindFor } from './holds.mjs';

const MADE = ['n', 'at', 'by', 'words', 'via', 'alias', 'dup', 'numbered'];

export const same = (a, b) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function teller({ kind, fields, forms = {}, here = {}, implied = () => false, settle = () => {}, holds = {} }) {
  const instead = new Set(Object.values(forms).flatMap(({ of }) => of));
  const known = new Set(['id', 'kind_', 'no', 'first', ...MADE, ...Object.keys(here), ...Object.keys(fields)]);
  const usual = JSON.stringify(fields);
  const isUsual = (value, key) => value === undefined || value === null || same(value, fields[key]);
  const odd = (thing) => Object.keys(thing).filter((key) => !known.has(key));
  const usually = Object.fromEntries(Object.entries(fields).filter(([key, value]) => !instead.has(key) && kindFor(value)).map(([key, value]) => [key, kindFor(value)]));
  const formed = Object.fromEntries(Object.entries(forms).filter(([, form]) => form.holds).map(([name, form]) => [name, form.holds]));
  return {
    holds: Object.freeze({ ...MADE_HOLDS, ...usually, ...formed, ...holding(holds) }),
    // every name a file may tell something of such a thing under, but for what every thing has
    names: Object.freeze([...Object.keys(fields).filter((key) => !instead.has(key)), ...Object.keys(forms)]),
    // the names of the fields that no list has
    odd,
    tell(thing, board) {
      const said = { no: thing.no, id: thing.id };
      for (const key of MADE) if (thing[key] != null && thing[key] !== false) said[key] = thing[key];
      if (thing.first !== undefined && thing.first !== thing.no) said.first = thing.first;
      for (const key of Object.keys(fields)) if (!instead.has(key) && !isUsual(thing[key], key) && !implied(key, thing)) said[key] = thing[key];
      for (const [name, { write }] of Object.entries(forms)) {
        const value = write(thing, board);
        if (value !== undefined) said[name] = value;
      }
      for (const key of odd(thing)) said[key] = thing[key];
      return said;
    },
    read(said, board) {
      const { no, first = no } = said;
      const thing = { ...JSON.parse(usual), ...structuredClone(here) };
      for (const [key, value] of Object.entries(said)) if (!Object.hasOwn(forms, key)) thing[key] = value;
      Object.assign(thing, { no, first, kind_: kind });
      settle(thing, said, 'fields');
      for (const [name, { read }] of Object.entries(forms)) if (Object.hasOwn(said, name)) Object.assign(thing, read(said[name], thing, board));
      settle(thing, said, 'forms');
      return thing;
    },
  };
}
