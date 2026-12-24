// What stands after some acts on a state of the record:
//
//   board      the board as the acts leave it
//   first      the files of the first write, in which whatever ended stands whole
//   standing   those of the second, from which it has gone; the same as first where nothing ended. A card, a requirement or a change leaves its line (domain/ended.mjs)
//   kept       the files a board is read from that still has what went, as the process that wrote it needs it to tell what it did
//   gone       the line that says what went without one (domain/leaving.mjs), null where nothing did
//
// boardOf(files) gives a board of its own each time, and goOn(board, acts) takes that board further. past: gone() gives the texts of the lines that say what went, and
// textOf(file) the last text of a file that is gone, null when there is none. They are asked only when something is open again, or carries a reference nothing open did.
import { idOf } from '../domain/labels.mjs';
import { filesGoneWith, goneText, leaving, openNames, openedSince } from '../domain/leaving.mjs';
import { changesBetween, withWholes, writeBoard } from '../domain/board.mjs';

const TAG = 'tag:';
const REF = 'ref:';
// a name that was given only now brings nothing back
const isNew = (board, had, name) => !name.startsWith(REF) && !had.has(name.startsWith(TAG) ? name : idOf(board, name));
const thingsOf = (board) => new Set([...board.cards.keys(), ...board.changes.keys(), ...[...board.series.keys()].map((tag) => `${TAG}${tag}`)]);

// the files of the state with those that come back with what these acts opened, or null when nothing does
function withThoseBack(files, opened, past) {
  const back = opened.size ? [...filesGoneWith(past.gone(), opened)].filter((file) => !files.shared.has(file)) : [];
  const texts = back.map((file) => [file, past.textOf(file)]).filter(([, text]) => text !== null);
  return texts.length ? { ...files, shared: new Map([...files.shared, ...texts]) } : null;
}

const without = (map, names) => new Map([...map].filter(([name]) => !names.has(name)));

export function standingAfter({ boardOf, goOn, past, unknown, bad = [] }, files, acts, now = boardOf(files)) {
  const [had, before] = [thingsOf(now), openNames(now)];
  let board = goOn(now, acts);
  const opened = openedSince(before, openNames(board));
  const whole = withThoseBack(files, new Set([...opened].filter((name) => !isNew(board, had, name))), past);
  if (whole) board = goOn(boardOf(whole), acts);
  return settled(board, { unknown, stuck: new Set(bad.map(({ file }) => file)), came: whole ? new Set([...whole.shared.keys()].filter((name) => !files.shared.has(name))) : undefined });
}

// came: the files that came back for these acts; one that goes again was never here. stuck: the files that do not read, which stay as they are, so no write says
// that one left
export function settled(board, { unknown, came = new Set(), stuck = new Set() } = {}) {
  const wholes = new Map();
  const written = writeBoard(board, unknown, wholes);
  const all = leaving(board);
  const again = new Set(all.map(({ file }) => file).filter((file) => came.has(file)));
  const left = all.filter(({ file }) => !again.has(file) && !stuck.has(file));
  const kept = { ...written, shared: again.size ? without(written.shared, again) : written.shared };
  const standing = left.length ? { ...kept, shared: without(kept.shared, new Set(left.map(({ file }) => file))) } : kept;
  const first = wholes.size ? { ...kept, shared: withWholes(kept.shared, wholes) } : kept;
  return { board, first, kept, standing, gone: left.length ? goneText(left) : null };
}

// what an act writes that leads from the files before to these, as the use case of an act takes it (act.mjs)
export const writesFrom = (before, { first, standing, gone }) => ({
  changes: changesBetween(before, first.shared), ...(standing.shared === first.shared ? {} : { after: changesBetween(first.shared, standing.shared), ...(gone ? { gone } : {}) }),
});
