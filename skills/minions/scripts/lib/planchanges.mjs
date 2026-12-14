import { fold, byRank, agreedText } from './state.mjs';
import { lineDiff } from './util.mjs';

const DIFF_LINES = 40;
const SHAPING = ['card.add', 'card.edit', 'card.accept', 'card.consider', 'card.mark', 'card.rank', 'card.priority', 'card.return', 'card.agree', 'tag'];
const AWAY = ['parked', 'dropped'];
const WORD = { ideas: 'idea', considering: 'being considered', agreed: 'agreed', ready: 'ready', owner: 'ready', doing: 'in work', checking: 'checking', done: 'done', delivered: 'delivered', parked: 'put away', dropped: 'dropped' };
export function planWord(b, c) {
  const col = b.column(c);
  if (col === 'agreed' && b.requirementState(c).changed) return 'changed since agreed';
  if (col === 'owner' && !c.accepted) return 'idea';
  return WORD[col] ?? col;
}

const nos = (b, ids) => b.cardsOf(ids).map((c) => c.no);
const reqs = (b, c) => b.cardsOf(c.from_cards).filter((x) => x.kind === 'requirement' && x.id !== c.id).map((x) => x.no);

const OTHER = { config: 'settings', decision: 'rules', engine: 'engine' };

// The cards as the owner last saw them: the record folded up to his last `seen` from the board, or up to `init` when he has none yet.
// Folding the record up to that moment took up to a second on a long board, and the page builds its state again at every change:
// what the comparison needs of each card is kept for as long as the events up to the moment stay the same. A whole folded board
// with its events would hold over 100 MB on a long board.
const baselines = [];
const KEEP = 4;

function snapshot(was) {
  const cards = new Map();
  for (const c of was.cards.values()) {
    cards.set(c.id, {
      id: c.id,
      no: c.no,
      rank: c.rank,
      priority: c.priority ?? null,
      title: c.title,
      plain: c.plain ?? null,
      criteria: c.criteria.map((x) => ({ by: x.by, check: x.check, text: x.text })),
      doc: c.doc ?? null,
      tags: [...c.tags],
      returns: c.returns.length,
      considered: !!c.considered,
      accepted: !!c.accepted,
      reqs: reqs(was, c),
      after: nos(was, c.after),
      column: was.column(c),
      word: planWord(was, c),
    });
  }
  return { cards };
}

function baseline(b) {
  const upTo = b.since.n;
  const events = b.events.filter((e) => e.n <= upTo);
  let h = 0x811c9dc5;
  for (const e of events) for (let i = 0; i < e.id.length; i++) h = Math.imul(h ^ e.id.charCodeAt(i), 0x01000193);
  const key = `${upTo}:${events.length}:${h >>> 0}`;
  let hit = baselines.find((x) => x.key === key);
  if (!hit) {
    hit = { key, was: snapshot(fold(events)) };
    baselines.unshift(hit);
    baselines.length = Math.min(baselines.length, KEEP);
  }
  return { upTo, was: hit.was };
}

const ENDS = ['batch.land', 'batch.cancel', 'batch.revert'];
const TEXT = ['title', 'plain', 'criteria', 'doc'];

// The card's words as the plan has them: the baseline with every edit since applied, except what the worker of its open
// batch wrote, such as the document a report hands in.
function planned(c0, sets = []) {
  const out = { title: c0.title, plain: c0.plain ?? null, criteria: c0.criteria, doc: c0.doc ?? null };
  for (const set of sets) for (const k of TEXT) if (k in set) out[k] = k === 'criteria' ? (Array.isArray(set[k]) ? set[k] : []) : set[k];
  return out;
}

function touched(e) {
  if (e.do === 'card.add') return [e.id];
  if (e.do === 'tag') return null;
  return [e.card, ...(e.cards ?? [])].filter(Boolean);
}

const crit = (c) => c.criteria.map((x) => `[${x.by}${x.by === 'run' && x.check ? `:${x.check}` : ''}] ${x.text}`);
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

function orderMoves(was, now, common) {
  const kept = common.filter((id) => was.cards.get(id).rank === now.cards.get(id).rank);
  const keptSet = new Set(kept);
  const ahead = (b, id) => {
    const c = b.cards.get(id);
    return kept.filter((k) => k !== id && byRank(b.cards.get(k), c) < 0).length;
  };
  const out = new Map();
  for (const id of common) {
    if (keptSet.has(id)) continue;
    const before = ahead(was, id);
    if (before === ahead(now, id)) continue;
    const prev = kept.map((k) => was.cards.get(k)).filter((k) => byRank(k, was.cards.get(id)) < 0).sort(byRank).pop();
    out.set(id, prev ? { after: prev.no } : { first: true });
  }
  return out;
}

function stateWords(now, c0, c1, agreedAgain) {
  const col0 = c0.column;
  const col1 = now.column(c1);
  const out = [];
  if (c1.returns.length > c0.returns) out.push('returned');
  if (!c0.considered && c1.considered) out.push('taken into consideration');
  if (!c0.accepted && c1.accepted) {
    const ownTaskFinished = c1.for === 'owner' && ['done', 'delivered'].includes(col1);
    if (!ownTaskFinished) out.push(c1.kind === 'requirement' ? 'agreed' : 'accepted');
  } else if (agreedAgain && c1.kind === 'requirement') out.push('agreed again');
  if (col1 === 'parked' && col0 !== 'parked') out.push('put away');
  if (AWAY.includes(col0) && !AWAY.includes(col1)) out.push('brought back');
  return out;
}

