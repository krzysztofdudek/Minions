import { PLANNED, SHAPING, agreedText, byRank } from './state.mjs';
import { lineDiff, plural } from './util.mjs';

const DIFF_LINES = 40;
const AWAY = ['parked', 'dropped'];
const WORD = { ideas: 'idea', agreed: 'agreed', ready: 'ready', owner: 'ready', doing: 'in work', checking: 'checking', done: 'done', delivered: 'delivered', parked: 'put away', dropped: 'dropped' };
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
// Folding the record up to that moment took up to a second on a long board, and a process may ask for it again at every change:
// what the comparison needs of each card is kept for as long as the events up to the moment stay the same. A whole folded board
// with its events would hold over 100 MB on a long board.
const baselines = [];
const KEEP = 4;

const textIn = (b, c) => ({
  title: c.title,
  plain: c.plain ?? null,
  criteria: c.criteria.map((x) => ({ by: x.by, check: x.check, text: x.text })),
  doc: c.doc ?? null,
  planned: c.planned ?? {},
  returns: c.returns.length,
  after: nos(b, c.after),
});

function snapshot(was) {
  const { past } = was;
  const cards = new Map();
  for (const c of was.cards.values()) {
    cards.set(c.id, {
      id: c.id,
      no: c.no,
      rank: c.rank,
      priority: c.priority ?? null,
      ...textIn(was, c),
      tags: [...c.tags],
      accepted: !!c.accepted,
      reqs: reqs(was, c),
      column: was.column(c),
      word: planWord(was, c),
      over: !!c.over,
      // of a card that had ended by then the board had a line, and its words are asked of the history when it has not ended now
      whole: c.over ? (b) => textIn(b, past.whole(c, b)) : null,
    });
  }
  return { cards };
}

function baseline(b) {
  const upTo = b.since.n;
  const { key, then } = b.pastUpTo(upTo);
  let hit = baselines.find((x) => x.key === key);
  if (!hit) {
    hit = { key, was: snapshot(then()) };
    baselines.unshift(hit);
    baselines.length = Math.min(baselines.length, KEEP);
  }
  return { upTo, was: hit.was };
}

const crit = (c) => (c.criteria ?? []).map((x) => `[${x.by}${x.by === 'run' && x.check ? `:${x.check}` : ''}] ${x.text}`);
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

// The card's words as the plan has them now, whatever act turned them. A part last written by the worker of its open batch,
// such as the document a report hands in, reads as the plan last set it.
function planned(c0, c1) {
  return Object.fromEntries(PLANNED.map((k) => {
    const mine = c1.planned ?? {};
    if (!Object.hasOwn(mine, k)) return [k, c1[k] ?? null];
    const before = Object.hasOwn(c0.planned, k) ? c0.planned : c0;
    return [k, (k === 'criteria' ? same(crit(before), crit(mine)) : before[k] === mine[k]) ? c0[k] : mine[k]];
  }));
}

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

function stateWords(c0, c1, col1, agreedAgain) {
  const col0 = c0.column;
  const out = [];
  if (c1.returns.length > c0.returns) out.push('returned');
  if (!c0.accepted && c1.accepted) {
    const ownTaskFinished = c1.for === 'owner' && ['done', 'delivered'].includes(col1);
    if (!ownTaskFinished) out.push(c1.kind === 'requirement' ? 'agreed' : 'accepted');
  } else if (agreedAgain && c1.kind === 'requirement') out.push('agreed again');
  if (col1 === 'parked' && col0 !== 'parked') out.push('put away');
  if (AWAY.includes(col0) && !AWAY.includes(col1)) out.push('brought back');
  return out;
}

