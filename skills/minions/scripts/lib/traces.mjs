import { revParse } from './git.mjs';
import { History, behindOf, notTold } from './history.mjs';
import { slug } from './util.mjs';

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

function oldSubjectCards(subject) {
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
