import { git, revParse } from './git.mjs';
import { parseLabel } from './ids.mjs';
import { landLock, recoverLanding } from './batches.mjs';
import { Refusal, slug, short, cut, plural } from './util.mjs';

// The name of a branch the tool makes: the board's pattern for the repository, with the name of the work in it. A name a branch here or an open batch holds already gets a number after it.
export function branchName(b, repo, name, dir) {
  const base = b.config.branchesOf(repo).split('{name}').join(name);
  const remote = b.config.get('deliver.remote');
  const taken = (n) => [...b.batches.values()].some((x) => x.branch === n && b.isOpenBatch(x))
    || (!!dir && !!(revParse(dir, `refs/heads/${n}`) || revParse(dir, `refs/remotes/${remote}/${n}`)));
  for (let i = 1; ; i++) {
    const n = i === 1 ? base : `${base}-${i}`;
    if (!taken(n)) return n;
  }
}

// Zero trace: whether a branch name speaks of the board that made the batch, by the tool's name, the batch's label or a card number of its cards.
export function tellsOfBoard(name, batch, cards) {
  const words = new Set(String(name).toLowerCase().split(/[^a-z0-9]+/));
  return words.has('minions') || words.has(`b${batch.no}`) || cards.some((c) => words.has(String(c.no)));
}

// The part of a card's title before the criteria it names: a card that brings the code to criteria carries '(criterion <n>)' in its title, and a branch says what the work is, not which criterion it brings.
export function workName(card, prefix = '') {
  return `${prefix}${slug(String(card?.title ?? '').replace(/\s*\(criterion\b.*$/is, ''), 40)}`;
}

// Which cards each commit serves, as the batch's record keeps it: each report says it again for the commits it names, and a squashed or rebased landing for the commits it made.
export function servesOf(batch, extra = null) {
  const out = new Map();
  const take = (m) => {
    const seen = new Map();
    for (const [id, list] of Object.entries(m ?? {})) {
      for (const sha of Array.isArray(list) ? list : []) {
        if (!seen.has(sha)) seen.set(sha, new Set());
        seen.get(sha).add(id);
      }
    }
    for (const [sha, ids] of seen) out.set(sha, ids);
  };
  for (const r of batch.reports ?? []) if (r.commits) take(r.commits);
  if (batch.landed?.commits) take(batch.landed.commits);
  if (extra) take(extra);
  return out;
}

// The commits of a batch the target is meant to hold: those the landing made, else those of the last report that names any. Earlier ones are replaced.
export function standingCommits(batch) {
  const named = [batch.landed?.commits, ...[...(batch.reports ?? [])].reverse().map((r) => r.commits)].find((m) => m && Object.values(m).some((list) => list.length));
  const out = new Map();
  for (const [id, list] of Object.entries(named ?? {})) {
    for (const sha of list) {
      if (!out.has(sha)) out.set(sha, new Set());
      out.get(sha).add(id);
    }
  }
  return out;
}

// a report made before the record kept commits tells its work only by the card numbers its commits start with
export function keptCommits(batch) {
  return (batch.reports ?? []).some((r) => r.commits) || !!batch.landed?.commits;
}

export function oldSubjectCards(subject) {
  const i = subject.indexOf(':');
  if (i < 1) return [];
  const words = subject.slice(0, i).split(/[\s,&+/]+/).filter(Boolean);
  return words.every((w) => /^(\d+|[a-z][a-z0-9-]*-\d+)$/i.test(w)) ? words.map((w) => w.toLowerCase()) : [];
}

// whether a commit is the batch's own work: by the record, or for a batch reported before the record kept commits, by its card numbers
export function servesBatch(b, batch, c, extra = null) {
  if (keptCommits(batch) || extra) {
    const ids = servesOf(batch, extra).get(c.hash ?? c.sha);
    return !!ids && [...ids].some((id) => batch.cards.includes(id));
  }
  const nos = b.cardsOf(batch.cards).map((x) => String(x.no).toLowerCase());
  return oldSubjectCards(c.subject ?? '').some((no) => nos.includes(no));
}

// The message a landing commit carries: the one its worker wrote in the report by the repository's own rules, else the one git itself writes for a merge of the branch.
export function landingMessage(b, batch) {
  const said = [...(batch.reports ?? [])].reverse().find((r) => r.message)?.message;
  if (said) return said;
  if (!batch.branch || batch.here) return null;
  const target = b.branchOf(batch.repo ?? null);
  return `Merge branch '${batch.branch}'${['main', 'master'].includes(target) ? '' : ` into ${target}`}`;
}

