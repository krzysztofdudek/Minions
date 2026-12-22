import { git, revParse } from './git.mjs';
import { parseLabel } from './ids.mjs';
import { landLock, recoverLanding } from './batches.mjs';
import { History, behindOf, notTold } from './history.mjs';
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

// Which cards each commit serves, as the batch's record keeps it: each report says it again for the commits it names, and the landing for those it put on the target or found there.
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
  if (batch.landed?.stood) take(batch.landed.stood);
  if (extra) take(extra);
  return out;
}

// Which commits of its cards a batch has on the target, each with the cards it serves (`on`), and for each card whose commits cannot all be told, why (`untold`).
// A landing records it while it knows it (landedAccount), and a revert takes back only what the landing brought. For a batch with no such account, one that never
// landed though its work was merged by hand among them, the commits its landing made or its last report named are there, and an earlier one where git finds it.
export function standing(batch, h) {
  const on = new Map();
  const untold = new Map();
  const put = (sha, id) => (on.get(sha) ?? on.set(sha, new Set()).get(sha)).add(id);
  const putAll = (m) => {
    for (const [id, list] of Object.entries(m ?? {})) for (const sha of list) put(sha, id);
  };
  const l = batch.landed;
  if (l?.stood) {
    putAll(l.stood);
    if (!batch.reverted) putAll(l.commits);
    for (const [id, why] of Object.entries(l.untold ?? {})) untold.set(id, why);
    return { on, untold };
  }
  if (batch.reverted) return { on, untold };
  const reports = (batch.reports ?? []).map((r) => r.commits).filter((m) => m && Object.values(m).some((list) => list.length));
  if (l?.commit) putAll(l.commits ?? reports.at(-1));
  for (const m of reports) {
    for (const [id, list] of Object.entries(m)) {
      for (const sha of list) {
        if (on.get(sha)?.has(id)) continue;
        const held = h.holds(sha);
        if (held === true) put(sha, id);
        else if (held) untold.set(id, held);
      }
    }
  }
  // a rebase that recorded only some of the commits it made
  if (l?.commit && l.commits && l.from) {
    const { map } = h.parents();
    const before = map && behindOf(map, l.from);
    for (const sha of map ? behindOf(map, l.commit) : []) {
      if (before.has(sha) || on.has(sha)) continue;
      for (const id of batch.active) untold.set(id, notTold(batch, sha));
    }
  }
  return { on, untold };
}

// What a landing records of the commits of its cards, while git still tells it: `commits`, those it brought, as the target holds them; `stood`, those the target
// held before; `untold`, the cards of a commit git could not look for. `made` holds the commits a squash or a rebase put in the place of the reported ones.
// A reported commit the target does not hold is looked for under another id by its author, date and subject, which a cherry-pick keeps; one not found was replaced.
export function landedAccount(b, batch, dir, { commit, from = null, made = null }) {
  if (!dir || !commit) return { commits: made };
  const h = new History(dir, batch.repo, commit);
  const { map } = h.parents();
  if (!map) return { commits: made };
  const before = from ? behindOf(map, from) : new Set();
  const commits = {};
  const stood = {};
  const untold = {};
  const known = new Set();
  const put = (sha, ids) => {
    known.add(sha);
    const into = before.has(sha) ? stood : commits;
    for (const id of ids) if (!(into[id] ??= []).includes(sha)) into[id].push(sha);
  };
  for (const [id, list] of Object.entries(made ?? {})) for (const sha of list) put(sha, [id]);
  const gone = new Map();
  for (const [sha, ids] of servesOf(batch)) {
    if (map.has(sha)) put(sha, ids);
    else gone.set(sha, ids);
  }
  if (gone.size) {
    const others = new Set([...b.batches.values()].filter((x) => x.id !== batch.id).flatMap((x) => [...servesOf(x).keys()]));
    const now = signedBy(h, ['--no-merges', batch.base && map.has(batch.base) ? `${batch.base}..${commit}` : commit]);
    const loose = [...(now.signs ?? [])].filter(([sha]) => !known.has(sha) && !others.has(sha));
    const was = loose.length ? signedBy(h, ['--no-walk=unsorted', '--ignore-missing', '--stdin'], [...gone.keys()]) : null;
    for (const [sha, ids] of now.why || was ? gone : []) {
      const sign = was?.signs?.get(sha);
      if (now.why || !sign) for (const id of ids) untold[id] = now.why ?? was.why ?? `git no longer holds the reported commit ${sha}`;
      else for (const [other, its] of loose) if (its === sign) put(other, ids);
    }
  }
  // a commit the landing made that nobody could match to a reported one
  for (const sha of made && from ? map.keys() : []) if (!before.has(sha) && !known.has(sha)) for (const id of batch.active) untold[id] ??= notTold(batch, sha);
  // work that was on the target before any report named it, on the target's own line: nobody can tell it from what the branch took over
  const first = known.size || !batch.base || !batch.tip || b.broughtNothing(batch) ? null : h.ask(['rev-list', '--no-merges', '--max-count=1', `${batch.base}..${batch.tip}`], { blank: true });
  if (first && (first.why || first.out)) for (const id of batch.active) untold[id] = first.why ?? notTold(batch, first.out.trim());
  return { commits, stood, ...(Object.keys(untold).length ? { untold } : {}) };
}

