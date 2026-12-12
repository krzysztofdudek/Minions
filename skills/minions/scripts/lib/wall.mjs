import { treeIndex, homeOf, grown, agentCards, runCards, wentRed, proofKind } from './tree.mjs';
import { pidAlive } from './util.mjs';
import { handedOut, holderName } from './moves.mjs';
import { clockMs } from './clock.mjs';
import { PERIODS } from './tree.mjs';
import { criterionText } from './input.mjs';
import { linesText } from './sources.mjs';

const OPEN = new Set(['ideas', 'considering', 'ready', 'doing', 'checking']);
const HISTORY = 30;

// What the wall of the board page reads beside the branches' counts: for each branch of the requirement tree (a top branch, a branch under it,
// and 'none' for cards with no place) the cards it lists, and one line for every card it names. Read only: nothing here is recorded.
export function wallJson(b, { waiting = [] } = {}) {
  const { tops, subs, at } = treeIndex(b);
  const keysOf = (card) => {
    const h = homeOf(b, card);
    return h ? [String(b.cards.get(h.top).no), ...(h.sub ? [String(b.cards.get(h.sub).no)] : [])] : ['none'];
  };
  const blank = () => ({ wait: [], live: [], red: [], faults: [], ready: [], done: 0, dropped: 0, away: 0, history: [], rules: [], pruned: [], reqs: [] });
  const places = Object.fromEntries([...tops, ...subs].map((c) => [String(c.no), blank()]));
  places.none = blank();
  const named = new Set();
  const put = (card, fn) => { for (const k of keysOf(card)) fn(places[k]); named.add(card.id); };
  const past = [];
  for (const c of b.cards.values()) {
    const col = b.column(c);
    if (c.kind === 'defect' && OPEN.has(col)) put(c, (p) => p.faults.push(c.no));
    if (col === 'ready' && c.kind !== 'requirement') put(c, (p) => p.ready.push(c.no));
    if (b.isDone(c) && c.kind !== 'requirement') { put(c, (p) => p.done++); past.push([(c.landed ?? c.done)?.at ?? c.at, c]); }
    else if (c.mark === 'dropped') { put(c, (p) => p.dropped++); past.push([c.at, c]); }
    else if (col === 'parked') { put(c, (p) => p.away++); past.push([c.at, c]); }
  }
  for (const [, c] of past.sort((x, y) => String(y[0]).localeCompare(String(x[0])))) for (const k of keysOf(c)) if (places[k].history.length < HISTORY) places[k].history.push(c.no);
  for (const w of waiting) {
    const cards = [...new Set((w.cards ?? []).map((no) => b.find('card', no)).filter(Boolean))];
    const seen = new Set();
    for (const c of cards) for (const k of keysOf(c)) if (!seen.has(k)) { seen.add(k); places[k].wait.push({ name: w.name, kind: w.kind, card: c.no, title: w.title }); named.add(c.id); }
  }
  for (const a of b.agents.values()) {
    if (a.state !== 'running' || !pidAlive(a.pid)) continue;
    const cards = agentCards(b, a).map((id) => b.cards.get(id)).filter(Boolean);
    const seen = new Set();
    for (const c of cards) for (const k of keysOf(c)) if (!seen.has(k)) { seen.add(k); places[k].live.push({ agent: `A${a.no}`, role: a.role, model: a.model ?? null, since: a.at, card: c.no, on: b.label(a.ref) }); named.add(c.id); }
  }
  for (const x of handedOut(b)) {
    const seen = new Set();
    for (const c of b.cardsOf(x.active)) for (const k of keysOf(c)) if (!seen.has(k)) { seen.add(k); places[k].live.push({ agent: b.label(x), role: 'worker', model: x.model ?? null, since: x.at, card: c.no, on: b.label(x), session: holderName(b, x) }); named.add(c.id); }
  }
  for (const c of b.cards.values()) {
    if (!c.carried || b.column(c) !== 'doing' || b.inOpenBatch(c)) continue;
    for (const k of keysOf(c)) places[k].live.push({ agent: `card ${c.no}`, role: 'worker', model: null, since: c.carried.at, card: c.no, on: null, carrier: c.carried.carrier });
    named.add(c.id);
  }
  for (const r of b.runs.values()) {
    if (!wentRed(r) || !r.probe) continue;
    const probe = b.probes.get(r.probe);
    if (!probe || probe.retired) continue;
    const cards = runCards(b, r).map((id) => b.cards.get(id)).filter(Boolean);
    const seen = new Set();
    for (const c of cards) for (const k of keysOf(c)) if (!seen.has(k)) { seen.add(k); places[k].red.push({ probe: b.label(probe), card: c.no, at: r.endAt ?? r.at }); named.add(c.id); }
  }
  for (const d of b.decisionsInForce()) {
    const cards = (d.scope ?? []).filter((s) => s.startsWith('card:')).flatMap((s) => b.cardsOf(s.slice(5).split(',')));
    const seen = new Set();
    for (const c of cards) for (const k of keysOf(c)) if (!seen.has(k)) { seen.add(k); places[k].rules.push({ label: b.label(d), text: d.text, words: d.words ?? null, owner: d.by === 'owner' }); }
  }
  for (const p of b.prunings.values()) {
    if (!b.pruningInForce(p) || !p.on) continue;
    const c = b.cards.get(p.on);
    if (c) put(c, (x) => x.pruned.push({ label: b.label(p), what: p.what, why: p.why ?? null, words: p.words ?? null }));
  }
  const proofs = new Map();
  for (const [id, x] of at) {
    const r = b.cards.get(id);
    const row = proofRow(b, r);
    proofs.set(id, row);
    places[String(b.cards.get(x.sub ?? x.top).no)].reqs.push(row);
    named.add(id);
  }
  const grew = grewRows(b, keysOf);
  for (const rows of Object.values(grew)) for (const r of rows) named.add(b.find('card', r.no)?.id);
  for (const p of Object.values(places)) for (const k of ['faults', 'ready', 'history']) for (const no of p[k]) named.add(b.find('card', no)?.id);
  const cards = {};
  for (const id of named) {
    const c = b.cards.get(id);
    if (!c) continue;
    const h = homeOf(b, c);
    cards[c.no] = { title: c.title, plain: c.plain ?? null, kind: c.kind, column: b.column(c), by: c.by, at: c.at, grown: grown(b, c), from: b.cameFrom(c).map((x) => x.no), to: b.ledTo(c).map((x) => x.no), home: h ? { top: b.cards.get(h.top).no, sub: h.sub ? b.cards.get(h.sub).no : null, by: h.by } : null };
    if (c.kind === 'requirement') {
      const { no, ...proof } = proofs.get(id) ?? proofRow(b, c);
      Object.assign(cards[c.no], { why: c.why ?? null, proof, criteria: (c.criteria ?? []).map((x) => criterionText(x)), sources: (c.quotes ?? []).map((q) => ({ ref: q.ref, lines: q.lines?.length ? linesText(q.lines) : null })) });
    }
  }
  return { places, cards, grew, kin: kinOf(b) };
}

