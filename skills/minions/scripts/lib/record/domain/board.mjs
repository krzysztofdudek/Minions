// The whole board as files, and back. A board that was read goes on with the acts that come after: it is in every part the board that was written.
import { KINDS, MACHINE, NOT_WRITTEN, workOut } from './kinds.mjs';
import { passText } from './gate.mjs';
import { isTexts, placesOf } from './machine.mjs';
import { namesOf } from './names.mjs';
import { finderOf } from './runs.mjs';
import { reader, speller } from './spelling.mjs';

const partOf = (board, place) => place.reduce((at, key) => at[key], board);

const holds = (board, place) => place.reduce((at, key) => (at && Object.hasOwn(at, key) ? at[key] : undefined), board) !== undefined;

// every part the board holds is on the list, also each part of one that the list takes in pieces, and every line of the list has its part
function listAndBoardAgree(board) {
  const known = new Set(KINDS.map(({ part }) => part));
  const pieces = new Set(KINDS.filter(({ place }) => place.length > 1).map(({ place }) => place[0]));
  const parts = Object.keys(board).flatMap((part) => (pieces.has(part) ? Object.keys(board[part]).map((piece) => `${part}.${piece}`) : [part]));
  const missing = parts.filter((part) => !known.has(part) && !Object.hasOwn(NOT_WRITTEN, part));
  if (missing.length) throw new Error(`the board cannot be written: the list of kinds has no line for ${missing.join(', ')}`);
  const stale = KINDS.filter(({ place }) => !holds(board, place)).map(({ part }) => part);
  if (stale.length) throw new Error(`the board cannot be written: the list of kinds has a line for ${stale.join(', ')}, which no board has`);
}

// what tells the file of a place from the others: the file its kind shares with others, or the thing it is of
// of two kinds of one part the first holds its things
const KIND_AT = new Map([...KINDS].reverse().map((kind) => [kind.part, kind]));
function fileOf([part, piece]) {
  const { file, shape } = KIND_AT.get(part) ?? KIND_AT.get(`${part}.${piece}`);
  return shape.folder ? `${part} ${piece}` : file;
}

// what this machine alone has, and the facts that stand for it
export const namesOn = (board) => namesOf(Object.fromEntries(MACHINE.map((part) => [part, board[part]])));

