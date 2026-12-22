import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isRecord, locateRoot } from './root.mjs';
import { readEvents } from './store.mjs';
import { fold } from './state.mjs';
import { parseLabel } from './ids.mjs';
import { readSettings } from './machine.mjs';
import { realpath } from './util.mjs';

const DEEP = 8;
const SKIP = new Set(['.git', 'node_modules', '.minions']);

export function patternsOf(env) {
  const find = readSettings(env).hub?.find;
  return Array.isArray(find) ? find.map(String).filter(Boolean) : [];
}

function homeOf(env) {
  return env.HOME || env.USERPROFILE || os.homedir();
}

export function expandPattern(p, env = process.env) {
  const s = String(p).trim();
  if (s === '~') return homeOf(env);
  if (/^~[\\/]/.test(s)) return path.join(homeOf(env), s.slice(2));
  return path.resolve(s);
}

function globRe(seg) {
  let re = '';
  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i];
    if (ch === '*') re += '[^/\\\\]*';
    else if (ch === '?') re += '[^/\\\\]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, process.platform === 'win32' ? 'i' : '');
}

const wild = (seg) => /[*?]/.test(seg);

function subdirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() || (e.isSymbolicLink() && isDir(path.join(dir, e.name)))).map((e) => e.name);
  } catch {
    return [];
  }
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function matchDirs(pattern, env = process.env) {
  const abs = expandPattern(pattern, env);
  const parts = abs.split(/[\\/]+/);
  const first = parts.findIndex(wild);
  if (first < 0) return isDir(abs) ? [abs] : [];
  let base = parts.slice(0, first).join(path.sep);
  if (!base || /^[A-Za-z]:$/.test(base)) base += path.sep;
  const out = [];
  const seen = new Set();
  const walk = (dir, rest, depth) => {
    if (!rest.length) {
      if (!seen.has(dir)) {
        seen.add(dir);
        out.push(dir);
      }
      return;
    }
    const [seg, ...more] = rest;
    if (seg === '**') {
      walk(dir, more, depth);
      if (depth >= DEEP) return;
      for (const name of subdirs(dir)) if (!SKIP.has(name) && !name.startsWith('.')) walk(path.join(dir, name), rest, depth + 1);
      return;
    }
    if (!wild(seg)) {
      const next = path.join(dir, seg);
      if (isDir(next)) walk(next, more, depth);
      return;
    }
    const re = globRe(seg);
    for (const name of subdirs(dir)) {
      if (SKIP.has(name) || (name.startsWith('.') && !seg.startsWith('.'))) continue;
      if (re.test(name)) walk(path.join(dir, name), more, depth);
    }
  };
  walk(base, parts.slice(first), 0);
  return out;
}

function canonical(dir) {
  try {
    const r = locateRoot({ cwd: dir, env: {} });
    if (r && isRecord(r.root)) return r.root;
  } catch {}
  return realpath(dir);
}

export function findBoards(patterns, env = process.env) {
  const roots = new Map();
  for (const p of patterns) {
    for (const dir of matchDirs(p, env)) {
      if (!isRecord(dir)) continue;
      const root = canonical(dir);
      if (!roots.has(root)) roots.set(root, p);
    }
  }
  return [...roots.keys()].sort((a, b) => path.basename(a).localeCompare(path.basename(b)) || a.localeCompare(b));
}

export function boardKey(root) {
  const name = path.basename(root).toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'board';
  return `${name}-${crypto.createHash('sha1').update(root).digest('hex').slice(0, 6)}`;
}

export function farParts(token) {
  const m = String(token).trim().match(/^([^#]*[^#\s])#(\d+|[a-z][a-z0-9]*(?:-[a-z0-9]+)*-\d+)$/i);
  if (!m || m[1].split(/\s+/).some((w) => parseLabel(w) && !parseLabel(w).alias)) return null;
  return { name: m[1], no: /^\d+$/.test(m[2]) ? Number(m[2]) : m[2].toLowerCase() };
}

export function readBoard(root) {
  try {
    const b = fold(readEvents(root));
    return b.init ? b : null;
  } catch {
    return null;
  }
}

export function knownBoards(env = process.env) {
  return findBoards(patternsOf(env), env).map((root) => ({ root, key: boardKey(root), name: path.basename(root) }));
}

export function boardsNamed(list, name) {
  const n = name.toLowerCase();
  for (const match of [(x) => x.key === n, (x) => x.name.toLowerCase() === n, (x) => x.key.slice(0, -7) === n]) {
    const hit = list.filter(match);
    if (hit.length) return hit;
  }
  return [];
}

export const farText = (x) => `${x.name}#${x.no}`;
