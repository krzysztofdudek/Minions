import { ownerItems, ownTasks, refCards, groundText } from './views.mjs';
import { enginePlan } from './live.mjs';
import { byRank } from './state.mjs';
import { pidAlive } from './util.mjs';
import { clockMs } from './clock.mjs';

// What the tree of Work reads (design 5.4 to 5.6): every tag with its parent and the counts through its branch, each card once,
// and every card with its state in words. The page draws these as they come and computes no reach, order or count of its own.

const WORD = { ideas: 'idea', considering: 'being considered', agreed: 'agreed', ready: 'ready', owner: 'ready', doing: 'in work', checking: 'checking', done: 'done', delivered: 'done', parked: 'put away', dropped: 'dropped' };
const CLOSED = ['done', 'delivered', 'parked', 'dropped'];
const STAGE = { doing: 0, checking: 1, ready: 2, owner: 2, agreed: 2, considering: 3, ideas: 4 };
const AGENT = { worker: 'in work', reviewer: 'in review', lead: 'the lead decides' };
const CHECKS = { green: 'checks passed', red: 'checks failed', pending: 'checks running' };

// what Waiting holds (design 4.1): work taken in that does not move, never an idea nobody took in
const TAKEN_IN = (c, col) => !['ideas', 'considering'].includes(col) && !(col === 'owner' && !c.accepted);

const minutes = (secs) => `${Math.max(0, Math.floor(secs / 60))} min`;
const prNo = (url) => (/\/(?:pull|pulls|pull-requests|pullrequest|merge_requests)\/(\d+)/i.exec(String(url ?? '')) ?? [])[1] ?? null;

function agentsAtWork(b) {
  const out = [];
  for (const a of b.agents.values()) {
    if (a.state !== 'running' || !pidAlive(a.pid)) continue;
    out.push({ agent: a, cards: refCards(b, a.ref).map((c) => c.id), secs: Math.round((clockMs() - Date.parse(a.at)) / 1000) });
  }
  return out;
}

function ownerWaits(ctx, b) {
  const out = new Map();
  const put = (no, text) => { if (no != null && !out.has(no)) out.set(no, text); };
  for (const it of ownerItems(ctx)) {
    if (it.kind === 'question') {
      if (it.tick != null) put(it.tick, 'your tick');
      else for (const no of it.cards ?? []) put(no, `your answer to ${it.label}`);
    } else if (it.kind === 'idea') put(it.card, 'idea · yours to accept');
    else if (it.kind === 'merge') for (const no of it.cards ?? []) put(no, `your merge of ${it.label}`);
    else if (it.kind === 'reprove') put(it.card, `to re-prove · waits for ${it.waitsFor}`);
  }
  for (const t of b.ownerTicksWaiting()) if (t.card) put(t.card.no, 'your tick');
  for (const t of ownTasks(b)) put(t.card.no, t.proposed ? 'your task · yours to take' : 'your task');
  return out;
}

function waitedBy(b) {
  const by = new Map();
  for (const c of b.cards.values()) {
    if (CLOSED.includes(b.column(c))) continue;
    for (const id of c.after) (by.get(id) ?? by.set(id, []).get(id)).push(c.id);
  }
  return (id) => {
    const seen = new Set();
    const next = [id];
    while (next.length) for (const x of by.get(next.pop()) ?? []) if (!seen.has(x) && x !== id) { seen.add(x); next.push(x); }
    return seen.size;
  };
}

function nextWaits(ctx) {
  const out = new Map();
  try {
    for (const x of enginePlan(ctx)) if (x.waits && (x.kind === 'worker' || (x.kind === 'dispatch' && /free slot/.test(x.waits)))) for (const no of x.cards) if (!out.has(no)) out.set(no, x.waits);
  } catch { /* a board the engine cannot plan for shows no next */ }
  return out;
}

