import fs from 'node:fs';
import path from 'node:path';
import { threadId } from 'node:worker_threads';
import { localDir } from './store.mjs';
import { pidAlive } from './util.mjs';

// The slow step an engine is in, so that a stop of the hub can say what it waits for: a small file for each thread of the engine, there only while the step runs.
// Nothing depends on it: a file that cannot be written leaves the step without its name.
const stepsDir = (root) => localDir(root, 'steps');

export function inStep(root, text, fn) {
  const file = path.join(stepsDir(root), `${process.pid}-${threadId}`);
  try {
    // not recursive: the folder of a board moved away under its engine does not come back
    if (!fs.existsSync(stepsDir(root))) fs.mkdirSync(stepsDir(root));
    fs.writeFileSync(file, text);
  } catch {}
  try {
    return fn();
  } finally {
    try {
      fs.rmSync(file, { force: true });
    } catch {}
  }
}

function stepFiles(root) {
  try {
    return fs.readdirSync(stepsDir(root));
  } catch {
    return [];
  }
}

export function stepsOf(root, pid) {
  return stepFiles(root).filter((n) => n.startsWith(`${pid}-`)).sort().map((n) => {
    try {
      return fs.readFileSync(path.join(stepsDir(root), n), 'utf8');
    } catch {
      return '';
    }
  }).filter(Boolean);
}

// an engine ended outright in a step leaves its file
export function dropDeadSteps(root) {
  for (const n of stepFiles(root)) if (!pidAlive(Number(n.split('-')[0]))) fs.rmSync(path.join(stepsDir(root), n), { force: true });
}
