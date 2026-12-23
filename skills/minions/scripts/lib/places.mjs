import { targetOf } from './batches.mjs';
import { isMatter } from './door.mjs';
import { History, notKept, notNamed } from './history.mjs';
import { standing, keptCommits, servesOf } from './traces.mjs';

// The places of requirements in the code: the files changed by the commits of the cards that delivered them. Which commits those are is standing's answer
// (traces.mjs), what they changed is the reader's (history.mjs), and every command that shows, counts or passes on places asks here.

// the history of a repository's target, read where its landings are found: with `deliver pr` that is the branch on the remote, which the local one can be behind
export function targetHistory(ctx, repo = null) {
  return new History(ctx.repoDir(repo ?? null, { quiet: true }), repo, targetOf(ctx.board(), repo ?? null).ref);
}

// With `subjects`, a card of a landing that kept no commits has those whose subject starts with its number, or has it after a "; "; without, only the record is read.
export function placesReader(ctx, { subjects = true } = {}) {
  const b = ctx.board();
  const histories = new Map();
  const works = new Map();
  const history = (repo) => {
    const key = b.repoKey(repo);
    if (!histories.has(key)) histories.set(key, targetHistory(ctx, repo ?? b.product));
    return histories.get(key);
  };
  const workOf = (c) => {
    const key = b.repoKey(c.repo);
    if (!works.has(key)) works.set(key, workByCard(b, c.repo, history(c.repo), subjects));
    return works.get(key).get(c.id) ?? null;
  };
  let kept = null;
  const delivered = () => (kept ??= deliverersOf(b));
  const reader = {
    history,
    deliverers: (r) => delivered().get(r.id) ?? [],
    ofRequirement: (r) => reader.ofCards(reader.deliverers(r)),
    // The files the cards changed, the commits that changed them, and why some are unread. A card with no commit of its own brought nothing, and that is known;
    // `doubt` says which commits the record names no card for, so that these files may not be all.
    ofCards(cards) {
      const files = new Set();
      const commits = new Set();
      const read = [];
      const unreadCards = [];
      let unread = null;
      let doubt = null;
      for (const c of cards) {
        const w = workOf(c);
        if (!w) continue;
        doubt ??= w.doubt;
        w.commits.forEach((s) => commits.add(s));
        if (w.why) {
          unread ??= w.why;
          unreadCards.push(c.no);
        }
        if (!w.read) continue;
        read.push(c.no);
        w.files.forEach((f) => files.add(f));
      }
      const byNumber = (x, y) => x - y;
      return { files: [...files].sort(), cards: read.sort(byNumber), commits: [...commits], ...(unread ? { unread, unreadCards: unreadCards.sort(byNumber) } : {}), ...(doubt ? { doubt } : {}) };
    },
    // every file of a repository that a requirement has among its places, with the requirements that have it, the nearest to the card first; `unread` and
    // `doubt` on the map say why some are not known
    byFile(repo) {
      const out = new Map();
      out.unread = null;
      out.doubt = null;
      for (const [id, cards] of delivered()) {
        const r = b.cards.get(id);
        if (r?.kind !== 'requirement' || !r.accepted || r.mark) continue;
        const own = reader.ofCards(cards.filter((c) => b.sameRepo(c.repo, repo)));
        out.unread ??= own.unread ?? null;
        out.doubt ??= own.doubt ?? null;
        for (const f of own.files) {
          if (!out.has(f)) out.set(f, new Set());
          out.get(f).add(id);
        }
      }
      return out;
    },
  };
  return reader;
}

export function placesOf(ctx, r) {
  const { commits, ...places } = placesReader(ctx).ofRequirement(r);
  return places;
}

function deliverersOf(b) {
  const out = new Map();
  for (const c of b.cards.values()) {
    if (c.kind === 'requirement' || isMatter(c) || c.mark === 'dropped' || !b.isDone(c)) continue;
    for (const id of b.lineage(c)) {
      if (id === c.id) continue;
      if (!out.has(id)) out.set(id, []);
      out.get(id).push(c);
    }
  }
  return out;
}

// for each card of a repository its commits on the target, the files they changed, whether any was read, and why some are unread
function workByCard(b, repo, h, subjects) {
  const out = new Map();
  const at = (id) => out.get(id) ?? out.set(id, { commits: new Set(), files: new Set(), read: false, why: null, doubt: null }).get(id);
  const unkept = [];
  const named = new Set([...b.batches.values()].flatMap((x) => [...servesOf(x).keys()]));
  for (const x of b.batches.values()) {
    if (!b.sameRepo(x.repo, repo)) continue;
    const { on, untold } = standing(x, h);
    for (const [sha, ids] of on) for (const id of ids) at(id).commits.add(sha);
    for (const [id, why] of untold) at(id).why ??= why;
    const loose = x.reverted ? [] : (x.landed?.unnamed ?? []).filter((sha) => !named.has(sha));
    if (loose.length) for (const id of x.active) at(id).doubt ??= notNamed(x, loose);
    if (x.landed?.commit && !x.reverted && !keptCommits(x)) unkept.push(x);
  }
  const files = h.files([...out.values()].flatMap((w) => [...w.commits]));
  for (const w of out.values()) {
    for (const sha of w.commits) {
      const f = files.get(sha);
      if (f.why) w.why ??= f.why;
      else {
        w.read = true;
        f.files.forEach((name) => w.files.add(name));
      }
    }
  }
  for (const x of unkept) bySubject(b, x, h, subjects, at);
  return out;
}

function bySubject(b, x, h, subjects, at) {
  const numbers = subjects ? h.numbered() : null;
  const below = subjects ? numbers.why ?? h.below(x) : null;
  for (const c of b.cardsOf(x.cards)) {
    const found = numbers?.map?.get(Number(c.no));
    if (found) {
      at(c.id).read = true;
      found.forEach((f) => at(c.id).files.add(f));
    }
    if (!x.active.includes(c.id) || b.broughtNothing(x)) continue;
    const why = below ?? (found ? null : notKept(x, subjects ? `, and no commit's subject names card ${c.no}` : ''));
    if (why) at(c.id).why ??= why;
  }
}
