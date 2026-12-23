// How a kind of thing lies in files. A shape writes a part of the board as pieces and reads it back from them:
//
//   write(kind, value, speller, { board, places, work, unknown }) -> pieces [file, key, text]. In a file .json the pieces are the fields of one object, one on a line;
//                                   in a file .jsonl each piece is a line, and its key is not written
//   read(kind, files, reader, put, board) -> the value; files is a Map from the kind's own files to what JSON gave for each, the list of its lines for .jsonl.
//                                   put(value) takes a value that is found only when the whole board stands. A shape that only adds to a part that another
//                                   line of the list reads gives undefined
//   at(kind, files, [key, …])    -> what JSON gives for the thing of this key, from the texts of the files of the board, and the keys that are left; for a field
//                                   the field itself. A shape has none when its kinds are never shared, or when it writes copies alone, which nothing names
//   keyOf(kind, file)            -> of a shape with a file for each thing: the key of the thing in this file
//   folder                       -> whether the kind has a folder of files, and not one file that it may share with others
//
// Every shape here is generic: it writes whatever the board holds. What a machine keeps for its own work has shapes of its own (machine.mjs), which also
// use places, where each thing of this machine lies, and work, whether work/ is being written or the log. Whatever goes to every machine is written with the
// speller and read with the reader's value(), so nothing goes round the gate (gate.mjs).
//
// A field of a thing may have a form of its own ({ write, read, last }), told with the kind:
//
//   write(value, thing, { spell, place }, board) -> its text
//   read(held, thing, board, find) -> the value, asked when the whole board stands; find gives the run that is mentioned (runs.mjs)
//   last                         -> whether it is read after all the others, since it needs what they hold
import { nameOf, nameIn } from './filenames.mjs';

const HUNDRED = 100;

// What a form of its own makes of a thing, a copy that belongs to no other place of the board, so the speller tells it whole. A field with no value is not told.
export const plain = (value) => JSON.parse(JSON.stringify(value), (key, inner) => Object.freeze(inner));

// what only this machine knows of a thing that goes to every machine stands in a file of its own (ownFields), and is null in the file of the thing
const HERE_ONLY = { write: () => 'null', read: () => null };
const formsOf = (forms, hereOnly) => ({ ...forms, ...Object.fromEntries(hereOnly.map((field) => [field, HERE_ONLY])) });

function readForms(thing, forms, { after }) {
  for (const [field, { read, last }] of Object.entries(forms)) if (thing[field] != null) after((board, find) => { thing[field] = read(thing[field], thing, board, find); }, last);
  return thing;
}

// parts that share one file, each a field of it
export const FIELD = {
  write: ({ part, file, place }, value, { spell }) => [[file, part, spell(value, place)]],
  read({ part, file }, files, { value }, put) {
    const fields = files.get(file);
    if (!fields || !Object.hasOwn(fields, part)) throw new Error(`the board cannot be read: ${file} holds no ${part}`);
    return value(fields[part], put);
  },
  at: ({ part, file }, files, keys) => [JSON.parse(files.get(file))[part], keys],
  folder: false,
};

// The writes that made two things tell which came first: by their number on the board, and for two machines at one number by the name of the machine.
export function before(a, b) {
  if (a.n !== b.n) return a.n - b.n;
  const [x, y] = [a, b].map(({ id }) => String(id).split(/\.(?=[^.]*$)/));
  if (x[0] !== y[0]) return x[0] < y[0] ? -1 : 1;
  return Number(x[1]) - Number(y[1]);
}

// the things of a map from their ids, which has to be in the order of the writes that made them, since reading puts it in that order
export function inOrder({ part }, map) {
  let last = null;
  for (const [id, thing] of map) {
    if (thing?.id !== id) throw new Error(`the board cannot be written: ${part} holds a thing under ${id} whose id is ${thing?.id}`);
    if (last && before(last, thing) > 0) throw new Error(`the board cannot be written: in ${part}, ${id} stands after ${last.id}, which was made later`);
    last = thing;
  }
  return [...map];
}

const folderOf = (no) => String(Math.floor(no / HUNDRED));

// a file of its own for each thing of a map, in folders of a hundred numbers; one whose number another has too, or that waits for its number, is named with its id
export const numbered = (forms = {}, hereOnly = []) => ({
  write({ part, file, place }, map, { fields }, { board }) {
    const taken = new Set();
    return inOrder({ part }, map).flatMap(([id, thing]) => {
      const own = Number.isInteger(thing.no) && !taken.has(thing.no);
      taken.add(thing.no);
      const name = own ? `${file}/${folderOf(thing.no)}/${thing.no}.json` : `${file}/unnumbered/${encodeURIComponent(id)}.json`;
      return fields(thing, [...place, id], { forms: formsOf(forms, hereOnly), board }).map(([key, text]) => [name, key, text]);
    });
  },
  read: (kind, files, reader) => new Map([...files.values()].map((thing) => readForms(reader.value(thing), forms, reader)).sort(before).map((thing) => [thing.id, thing])),
  at({ file }, files, [id, ...keys]) {
    const spelled = JSON.stringify(id);
    for (const [name, text] of files) {
      const thing = name.startsWith(`${file}/`) && text.includes(spelled) ? JSON.parse(text) : null;
      if (thing?.id === id) return [thing, keys];
    }
    return [undefined, keys];
  },
  folder: true,
});
export const NUMBERED = numbered();

