import { git, topLevel } from './git.mjs';
import { readJson, processCache } from './util.mjs';

const carried = processCache();

// A workspace commits the record folder when it starts a shared board; a code repository never does, even when the board's batches land in it.
export function carriesRecord(top, rec) {
  const key = `${top}\0${rec}`;
  if (!carried.has(key)) carried.set(key, !!git(top, ['ls-files', '--', rec], { allowFail: true }).out);
  return carried.get(key);
}

// a board that names no repository and sits in a plain folder, or in a workspace that carries its record, has no code to land: its cards are worked in its own folder and finished by their reports
export function worksInOwnFolder(ctx) {
  const b = ctx.board();
  if (b.config.get('product')) return false;
  if ([...b.cards.values()].some((c) => c.repoGiven || c.repo)) return false;
  if (Object.keys(readJson(ctx.local('repos.json'), {})).length) return false;
  const top = topLevel(ctx.root);
  return !top || carriesRecord(top, ctx.rec);
}
