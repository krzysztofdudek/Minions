// Each board a test made is written as its record of files after every act, as the command that records an act will write it. So an act, a copy or a field that the
// gate to every machine does not know (lib/record/domain/gate.mjs) fails the test that made it first, and stops no board.
import fs from 'node:fs';
import path from 'node:path';
import { fold } from '../lib/state.mjs';
import { readEvents, sharedEventsDir } from '../lib/store.mjs';
import { isPresent } from '../lib/trial.mjs';
import { idsIn, mayBeIds } from '../lib/record/domain/gate.mjs';
import { namesOn, writeBoard } from '../lib/record/domain/board.mjs';
import { actsOf } from './record.mjs';

// of a longer record the last acts, which are those the commands of its test made
const LAST = 300;
const DEPTH = 4;

// A record longer than this was planted by its test, and says a few acts over and over. A look at such a board after each act would take longer than the test, so
// a small board stands for it: the first acts, the last ones, and whatever these name. There an act that says the same but for its numbers is looked at only so many times.
const PLANTED = 1000;
const FIRST = 100;
const SAME = 5;

// the folders under this one that hold a board
function boardsUnder(at, depth = 0) {
  let inside = [];
  try {
    inside = fs.readdirSync(at, { withFileTypes: true }).filter((x) => x.isDirectory() && !['.git', 'node_modules'].includes(x.name));
  } catch {}
  const here = inside.some((x) => x.name === '.minions') ? [at] : [];
  return depth === DEPTH ? here : [...here, ...inside.filter((x) => x.name !== '.minions').flatMap((x) => boardsUnder(path.join(at, x.name), depth + 1))];
}

// the first name of an agent of this machine that stands whole in a file of every machine, or null: where the tool writes one it goes out as a fact
function agentIn(text, names) {
  for (const [, name] of text.matchAll(/"([wrAL]\d+(?:-\d+)?)"/g)) if (names.isAgent(name)) return name;
  return null;
}

// what is wrong with the files this board is written as, or null; fine: the texts that held nothing wrong before
function wrongIn(board, fine) {
  let told = null;
  const { shared } = writeBoard(board, (what) => { told ??= what; });
  if (told) return told;
  const names = namesOn(board);
  for (const [name, text] of shared) {
    // what a machine has only grows, but a text may name what it has since the last act
    if (fine.get(name)?.text === text && fine.get(name).things === names.size) continue;
    const [id] = idsIn(text, names);
    if (id) return `${name} holds ${id}, the id of something only one machine has`;
    const agent = agentIn(text, names);
    if (agent) return `${name} holds ${agent}, the name of an agent of one machine, in a field that names.mjs does not list`;
    fine.set(name, { text, things: names.size });
  }
  return null;
}

// the same for two acts that differ in their numbers alone
const formOf = (act) => JSON.stringify(act).replace(/\d+/g, '#');

// What is wrong with the files of a board after one of its last acts, or null; acts: a list that the board may keep; same: how many times acts that say
// the same but for their numbers are looked at. A record that cannot be read was broken by its test on purpose, and is no board.
export function firstUnwritten(acts, { last = LAST, same = Infinity } = {}) {
  const from = Math.max(0, acts.length - last);
  const fine = new Map();
  const seen = new Map();
  let wrong = null;
  let board;
  try {
    board = fold(acts.slice(0, from));
  } catch {
    return null;
  }
  for (const [i, act] of acts.entries()) {
    if (i < from) continue;
    try {
      board.more([act]);
    } catch {
      return null;
    }
    const form = same === Infinity ? null : formOf(act);
    const times = (seen.get(form) ?? 0) + 1;
    seen.set(form, times);
    if (wrong || (times > same && i < acts.length - 1)) continue;
    const found = wrongIn(board, fine);
    if (found) wrong = `after act ${act.n}, ${act.do}: ${found}`;
  }
  return wrong;
}

const eventLines = (dir) => [path.join(dir, '.minions', 'events'), sharedEventsDir(dir)].filter((folder) => folder && fs.existsSync(folder))
  .flatMap((folder) => fs.readdirSync(folder).filter((name) => name.endsWith('.jsonl')).map((name) => path.join(folder, name)))
  .flatMap((file) => fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.trim()));

// The acts of the small board that stands for a planted one, with how firstUnwritten looks at them; lines: the acts of the planted one as JSON. They are read
// only where they are wanted: there may be a hundred thousand.
export function standingFor(lines) {
  const at = new Map();
  const order = lines.map((line, i) => {
    const [, id, n] = line.match(/^\{"id":"([^"]+)","n":(\d+),/) ?? (({ id, n }) => [null, id, n])(JSON.parse(line));
    if (!at.has(id)) at.set(id, i);
    return { i, n: Number(n), id };
  }).filter(({ i, id }) => at.get(id) === i).sort((a, b) => a.n - b.n || (a.id < b.id ? -1 : 1));
  const kept = new Set([...order.slice(0, FIRST), ...order.slice(-LAST)].map(({ i }) => i));
  // a set hands out what is added to it on the way too
  for (const i of kept) for (const id of mayBeIds(lines[i])) if (at.has(id)) kept.add(at.get(id));
  return { acts: order.filter(({ i }) => kept.has(i)).map(({ i }) => JSON.parse(lines[i])), same: SAME };
}

function actsToLookAt(dir) {
  if (isPresent(dir)) return { acts: actsOf(dir) };
  const lines = eventLines(dir);
  return lines.length > PLANTED ? standingFor(lines) : { acts: readEvents(dir) };
}

export function everyActWritten(base) {
  for (const dir of boardsUnder(base)) {
    let look;
    try {
      look = actsToLookAt(dir);
    } catch {
      // a record that a test broke on purpose is no board
      continue;
    }
    const wrong = firstUnwritten(look.acts, look);
    if (wrong) throw new Error(`the board in ${path.relative(base, dir) || 'the folder of the test'} cannot be written as files, ${wrong}`);
  }
}
