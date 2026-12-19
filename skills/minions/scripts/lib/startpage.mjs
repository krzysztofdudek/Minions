import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { localDir, eventFileStats, linesAfter } from './store.mjs';
import { thisCopy } from './copies.mjs';
import { ageText } from './care.mjs';
import { realMs } from './clock.mjs';
import { ensureDir, nowIso, pidAlive, plural, readJson, writeJson } from './util.mjs';

// A board of a hundred thousand events takes many seconds to fold, and a session start that keeps the session waiting that long
// is cut off by the platform: the start prints the page it kept beside the record and has it made again in a process of its own.
const KEPT = 16;
const BUILD_STALE_MS = 10 * 60 * 1000;

export function pagesDir(root) {
  return localDir(root, 'pages');
}

// the page differs by who starts the session and where: the caller's name and the folder it starts in
export function pageKey(env, cwd) {
  const name = String(env.MINIONS_BY ?? '').replace(/\s+/g, ' ').trim();
  return crypto.createHash('sha256').update(`${name}\n${path.resolve(cwd)}`).digest('hex').slice(0, 16);
}

const pageFile = (root, key) => path.join(pagesDir(root), `${key}.json`);
const buildFile = (root, key) => path.join(pagesDir(root), `${key}.building`);

export function recordMark(root) {
  return eventFileStats(root).map((s) => ({ file: path.relative(root, s.file), ino: s.ino, size: s.size, mtimeMs: s.mtimeMs }));
}

export function codeStamp() {
  return thisCopy().code ?? 'unknown';
}

export function readPage(root, key) {
  const page = readJson(pageFile(root, key), null);
  return page && typeof page.text === 'string' && Array.isArray(page.mark) && typeof page.at === 'string' ? page : null;
}

// a page is up to date when this copy of the tool made it from every event the record held at `mark`, or from more
export function upToDate(page, mark, code) {
  if (!page || page.code !== code || page.mark.length !== mark.length) return false;
  return mark.every((m) => page.mark.some((k) => k.file === m.file && k.ino === m.ino && (k.size > m.size || (k.size === m.size && k.mtimeMs === m.mtimeMs))));
}

export function keepPage(root, key, { text, mark, code }) {
  writeJson(pageFile(root, key), { code, at: nowIso(), mark, text });
  let names = [];
  try {
    names = fs.readdirSync(pagesDir(root)).filter((f) => f.endsWith('.json'));
  } catch {
    return;
  }
  if (names.length <= KEPT) return;
  const aged = names.map((f) => ({ f, t: fs.statSync(path.join(pagesDir(root), f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const { f } of aged.slice(KEPT)) fs.rmSync(path.join(pagesDir(root), f), { force: true });
}

// the events written after the page was made: the lines appended to each file since, all of a file that is new or was replaced
export function eventsAfter(root, page) {
  let count = 0;
  for (const s of eventFileStats(root)) {
    const kept = page.mark.find((k) => k.file === path.relative(root, s.file));
    count += linesAfter(s.file, kept && kept.ino === s.ino && s.size >= kept.size ? kept.size : 0);
  }
  return count;
}

export function staleNote(root, page, code, tool) {
  const after = eventsAfter(root, page);
  const why = page.code !== code ? `another version of the tool made it${after ? `, and ${plural(after, 'event')} came after it` : ''}` : `${plural(after, 'event')} came after it`;
  return `This is the page kept ${ageText(page.at)} (${page.at}), not the board as it stands: ${why}. It is being made again for the next start; ${tool} next prints the board as it stands now.`;
}

function buildHolder(root, key) {
  const file = buildFile(root, key);
  try {
    const pid = Number(fs.readFileSync(file, 'utf8'));
    if (pidAlive(pid) && realMs() - fs.statSync(file).mtimeMs < BUILD_STALE_MS) return pid;
  } catch {}
  return null;
}

export function building(root, key) {
  return buildHolder(root, key) != null;
}

// one process makes a page at a time; one that died or ran for minutes left its mark, and the next one takes over
export function takeBuild(root, key) {
  const file = buildFile(root, key);
  ensureDir(pagesDir(root));
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, `${process.pid}\n`, { flag: 'wx' });
      return () => {
        try {
          if (Number(fs.readFileSync(file, 'utf8')) === process.pid) fs.rmSync(file, { force: true });
        } catch {}
      };
    } catch (e) {
      if (e.code !== 'EEXIST' || buildHolder(root, key) != null) return null;
      fs.rmSync(file, { force: true });
    }
  }
  return null;
}
