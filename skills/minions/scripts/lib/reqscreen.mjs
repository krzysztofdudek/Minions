import { parseLabel } from './ids.mjs';
import { Refusal, localDay } from './util.mjs';
import { sortTags } from './tags.mjs';
import { byRank, isProposal, guardCards } from './state.mjs';
import { pruningJson } from './requirements.mjs';
import { placesOf } from './places.mjs';
import { breaksJson } from './breaks.mjs';
import { isMatter } from './door.mjs';
import { ownerItems } from './views.mjs';
import { siftedJson } from './sift.mjs';

const live = (c) => c.mark !== 'dropped';
const tagKey = (t) => `tag:${t}`;

// The Requirements screen of the board page: the tree of tags and requirements with what waits, what is pruned and what is broken in each branch, and the details of one branch.
export function requirementsScreen(ctx, raw) {
  const b = ctx.board();
  const reqs = [...b.cards.values()].filter((c) => c.kind === 'requirement' && live(c)).sort(byRank);
  const memo = new Map();
  // the branches a card stands in: every requirement it came from, itself included, and every tag it hangs under, as rules and prunings reach it
  const keysOf = (c) => {
    if (memo.has(c.id)) return memo.get(c.id);
    const out = new Set();
    for (const id of b.lineage(c)) {
      const x = b.cards.get(id);
      if (!x || (x !== c && (x.kind !== 'requirement' || isMatter(c)))) continue;
      if (x.kind === 'requirement') out.add(x.id);
      for (const t of x.tags) {
        out.add(tagKey(t));
        for (const a of b.tagAncestors(t)) out.add(tagKey(a));
      }
    }
    memo.set(c.id, out);
    return out;
  };
  // the nearest requirements above a requirement, through whatever cards stand between them
  const parentsOf = (r) => {
    const found = [];
    const seen = new Set([r.id]);
    for (let level = b.cameFrom(r); level.length;) {
      const next = [];
      for (const c of level) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        if (c.kind === 'requirement') found.push(c);
        else next.push(...b.cameFrom(c));
      }
      level = next;
    }
    return found.filter(live);
  };
  const parents = new Map(reqs.map((r) => [r.id, parentsOf(r)]));
  const kids = new Map();
  for (const r of reqs) for (const p of parents.get(r.id)) kids.set(p.id, [...(kids.get(p.id) ?? []), r]);

  const cards = [...b.cards.values()].filter(live);
  const inForce = [...b.prunings.values()].filter((p) => b.pruningInForce(p));
  const items = ownerItems(ctx);
  const open = (c) => !b.isDone(c) && !['parked', 'dropped'].includes(b.column(c));
  const defect = (c) => c.kind === 'defect' && !!c.accepted && open(c);

  const has = (key, c) => keysOf(c).has(key);
  const under = (key) => cards.filter((c) => has(key, c));
  const tagHolds = (t, x) => x.startsWith('tag:') && (x === tagKey(t) || b.tagAncestors(x.slice(4)).includes(t));
  const prunedUnder = (key) => inForce.filter((p) => {
    if (p.on === key) return true;
    if (p.on.startsWith('tag:')) return key.startsWith('tag:') && tagHolds(key.slice(4), p.on);
    const c = b.cards.get(p.on);
    return !!c && has(key, c);
  });
  const waitsIn = (key, list) => {
    const nos = new Set(list.map((c) => c.no));
    return items.filter((w) => [...(w.cards ?? []), w.card, ...(w.reaches ?? [])].some((n) => n != null && nos.has(n)));
  };
  const marks = (key) => {
    const list = under(key);
    return {
      you: waitsIn(key, list).length,
      defects: list.filter(defect).length,
      pruned: prunedUnder(key).length,
      requirements: list.filter((c) => c.kind === 'requirement' && c.id !== key).length,
    };
  };

  const reqNode = (r, seen) => {
    const again = seen.has(r.id);
    const node = { key: String(r.no), kind: 'requirement', no: r.no, title: r.title, plain: r.plain ?? null, stage: b.requirementStage(r), proposal: isProposal(r), marks: marks(r.id), children: [] };
    if (again) return { ...node, again: true };
    const deeper = new Set([...seen, r.id]);
    node.children = (kids.get(r.id) ?? []).map((k) => reqNode(k, deeper));
    return node;
  };
  const directly = (t) => reqs.filter((r) => !parents.get(r.id).length && r.tags.includes(t));
  const holds = (t) => [...b.tagSubtree(t)].some((x) => directly(x).length || inForce.some((p) => p.on === tagKey(x)));
  const tagNode = (t) => ({ key: tagKey(t), kind: 'tag', tag: t, title: b.series.get(t)?.title ?? null, state: b.tagState(t), marks: marks(tagKey(t)), children: [...b.tagChildren(t).filter(holds).map(tagNode), ...directly(t).map((r) => reqNode(r, new Set()))] });
  const tops = sortTags(b.seriesTags().filter((t) => !b.tagParent(t) && holds(t)));
  const tree = [...tops.map(tagNode), ...reqs.filter((r) => !parents.get(r.id).length && !r.tags.length).map((r) => reqNode(r, new Set()))];
  const own = cards.filter((c) => c.kind !== 'requirement' && b.boundaryOf(c).own).length;

  const stages = {};
  for (const r of reqs) {
    const s = b.requirementStage(r);
    stages[s] = (stages[s] ?? 0) + 1;
  }
  // at the top, what waits on him about a requirement or about work cut from one
  const inTree = cards.filter((c) => [...keysOf(c)].some((k) => !k.startsWith('tag:')));
  const topWaits = waitsIn('', inTree);
  const totals = { requirements: reqs.length, stages, you: topWaits.length, defects: inTree.filter(defect).length, pruned: inForce.length, own };

  const key = keyOf(ctx, raw);
  return { tree, own, totals, branch: key ? branchJson(ctx, key, { under, keysOf, prunedUnder, waitsIn, defect, open, inForce, parents }) : topJson(ctx, { waits: topWaits, cards: inTree, defect, inForce }) };
}

