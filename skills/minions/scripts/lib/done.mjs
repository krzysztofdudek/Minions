import path from 'node:path';
import { readJson, writeJson } from './util.mjs';
import { clockMs } from './clock.mjs';

const KEPT = 100;
const AGE = 48 * 60 * 60 * 1000;
const STATES = ['undone', 'gone'];

const fileOf = (root) => path.join(root, '.minions', 'local', 'done.json');

export function readDone(root, now = clockMs()) {
  const list = readJson(fileOf(root), []);
  return Array.isArray(list) ? list.filter((e) => e && e.at > now - AGE) : [];
}

export function changeDone(root, { add, mark } = {}, now = clockMs()) {
  const list = readDone(root, now);
  if (add && typeof add.id === 'string' && typeof add.text === 'string' && Number.isFinite(add.at)) {
    if (!list.some((e) => e.id === add.id)) list.push({ id: add.id, at: add.at, text: add.text, undo: add.undo ?? null, undone: add.undone ?? null, expect: add.expect ?? null, asked: add.asked ?? null, state: '' });
  } else if (mark && STATES.includes(mark.state)) {
    const e = list.find((x) => x.id === mark.id);
    if (!e) return false;
    e.state = mark.state;
  } else return false;
  writeJson(fileOf(root), list.slice(-KEPT));
  return true;
}