// the commits a rebase made, each matched to the commit it was made from by what it changes
export function rebasedPairs(dir, oldRange, newRange) {
  const ids = (range) => {
    const log = git(dir, ['log', '--no-merges', '-p', '--format=commit %H', range], { allowFail: true, raw: true });
    if (!log.ok || !log.out) return new Map();
    const r = git(dir, ['patch-id', '--stable'], { input: log.out, allowFail: true });
    return new Map(r.out.split('\n').filter(Boolean).map((l) => l.split(' ')));
  };
  const before = ids(oldRange);
  const after = ids(newRange);
  const out = new Map();
  for (const [pid, sha] of before) if (after.has(pid)) out.set(sha, after.get(pid));
  return out;
}

// Rewrites the target's commits that no remote holds yet, made since the board started, so that they carry no mark of the board: a landing gets the message of its report or git's own for a merge of its branch, a revert git's own, and a commit loses the card numbers its subject starts with and the board's lines in its body. Their trees, authors and dates stay; the record learns the new commit of each old one.
export function cmdScrub(ctx) {
  const b = ctx.board();
  const repo = ctx.args.get('repo') ?? null;
  const dry = ctx.args.bool('dry');
  if (!dry) ctx.requireOwner('rewrite');
  const dir = ctx.repoDir(repo);
  const target = b.branchOf(repo);
  const ref = `refs/heads/${target}`;
  const release = dry ? () => {} : landLock(ctx, dir);
  try {
    if (!dry) recoverLanding(ctx, dir, repo).forEach((l) => ctx.out(l));
    const tip = revParse(dir, ref);
    if (!tip) throw new Refusal(`the target branch ${target} does not exist in ${dir}`, ctx.cmd('config'));
    const floor = startOfBoard(ctx.board(), repo, dir);
    const rows = git(dir, ['rev-list', '--reverse', '--topo-order', '--parents', ref, ...(floor ? [`^${floor}`] : []), '--not', '--remotes']).out.split('\n').filter(Boolean).map((l) => l.split(' '));
    const plan = scrubPlan(ctx.board(), dir, rows);
    if (!plan.changed.length) {
      ctx.out(`nothing to rewrite: no commit of ${target} that a remote does not hold carries a mark of the board`);
      return;
    }
    const counts = `${plural(plan.landings, 'landing')}, ${plural(plan.reverts, 'revert')}, ${plural(plan.subjects, 'commit')} with card numbers or the board's lines`;
    if (dry) {
      ctx.out(`would rewrite ${plural(rows.length - plan.first, 'commit')} of ${target} from ${short(rows[plan.first][0])}: ${counts}`);
      for (const c of plan.changed.slice(0, 10)) ctx.out(`${short(c.sha)} ${cut(c.before, 60)} → ${cut(c.after, 60)}`);
      if (plan.changed.length > 10) ctx.out(`… and ${plan.changed.length - 10} more`);
      return;
    }
    const busy = [...ctx.board().batches.values()].filter((x) => ctx.board().isOpenBatch(x) && (x.repo ?? null) === repo && !x.here && x.base && rows.some(([sha]) => sha === x.base || (x.tip && sha === x.tip)));
    if (busy.length) throw new Refusal(`nothing was rewritten: ${busy.map((x) => `B${x.no}`).join(' ')} started from commits this rewrites, and ${busy.length > 1 ? 'their branches' : 'its branch'} would bring the old ones back`, `do: let ${busy.length > 1 ? 'them' : 'it'} land or cancel ${busy.length > 1 ? 'them' : 'it'}, then ${ctx.retry()}`);
    const map = rewrite(dir, rows, plan.messages);
    const now = map.get(tip) ?? tip;
    const tc = checkoutOfBranch(dir, target);
    const moved = tc ? git(tc, ['reset', '-q', '--soft', now], { allowFail: true }) : git(dir, ['update-ref', ref, now, tip], { allowFail: true });
    if (!moved.ok) throw new Refusal(`nothing was rewritten: git could not move ${target} to ${short(now)}: ${cut((moved.err || moved.out).split('\n')[0], 200)}`, `do: look at ${tc ?? dir}, then ${ctx.retry()}`);
    const changed = Object.fromEntries([...map].filter(([a, z]) => a !== z));
    ctx.append([{ do: 'history.rewrite', repo: repo ?? undefined, branch: target, map: changed }]);
    ctx.out(`rewrote ${plural(Object.keys(changed).length, 'commit')} of ${target}: ${counts}; ${target} is at ${short(now)} (was ${short(tip)}), with the same files; the record names the new commits`);
    const still = git(dir, ['for-each-ref', '--format=%(refname:short)', '--contains', rows[plan.first][0], 'refs/heads'], { allowFail: true }).out.split('\n').filter((x) => x && x !== target);
    if (still.length) ctx.out(`the branches ${still.join(', ')} still hold the old commits`);
  } finally {
    release();
  }
}

