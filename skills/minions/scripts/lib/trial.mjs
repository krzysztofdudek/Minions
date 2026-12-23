// The place for a second form of the record: one that holds only what stands now, in .minions/record. The tool cannot read or make such a board by itself. The
// tests hand it the module that can (tests/present.mjs), so a person's tool never meets the new form, whatever its environment says.
import fs from 'node:fs';
import path from 'node:path';
import { REC, locateRoot } from './root.mjs';
import { Refusal } from './util.mjs';

// set to anything, init makes a board of the new form
export const TRIAL = 'MINIONS_TEST_PRESENT';

let handed = null;
// make(record) gives the module; record is what the door of the record's area hands over, which a tool that nobody hands a module never loads
export async function handKeeper(make) {
  const { sharedRecord, pinnedAt, waitingCount, asideOf, refusalOf } = await import('./record/door.mjs');
  handed = make({ sharedRecord, pinnedAt, waitingCount, asideOf, refusalOf });
}

// how a thread of this process is started, so that it is handed the same module: a thread takes no --import that came into the environment after
// the start, and refuses some of the options its process was started with
export const threadKeeper = () => (handed ? { execArgv: [`--import=${handed.url}`] } : {});

const isFolder = (dir) => fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false;

// a clone of a shared board of the new form brings no store with it, and the list of what git leaves out names one
function awaitsStore(root) {
  try {
    return fs.readFileSync(path.join(root, REC, '.gitignore'), 'utf8').split(/\r?\n/).includes('/record/');
  } catch {
    return false;
  }
}

export const isPresent = (root) => isFolder(path.join(root, REC, 'record')) || (!isFolder(path.join(root, REC, 'events')) && awaitsStore(root));

function keeper(what) {
  if (!handed) throw new Refusal(`${what}, which only the tests of Minions can read and write; nothing is read and nothing is written`, `do: unset ${TRIAL}, or run the command on another board`);
  return handed;
}

// the module that keeps the board of this folder, or null for a board kept as the entries of its past
export const presentKeeper = (root) => (isPresent(root) ? keeper(`the board at ${root} tries a new form of the record`) : null);

// a board that is no trial takes no part in one
export function refuseTrial(root, env) {
  if (!env[TRIAL] || isPresent(root)) return;
  throw new Refusal(`${TRIAL} is set, which is only for boards made to try a new form of the record, and the board at ${root} is none of them; nothing is read and nothing is written`, `do: unset ${TRIAL} and run the command again`);
}

// true when the variable asked for a board of the new form and it was made
export function makePresent(root, env) {
  if (!env[TRIAL]) return false;
  const made = keeper(`${TRIAL} asks for a board that tries a new form of the record`);
  const around = locateRoot({ cwd: root, env: {} });
  if (around) refuseTrial(around.root, env);
  made.make(root);
  return true;
}