// What changed in the shape of the plan since the moment of 4.1 (4.1): for each card the
// kinds of its changes and the earlier values. Going into work, landing and being done are not changes of the plan.
export function planChanges(b) {
  return b.m('planChanges', () => {
    const { upTo, was } = baseline(b);
    const { last, agreed, lastTag, late } = b.shapedSince(upTo);
    const common = [...b.cards.keys()].filter((id) => was.cards.has(id) && !was.cards.get(id).over && !b.cards.get(id).over);
    const moved = orderMoves(was, b, common);
    const cards = [];
    for (const card of b.cards.values()) {
      if (late.has(card.id) && !last.has(card.id)) continue;
      const then = was.cards.get(card.id);
      const c0 = then?.whole && !card.over ? { ...then, ...then.whole(b) } : then;
      const c1 = card.over && then && !then.over ? b.past.whole(card, b) : card;
      const col1 = b.column(card);
      const kinds = [];
      const ch = { no: c1.no };
      if (!c0) kinds.push('new');
      else {
        const wasParts = {};
        const parts = [];
        const text = planned(c0, c1);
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
        const states = stateWords(c0, c1, col1, agreed.has(c1.id));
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
      const e = last.get(c1.id) ?? lastTag ?? b;
      ch.n = e.n;
      ch.at = e.at;
      cards.push(ch);
    }
    const counts = {};
    for (const c of cards) for (const k of c.kinds) counts[k] = (counts[k] ?? 0) + 1;
    const others = {};
    for (const e of b.ownerActs) {
      if (!b.isSince(e) || SHAPING.includes(e.do)) continue;
      const k = OTHER[e.do] ?? 'other';
      others[k] = (others[k] ?? 0) + 1;
    }
    cards.sort((x, y) => y.n - x.n);
    return { since: b.since.at, start: !b.init || b.init.n > upTo, counts, others, cards };
  });
}


const KINDS = { new: 'new', reworded: 'reworded', moved: 'moved', state: 'state changed', dropped: 'dropped' };
const COUNTS = [['new', 'new', 'new'], ['reworded', 'reworded', 'reworded'], ['moved', 'moved', 'moved'], ['state', 'state changed', 'states changed'], ['dropped', 'dropped', 'dropped']];
const OTHERS = [['rules', 'rule', 'rules'], ['settings', 'setting', 'settings'], ['engine', 'act on the engine', 'acts on the engine'], ['other', 'other act', 'other acts']];
const PARTS = { title: 'title', plain: 'plain line', criteria: 'criteria', doc: 'document' };
const SEP = ' · ';

function marks(x) {
  const w = x.was ?? {};
  const moved = (x.moved ?? []).flatMap((m) => {
    if (m === 'order') return [w.place && w.place.after != null ? `was after card ${w.place.after}` : 'was first'];
    if (m === 'tags') return [(w.tags ?? []).length ? `tags were ${w.tags.join(', ')}` : 'had no tag'];
    if (m === 'requirement') return [(w.requirement ?? []).length ? `was cut from ${w.requirement.join(', ')}` : 'was cut from no requirement'];
    if (m === 'after') return [(w.after ?? []).length ? `waited for ${w.after.join(', ')}` : 'waited for no card'];
    return [];
  });
  return x.kinds.map((k) => {
    let t = KINDS[k];
    if (k === 'reworded') t += `: ${(x.reworded ?? []).map((p) => PARTS[p] ?? p).join(', ')}`;
    if (k === 'state') t = (x.states ?? []).join(', ') + (w.word ? ` · was ${w.word}` : '');
    if (k === 'moved') t += `: ${moved.join(', ')}`;
    return `[${t}]`;
  });
}

// What changed since the start of today as lines: how many of each kind, then each card with its marks and the changed lines of its words. `keep` picks the cards.
export function todayChanges(b, keep = () => true) {
  const ch = planChanges(b);
  const cards = ch.cards.filter((x) => keep(b.find('card', x.no)));
  const counts = {};
  for (const x of cards) for (const k of x.kinds) counts[k] = (counts[k] ?? 0) + 1;
  return { ...ch, cards, counts };
}

export function todayLines(b, ch) {
  const since = ch.start ? 'Since the board started' : 'Since the start of today';
  const counted = COUNTS.filter((k) => ch.counts[k[0]]).map((k) => `${ch.counts[k[0]]} ${ch.counts[k[0]] === 1 ? k[1] : k[2]}`);
  const out = [ch.cards.length ? `${since}: ${counted.join(SEP)}` : `Nothing in the plan changed. ${since}.`];
  const others = OTHERS.filter((k) => ch.others?.[k[0]]).map((k) => `${ch.others[k[0]]} ${ch.others[k[0]] === 1 ? k[1] : k[2]}`);
  if (others.length) out.push(`Also in your name since then: ${others.join(', ')}`);
  for (const x of ch.cards) {
    const c = b.find('card', x.no);
    out.push('', `${x.no} ${c.plain || c.title}${c.kind === 'requirement' ? ' (requirement)' : ''}${SEP}${marks(x).join(' ')}`);
    for (const l of x.diff ?? []) out.push(`    ${l}`);
    if (x.more) out.push(`    … ${plural(x.more, 'more changed line')}`);
  }
  return out;
}