function keyOf(ctx, raw) {
  const b = ctx.board();
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const p = text.startsWith('tag:') ? null : parseLabel(text);
  if (p && p.kind === 'card' && (!p.alias || b.find('card', p.no))) {
    const c = ctx.resolve(text, ['card']);
    if (c.kind !== 'requirement' || !live(c)) throw new Refusal(`card ${c.no} is no requirement on the board: the tree holds requirements and tags`);
    return c.id;
  }
  const tag = text.replace(/^tag:/, '');
  if (!b.seriesTags().includes(tag)) throw new Refusal(`there is no tag ${tag} on the board`);
  return tagKey(tag);
}

function waitJson(w) {
  return { name: w.name, label: w.label, kind: w.kind, title: w.title, cards: w.cards ?? [], card: w.card ?? null, asks: w.asks ?? null, plain: w.plains ? Object.values(w.plains)[0] ?? null : null };
}

function pruningOut(b, p) {
  const j = pruningJson(b, p);
  return { ...j, knocks: p.knocks?.length ?? 0, closed: (p.knocks ?? []).slice(-5).reverse().map((k) => ({ title: k.title, plain: k.plain ?? null, by: k.by, day: localDay(k.at), proposal: k.card ? (b.cards.get(k.card)?.no ?? null) : null })) };
}

function sourceJson(b, c) {
  const from = c.from ? b.entity(c.from) : null;
  return {
    by: c.by, words: c.words ?? null, day: localDay(c.at), refs: c.refs ?? [],
    found: from ? b.label(from) : null,
    agreed: c.accepted ? { by: c.accepted.by, rule: c.accepted.rule } : null,
    cameFrom: b.cameFrom(c).filter(live).map((x) => x.no),
    ...(breaksJson(b, c) ?? {}),
  };
}