// the author, date and subject of commits, in the order git gives them
function signedBy(h, args, shas = null) {
  const r = h.ask(['log', ...args, '--format=%H%x00%an%x00%ae%x00%at%x00%s'], { blank: !shas, input: shas ? `${shas.join('\n')}\n` : undefined });
  if (r.why) return r;
  return { signs: new Map(r.out.split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('\0')), l.slice(l.indexOf('\0') + 1)])) };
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

// Which cards each commit a rebase made serves. A commit it left as it was is known by its patch; one it changed, on a target that changed the same file, by its
// author, date and subject, which a rebase keeps. One made of a commit nobody can tell apart serves the cards of each it may be, and one with no such commit every card.
export function remadeCommits(batch, dir, oldRange, newRange) {
  const h = new History(dir, batch.repo, 'HEAD');
  const patches = (range) => {
    const log = h.ask(['log', '--no-merges', '-p', '--format=commit %H', range], { blank: true });
    const ids = log.out ? h.ask(['patch-id', '--stable'], { input: log.out, blank: true }) : { out: '' };
    return (ids.out ?? '').split('\n').filter(Boolean).map((l) => l.split(' '));
  };
  const signs = (range) => signedBy(h, ['--no-merges', '--reverse', '--topo-order', range]).signs ?? new Map();
  const same = new Map();
  for (const [patch, sha] of patches(oldRange)) same.set(patch, [...(same.get(patch) ?? []), sha]);
  const from = new Map();
  for (const [patch, sha] of patches(newRange)) if (same.has(patch)) from.set(sha, same.get(patch));
  const left = new Set([...from.values()].flat());
  const olds = [...signs(oldRange)].filter(([sha]) => !left.has(sha));
  const news = [...signs(newRange)];
  const open = news.filter(([sha]) => !from.has(sha));
  for (const [sha, sign] of open) {
    const may = olds.filter(([, s]) => s === sign).map(([o]) => o);
    const twins = open.filter(([, s]) => s === sign).map(([o]) => o);
    from.set(sha, may.length === twins.length ? [may[twins.indexOf(sha)]] : may);
  }
  const serves = servesOf(batch);
  const out = {};
  for (const [sha] of news) {
    const ids = new Set((from.get(sha) ?? []).flatMap((o) => [...(serves.get(o) ?? [])]));
    for (const id of ids.size ? ids : batch.active) (out[id] ??= []).push(sha);
  }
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
