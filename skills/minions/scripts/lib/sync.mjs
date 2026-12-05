import fs from 'node:fs';
import path from 'node:path';
import { git, gitDir, topLevel, currentBranch, head, revParse, isAncestor } from './git.mjs';
import { writerId } from './store.mjs';
import { renumber } from './cmd-board.mjs';
import { Refusal, readJson, writeJson, nowIso, plural, short } from './util.mjs';

const TRIES = 5;

class Stop extends Error {
  constructor(why, file = null) {
    super(why);
    this.file = file;
  }
}

export function syncState(ctx) {
  const s = readJson(ctx.local('sync.json'), null);
  return s && s.since ? { since: s.since, why: s.why, file: s.file ?? null, at: s.at } : null;
}

export function unsyncedLine(ctx) {
  const s = syncState(ctx);
  return s ? `record unsynced since ${s.since}: ${s.why}` : null;
}

export function cmdSync(ctx) {
  const b = ctx.board();
  if (b.mode !== 'shared') throw new Refusal('the record is local: only a shared record travels through git', `do: start a shared board with ${ctx.m} init "<goal>" --shared --words "…"`);
  const top = topLevel(ctx.root);
  if (!top) throw new Refusal(`the record at ${ctx.rec} is in no git repository`, `do: put its folder in a repository, then ${ctx.cmd('sync')}`);
  const branch = currentBranch(top);
  if (!branch) throw new Refusal(`${top} is on no branch`, `do: check out the branch the record lives on in ${top}, then ${ctx.cmd('sync')}`);
  const remote = config(top, `branch.${branch}.remote`);
  const merge = config(top, `branch.${branch}.merge`);
  if (!remote || !merge) throw new Refusal(`${branch} in ${top} follows no remote branch`, `do: git -C ${quoted(top)} branch --set-upstream-to <remote>/<branch>, then ${ctx.cmd('sync')}`);
  const busy = ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'].find((f) => fs.existsSync(path.join(gitDir(top), f)));
  if (busy) throw new Refusal(`${top} is in the middle of a ${busy.toLowerCase().replace(/_head$/, '').replace(/-.*/, '')}`, `do: finish it or abort it, then ${ctx.cmd('sync')}`);

  const rel = path.relative(top, ctx.rec).split(path.sep).join('/');
  const upstream = `${branch}@{upstream}`;
  const may = !!b.config.get('sync.push');
  const orig = head(top);
  const lines = [];
  const prev = readJson(ctx.local('sync.json'), {});
  const stop = (why, file) => {
    const at = nowIso();
    writeJson(ctx.local('sync.json'), { at, since: prev.since ?? at, why, file: file ?? null });
    const where = head(top) === orig ? 'the repository is as sync found it' : `the record is committed and pulled up to ${short(head(top))}, nothing is pushed`;
    throw new Refusal(`sync stopped: ${why}; ${where}`, `do: ${file ? `settle ${file} in ${top}` : `look at ${top}`}, then ${ctx.cmd('sync')}`);
  };

  let committed = 0;
  let pulled = 0;
  let renumbered = [];
  let waiting = null;
  let pushed = false;
  try {
    for (let tries = 1; ; tries++) {
      const f = git(top, ['fetch', '-q', remote], { allowFail: true });
      if (!f.ok) throw new Stop(`fetching from ${remote} failed: ${gist(f.err)}`);
      const U = revParse(top, upstream);
      const before = head(top);
      const R = recordCommit(top, rel, before, ctx);
      if (R !== before) committed++;
      const T = !U || isAncestor(top, U, R) ? R : isAncestor(top, R, U) ? U : rebased(top, U, R);
      checkOut(top, rel, before, R, T);
      if (U && !isAncestor(top, U, before)) pulled += count(top, `${before}..${U}`);
      ctx.invalidate();
      const re = renumber(ctx);
      if (re.length) {
        renumbered = renumbered.concat(re);
        const now = head(top);
        const R2 = recordCommit(top, rel, now, ctx);
        if (R2 !== now) committed++;
        checkOut(top, rel, now, R2, R2);
      }
      const ahead = U ? count(top, `${U}..HEAD`) : count(top, 'HEAD');
      if (!ahead) break;
      const own = git(top, ['log', '--name-only', '--format=', U ? `${U}..HEAD` : 'HEAD'], { allowFail: true }).out.split('\n').filter((p) => p && p !== rel && !p.startsWith(rel + '/'));
      if (own.length) {
        waiting = `${plural(ahead, 'commit')} wait${ahead === 1 ? 's' : ''} to be pushed, among them changes outside the record (${[...new Set(own)].slice(0, 3).join(', ')}): sync pushes only the record, so push them yourself`;
        break;
      }
      if (!may) {
        waiting = `${plural(ahead, 'record commit')} wait${ahead === 1 ? 's' : ''} to be pushed to ${remote}: pushing the record is the owner's (${ctx.cmd('set sync.push true --words "…"')})`;
        break;
      }
      const p = git(top, ['push', '-q', remote, `HEAD:${merge}`], { allowFail: true });
      if (p.ok) {
        pushed = true;
        break;
      }
      if (!/rejected|non-fast-forward|fetch first/.test(p.err)) throw new Stop(`pushing to ${remote} failed: ${gist(p.err)}`);
      if (tries >= TRIES) throw new Stop(`another clone pushed first ${TRIES} times in a row`);
    }
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    stop(e.message, e.file);
  }

  writeJson(ctx.local('sync.json'), { at: nowIso() });
  const tip = short(head(top));
  const parts = [];
  parts.push(committed ? `record committed at ${tip}` : 'nothing new in the record');
  parts.push(pulled ? `pulled ${plural(pulled, 'commit')} from ${remote}` : `nothing to pull from ${remote}`);
  if (pushed) parts.push(`pushed to ${remote}`);
  else if (!waiting) parts.push(`in step with ${remote}`);
  lines.push(`sync: ${parts.join(' · ')}`);
  if (renumbered.length) lines.push(`renumbered: ${renumbered.join(', ')}`);
  if (waiting) lines.push(waiting);
  lines.forEach((l) => ctx.out(l));
  if (ctx.json) return { committed, pulled, pushed, waiting, renumbered, tip };
}