function startOfBoard(b, repo, dir) {
  const first = [...b.batches.values()].filter((x) => (x.repo ?? null) === repo && x.base && revParse(dir, x.base)).sort((x, y) => x.n - y.n)[0];
  return first?.base ?? (repo ? null : b.init?.commit && revParse(dir, b.init.commit) ? b.init.commit : null);
}

function checkoutOfBranch(dir, branch) {
  const r = git(dir, ['worktree', 'list', '--porcelain'], { allowFail: true });
  let at = null;
  for (const line of r.out.split('\n')) {
    if (line.startsWith('worktree ')) at = line.slice(9);
    else if (line === `branch refs/heads/${branch}`) return at;
  }
  return null;
}

function scrubPlan(b, dir, rows) {
  const loop = b.loop;
  const landingOf = new Map();
  const revertOf = new Map();
  for (const x of b.batches.values()) {
    if (x.landed?.commit) landingOf.set(x.landed.commit, x);
    if (x.reverted?.commit) revertOf.set(x.reverted.commit, x);
  }
  const messages = new Map();
  const changed = [];
  let landings = 0;
  let reverts = 0;
  let subjects = 0;
  let first = rows.length;
  rows.forEach(([sha], i) => {
    const before = git(dir, ['log', '-1', '--format=%B', sha]).out.replace(/\s+$/, '');
    const trailers = Object.fromEntries([...before.matchAll(/^(Minions-[A-Za-z]+):\s*(.+)$/gm)].map((m) => [m[1], m[2].trim()]));
    const marked = trailers['Minions-Loop'] === loop ? b.findLabel(parseLabel(trailers['Minions-Batch'] ?? '')) : null;
    let after;
    const revertOfBatch = /^Revert B\d+:/.test(before) ? revertOf.get(sha) ?? marked : null;
    const landed = !revertOfBatch ? landingOf.get(sha) ?? marked : null;
    if (revertOfBatch) {
      after = { revert: revertOfBatch };
      reverts++;
    } else if (landed && (trailers['Minions-Batch'] || /^Land B\d+/.test(before))) {
      after = unmark(b, landingMessage(b, landed) ?? before, loop);
      landings++;
    } else {
      after = unmark(b, before, loop);
      if (after !== before) subjects++;
    }
    if (after === before) return;
    messages.set(sha, after);
    first = Math.min(first, i);
    changed.push({ sha, before: before.split('\n')[0], after: typeof after === 'string' ? after.split('\n')[0] : `Revert "…"` });
  });
  return { messages, changed, landings, reverts, subjects, first };
}

// the message without the board's lines, its branch names or the card numbers a subject starts with
function unmark(b, text, loop) {
  const lines = text.split('\n').filter((l) => !/^Minions-[A-Za-z]+:/.test(l));
  const subject = (lines[0] ?? '').split('; ').map((part) => {
    const nos = oldSubjectCards(part);
    return nos.length && nos.every((no) => b.cardOf(no)) ? part.slice(part.indexOf(':') + 1).trim() : part;
  }).join('; ');
  return [subject, ...lines.slice(1)].join('\n').replace(new RegExp(`minions/${loop}/(?:show-)?B\\d+-`, 'g'), '').replace(/\s+$/, '');
}

function rewrite(dir, rows, messages) {
  const map = new Map();
  for (const [sha, ...parents] of rows) {
    const ps = parents.map((p) => map.get(p) ?? p);
    let msg = messages.get(sha);
    if (msg && typeof msg === 'object') {
      const landing = msg.revert.landed?.commit;
      const now = landing ? map.get(landing) ?? landing : null;
      const subject = now ? git(dir, ['log', '-1', '--format=%s', now], { allowFail: true }).out.trim() : '';
      msg = now ? `Revert "${subject}"\n\nThis reverts commit ${now}.` : null;
    }
    if (!msg && ps.every((p, i) => p === parents[i])) {
      map.set(sha, sha);
      continue;
    }
    const [an, ae, ad, cn, ce, cd] = git(dir, ['log', '-1', '--date=raw', '--format=%an%x00%ae%x00%ad%x00%cn%x00%ce%x00%cd', sha]).out.split('\0');
    const text = msg ?? git(dir, ['log', '-1', '--format=%B', sha], { raw: true }).out;
    const env = { GIT_AUTHOR_NAME: an, GIT_AUTHOR_EMAIL: ae, GIT_AUTHOR_DATE: ad, GIT_COMMITTER_NAME: cn, GIT_COMMITTER_EMAIL: ce, GIT_COMMITTER_DATE: cd };
    const made = git(dir, ['commit-tree', `${sha}^{tree}`, ...ps.flatMap((p) => ['-p', p]), '-F', '-'], { input: text.endsWith('\n') ? text : `${text}\n`, env }).out;
    map.set(sha, made);
  }
  return map;
}
