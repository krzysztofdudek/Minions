// The whole board as files, and back. A board that was read goes on with the acts that come after: it is in every part the board that was written.
import { KINDS, NOT_WRITTEN, workOut } from './kinds.mjs';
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

// the kinds of the files that lie here, by the file they share or by the folder that is theirs
function takersOf(lies) {
  const files = new Map();
  const folders = new Map();
  for (const kind of KINDS.filter((one) => one.lies === lies)) {
    const into = kind.shape.folder ? folders : files;
    into.set(kind.file, [...into.get(kind.file) ?? [], kind]);
  }
  const folderOf = (name) => {
    for (let at = name.indexOf('/'); at >= 0; at = name.indexOf('/', at + 1)) if (folders.has(name.slice(0, at))) return folders.get(name.slice(0, at));
    return null;
  };
  return (name) => files.get(name) ?? folderOf(name);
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

// { shared, own }: each a Map from path to text
export function writeBoard(board) {
  listAndBoardAgree(board);
  const spelling = speller();
  const files = { shared: new Map(), own: new Map() };
  for (const kind of KINDS) {
    const into = files[kind.lies];
    for (const [name, key, text] of kind.shape.write(kind, partOf(board, kind.place), spelling, board)) {
      if (!into.has(name)) into.set(name, []);
      into.get(name).push([key, text]);
    }
  }
  for (const into of Object.values(files)) for (const [name, pieces] of into) into.set(name, joined(name, pieces));
  return files;
}

// board: a new one, which gets the parts that the files hold
export function readBoard(files, board) {
  const reading = reader();
  const mine = new Map(KINDS.map((kind) => [kind, new Map()]));
  for (const [lies, those] of Object.entries(files)) {
    const takers = takersOf(lies);
    for (const [name, text] of those) {
      const kinds = takers(name);
      if (!kinds) throw new Error(`the board cannot be read: no kind of the list has the file ${name}`);
      const content = parsed(name, text);
      for (const kind of kinds) mine.get(kind).set(name, content);
    }
  }
  for (const kind of KINDS) {
    const holder = partOf(board, kind.place.slice(0, -1));
    const key = kind.place.at(-1);
    const value = kind.shape.read(kind, mine.get(kind), reading, (found) => { holder[key] = found; });
    if (value !== undefined) holder[key] = value;
  }
  reading.settle(board);
  workOut(board);
  reading.finish(board, finderOf(board));
  board.workOut();
  board.folding = false;
  return board;
}

// what a write has to change so that the files that stand read as the new ones: the text of each, null for one that goes
export function changesBetween(before, after) {
  const changes = new Map([...after].filter(([name, text]) => before.get(name) !== text));
  for (const name of before.keys()) if (!after.has(name)) changes.set(name, null);
  return changes;
}
