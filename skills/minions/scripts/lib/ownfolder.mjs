import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { git, topLevel } from './git.mjs';
import { insidePath, readJson } from './util.mjs';

// the list of the people of a board and their keys, a file of the repository around the board and no part of its record
export const PEOPLE = 'people.json';
// what git leaves out of the folder of a local board: all but that list
export const LOCAL_IGNORES = `*\n!${PEOPLE}\n`;

// A workspace commits the record folder when it starts a shared board; a code repository never does, even when the board's batches land in it.
// Not remembered between calls: a long-running engine must see the record once the workspace commits it.
export function carriesRecord(top, rec) {
  return !!git(top, ['ls-files', '--', rec, `:(exclude)${path.join(rec, PEOPLE).split(path.sep).join('/')}`], { allowFail: true }).out;
}

// a board that names no repository and sits in a plain folder, or in a workspace that carries its record, has no code to land: its cards are worked in its own folder and finished by their reports
export function worksInOwnFolder(ctx) {
  const b = ctx.board();
  if (b.product) return false;
  if ([...b.cards.values()].some((c) => c.repoGiven || c.repo)) return false;
  if (Object.keys(readJson(ctx.local('repos.json'), {})).length) return false;
  const top = topLevel(ctx.root);
  return !top || carriesRecord(top, ctx.rec);
}

// A matter changes no product, so it is worked with no copy of one, in the board's folder. A record folder that sits in a repository
// which does not carry it sits among product files, so there the place is inside the record.
export function matterFolder(ctx, card) {
  const top = topLevel(ctx.root);
  if (!top || carriesRecord(top, ctx.rec)) return ctx.root;
  const dir = path.join(ctx.rec, 'matters', String(card));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export const matterBatch = (batch) => !!batch.own && batch.result !== 'merge';

const FOLDER_FILES_MAX = 2000;
const FOLDER_BYTES_MAX = 64 * 1024 * 1024;

// a digest of each file in a board's folder, hidden entries and the record left out; the digest is of the content, so it reads the same on every machine that holds the folder
export function folderSnapshot(root) {
  const files = {};
  let count = 0;
  let bytes = 0;
  const pending = [['', root]];
  while (pending.length) {
    const [rel, dir] = pending.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) pending.push([name, abs]);
      else if (entry.isFile()) {
        bytes += fs.statSync(abs).size;
        if (++count > FOLDER_FILES_MAX || bytes > FOLDER_BYTES_MAX) return { over: true };
        files[name] = crypto.createHash('sha1').update(fs.readFileSync(abs)).digest('hex');
      }
    }
  }
  return { files };
}

// the files that differ between two snapshots: new and changed ones by name, removed ones marked so
function changedFiles(before, after) {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names].filter((n) => before[n] !== after[n]).sort().map((n) => (Object.hasOwn(after, n) ? n : `${n} (removed)`));
}

// whether a proof, which is prose, names a file that lies in the folder: what is asked of a folder that cannot be compared
export function namesFileIn(dir, proofs) {
  const lies = (name) => {
    const file = path.resolve(dir, name);
    return fs.existsSync(file) && fs.statSync(file).isFile() && insidePath(file, dir);
  };
  return proofs.some((text) => {
    const words = String(text).split(/\s+/).filter(Boolean);
    const quoted = [...String(text).matchAll(/[`"']([^`"'\n]+)[`"']/g)].map((m) => m[1]);
    // a file's name may hold spaces, so each run of up to eight words is asked for too
    const runs = words.flatMap((_, i) => words.slice(i, i + 8).map((_w, k) => words.slice(i, i + k + 1).join(' ')));
    return [...quoted, ...runs].some((x) => [x, x.replace(/^[(`"'[]+|[)`"'\].,;:!?]+$/g, '')].some((name) => name && lies(name)));
  });
}

// the files of an own folder that changed since its batch was dispatched; where the tool kept no digest then, or the folder is too big to digest, the answer says so
export function folderChanges(ctx, batch) {
  if (!batch.snapshot) return { unknown: true };
  const now = folderSnapshot(matterBatch(batch) ? batch.worktree : ctx.root);
  if (batch.snapshot.over || now.over) return { over: true };
  return { changed: changedFiles(batch.snapshot.files, now.files) };
}
