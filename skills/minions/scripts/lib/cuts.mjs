// What a pruning cuts out of the product, and since when. It is kept with the pruning, not with the requirements it cuts: a pruning ends with a card that stands
// anywhere, with a tag or with a day, and takes hold with a change, so no list of the writes under a requirement would name them all. Whoever asks what the product
// did at a moment asks here whether the requirement was cut out then.
import { localDay } from './util.mjs';

// entries that say nothing of a card, a tag, a change or a result
const SILENT = /^(agent|lead|sift|ci|push|outside|exhibit|engine|gate|later|phrase|question|answer|withdraw|review\.(open|code))\b/;

const untilCard = (b, p) => (p.until && !/^(date|tag|words):/.test(p.until) ? b.cards.get(p.until) : null);

// Which of two commits of the target holds the other, as the record tells it: by the count of commits where git gave one, else by which was seen first. The
// commits are gathered once a pruning waits for a card, since most boards have none.
function gather(b) {
  b.commits = new Map();
  for (const x of b.batches.values()) for (const y of [x.landed, x.reverted]) if (y) for (const c of [y.commit, y.checked]) seen(b, c, y);
  for (const r of b.runs.values()) if (['target', 'landing'].includes(r.where)) seen(b, r.commit, r);
}

function seen(b, commit, { n, depth = null, lacks = null }) {
  const had = b.commits.get(commit);
  if (commit) b.commits.set(commit, { n: Math.min(n, had?.n ?? n), depth: depth ?? had?.depth ?? null, lacks: lacks ?? had?.lacks ?? null });
}

export function heldByRecord(b, commit, by) {
  if (!b.commits) gather(b);
  const x = b.commits.get(commit);
  const y = b.commits.get(by);
  if (!x || !y || (y.lacks && x.n >= (b.commits.get(y.lacks)?.n ?? 0))) return false;
  return x.depth != null && y.depth != null ? x.depth <= y.depth : x.n <= y.n;
}

// a day is asked for when somebody asks, since no write tells that it came
function holdsNow(b, p) {
  if (p.lifted || p.proposed || p.dropped) return false;
  if (p.until?.startsWith('tag:')) return !b.tagInClosedBranch(p.until.slice(4));
  const c = untilCard(b, p);
  if (!c || (c.kind !== 'requirement' && !c.landed && !c.done)) return true;
  const { oracle } = b;
  b.oracle = (_, commit, by) => heldByRecord(b, commit, by);
  try {
    return !b.settled(() => b.isDone(c));
  } finally {
    b.oracle = oracle;
  }
}

// the requirements a pruning reaches, from its place down
function reached(b, p) {
  const tag = p.on.startsWith('tag:') ? p.on.slice(4) : null;
  const top = tag == null ? [p.on] : [...b.cards.values()].filter((c) => c.kind === 'requirement' && c.tags.some((t) => t === tag || b.tagAncestors(t).includes(tag))).map((c) => c.id);
  const all = new Set(top);
  const { to } = b.links();
  for (const id of all) for (const under of to.get(id) ?? []) all.add(under);
  return new Set([...all].filter((id) => b.cards.get(id)?.kind === 'requirement'));
}

export function keepCuts(b, e) {
  if (e.commit && b.commits && ['run', 'batch.land', 'batch.revert'].includes(e.do)) for (const c of [e.commit, e.checked]) if (c && (e.do !== 'run' || ['target', 'landing'].includes(e.where))) seen(b, c, e);
  if (!b.prunings.size || SILENT.test(e.do)) return;
  const run = e.do === 'run' || e.do === 'run.end' ? b.runs.get(e.do === 'run' ? e.id : e.run) : null;
  if (run && (run.state !== 'done' || !b.onTarget(run))) return;
  for (const p of b.prunings.values()) {
    if (!p.branch || (run && !untilCard(b, p))) continue;
    p.cuts ??= new Map();
    const now = holdsNow(b, p) ? reached(b, p) : new Set();
    for (const id of new Set([...now, ...p.cuts.keys()])) {
      const list = p.cuts.get(id) ?? [];
      if (now.has(id) === !!list.at(-1)?.cut) continue;
      p.cuts.set(id, [...list, { n: e.n, at: e.at, cut: now.has(id) }]);
    }
  }
}

export function cutAt(b, r, { n, at }) {
  return [...b.prunings.values()].some((p) => p.cuts?.get(r.id)?.findLast((x) => x.n <= n)?.cut && !(p.until?.startsWith('date:') && localDay(at) >= p.until.slice(5)));
}

export const cutMoments = (b) => [...b.prunings.values()].flatMap((p) => [...(p.cuts?.values() ?? [])].flat());
