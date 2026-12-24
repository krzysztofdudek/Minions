// What stands once for the whole board: its form, its key, how it started, and the last number given to each kind of thing.
import { fieldOf, plain } from './shapes.mjs';

const FORM = 1;

// The key names the board in every print of what a person was shown, so it is given at the start and stays when the board is shared.
export const START = {
  folder: false,
  holds: { form: 'n', key: 's', start: 'o', shared: 'o' },
  write({ file, place }, init, { spell }) {
    const { loop = null, shared = null, ...start } = init ?? {};
    return [[file, 'form', String(FORM)], [file, 'key', JSON.stringify(loop)], [file, 'start', init ? spell(plain(start), place) : 'null'], [file, 'shared', JSON.stringify(shared)]];
  },
  read({ file }, files) {
    const form = fieldOf(files, file, 'form');
    if (form !== FORM) throw new Error(`the board cannot be read: ${file} has the form ${form}, and this version of Minions reads the form ${FORM}`);
    const { start, key, shared } = files.get(file);
    return start && { ...start, loop: key, ...(shared ? { shared } : {}) };
  },
};

const given = (map) => {
  const nos = new Map();
  for (const thing of map.values()) if (!nos.has(thing.no)) nos.set(thing.no, thing.id);
  return nos;
};
const lastOf = (nos) => [...nos.keys()].reduce((last, no) => (Number.isInteger(no) && !(last > no) ? no : last), null);
const sameMap = (a, b) => {
  const other = [...b];
  return a.size === b.size && [...a].every(([key, value], i) => key === other[i][0] && value === other[i][1]);
};
// a number whose thing has gone names nothing
const standing = (nos) => new Map([...nos].filter(([, id]) => id !== null));
// the numbers that follow from the things that stand and the last one given: that one may belong to a thing that has gone
function follows(map, last) {
  const nos = given(map);
  return last === null || nos.has(last) ? nos : nos.set(last, null);
}

// The last number given to one kind of thing: the next stands above it, also when what it was given to has gone. Numbers that do not follow from the things are all told.
export const COUNTER = (part, name) => ({
  folder: false,
  holds: { [`last ${name}`]: 'n o a' },
  write({ file, place }, nos, { spell }, { board }) {
    const last = lastOf(nos);
    return [[file, `last ${name}`, sameMap(standing(nos), given(board[part])) ? JSON.stringify(last) : spell(nos, place)]];
  },
  read({ file }, files, { value }, put, board) {
    const said = fieldOf(files, file, `last ${name}`);
    return said === null || Number.isInteger(said) ? follows(board[part], said) : value(said);
  },
});
