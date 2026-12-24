import { findLog } from './logs.mjs';
import fs from 'node:fs';
import { localDir } from './store.mjs';
import { sha256File } from './util.mjs';

function holds(file, sha) {
  try {
    return fs.statSync(file).isFile() && (!sha || sha256File(file) === sha);
  } catch {
    return false;
  }
}

export function exhibitFile(root, x) {
  const own = localDir(root, 'exhibits', ...x.file.split('/'));
  return holds(own, x.sha) ? own : null;
}

export function runLogFile(root, r) {
  const own = findLog(root, `R${r.first}.log`);
  return own && holds(own, r.log) ? own : null;
}
