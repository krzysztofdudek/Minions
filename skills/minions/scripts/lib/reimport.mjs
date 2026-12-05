import crypto from 'node:crypto';
import { cardDoc, tagsAndRefs, DIFFICULTY_OF_TIER, IMPORTER } from './import.mjs';

const digest = (text) => crypto.createHash('sha256').update(text ?? '').digest('hex').slice(0, 16);
const minus = (a, b) => a.filter((x) => !b.includes(x));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const header = (doc, name) => new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*(.*)$`, 'm').exec(doc ?? '')?.[1].trim() ?? '';
const listed = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);

// What the loop says about an issue, kept on its card so that a later import tells a change in the loop from one made
// on the board.
export function snapshot(i, inLoop) {
  return {
    state: i.state, agreed: !!i.agreed, title: i.title, why: i.why ?? '', doc: digest(cardDoc(i)), kind: i.kind ?? '', tier: i.tier ?? '',
    tags: i.tags, after: i.after.map((no) => inLoop.get(no)).filter(Boolean), parent: inLoop.get(i.parent) ?? null, signOffs: i.ownerLines,
  };
}

// A card imported before the snapshot was kept: its first event holds what the loop said then, save for the state.
function asAdded(e, inLoop) {
  const origin = (v) => inLoop.get(Number(String(v).replace(/^#/, ''))) ?? null;
  return {
    state: null, agreed: e.by === 'owner', title: e.title, why: e.why ?? '', doc: digest(e.doc), kind: header(e.doc, 'Kind'), tier: header(e.doc, 'Tier'),
    tags: listed(header(e.doc, 'Tags')), after: listed(header(e.doc, 'After')).map(origin).filter(Boolean), parent: origin(header(e.doc, 'Parent')),
    signOffs: (e.criteria ?? []).filter((c) => c.by === 'owner').map((c) => c.text),
  };
}

function stateOnBoard(c) {
  if (c.mark === 'dropped') return 'dropped';
  if (c.done || c.landed) return 'done';
  return c.mark === 'deferred' ? 'parked' : 'open';
}

export function bringUpToDate(board, known, opts) {
  return known.map(({ i, card }) => update(board, i, card, opts)).filter(Boolean);
}

function update(board, i, card, { kinds, patterns, inLoop }) {
  const was = card.source ?? asAdded(card.addedAs, inLoop);
  const now = snapshot(i, inLoop);
  if (card.source && same(was, now)) return null;
  const u = { card, changed: [], left: [], waits: null, items: () => [] };
  if (board.inOpenBatch(card)) {
    if (!same({ ...was, state: was.state ?? now.state }, now)) u.waits = `it changed in the loop and a worker has it in B${board.batchOf(card).no}: import again when the batch is closed`;
    return u.waits ? u : null;
  }

  const set = {};
  const field = (name, key, held, before, after, value = after) => {
    if (before === after || held === after) return;
    if (held !== before) u.left.push(name);
    else {
      set[key] = value;
      u.changed.push(name);
    }
  };
  field('title', 'title', card.title, was.title, now.title);
  field('why', 'why', card.why ?? '', was.why, now.why, now.why || null);
  field('document', 'doc', digest(card.doc), was.doc, now.doc, cardDoc(i) ?? null);
  const kindOf = (k) => kinds[k.toLowerCase()] ?? 'task';
  if (was.kind !== now.kind) {
    if ([card.kind, kindOf(now.kind)].includes('requirement') && card.kind !== kindOf(now.kind)) u.left.push('kind');
    else field('kind', 'kind', card.kind, kindOf(was.kind), kindOf(now.kind));
  }
  const difficultyOf = (t) => DIFFICULTY_OF_TIER[t] ?? 'ordinary';
  field('difficulty', 'difficulty', card.difficulty, difficultyOf(was.tier), difficultyOf(now.tier));

  const gone = tagsAndRefs(minus(was.tags, now.tags), patterns);
  const came = tagsAndRefs(minus(now.tags, was.tags), patterns);
  const merged = (held, out, add) => [...new Set([...minus(held, out), ...add])];
  const tags = merged(card.tags, gone.tags, came.tags);
  if (!same(tags, card.tags)) {
    set.tags = tags;
    u.changed.push('tags');
  }
  const refs = merged(card.refs, gone.refs, came.refs);
  if (!same(refs, card.refs)) {
    set.refs = refs;
    u.changed.push('references');
  }

  const held = stateOnBoard(card);
  let to = null;
  if (was.state == null ? held === 'open' && now.state !== 'open' : was.state !== now.state && held !== now.state) {
    // Work the board landed itself is in the code, whatever the loop says now.
    if (was.state != null && (held !== was.state || card.landed)) u.left.push(`state (${now.state} in the loop)`);
    else to = now.state;
  }

  const closing = (to ?? held) === 'done';
  const lines = card.criteria.map((c) => c.text);
  const stale = card.criteria.filter((c) => c.by === 'owner' && (to === 'done' ? [...was.signOffs, ...now.signOffs] : minus(was.signOffs, now.signOffs)).includes(c.text));
  const added = closing ? [] : minus(to && held === 'done' ? now.signOffs : minus(now.signOffs, was.signOffs), lines);
  // Ticks are held by the criterion's place, so nothing is taken out from under one.
  const removable = !card.ticks.size && (to === 'done' || !closing) ? stale : [];
  if (stale.length && !removable.length && !closing) u.left.push('a sign-off line the loop no longer has');
  if (removable.length || added.length) {
    set.criteria = [...card.criteria.filter((c) => !removable.includes(c)), ...added.map((text) => ({ text, by: 'owner' }))];
    u.changed.push('sign-off lines');
  }

  const stays = to ?? held;
  const accept = now.agreed && !was.agreed && !card.accepted && stays === 'open';
  const withdraw = !now.agreed && was.agreed && !!card.accepted && stays === 'open';
  const by = i.agreed ? 'owner' : IMPORTER;
  if (to) u.changed.unshift(to === 'open' ? 'reopened' : to);
  if (accept) u.changed.push('agreed by the owner');
  if (withdraw) u.changed.push(i.turnedDown ? `put away: the owner's ruling ${i.turnedDown} settles it` : "put away: the loop no longer holds the owner's agreement");

  const after = { gone: minus(was.after, now.after), came: minus(now.after, was.after) };
  const parent = was.parent !== now.parent;
  if (after.gone.length || after.came.length) u.changed.push('what it waits for');
  if (parent) u.changed.push('the card it came from');

  u.items = (idOf) => {
    const out = [(written) => {
      const all = { ...set };
      const ids = (origins) => origins.map((o) => idOf(o, written)).filter(Boolean);
      if (after.gone.length || after.came.length) all.after = merged(card.after, ids(after.gone), ids(after.came));
      if (parent) all.from_cards = merged(card.from_cards, ids([was.parent].filter(Boolean)), ids([now.parent].filter(Boolean)));
      return Object.keys(all).length ? { do: 'card.edit', by: IMPORTER, card: card.id, set: all } : null;
    }];
    const mark = (state, why) => ({ do: 'card.mark', by, cards: [card.id], state, why });
    const reason = i.reason ?? `${i.status} in the Jarl loop`;
    if (to && to !== 'dropped') {
      if (card.done && held !== 'open' && to !== 'done') out.push({ do: 'card.return', by: IMPORTER, card: card.id, why: reason });
      if (card.mark) out.push(mark('open', reason));
    }
    if (to === 'done') out.push({ do: 'card.done', by, cards: [card.id], note: i.reason ?? `done in the Jarl loop (${i.status})` });
    if (to === 'dropped' || to === 'parked') out.push(mark(to === 'parked' ? 'deferred' : 'dropped', reason));
    if (accept) out.push({ do: 'card.accept', by: 'owner', cards: [card.id] });
    if (withdraw) out.push(mark('deferred', i.turnedDown ? `the owner's ruling ${i.turnedDown} settles it in the Jarl loop` : "the Jarl loop no longer holds the owner's agreement"));
    out.push({ do: 'card.source', by: IMPORTER, card: card.id, source: now });
    return out;
  };
  return u;
}
