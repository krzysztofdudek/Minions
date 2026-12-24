// Whether a file that every machine of a board gets reads: it is JSON, and each of its fields holds the kind of value that the shape which reads the file says.
import { fits, merged } from './holds.mjs';
import { KINDS } from './kinds.mjs';

// the kinds of the files that lie here, by the file they share, by the folder that is theirs or by the names they take
export function takersOf(lies) {
  const files = new Map();
  const folders = new Map();
  const here = KINDS.filter((one) => one.lies === lies);
  const picky = here.filter(({ shape }) => shape.takes);
  for (const kind of here.filter(({ shape }) => !shape.takes)) {
    const into = kind.shape.folder ? folders : files;
    into.set(kind.file, [...into.get(kind.file) ?? [], kind]);
  }
  const folderOf = (name) => {
    for (let at = name.indexOf('/'); at >= 0; at = name.indexOf('/', at + 1)) if (folders.has(name.slice(0, at))) return folders.get(name.slice(0, at));
    return null;
  };
  return (name) => {
    const kinds = files.get(name) ?? folderOf(name);
    if (kinds) return kinds;
    const takers = picky.filter(({ shape }) => shape.takes(name));
    return takers.length ? takers : null;
  };
}

const LETTER = Object.fromEntries(Object.entries({
  cards: ['card', ''], requirements: ['card', ''], rules: ['decision', 'D'], questions: ['question', 'Q'], duties: ['duty', 'O'], changes: ['change', 'C'], prunings: ['pruning', 'X'], probes: ['probe', 'P'],
}).map(([folder, [kind, letter]]) => [folder, { kind, letter }]));

const shared = takersOf('shared');
const isLines = (name) => name.endsWith('.jsonl');
const tableOf = (name, takers) => merged(takers.map((one) => (isLines(name) ? one.lineHolds : one.holds)));
const linesOf = (name, text) => (isLines(name) ? text.trimEnd().split('\n') : [text]).map((line) => JSON.parse(line));
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// why the file does not read, or null
export function unsound(name, text) {
  let all;
  try {
    all = linesOf(name, text);
  } catch {
    return 'it is no JSON';
  }
  const takers = shared(name);
  if (!takers) return null;
  const table = tableOf(name, takers);
  const needed = isLines(name) ? [] : takers.flatMap(({ shape }) => shape.needs ?? []);
  for (const held of all) {
    if (!isObject(held)) return 'it holds no object';
    const missing = needed.find((field) => held[field] == null);
    if (missing) return `it has no field ${missing}`;
    const other = Object.entries(held).find(([field, value]) => table[field] && !fits(table[field], value));
    if (other) return `its field ${other[0]} holds another kind of value`;
  }
  return null;
}

// the fields of a file that no shape says the kind of
export function undeclared(name, text) {
  const takers = shared(name);
  if (!takers || takers.some(({ part }) => part === 'ownerActs') || unsound(name, text)) return [];
  const table = tableOf(name, takers);
  return [...new Set(linesOf(name, text).flatMap((held) => Object.keys(held).filter((field) => !table[field])))];
}

const numbered = ({ kind, letter }, no) => ({ kind, no, label: `${letter}${no}` });

// the numbered things that a file is of; of a file of lines, told by the text of a version of it that reads
export function thingsOfFile(name, text) {
  const [, folder, no] = name.match(/^(\w+)\/(?:\d+\/)?(\d+)\.json$/) ?? [];
  if (folder in LETTER) return [numbered(LETTER[folder], Number(no))];
  if (!name.startsWith('finished/') || !isLines(name) || text === null) return [];
  const of = LETTER[name.startsWith('finished/changes/') ? 'changes' : 'cards'];
  return linesOf(name, text).filter((line) => Number.isInteger(line.no)).map((line) => numbered(of, line.no));
}
