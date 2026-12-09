import path from 'node:path';
import { readJson } from './util.mjs';
import { clockMs } from './clock.mjs';

const AGE = 48 * 60 * 60 * 1000;

const fileOf = (root) => path.join(root, '.minions', 'local', 'done.json');

export function readDone(root, now = clockMs()) {
  const list = readJson(fileOf(root), []);
  return Array.isArray(list) ? list.filter((e) => e && e.at > now - AGE) : [];
}
