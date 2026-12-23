// How a kind of thing lies in files. A shape writes a part of the board as pieces and reads it back from them:
//
//   write(kind, value, speller)  -> pieces [file, key, text]. In a file .json the pieces are the fields of one object, one on a line; in a file .jsonl each
//                                   piece is a line, and its key is not written
//   read(kind, files, reader, put) -> the value; files is a Map from the kind's own files to what JSON gave for each, the list of its lines for .jsonl.
//                                   put(value) takes a value that is found only when the whole board stands
//   at(kind, files, [key, …])    -> what JSON gives for the thing of this key, from the texts of the files of the board, and the keys that are left; for a field
//                                   the field itself. A shape whose kinds are never shared has none
//   folder                       -> whether the kind has a folder of files, and not one file that it may share with others
//
// Every shape here is generic: it writes whatever the board holds.
const HUNDRED = 100;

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
function before(a, b) {
  if (a.n !== b.n) return a.n - b.n;
  const [x, y] = [a, b].map(({ id }) => String(id).split(/\.(?=[^.]*$)/));
  if (x[0] !== y[0]) return x[0] < y[0] ? -1 : 1;
  return Number(x[1]) - Number(y[1]);
}

// the things of a map from their ids, which has to be in the order of the writes that made them, since reading puts it in that order
function inOrder({ part }, map) {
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
export const NUMBERED = {
  write({ part, file, place }, map, { fields }) {
    const taken = new Set();
    return inOrder({ part }, map).flatMap(([id, thing]) => {
      const own = Number.isInteger(thing.no) && !taken.has(thing.no);
      taken.add(thing.no);
      const name = own ? `${file}/${folderOf(thing.no)}/${thing.no}.json` : `${file}/unnumbered/${encodeURIComponent(id)}.json`;
      return fields(thing, [...place, id]).map(([key, text]) => [name, key, text]);
    });
  },
  read: (kind, files, { value }) => new Map([...files.values()].map((thing) => value(thing)).sort(before).map((thing) => [thing.id, thing])),
  at({ file }, files, [id, ...keys]) {
    const spelled = JSON.stringify(id);
    for (const [name, text] of files) {
      const thing = name.startsWith(`${file}/`) && text.includes(spelled) ? JSON.parse(text) : null;
      if (thing?.id === id) return [thing, keys];
    }
    return [undefined, keys];
  },
  folder: true,
};

const lineOf = (pieces) => `{${pieces.map(([key, text]) => `${JSON.stringify(key)}:${text}`).join()}}`;
const hundredOf = ({ file }, i) => `${file}/${folderOf(i)}.jsonl`;
const byHundred = (files) => [...files].map(([name, lines]) => [Number(name.match(/(\d+)\.jsonl$/)[1]), lines]).sort(([a], [b]) => a - b).flatMap(([, lines]) => lines);

// things of a map that are too many for a file each: a line for each, a hundred in a file, in the order they were made
export const LINES = {
  write: (kind, map, { fields }) => inOrder(kind, map).map(([id, thing], i) => [hundredOf(kind, i), id, lineOf(fields(thing, [...kind.place, id]))]),
  read: (kind, files, { value }) => new Map(byHundred(files).map((thing) => [thing.id, value(thing)])),
  folder: true,
};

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