function config(top, key) {
  const r = git(top, ['config', '--get', key], { allowFail: true });
  return r.ok && r.out ? r.out : null;
}

function count(top, range) {
  return Number(git(top, ['rev-list', '--count', range], { allowFail: true }).out || 0);
}

function gist(text) {
  const ls = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return ls.find((l) => /^(fatal|error):/.test(l)) ?? ls.pop() ?? 'no answer';
}

function quoted(p) {
  return /\s/.test(p) ? `"${p}"` : p;
}

function recordCommit(top, rel, base, ctx) {
  const index = path.join(gitDir(top), 'minions-sync-index');
  const env = { GIT_INDEX_FILE: index };
  try {
    git(top, ['read-tree', base], { env });
    git(top, ['add', '-A', '--', rel], { env });
    const tree = git(top, ['write-tree'], { env }).out;
    if (tree === git(top, ['rev-parse', `${base}^{tree}`]).out) return base;
    return git(top, ['commit-tree', tree, '-p', base, '-F', '-'], { input: `Board record from ${writerId(ctx.root)}\n` }).out;
  } finally {
    fs.rmSync(index, { force: true });
  }
}

function rebased(top, onto, tip) {
  const commits = git(top, ['rev-list', '--reverse', '--no-merges', tip, `^${onto}`]).out.split('\n').filter(Boolean);
  let cur = onto;
  for (const c of commits) {
    const parent = git(top, ['rev-parse', `${c}^`]).out;
    const m = git(top, ['merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${parent}`, cur, c], { allowFail: true });
    const [tree, ...files] = m.out.split('\n').filter(Boolean);
    if (m.code === 1) throw new Stop(`the pull meets a conflict in ${[...new Set(files)].join(', ')}`, [...new Set(files)].join(', '));
    if (!m.ok) throw new Stop(`git could not replay ${short(c)} on ${short(onto)}: ${gist(m.err)}`);
    if (tree === git(top, ['rev-parse', `${cur}^{tree}`]).out) continue;
    const [name, email, date] = git(top, ['log', '-1', '--format=%an%n%ae%n%aI', c]).out.split('\n');
    const msg = git(top, ['log', '-1', '--format=%B', c]).out;
    cur = git(top, ['commit-tree', tree, '-p', cur, '-F', '-'], { input: msg + '\n', env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date } }).out;
  }
  return cur;
}

function checkOut(top, rel, from, record, to) {
  if (to === from) return;
  git(top, ['reset', '-q', record, '--', rel]);
  const r = git(top, ['read-tree', '-m', '-u', from, to], { allowFail: true });
  if (!r.ok) {
    git(top, ['reset', '-q', from, '--', rel], { allowFail: true });
    const files = [...r.err.matchAll(/'([^']+)'/g)].map((x) => x[1]).concat(r.err.split('\n').filter((l) => /^\t/.test(l)).map((l) => l.trim()));
    const named = [...new Set(files)].join(', ') || null;
    throw new Stop(`the pull would change ${named ?? 'files'} that hold uncommitted work`, named);
  }
  git(top, ['update-ref', 'HEAD', to, from]);
}