function reqRow(b, c) {
  return { no: c.no, title: c.title, plain: c.plain ?? null, stage: b.requirementStage(c), column: b.column(c), proposal: isProposal(c), source: sourceJson(b, c) };
}

function defectRow(b, c) {
  return { no: c.no, title: c.title, plain: c.plain ?? null, column: b.column(c), inWork: b.inOpenBatch(c), ...(breaksJson(b, c) ?? {}) };
}

function branchJson(ctx, key, h) {
  const b = ctx.board();
  const list = h.under(key);
  const self = key.startsWith('tag:') ? null : b.cards.get(key);
  const tag = self ? null : key.slice(4);
  const head = self
    ? { key: String(self.no), kind: 'requirement', no: self.no, title: self.title, plain: self.plain ?? null, why: self.why ?? null, stage: b.requirementStage(self), proposal: isProposal(self), up: upOf(b, self, h.parents) }
    : { key: tagKey(tag), kind: 'tag', tag, title: b.series.get(tag)?.title ?? null, state: b.tagState(tag), up: b.tagAncestors(tag).slice().reverse().map((t) => ({ key: tagKey(t), tag: t })) };
  const here = h.prunedUnder(key);
  const above = (self ? b.pruningsReaching(self) : h.inForce.filter((p) => p.on.startsWith('tag:') && b.tagAncestors(tag).includes(p.on.slice(4)))).filter((p) => !here.includes(p));
  const reqs = list.filter((c) => c.kind === 'requirement').sort((x, y) => (x.id === key ? -1 : y.id === key ? 1 : byRank(x, y)));
  const openCards = list.filter((c) => c.kind !== 'requirement' && h.open(c));
  const nos = new Set(list.map((c) => c.id));
  const probes = [...b.probes.values()].filter((p) => !p.retired && guardCards(p).some((id) => nos.has(id)));
  const withdrawn = reqs.filter((c) => b.requirementStage(c) !== 'pruned');
  return {
    ...head,
    cards: { all: list.filter((c) => c.kind !== 'requirement').length, done: list.filter((c) => c.kind !== 'requirement' && b.isDone(c)).length, open: openCards.length },
    waits: h.waitsIn(key, list).map(waitJson),
    prunings: here.map((p) => pruningOut(b, p)),
    above: above.map((p) => pruningOut(b, p)),
    defects: list.filter(h.defect).sort(byRank).map((c) => defectRow(b, c)),
    requirements: reqs.map((c) => reqRow(b, c)),
    places: self ? placesOf(ctx, self) : null,
    ...(self && b.siftsOn(self.id).length ? { sifted: siftedJson(b, self.id) } : {}),
    impact: {
      requirements: withdrawn.length, requirementNos: withdrawn.map((c) => c.no),
      inWork: openCards.filter((c) => b.inOpenBatch(c)).length, waiting: openCards.filter((c) => !b.inOpenBatch(c)).length, cardNos: openCards.map((c) => c.no),
      checks: probes.length,
      already: here.some((p) => p.branch) || (self ? b.prunedBy(self).length > 0 : false),
    },
  };
}

function upOf(b, card, parents) {
  const chain = [];
  const seen = new Set();
  for (let c = card; c && !seen.has(c.id);) {
    seen.add(c.id);
    const ps = parents.get(c.id) ?? [];
    if (ps.length) {
      chain.unshift({ key: String(ps[0].no), no: ps[0].no, title: ps[0].title });
      c = ps[0];
      continue;
    }
    const t = c.tags[0];
    if (t) for (const x of [t, ...b.tagAncestors(t)]) chain.unshift({ key: tagKey(x), tag: x });
    break;
  }
  return chain;
}

function topJson(ctx, h) {
  const b = ctx.board();
  return {
    key: '', kind: 'top',
    waits: h.waits.map(waitJson),
    prunings: h.inForce.map((p) => pruningOut(b, p)),
    defects: h.cards.filter(h.defect).sort(byRank).map((c) => defectRow(b, c)),
  };
}
