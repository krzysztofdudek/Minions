// How a kind of thing lies in files. A shape writes a part of the board as pieces and reads it back from them:
//
//   write(kind, value, speller, { board, places, work, unknown, homes, wholes }) -> pieces [file, key, text]. In a file .json the pieces are the fields of one object, one on a line;
//                                   in a file .jsonl each piece is a line, and its key is not written
//   read(kind, files, reader, put, board) -> the value; files is a Map from the kind's own files to what JSON gave for each, the list of its lines for .jsonl.
//                                   put(value) takes a value that is found only when the whole board stands. A shape that only adds to a part that another
//                                   line of the list reads gives undefined
//   at(kind, files, [key, …])    -> what JSON gives for the thing of this key, from the texts of the files of the board, and the keys that are left; for a field
//                                   the field itself. A shape has none when its kinds are never shared, or when it writes copies alone, which nothing names
//   seen(content, name)          -> of a kind that tells its things in a form of its own, the thing as the board names its fields, for what JSON gave for its file
//                                   or for its line in the file of this name; every other kind tells them so already
//   takes(name)                  -> whether a file is of this kind, where a folder does not say it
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

// the pieces of a thing as one line
export const inOneLine = (pieces) => `{${pieces.map(([key, text]) => `${JSON.stringify(key)}:${text}`).join()}}`;

function readForms(thing, forms, { after }) {
  for (const [field, { read, last }] of Object.entries(forms)) if (thing[field] != null) after((board, find) => { thing[field] = read(thing[field], thing, board, find); }, last);
  return thing;
}

// what a file that several parts share holds under this name
export function fieldOf(files, file, name) {
  const fields = files.get(file);
  if (!fields || !Object.hasOwn(fields, name)) throw new Error(`the board cannot be read: ${file} holds no ${name}`);
  return fields[name];
}

// parts that share one file, each a field of it, under the name of the part or one of its own
export const field = (name = null) => ({
  write: ({ part, file, place }, value, { spell }) => [[file, name ?? part, spell(value, place)]],
  read: ({ part, file }, files, { value }, put) => value(fieldOf(files, file, name ?? part), put),
  at: ({ part, file }, files, keys) => [JSON.parse(files.get(file))[name ?? part], keys],
  folder: false,
});
export const FIELD = field();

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
export const byNumber = ({ no }) => `${folderOf(no)}/${no}`;
export const byId = ({ id }) => `unnumbered/${encodeURIComponent(id)}`;

// Where the file of each thing of a map lies, asked in their order: in folders of a hundred numbers. One whose number another has too, or that waits for its
// number, is named with its id.
export function fileNames() {
  const taken = new Set();
  return (thing) => {
    const own = Number.isInteger(thing.no) && !taken.has(thing.no);
    taken.add(thing.no);
    return own ? byNumber(thing) : byId(thing);
  };
}
// the file of each thing of a map, by its id
export function filesOf(file, map) {
  const named = fileNames();
  return new Map([...map].map(([id, thing]) => [id, `${file}/${named(thing)}.json`]));
}

// of a kind that has few things the files lie in no folders of hundreds
export const flat = (at) => at.replace(/^\d+\//, '');

// the thing of this id among the files of its kind, and the keys that are left
const isOf = ({ file, shape }, name) => (shape.takes ? shape.takes(name) : name.startsWith(`${file}/`));
export function atItsId(kind, files, [id, ...keys]) {
  const spelled = JSON.stringify(id);
  for (const [name, text] of files) {
    if (!isOf(kind, name) || !text.includes(spelled)) continue;
    const thing = name.endsWith('.jsonl') ? text.split('\n').filter((line) => line.includes(spelled)).map((line) => JSON.parse(line)).find((one) => one.id === id) : JSON.parse(text);
    if (thing?.id === id) return [thing, keys];
  }
  return [undefined, keys];
}

// a file of its own for each thing of a map
export const numbered = (forms = {}, hereOnly = [], holds = {}) => ({
  holds,
  needs: ['id', 'n'],
  write({ part, file, place }, map, { fields }, { board }) {
    const names = filesOf(file, map);
    return inOrder({ part }, map).flatMap(([id, thing]) => fields(thing, [...place, id], { forms: formsOf(forms, hereOnly), board }).map(([key, text]) => [names.get(id), key, text]));
  },
  read: (kind, files, reader) => new Map([...files.values()].map((thing) => readForms(reader.value(thing), forms, reader)).sort(before).map((thing) => [thing.id, thing])),
  at: atItsId,
  folder: true,
});

const still = (value) => {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) Object.values(Object.freeze(value)).forEach(still);
  return value;
};

