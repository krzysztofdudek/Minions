// The last push, CI result and result of each check, as values the board keeps: no reader of them searches past events or runs.
import { couldNotStart, CUT_OFF } from './outcomes.mjs';

const KEPT_RESULTS = 20;
const deliveryKey = (b, repo, branch) => `${b.repoKey(repo)}\0${branch}`;

export function newLasts() {
  return { deliveries: new Map(), carriers: new Map(), redCi: new Map(), results: new Map(), greens: new Map(), ran: new Map(), known: new Map(), workedN: 0 };
}

const NOTHING = { pushes: [], commits: new Map(), seen: new Set(), green: 0, concluded: null };

export function delivery(b, repo, branch) {
  return b.lasts.deliveries.get(deliveryKey(b, repo, branch)) ?? NOTHING;
}

function ownDelivery(b, repo, branch) {
  const l = b.lasts;
  const key = deliveryKey(b, repo, branch);
  if (!l.deliveries.has(key)) l.deliveries.set(key, { repo: b.repoKey(repo), pushes: [], commits: new Map(), seen: new Set(), green: 0, concluded: null });
  return l.deliveries.get(key);
}

export const concludedCi = (state) => state === 'green' || state === 'red';

// the pushes that may still be read: down to the first one below the newest whose CI has its result, as the newest one alone can be run again
function prune(d) {
  const end = d.pushes.findIndex((p, i) => i > 0 && concludedCi(d.commits.get(p.commit)?.state));
  if (end < 0) return;
  for (const p of d.pushes.splice(end + 1)) {
    d.commits.delete(p.commit);
    d.seen.delete(p.commit);
  }
}

function keepPush(b, e) {
  const d = ownDelivery(b, e.repo, e.branch);
  d.pushes = d.pushes.filter((p) => p.commit !== e.commit);
  d.pushes.unshift({ repo: e.repo ?? null, remote: e.remote, branch: e.branch, target: e.target ?? null, commit: e.commit, at: e.at, n: e.n, prev: d.pushes[0]?.n ?? 0 });
  prune(d);
}

function keepCi(b, e) {
  const l = b.lasts;
  const d = ownDelivery(b, e.repo, e.branch);
  d.commits.set(e.commit, { state: e.state, said: e.said ?? null, absent: !!e.absent, none: !!e.none, first: !!e.first, card: e.card ?? null, why: e.why ?? null, named: !!e.tests?.length, asks: Math.max(d.commits.get(e.commit)?.asks ?? 0, e.asks ?? 0) });
  if (concludedCi(e.state)) d.seen.add(e.commit);
  if (e.state === 'green') d.green = e.n;
  if (concludedCi(e.state)) d.concluded = { commit: e.commit, branch: e.branch, state: e.state, tests: e.tests ?? [], n: e.n, read: new Set() };
  if (e.state === 'red' && e.card) {
    const cards = l.redCi.get(d.repo) ?? new Map();
    l.redCi.set(d.repo, cards);
    const red = cards.get(e.card) ?? { tests: new Set(), jobs: new Set() };
    cards.set(e.card, red);
    for (const t of e.about ?? []) red.tests.add(t);
    for (const j of e.about_jobs ?? []) red.jobs.add(j);
  }
  prune(d);
}

export const resultKey = (check, probe) => (probe ? `probe\0${probe}` : `check\0${check}`);

function keepNewest(b, map, key, r) {
  const list = (map.get(key) ?? []).filter((x) => x.id !== r.id);
  const at = list.findIndex((x) => x.n < r.n);
  list.splice(at < 0 ? list.length : at, 0, r);
  const mine = list.filter((x) => b.sameRepo(x.repo, r.repo));
  map.set(key, mine.length > KEPT_RESULTS ? list.filter((x) => x !== mine.at(-1)) : list);
}

function keepRun(b, r) {
  const l = b.lasts;
  if (r.state === 'running') return;
  if (!r.probe && r.n >= (l.ran.get(r.check)?.n ?? 0)) l.ran.set(r.check, r);
  if (r.state !== 'done' || r.dirty || !['target', 'landing'].includes(r.where)) return;
  if ((!r.probe && !r.configured) || r.exit === CUT_OFF || couldNotStart(r)) return;
  const key = resultKey(r.check, r.probe);
  keepNewest(b, l.results, key, r);
  if (r.exit === 0) keepNewest(b, l.greens, key, r);
}

const KEEP = {
  push(b, e) {
    if (e.state !== 'pushed') return;
    keepPush(b, e);
    b.lasts.carriers.set(b.repoKey(e.repo), e.id);
  },
  'batch.land'(b, e) {
    if (e.commit) b.lasts.carriers.set(b.repoKey(b.batches.get(e.batch)?.repo), e.id);
  },
  ci(b, e) {
    keepCi(b, e);
  },
  'ci.seen'(b, e) {
    ownDelivery(b, e.repo, e.branch).seen.add(e.commit);
  },
  run(b, e) {
    const r = b.runs.get(e.id);
    for (const d of b.lasts.deliveries.values()) if (d.repo === b.repoKey(r.repo) && d.concluded?.commit === r.commit) d.concluded.read.add(r.check);
    keepRun(b, r);
  },
  'run.end'(b, e) {
    const r = b.runs.get(e.run);
    if (r) keepRun(b, r);
  },
};

// what shows that an agent can run again after one ran out of credit
const WORK = new Set(['batch.report', 'review.verdict', 'lead.close', 'run']);

export function keepLasts(b, e) {
  if (WORK.has(e.do) && e.by !== 'engine' && e.by !== 'owner') b.lasts.workedN = e.n;
  KEEP[e.do]?.(b, e);
}
