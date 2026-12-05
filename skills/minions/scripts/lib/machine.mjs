import os from 'node:os';
import path from 'node:path';
import { readJson } from './util.mjs';

export function userDir(env = process.env) {
  if (env.MINIONS_HOME) return path.resolve(env.MINIONS_HOME);
  if (process.platform === 'win32' && env.APPDATA) return path.join(env.APPDATA, 'minions');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'minions');
}

export const settingsFile = (env) => path.join(userDir(env), 'settings.json');

export function readSettings(env) {
  const s = readJson(settingsFile(env), {});
  return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
}

export function machineName(env = process.env) {
  const set = readSettings(env).machine;
  if (typeof set === 'string' && set.trim()) return set.trim();
  return os.hostname().replace(/\.local$/i, '') || 'this machine';
}