// A file of its own for each thing of a map, which says the thing in fields of the record's own:
//   tell(thing, board, unknown) -> what the file says; a field with no value is left out
//   hear(held, board)           -> the thing again, asked when the whole board stands. What it takes from the file as it is stays as it is
export const told = ({ kind_, tell, hear, holds }) => ({
  holds,
  needs: ['id', 'n'],
  write({ part, file, place }, map, { spell, stands }, { board, unknown }) {
    const names = filesOf(file, map);
    return inOrder({ part }, map).flatMap(([id, thing]) => {
      stands(thing, [...place, id]);
      return Object.entries(plain(tell(thing, board, unknown))).map(([key, value]) => [names.get(id), key, spell(value, [...place, id, key])]);
    });
  },
  read: (kind, files, reader) => new Map([...files.values()].map((one) => tellLater(still(reader.value(one)), kind_, hear, reader)).sort(before).map((thing) => [thing.id, thing])),
  at: atItsId,
  folder: true,
});

// the thing with what tells it from the others, which the rest of the board is read by; all it holds comes when the board stands
function tellLater(held, kind_, hear, { after }) {
  const thing = { id: held.id, kind_, no: held.no, n: held.n };
  after((board) => Object.assign(thing, hear(held, board)));
  return thing;
}

// the fields of a thing told field by field stand in its file with nothing between
export const insideTold = ([thing, keys]) => [thing, ['told', 'line'].includes(keys[0]) ? keys.slice(1) : keys];
// for a form that asks the board, where nothing is asked but what the file says
export const NOBODY = Object.freeze({ batches: new Map(), textAgreed: () => null });

// What other lines of the list write into the file of a thing (beside.mjs) is no field of it: a shape that tells its things field by field says in homes where each
// of them has its file, and takes those fields out as it reads.
const BESIDE = ['waits', 'later', 'later_merge', 'texts'];
export const withoutBeside = (content) => Object.fromEntries(Object.entries(content).filter(([key]) => !BESIDE.includes(key)));

// the same for a kind of few things that tells them field by field (told.mjs)
export const toldBy = (teller) => ({
  holds: teller.holds,
  needs: ['id', 'n'],
  write({ part, file, place }, map, { fields, stands }, { board, unknown, homes }) {
    const named = fileNames();
    return inOrder({ part }, map).flatMap(([id, thing]) => {
      const odd = teller.odd(thing);
      if (odd.length) unknown(`${part} > ${id} has ${odd.join(', ')}, which the list of its fields does not name`);
      stands(thing, [...place, id]);
      const name = `${file}/${flat(named(thing))}.json`;
      homes?.set(id, { part, file: name, ends: false });
      return fields(plain(teller.tell(thing, board)), [...place, id, 'told']).map(([key, text]) => [name, key, text]);
    });
  },
  read: (kind, files, { value }, put, board) => new Map([...files.values()].map((said) => teller.read(value(withoutBeside(said)), board)).sort(before).map((thing) => [thing.id, thing])),
  at: (kind, files, keys) => insideTold(atItsId(kind, files, keys)),
  seen: (content) => teller.read(content, NOBODY),
  folder: true,
});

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

// The fields of the things of a part that another line of the list writes without them, because they name what only this machine has. n says which act
// made the thing: another machine may have made it anew since, and then they say nothing of it.
export const ownFields = (names) => ({
  write({ file, place }, map, { spell }) {
    const held = [...map].map(([key, thing]) => [key, Object.fromEntries(names.filter((name) => thing[name] != null && !(Array.isArray(thing[name]) && !thing[name].length)).map((name) => [name, { n: thing.n ?? null, value: thing[name] }]))]);
    return held.filter(([, fields]) => Object.keys(fields).length).map(([key, fields]) => [file, key, spell(fields, [...place, key, 'here'])]);
  },
  read({ file, place }, files, { value, after }) {
    const held = Object.entries(files.get(file) ?? {}).map(([key, fields]) => [key, value(fields)]);
    after((board) => {
      const map = place.reduce((at, key) => at[key], board);
      for (const [key, fields] of held) {
        const thing = map.get(key);
        for (const [name, { n, value: said }] of thing ? Object.entries(fields) : []) if ((thing.n ?? null) === n) thing[name] = said;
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