// the kinds of the files that lie here, by the file they share, by the folder that is theirs or by the names they take
function takersOf(lies) {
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

const joined = (name, pieces) => (name.endsWith('.jsonl')
  ? `${pieces.map(([, text]) => text).join('\n')}\n`
  : `{\n${pieces.map(([key, text]) => `${JSON.stringify(key)}: ${text}`).join(',\n')}\n}\n`);

const parsed = (name, text) => {
  try {
    return name.endsWith('.jsonl') ? JSON.parse(`[${text.trimEnd().split('\n').join()}]`) : JSON.parse(text);
  } catch (e) {
    throw new Error(`the board cannot be read: ${name} is no JSON: ${e.message}`, { cause: e });
  }
};

// { shared, own }: each a Map from path to text. unknown(what): told of each thing that the gate (gate.mjs) or the lists of fields (machine.mjs) do not know. It is
// written as it stands, so no board is stopped by it; the tests throw there, and a command says it where its trouble is kept. wholes: a Map that gets, by the
// file it had, the text of each thing that ended since it was read: what the history has to hold of it before its file goes.
export function writeBoard(board, unknown = () => {}, wholes = null) {
  listAndBoardAgree(board);
  const places = placesOf(board);
  const names = namesOn(board);
  const spelling = speller(names, fileOf, unknown);
  const files = { shared: new Map(), own: new Map() };
  const ended = wholes && [];
  const write = (kinds, work) => {
    for (const kind of kinds) {
      const into = files[kind.lies];
      for (const [name, key, text] of kind.shape.write(kind, partOf(board, kind.place), spelling, { board, places, work, unknown, wholes: ended })) {
        if (!into.has(name)) into.set(name, []);
        into.get(name).push([key, text]);
      }
    }
  };
  write(KINDS.filter(({ lies }) => lies === 'shared'));
  spelling.own();
  const own = KINDS.filter(({ lies }) => lies === 'own');
  const isLog = ({ file, shape }) => !shape.takes && file.startsWith('log/');
  write(own.filter((kind) => !isLog(kind)), true);
  write(own.filter((kind) => isLog(kind) || kind.shape.takes), false);
  for (const into of Object.values(files)) for (const [name, pieces] of into) into.set(name, joined(name, pieces));
  const last = new Map();
  for (const [name, key, text] of ended ?? []) last.set(name, [...last.get(name) ?? [], [key, text]]);
  for (const [name, pieces] of last) wholes.set(name, joined(name, pieces));
  for (const [name, text] of [...files.shared, ...wholes ?? []]) passText(name, text, names, unknown);
  return files;
}

// board: a new one, which gets the parts that the files hold
export function readBoard(files, board) {
  const texts = new Map();
  const reading = reader(texts);
  const mine = new Map(KINDS.map((kind) => [kind, new Map()]));
  for (const [lies, those] of Object.entries(files)) {
    const takers = takersOf(lies);
    for (const [name, text] of those) {
      if (lies === 'own' && isTexts(name)) {
        for (const [key, one] of Object.entries(parsed(name, text))) texts.set(key, one);
        continue;
      }
      const kinds = takers(name);
      if (!kinds) throw new Error(`the board cannot be read: no kind of the list has the file ${name}`);
      const content = parsed(name, text);
      for (const kind of kinds) mine.get(kind).set(name, content);
    }
  }
  const read = (kind) => {
    const holder = partOf(board, kind.place.slice(0, -1));
    const key = kind.place.at(-1);
    const value = kind.shape.read(kind, mine.get(kind), reading, (found) => { holder[key] = found; }, board);
    if (value !== undefined) holder[key] = value;
  };
  const own = new Set(KINDS.filter(({ part }) => MACHINE.includes(part)));
  own.forEach(read);
  reading.nameBy(namesOn(board));
  KINDS.filter((kind) => !own.has(kind)).forEach(read);
  reading.settle(board);
  workOut(board);
  reading.finish(board, finderOf(board));
  board.workOut();
  board.folding = false;
  return board;
}

// A thing that ended, whole as it was: text is what the history holds of its file. It stands on the board it was read for, among the things that are there now.
export function readThing(name, text, board) {
  const { shape } = takersOf('shared')(name)[0];
  const reading = reader(new Map());
  reading.nameBy(namesOn(board));
  const thing = shape.readWhole(parsed(name, text), reading, board);
  reading.settle(board);
  reading.finish(board, finderOf(board));
  return thing;
}

// what a write has to change so that the files that stand read as the new ones: the text of each, null for one that goes
export function changesBetween(before, after) {
  const changes = new Map([...after].filter(([name, text]) => before.get(name) !== text));
  for (const name of before.keys()) if (!after.has(name)) changes.set(name, null);
  return changes;
}

// what an act writes that leads from the files before to these, as the use case of an act takes it (use-cases/act.mjs): where things ended, the first of two
// writes holds the whole of each and the second takes it away
export function writesOf(before, { shared }, wholes = new Map()) {
  if (!wholes.size) return { changes: changesBetween(before, shared) };
  const first = withWholes(shared, wholes);
  return { changes: changesBetween(before, first), after: changesBetween(first, shared) };
}

// the shared files of a state with the whole of some things that ended beside their lines
export const withWholes = (files, wholes = new Map()) => (wholes.size ? new Map([...files, ...wholes]) : files);

// the files of which the history may have a version with this thing, which has ended, whole
export const filesOfWhole = (thing) => KINDS.find(({ shape }) => shape.of === thing.kind_).shape.wholeIn(thing);