// What happened to the work since the same moment, beside the changes of the plan: the cards done and the batches that came back (10.2).
function happened(b, upTo) {
  const out = [];
  for (const c of b.cards.values()) {
    const d = c.landed ?? c.done;
    if (d && d.n > upTo && b.isDone(c)) out.push({ no: c.no, kind: 'done', n: d.n, at: d.at });
  }
  const back = new Map();
  for (const x of b.batches.values()) for (const f of x.backList ?? []) if (f.n > upTo) for (const id of x.cards) back.set(id, f);
  for (const [id, f] of back) {
    const c = b.cards.get(id);
    if (c) out.push({ no: c.no, kind: 'back', n: f.n, at: f.at });
  }
  return out.sort((x, y) => y.n - x.n);
}

// What changed in the shape of the plan since the moment of 4.1 (10.2): for each card the
// kinds of its changes and the earlier values. Going into work, landing and being done are not changes of the plan.
export function planChanges(b) {
  return b.m('planChanges', () => {
    const { upTo, was } = baseline(b);
    const last = new Map();
    const agreed = new Set();
    let lastTag = null;
    const working = new Map();
    const edits = new Map();
    for (const e of b.events) {
      let work = false;
      if (e.do === 'batch.open') for (const id of e.cards ?? []) working.set(id, new Set(b.batches.get(e.id)?.workers ?? [e.worker]));
      else if (ENDS.includes(e.do)) for (const id of b.batches.get(e.batch)?.cards ?? []) working.delete(id);
      else if (e.do === 'card.return') working.delete(e.card);
      else if (e.do === 'card.edit') work = !!working.get(e.card)?.has(e.by);
      if (e.n <= upTo || !SHAPING.includes(e.do) || work) continue;
      const ids = touched(e);
      if (!ids) lastTag = e;
      else for (const id of ids) last.set(id, e);
      if (e.do === 'card.agree') for (const id of e.cards ?? []) agreed.add(id);
      if (e.do === 'card.edit' && e.set) (edits.get(e.card) ?? edits.set(e.card, []).get(e.card)).push(e.set);
    }
    const common = [...b.cards.keys()].filter((id) => was.cards.has(id));
    const moved = orderMoves(was, b, common);
    const cards = [];
    for (const c1 of b.cards.values()) {
      const c0 = was.cards.get(c1.id);
      const col1 = b.column(c1);
      const kinds = [];
      const ch = { no: c1.no };
      if (!c0) kinds.push('new');
      else {
        const wasParts = {};
        const parts = [];
        const text = planned(c0, edits.get(c1.id));
        if (c0.title !== text.title) parts.push('title'), (wasParts.title = c0.title);
        if ((c0.plain ?? null) !== (text.plain ?? null)) parts.push('plain'), (wasParts.plain = c0.plain ?? null);
        if (!same(crit(c0), crit(text))) parts.push('criteria'), (wasParts.criteria = crit(c0));
        if ((c0.doc ?? null) !== (text.doc ?? null)) parts.push('doc'), (wasParts.doc = c0.doc ?? null);
        if (parts.length) {
          kinds.push('reworded');
          ch.reworded = parts;
          const diff = lineDiff(agreedText(c0), agreedText(text));
          ch.diff = diff.slice(0, DIFF_LINES);
          if (diff.length > DIFF_LINES) ch.more = diff.length - DIFF_LINES;
        }
        const moves = [];
        if (moved.has(c1.id) && c1.returns.length === c0.returns) moves.push('order'), (wasParts.place = moved.get(c1.id));
        if (!same([...c0.tags].sort(), [...c1.tags].sort())) moves.push('tags'), (wasParts.tags = c0.tags);
        if (!same(c0.reqs, reqs(b, c1))) moves.push('requirement'), (wasParts.requirement = c0.reqs);
        if (!same(c0.after, nos(b, c1.after))) moves.push('after'), (wasParts.after = c0.after);
        if (moves.length) kinds.push('moved'), (ch.moved = moves);
        const states = stateWords(b, c0, c1, agreed.has(c1.id));
        if (states.length) {
          kinds.push('state');
          ch.states = states;
          wasParts.word = c0.word;
        }
        if (Object.keys(wasParts).length) ch.was = wasParts;
      }
      if (col1 === 'dropped' && (!c0 || c0.column !== 'dropped')) kinds.push('dropped');
      if (col1 === 'parked' && !c0) kinds.push('state'), (ch.states = ['put away']);
      if (!kinds.length) continue;
      ch.kinds = kinds;
      if ((col1 === 'dropped' || col1 === 'parked') && (kinds.includes('dropped') || ch.states?.includes('put away'))) ch.struck = true;
      const e = last.get(c1.id) ?? lastTag ?? b.events.at(-1);
      ch.n = e.n;
      ch.at = e.at;
      cards.push(ch);
    }
    const counts = {};
    for (const c of cards) for (const k of c.kinds) counts[k] = (counts[k] ?? 0) + 1;
    const others = {};
    for (const e of b.ownerActs) {
      if (e.n <= upTo || e.do === 'seen' || SHAPING.includes(e.do)) continue;
      const k = OTHER[e.do] ?? 'other';
      others[k] = (others[k] ?? 0) + 1;
    }
    cards.sort((x, y) => y.n - x.n);
    return { since: b.since.at, start: !b.init || b.init.n > upTo, counts, others, cards, happened: happened(b, upTo) };
  });
}