function stateOf(b, c, col, cx) {
  if (col === 'dropped' || col === 'parked' || col === 'done' || col === 'delivered') return { text: WORD[col], tone: col === 'done' || col === 'delivered' ? 'done' : 'plain' };
  const ag = cx.agentOn.get(c.id);
  if (ag) return { text: `${AGENT[ag.agent.role] ?? 'in work'} · ${minutes(ag.secs)}`, tone: 'work', agent: `A${ag.agent.no}` };
  const batch = cx.batchOf.get(c.id);
  if (batch?.state === 'back') return { text: `came back · attempt ${Math.max(1, b.attemptsUsed(batch))} of ${b.config.get('attempts')}`, tone: 'back' };
  const own = cx.owner.get(c.no);
  if (own) return { text: own, tone: 'owner', ...(TAKEN_IN(c, col) ? { wait: 'owner' } : {}) };
  if (batch?.pr?.url) {
    const gates = b.lastLook(batch)?.gates;
    return { text: `in pull request${prNo(batch.pr.url) ? ` #${prNo(batch.pr.url)}` : ''}${gates && CHECKS[gates] ? ` · ${CHECKS[gates]}` : ''}`, tone: 'plain' };
  }
  const word = col === 'agreed' && b.requirementState(c).changed ? 'changed since agreed' : col === 'owner' && !c.accepted ? 'idea' : WORD[col] ?? col;
  const next = cx.next.get(c.no);
  if (next && col === 'ready') return { text: `next · waits for ${next}`, tone: 'plain', ...(/free slot/.test(next) ? { wait: 'slot' } : {}) };
  const hold = b.holdingBack(c)[0];
  const taken = TAKEN_IN(c, col);
  if (hold?.kind === 'after') return { text: `${word} · waits for card ${hold.card.no}`, tone: 'plain', ...(taken ? { wait: 'card' } : {}) };
  if (hold?.kind === 'question') return { text: `${word} · waits for the answer to Q${hold.question.no}`, tone: 'plain', ...(taken && hold.question.to === 'outside' ? { wait: 'outside' } : {}) };
  return { text: word, tone: 'plain' };
}

function countsOf(b, cards, cx) {
  const live = cards.filter((c) => c.mark !== 'dropped');
  const open = live.filter((c) => !CLOSED.includes(b.column(c)));
  const ids = new Set(cards.map((c) => c.id));
  const agents = cx.atWork.filter((x) => x.cards.some((id) => ids.has(id))).length;
  const back = new Set(open.map((c) => cx.batchOf.get(c.id)).filter((x) => x?.state === 'back')).size;
  return { all: live.length, done: live.filter((c) => b.isDone(c)).length, left: open.length, owner: open.filter((c) => cx.owner.has(c.no)).length, back, work: agents };
}

export function treeJson(ctx) {
  const b = ctx.board();
  const atWork = agentsAtWork(b);
  const agentOn = new Map();
  for (const x of atWork) for (const id of x.cards) if (!agentOn.has(id) || agentOn.get(id).agent.n < x.agent.n) agentOn.set(id, x);
  const batchOf = new Map();
  for (const x of b.openBatches()) for (const id of x.active) batchOf.set(id, x);
  const cx = { atWork, agentOn, batchOf, owner: ownerWaits(ctx, b), next: nextWaits(ctx) };
  const holds = waitedBy(b);
  const all = [...b.cards.values()];
  const rank = new Map(b.wholeOrder().map((c, i) => [c.id, i]));
  const order = all.filter((c) => !CLOSED.includes(b.column(c)))
    .sort((x, y) => (STAGE[b.column(x)] ?? 5) - (STAGE[b.column(y)] ?? 5) || (rank.get(x.id) ?? 1e9) - (rank.get(y.id) ?? 1e9) || byRank(x, y));
  const first = new Map(order.map((c, i) => [c.id, i]));
  const tags = b.seriesTags().map((tag) => {
    const s = b.series.get(tag);
    const cards = b.tagCards(tag);
    const firsts = cards.map((c) => first.get(c.id)).filter((x) => x != null);
    return { tag, parent: b.tagParent(tag), title: s?.title ?? null, state: b.tagState(tag), ...countsOf(b, cards, cx), first: firsts.length ? Math.min(...firsts) : null };
  });
  tags.sort((x, y) => (x.first == null) - (y.first == null) || (x.first ?? 0) - (y.first ?? 0) || x.tag.localeCompare(y.tag, 'en', { numeric: true }));
  const cards = {};
  for (const c of all) {
    const col = b.column(c);
    const st = stateOf(b, c, col, cx);
    const n = CLOSED.includes(col) ? 0 : holds(c.id);
    cards[c.no] = { ...st, ...(n >= 2 ? { holds: n } : {}) };
  }
  return { tags: tags.map(({ first: _f, ...t }) => t), order: order.map((c) => c.no), cards };
}

// The rules on the tree: where each hangs, nearest first on the page, widest first here as a brief prints them.
const ROLES = ['worker', 'reviewer', 'lead'];
const ONLY = { worker: 'workers only', reviewer: 'reviewers only', lead: 'the lead only' };

function fromOf(b, d) {
  const { filters } = b.decisionReach(d);
  const of = (k) => filters.filter((f) => f.startsWith(k + ':')).map((f) => f.slice(k.length + 1));
  if (of('card').length) return { from: 'On this card' };
  const tags = of('tag').sort((x, y) => b.tagAncestors(y).length - b.tagAncestors(x).length);
  if (tags.length) return { from: `From ${tags[0]}`, tag: tags[0] };
  const areas = of('area');
  if (areas.length) return { from: `From area ${areas[0]}`, area: areas[0] };
  return { from: 'Everywhere' };
}

export function ruleJson(b, d, among, extra = {}) {
  const r = b.decisionReach(d);
  const kinds = r.roles.includes('all') ? [] : r.roles.filter((x) => ONLY[x]).map((x) => ONLY[x]);
  return {
    label: `D${d.no}`, text: d.text, by: d.by, words: d.words ?? null, via: d.via ?? null, at: d.at, boundary: !!d.boundary,
    ...fromOf(b, d), where: groundText(b, d).replace(/^\[|\]$/g, '') || 'everywhere', kinds,
    over: (d.over ?? []).filter((id) => among.has(id)).map((id) => b.label(id)),
    gives: [...among].filter((id) => (b.decisions.get(id)?.over ?? []).includes(d.id)).map((id) => b.label(id)),
    ...extra,
  };
}

function listJson(b, list, extra = () => ({})) {
  const among = new Set(list.map((d) => d.id));
  const sorted = b.widestFirst(list);
  return { boundaries: sorted.filter((d) => d.boundary).map((d) => ruleJson(b, d, among, extra(d))), rules: sorted.filter((d) => !d.boundary).map((d) => ruleJson(b, d, among, extra(d))) };
}

export function cardRules(b, card) {
  if (b.isDone(card)) {
    const built = [...b.batches.values()].filter((x) => x.built && x.cards.includes(card.id)).sort((x, y) => x.n - y.n).pop();
    const list = (built?.built.decisions ?? []).map((id) => b.decisions.get(id)).filter(Boolean);
    return { built: true, batch: built ? b.label(built.id) : null, ...listJson(b, list, (d) => (b.decisionInForce(d) ? {} : { ended: true })) };
  }
  const list = b.decisionsInForce().filter((d) => !b.decisionReach(d).once && ROLES.some((r) => b.reaches(d, r, [card])));
  return { built: false, ...listJson(b, list) };
}

export function tagRules(b, tag) {
  const above = new Set(b.tagAncestors(tag));
  const below = new Set([...b.tagSubtree(tag)].filter((t) => t !== tag));
  const cards = b.tagCards(tag).filter((c) => c.mark !== 'dropped');
  const live = b.decisionsInForce().filter((d) => !b.decisionReach(d).once);
  const tagsOf = (d) => b.decisionReach(d).filters.filter((f) => f.startsWith('tag:')).map((f) => f.slice(4));
  const here = live.filter((d) => tagsOf(d).includes(tag));
  const hereIds = new Set(here.map((d) => d.id));
  const fromAbove = live.filter((d) => {
    if (hereIds.has(d.id)) return false;
    const { filters } = b.decisionReach(d);
    if (!filters.length) return true;
    return filters.every((f) => f.startsWith('tag:')) && tagsOf(d).some((t) => above.has(t));
  });
  const aboveIds = new Set(fromAbove.map((d) => d.id));
  const rest = live.filter((d) => !hereIds.has(d.id) && !aboveIds.has(d.id));
  const onBranches = rest.filter((d) => tagsOf(d).some((t) => below.has(t))).length;
  const onCards = rest.filter((d) => b.decisionReach(d).filters.some((f) => f.startsWith('card:')) && cards.some((c) => b.cardMeets(d, c))).length;
  const byArea = rest.filter((d) => {
    const { filters } = b.decisionReach(d);
    return filters.some((f) => f.startsWith('area:')) && !filters.some((f) => f.startsWith('card:')) && !tagsOf(d).some((t) => below.has(t)) && cards.some((c) => b.cardMeets(d, c));
  }).length;
  const h = listJson(b, here);
  const a = listJson(b, fromAbove);
  return { here: [...h.boundaries, ...h.rules], above: { boundaries: a.boundaries, rules: a.rules }, below: { branches: onBranches, cards: onCards, areas: byArea } };
}

// What Rules reads (design 7): where each rule hangs, whom it reaches now, what it holds over, why it ended and what changed
// since the owner last looked. The page places the rows by these and computes no reach of its own.
const KIND_OF = (roles) => (roles.includes('all') ? [] : roles.filter((x) => ROLES.includes(x)));
const CARD_GONE = { done: 'done', delivered: 'done', dropped: 'dropped', parked: 'put away' };

function hangOf(b, d) {
  const { roles, filters } = b.decisionReach(d);
  const of = (k) => filters.filter((f) => f.startsWith(k + ':')).map((f) => f.slice(k.length + 1));
  const cards = of('card').flatMap((v) => b.cardsOf(v.split(','))).map((c) => c.no);
  const tags = of('tag');
  const areas = of('area');
  const hang = d.boundary ? 'boundary' : cards.length ? 'card' : tags.length ? 'tag' : areas.length ? 'area' : 'all';
  return { hang, tags, areas, cards, kinds: d.boundary ? [] : KIND_OF(roles) };
}

function endedWhy(b, d) {
  if (d.ended) {
    const by = b.decisions.get(d.ended.by);
    return { why: `${by && b.decisionReach(by).once ? 'ended' : 'replaced'} by ${b.label(d.ended.by)}`, work: false, kind: by && b.decisionReach(by).once ? 'ended' : 'replaced', n: d.ended.n };
  }
  const closed = ((d.given ?? d).scope ?? []).filter((f) => f.startsWith('tag:')).map((f) => b.closedAbove(f.slice(4))).find(Boolean);
  if (closed) return { why: `${closed} closed`, work: true };
  if (String(d.until ?? '').startsWith('tag:') && b.tagInClosedBranch(d.until.slice(4))) return { why: `${b.closedAbove(d.until.slice(4))} closed`, work: true };
  const day = b.endDate(d);
  if (day) return { why: `its day ${day} passed`, work: false };
  const c = d.until ? b.cards.get(d.until) : null;
  if (c) return { why: `card ${c.no} is ${CARD_GONE[b.column(c)] ?? 'closed'}`, work: true };
  return null;
}

function cardsGone(b, d) {
  const { filters } = b.decisionReach(d);
  const ids = filters.filter((f) => f.startsWith('card:')).flatMap((f) => f.slice(5).split(','));
  if (!ids.length || filters.some((f) => !f.startsWith('card:'))) return null;
  const cards = b.cardsOf(ids);
  if (!cards.length || cards.some((c) => !CARD_GONE[b.column(c)])) return null;
  const words = [...new Set(cards.map((c) => CARD_GONE[b.column(c)]))];
  return `${cards.length === 1 ? 'card' : 'cards'} ${cards.map((c) => c.no).join(', ')} ${cards.length === 1 ? 'is' : 'are'} ${words.join(' or ')}`;
}

function changeOf(b, d, upTo, end) {
  if (end && end.n > upTo) return { kind: end.kind, by: end.why.split(' by ')[1], at: b.events.find((e) => e.n === end.n)?.at ?? null };
  if (d.n > upTo) return { kind: 'new', at: d.at, by: d.by, replaces: (d.replaces ?? []).map((id) => b.label(id)) };
  const since = (d.narrowed ?? []).filter((x) => x.n > upTo);
  const last = since.at(-1);
  if (!last || last.back || last.by === 'owner') return null;
  const before = groundText(b, { ...d, scope: since[0].from, meets: since[0].meetsFrom }).replace(/^\[|\]$/g, '') || 'everywhere';
  return { kind: 'narrowed', at: last.at, by: last.by, before };
}

export function rulesView(b) {
  const upTo = b.since.n;
  const open = [...b.cards.values()].filter((c) => !CLOSED.includes(b.column(c)));
  const agents = agentsAtWork(b).map((x) => ({ label: `A${x.agent.no}`, role: x.agent.role, cards: b.cardsOf(x.cards) }));
  const among = new Set(b.decisionsInForce().map((d) => d.id));
  const facts = (d, end) => {
    const reached = end ? [] : open.filter((c) => ROLES.some((r) => b.reaches(d, r, [c])));
    const nos = new Set(reached.map((c) => c.no));
    const at = end ? [] : agents.filter((a) => a.cards.some((c) => nos.has(c.no)) && b.reaches(d, a.role, a.cards));
    const gives = [...among].map((id) => b.decisions.get(id)).filter((x) => (x.over ?? []).includes(d.id)).map((x) => ({ label: b.label(x.id), where: groundText(b, x).replace(/^\[|\]$/g, '') || 'everywhere' }));
    return {
      ...hangOf(b, d), where: groundText(b, d).replace(/^\[|\]$/g, '') || 'everywhere',
      over: (d.over ?? []).map((id) => b.label(id)), givesTo: gives,
      reached: { cards: reached.map((c) => c.no), agents: at.map((a) => a.label) },
      ended: end ? end.why : null, endedWithWork: !!end?.work,
      change: changeOf(b, d, upTo, end),
    };
  };
  const live = new Map();
  for (const d of b.decisionsInForce()) {
    if (b.decisionReach(d).once) continue;
    const gone = cardsGone(b, d);
    live.set(d.id, facts(d, gone ? { why: gone, work: true } : null));
  }
  const ended = [];
  for (const d of b.decisions.values()) {
    if (among.has(d.id) || b.decisionReach(d).once) continue;
    const end = endedWhy(b, d);
    if (!end) continue;
    const f = facts(d, end);
    if (!f.endedWithWork && !f.change) continue;
    ended.push({ label: `D${d.no}`, text: d.text, boundary: !!d.boundary, by: d.by, words: d.words ?? null, via: d.via ?? null, at: d.at, ...f });
  }
  return { live, ended };
}
