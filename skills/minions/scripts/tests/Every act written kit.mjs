// Each board a test made is written as its record of files after every act, as the command that records an act will write it. So an act, a copy or a field that the
// gate to every machine does not know (lib/record/domain/gate.mjs) fails the test that made it first, and stops no board.
import fs from 'node:fs';
import path from 'node:path';
import { fold } from '../lib/state.mjs';
import { readEvents } from '../lib/store.mjs';
import { isPresent } from '../lib/trial.mjs';
import { idsIn } from '../lib/record/domain/gate.mjs';
import { namesOn, writeBoard } from '../lib/record/domain/board.mjs';
import { actsOf } from './record.mjs';

// a record made long on purpose says one act over and over
const LAST = 300;
const DEPTH = 4;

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

// what is wrong with the files of a board after these acts, or null; acts: a list that the board may keep
export function firstUnwritten(acts) {
  const from = Math.max(0, acts.length - LAST);
  const board = fold(acts.slice(0, from));
  for (const act of acts.slice(from)) {
    board.more([act]);
    const told = [];
    const { shared } = writeBoard(board, (what) => told.push(what));
    const names = namesOn(board);
    for (const [name, text] of shared) {
      for (const id of idsIn(text, names)) told.push(`${name} holds ${id}, the id of something only one machine has`);
      const agent = agentIn(text, names);
      if (agent) told.push(`${name} holds ${agent}, the name of an agent of one machine, in a field that names.mjs does not list`);
    }
    if (told.length) return `after act ${act.n}, ${act.do}: ${told[0]}`;
  }
  return null;
}

export function everyActWritten(base) {
  for (const dir of boardsUnder(base)) {
    let acts;
    try {
      acts = isPresent(dir) ? actsOf(dir) : readEvents(dir);
      fold(structuredClone(acts));
    } catch {
      // a record that a test broke on purpose is no board
      continue;
    }
    const wrong = firstUnwritten(structuredClone(acts));
    if (wrong) throw new Error(`the board in ${path.relative(base, dir) || 'the folder of the test'} cannot be written as files, ${wrong}`);
  }
}