// A file of its own for each thing that has a name and no number. namesOf(key, thing) gives the names its file stands under, keyOf(names of the thing) its key
// on the board; the things come back in the order of their acts, and those with none in that of their files.
export const named = (namesOf, keyOf, hereOnly = []) => {
  const fileOf = ({ file }, key, thing) => `${[file, ...namesOf(key, thing).map(nameOf)].join('/')}.json`;
  const keyIn = ({ file }, name) => keyOf(name.slice(file.length + 1).replace(/\.json$/, '').split('/').map(nameIn));
  return {
    write: (kind, map, { fields }, { board }) => [...map].flatMap(([key, thing]) => {
      const name = fileOf(kind, key, thing);
      return fields(thing, [...kind.place, key], { forms: formsOf({}, hereOnly), board }).map(([field, text]) => [name, field, text]);
    }),
    read: (kind, files, { value }) => new Map([...files].map(([name, thing]) => [keyIn(kind, name), value(thing)]).sort(([, a], [, b]) => (a.n ?? 0) - (b.n ?? 0))),
    at(kind, files, [key, ...keys]) {
      const name = [...files.keys()].find((one) => one.startsWith(`${kind.file}/`) && keyIn(kind, one) === key);
      return [name && JSON.parse(files.get(name)), keys];
    },
    keyOf: keyIn,
    folder: true,
  };
};

// one file for each repository, which several parts may share, each under a name of its own
export const byRepository = (field) => ({
  write: ({ file, place }, map, { spell }) => [...map].map(([repo, value]) => [`${file}/${nameOf(repo)}.json`, field, spell(value, [...place, repo])]),
  read({ file }, files, { value }) {
    const map = new Map();
    for (const [name, held] of files) {
      const repo = nameIn(name.slice(file.length + 1).replace(/\.json$/, ''));
      if (Object.hasOwn(held, field)) map.set(repo, value(held[field], (found) => map.set(repo, found)));
    }
    return map;
  },
  at({ file }, files, [repo, ...keys]) {
    const text = files.get(`${file}/${nameOf(repo)}.json`);
    return [text && JSON.parse(text)[field], keys];
  },
  folder: true,
});

// The fields of the things of a part that another line of the list writes without them, because they name what only this machine has. A name with a dot is a
// field inside a field. n says which act made what they belong to: another machine may have made that anew since, and then they say nothing of it.
const inside = (thing, name) => name.split('.').slice(0, -1).reduce((at, key) => at?.[key], thing);
const last = (name) => name.split('.').at(-1);
const madeAt = (thing, name) => inside(thing, name)?.n ?? thing.n ?? null;
export const ownFields = (names) => ({
  write({ file, place }, map, { spell }) {
    const held = [...map].map(([key, thing]) => [key, Object.fromEntries(names.map((name) => [name, inside(thing, name)?.[last(name)], madeAt(thing, name)]).filter(([, value]) => value != null).map(([name, value, n]) => [name, { n, value }]))]);
    return held.filter(([, fields]) => Object.keys(fields).length).map(([key, fields]) => [file, key, spell(fields, [...place, key, 'here'])]);
  },
  read({ file, place }, files, { value, after }) {
    const held = Object.entries(files.get(file) ?? {}).map(([key, fields]) => [key, value(fields)]);
    after((board) => {
      const map = place.reduce((at, key) => at[key], board);
      for (const [key, fields] of held) {
        const thing = map.get(key);
        for (const [name, { n, value: said }] of thing ? Object.entries(fields) : []) if (inside(thing, name) && madeAt(thing, name) === n) inside(thing, name)[last(name)] = said;
      }
    });
  },
  folder: false,
});

const hundredOf = ({ file }, i) => `${file}/${folderOf(i)}.jsonl`;
const byHundred = (files) => [...files].map(([name, lines]) => [Number(name.match(/(\d+)\.jsonl$/)[1]), lines]).sort(([a], [b]) => a - b).flatMap(([, lines]) => lines);

// a list that only grows: a line for each item, a hundred in a file
export const LIST = {
  write: (kind, list, { spell }) => list.map((item, i) => [hundredOf(kind, i), i, spell(item, [...kind.place, i])]),
  read(kind, files, { value }) {
    const list = [];
    byHundred(files).forEach((item, i) => { list[i] = value(item, (found) => { list[i] = found; }); });
    return list;
  },
  at: (kind, files, [i, ...keys]) => [JSON.parse(files.get(hundredOf(kind, i)).split('\n')[i % HUNDRED]), keys],
  folder: true,
};
