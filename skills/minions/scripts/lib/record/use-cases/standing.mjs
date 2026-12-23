// What stands after some acts on a state of the record: the files of the first write, those of the second, from which whatever ended has gone, and the line that
// says what went (domain/leaving.mjs).
//
// boardOf(files) gives a board of its own each time, and goOn(board, acts) takes that board further. past: gone() gives the texts of the lines that say what went, and
// textOf(file) the last text of a file that is gone, null when there is none. They are asked only when something is open again, carries a reference nothing open did, or
// is named by an act and is not on the board.
import { idOf } from '../domain/labels.mjs';
import { filesGoneWith, filesNamed, goneText, leaving, openNames, openedSince } from '../domain/leaving.mjs';
import { writeBoard } from '../domain/board.mjs';

const TAG = 'tag:';
const REF = 'ref:';
// a name that was given only now brings nothing back
const isNew = (board, had, name) => !name.startsWith(REF) && !had.has(name.startsWith(TAG) ? name : idOf(board, name));
const thingsOf = (board) => new Set([...board.cards.keys(), ...board.changes.keys(), ...[...board.series.keys()].map((tag) => `${TAG}${tag}`)]);

// the questions and rules an act names and does something with; that an answer was heard changes nothing of a question that has gone
const namedBy = (acts) => acts.filter((e) => e.do !== 'answer.taken').flatMap((e) => [e.question, e.from, ...(Array.isArray(e.replaces) ? e.replaces : [])]).filter((id) => typeof id === 'string');

// the files of the state with those that come back with what these acts opened or name, or null when nothing does
function withThoseBack(files, opened, named, past) {
  const back = [...new Set([...(opened.size ? filesGoneWith(past.gone(), opened) : []), ...named])].filter((file) => !files.shared.has(file));
  const texts = back.map((file) => [file, past.textOf(file)]).filter(([, text]) => text !== null);
  return texts.length ? { ...files, shared: new Map([...files.shared, ...texts]) } : null;
}

const without = (map, names) => new Map([...map].filter(([name]) => !names.has(name)));

export function standingAfter({ boardOf, goOn, past, unknown }, files, acts, now = boardOf(files)) {
  const [had, before] = [thingsOf(now), openNames(now)];
  const away = namedBy(acts).filter((id) => !now.entity(id) && !acts.some((e) => e.id === id));
  const named = away.length ? filesNamed(past.gone(), away, past.textOf) : [];
  let board = goOn(now, acts);
  const opened = openedSince(before, openNames(board));
  const whole = withThoseBack(files, new Set([...opened].filter((name) => !isNew(board, had, name))), named, past);
  if (whole) board = goOn(boardOf(whole), acts);
  return settled(board, { unknown, came: whole ? new Set([...whole.shared.keys()].filter((name) => !files.shared.has(name) && !named.includes(name))) : undefined });
}

// came: the files that came back with what these acts opened; one that goes again was never here
export function settled(board, { unknown, came = new Set() } = {}) {
  const written = writeBoard(board, unknown);
  const all = leaving(board);
  const again = new Set(all.map(({ file }) => file).filter((file) => came.has(file)));
  const gone = all.filter(({ file }) => !again.has(file));
  const first = { ...written, shared: again.size ? without(written.shared, again) : written.shared };
  return { first, standing: gone.length ? { ...first, shared: without(first.shared, new Set(gone.map(({ file }) => file))) } : first, gone: goneText(gone) };
}