function proofRow(b, r) {
  const s = b.requirementState(r);
  return { no: r.no, proof: proofKind(b, r), day: s.deliveredAt?.at ? String(s.deliveredAt.at).slice(0, 10) : null, commit: s.deliveredAt?.commit ? String(s.deliveredAt.commit).slice(0, 7) : null, since: s.reprove?.batch ? b.label(s.reprove.batch) : null };
}

const GREW = 30;

// the cards grown from this one, through cards that themselves grew from it
function grownFrom(b, c) {
  const seen = new Set();
  for (let level = b.ledTo(c).filter((x) => grown(b, x)); level.length;) {
    const next = [];
    for (const x of level) if (x.id !== c.id && !seen.has(x.id)) { seen.add(x.id); next.push(...b.ledTo(x).filter((y) => grown(b, y))); }
    level = next;
  }
  return seen;
}

// the cards ordered from nothing that the most grew from, for each period: the agent time of everything that grew from them in it, and how many of those cards were new or worked in it;
// each branch keeps its own first rows, so a branch's ranking is the rows that name it
function grewRows(b, keysOf) {
  const now = clockMs();
  const from = Object.fromEntries(Object.entries(PERIODS).map(([k, ms]) => [k, ms == null ? -Infinity : now - ms]));
  const secs = new Map();
  for (const a of b.agents.values()) {
    if (!a.secs || !a.endAt) continue;
    const cards = agentCards(b, a).filter((id) => b.cards.has(id));
    const t = Date.parse(a.endAt);
    for (const id of cards) {
      const x = secs.get(id) ?? { day: 0, week: 0, all: 0 };
      for (const k of Object.keys(PERIODS)) if (t >= from[k]) x[k] += a.secs / cards.length;
      secs.set(id, x);
    }
  }
  const out = Object.fromEntries(Object.keys(PERIODS).map((k) => [k, []]));
  for (const c of b.cards.values()) {
    if (c.kind === 'requirement' || grown(b, c) || !b.ledTo(c).length) continue;
    const family = grownFrom(b, c);
    if (!family.size) continue;
    for (const k of Object.keys(PERIODS)) {
      let s = 0;
      let n = 0;
      for (const id of family) {
        const t = secs.get(id)?.[k] ?? 0;
        s += t;
        if (t > 0 || Date.parse(b.cards.get(id).at) >= from[k]) n++;
      }
      if (n > 0) out[k].push({ no: c.no, secs: Math.round(s), n, places: keysOf(c) });
    }
  }
  for (const k of Object.keys(out)) {
    const rows = out[k].sort((x, y) => y.secs - x.secs || y.n - x.n || x.no - y.no);
    const kept = new Map();
    const firsts = new Map();
    for (const r of rows) {
      let keep = kept.size < GREW;
      for (const p of r.places) if ((firsts.get(p) ?? 0) < GREW) { firsts.set(p, (firsts.get(p) ?? 0) + 1); keep = true; }
      if (keep) kept.set(r.no, r);
    }
    out[k] = [...kept.values()];
  }
  return out;
}

// for each card that others grew from, those cards with their state: the family the details of a card list
function kinOf(b) {
  const out = {};
  for (const c of b.cards.values()) {
    const kids = b.ledTo(c).filter((x) => grown(b, x));
    if (kids.length) out[c.no] = kids.map((x) => [x.no, b.column(x)]);
  }
  return out;
}
