import fs from 'node:fs';
import { localDir } from './store.mjs';
import { Refusal, samePath } from './util.mjs';

// A run of a check, or of a command that shows a defect, tells every process it starts which board it belongs to, as "<token>@<root>". Started in
// it, the tool records nothing on that board, however the call was written; a board the run made for itself has another root.
export const OF_RUN = 'MINIONS_OF_RUN';

export const ofRun = (token, root) => `${token}@${root}`;

const noteFile = (root, token) => localDir(root, 'runs', `.x-${token}.refused`);

const runOf = (env) => /^([a-z0-9]*)@([\s\S]+)$/.exec(env[OF_RUN] ?? '');

export function inOwnRun(env, root) {
  const run = runOf(env);
  return !!run && samePath(run[2], root);
}

// the run reads the note when it ends: its command may hide what the tool said and end with any code
export function refuseInRun(env, root, command) {
  if (!inOwnRun(env, root)) return;
  const [, token] = runOf(env);
  try {
    if (token) fs.writeFileSync(noteFile(root, token), command);
  } catch {}
  throw new Refusal(`${command} records, and this call comes from a run of a check, or of a command that shows a defect, of the same board, ${root}: a run changes nothing on the board it belongs to; nothing is recorded`,
    'do: in a check or a command that shows a defect, make a board for the run: init it in a new temporary folder and give --root <that folder> on every command');
}

export function takeRefused(root, token) {
  const file = noteFile(root, token);
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  } finally {
    fs.rmSync(file, { force: true });
  }
}
