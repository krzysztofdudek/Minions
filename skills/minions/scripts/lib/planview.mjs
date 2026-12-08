import { plural } from './util.mjs';

// The work as Work shows it, as text. It reads what the page reads (`plan` and `titles` of the board state, 10.2), so that the two cannot speak of different things.

const DONE = ['done', 'delivered'];
const AWAY = ['parked', 'dropped'];
const WORDS = ['changed since agreed', 'agreed', 'being considered', 'idea', 'ready', 'in work', 'checking', 'put away'];
const KINDS = { new: 'new', reworded: 'reworded', moved: 'moved', state: 'state changed', dropped: 'dropped' };
const COUNTS = [['new', 'new', 'new'], ['reworded', 'reworded', 'reworded'], ['moved', 'moved', 'moved'], ['state', 'state changed', 'states changed'], ['dropped', 'dropped', 'dropped']];
const OTHERS = [['rules', 'rule', 'rules'], ['settings', 'setting', 'settings'], ['engine', 'act on the engine', 'acts on the engine'], ['other', 'other act', 'other acts']];
const PARTS = { title: 'title', plain: 'plain line', criteria: 'criteria', doc: 'document' };
const byNo = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en', { numeric: true }));
const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });
const SEP = ' · ';

export const LEVELS = ['request', 'area'];

function rowsOf(plan, titles) {
  const rows = {};
  const list = (plan.cards ?? []).map((c, i) => (rows[c.no] = { tags: [], refs: [], after: [], from: [], to: [], waits: [], look: 0, kind: 'task', plain: null, area: null, ...c, title: titles?.[c.no] ?? `card ${c.no}`, idx: i }));
  return { list, rows };
}

function changesOf(plan, rows, keep) {
  const ch = plan.changes ?? { cards: [], counts: {}, others: {}, start: true, since: null };
  const cards = ch.cards.filter((x) => rows[x.no] && keep(rows[x.no]));
  cards.forEach((x) => {
    const r = rows[x.no];
    if (x.struck && x.kinds.includes('dropped') && x.before != null && rows[x.before]) r.idx = rows[x.before].idx - 0.5;
  });
  const counts = {};
  for (const x of cards) for (const k of x.kinds) counts[k] = (counts[k] ?? 0) + 1;
  return { ...ch, cards, counts, map: Object.fromEntries(cards.map((x) => [x.no, x])) };
}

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

function shape(entries, changes, flat) {
  const struck = (e) => !!changes.map[e.row.no]?.struck;
  const open = entries.filter((e) => !DONE.includes(e.row.column) && (!AWAY.includes(e.row.column) || struck(e)));
  const done = entries.filter((e) => DONE.includes(e.row.column)).sort((a, b) => byNo(b.row.no, a.row.no));
  const away = entries.filter((e) => AWAY.includes(e.row.column) && !struck(e));
  const nos = new Set(open.map((e) => e.row.no));
  const wait = new Map(open.map((e) => [e.row.no, e.row.after.filter((n) => nos.has(n) && n !== e.row.no)]));
  const order = [];
  const placed = new Set();
  const left = open.slice().sort((a, b) => a.row.idx - b.row.idx);
  while (left.length) {
    const i = left.findIndex((e) => wait.get(e.row.no).every((n) => placed.has(n)));
    const e = left.splice(i < 0 ? 0 : i, 1)[0];
    placed.add(e.row.no);
    order.push(e);
  }
  const reqs = flat ? [] : order.filter((e) => e.row.kind === 'requirement');
  const reqNos = new Set(reqs.map((e) => e.row.no));
  const under = new Map(reqs.map((e) => [e.row.no, []]));
  const others = [];
  for (const e of order) {
    if (reqNos.has(e.row.no)) continue;
    const r = flat ? undefined : e.row.from.find((n) => reqNos.has(n));
    if (r != null) under.get(r).push(e);
    else others.push(e);
  }
  const first = reqs[0] ?? others[0];
  return { open, done, away, reqs: reqs.map((e) => ({ e, cut: under.get(e.row.no) })), others, first: first ? first.row.idx : null };
}

function counts(g) {
  const n = {};
  g.open.concat(g.away).filter((e) => e.row.column !== 'dropped').forEach((e) => { n[e.row.word] = (n[e.row.word] ?? 0) + 1; });
  const out = WORDS.filter((w) => n[w]).map((w) => `${n[w]} ${w === 'idea' && n[w] > 1 ? 'ideas' : w}`);
  const bare = g.open.filter((e) => e.row.kind === 'requirement' && e.row.column === 'agreed' && !e.row.to.length).length;
  if (bare) out.push(`${plural(bare, 'requirement')} with nothing cut from ${bare === 1 ? 'it' : 'them'}`);
  return out;
}

// A level cuts a list of entries into groups, the groups with an open card first in the order work would be taken, then the idle ones, then the rest.
function cut(level, entries, plan, changes, dropEmpty) {
  const named = new Map();
  const rest = { key: null, rest: true, entries: [] };
  const into = (key, make, e, also) => {
    if (!named.has(key)) named.set(key, { key, entries: [], ...make() });
    named.get(key).entries.push({ row: e.row, also: [...e.also, ...also] });
  };
  if (level === 'request') {
    for (const e of entries) {
      if (!e.row.refs.length) rest.entries.push(e);
      else for (const ref of e.row.refs) into(ref, () => ({ name: ref }), e, e.row.refs.filter((x) => x !== ref));
    }
    rest.name = 'No request';
  } else if (level === 'area') {
    for (const e of entries) {
      if (e.row.area == null) rest.entries.push(e);
      else into(e.row.area, () => ({ name: `area ${e.row.area}` }), e, []);
    }
    rest.name = 'No area';
  } else {
    const tags = (plan.tags ?? []).filter((t) => (t.family ?? '') === level).sort((a, b) => natural(a.tag, b.tag));
    for (const t of tags) named.set(t.tag, { key: t.tag, entries: [], info: t, name: t.title || t.tag, tag: t.title ? t.tag : null });
    const known = new Set(tags.map((t) => t.tag));
    for (const e of entries) {
      const ts = e.row.tags.filter((t) => known.has(t));
      if (!ts.length) rest.entries.push(e);
      else for (const t of ts) named.get(t).entries.push({ row: e.row, also: [...e.also, ...ts.filter((x) => x !== t)] });
    }
    rest.name = level ? `No ${level}` : 'Without a plain tag';
  }
  const groups = [...named.values()].filter((g) => !dropEmpty || g.entries.length);
  groups.forEach((g) => Object.assign(g, { level, shaped: shape(g.entries, changes, level === 'area') }));
  const open = groups.filter((g) => g.shaped.first != null).sort((a, b) => a.shaped.first - b.shaped.first);
  const idle = groups.filter((g) => g.shaped.first == null);
  const out = open.concat(idle);
  if (rest.entries.length) out.push({ ...rest, level, shaped: shape(rest.entries, changes, level === 'area') });
  return out;
}

const textOf = (r) => r.plain || r.title;

function rowLine(e, ctx, indent, flat) {
  const r = e.row;
  const bits = [];
  const x = ctx.changes.map[r.no];
  if (x) bits.push(...marks(x));
  bits.push(r.word);
  if (r.kind === 'requirement') bits.push('requirement');
  const waits = r.waits.map((w) => (w.text ? w.text : `card ${w.card}${where(w.card, ctx)}`));
  if (waits.length) bits.push(`waits for ${waits.join(', ')}`);
  if (r.kind === 'requirement' && r.column === 'agreed' && !r.to.length) bits.push('nothing cut from it yet');
  if (flat && r.from.length) bits.push(r.from.map((n) => `cut from requirement ${n}${ctx.rows[n] ? ` (${textOf(ctx.rows[n])})` : ''}`).join(', '));
  if (r.refs.length) bits.push(r.refs.join(' '));
  if (r.area && !ctx.levels.includes('area')) bits.push(`area ${r.area}`);
  if (r.look) bits.push(`${plural(r.look, 'thing')} to look at`);
  if (e.also.length) bits.push(`also under ${e.also.map((t) => ctx.tags[t]?.title || t).join(', ')}`);
  return `${indent}${r.no} ${textOf(r)}${SEP}${bits.join(SEP)}`;
}

function where(no, ctx) {
  const at = ctx.top.filter((g) => g.entries.some((e) => e.row.no === no));
  if (!at.length || at.some((g) => g === ctx.here)) return '';
  return ` under ${at.map((g) => g.name).join(', ')}`;
}

function head(g, ctx, indent) {
  const s = g.shaped;
  const total = g.entries.filter((e) => e.row.column !== 'dropped').length;
  const facts = [];
  if (g.info?.state === 'closed') facts.push('closed');
  if (g.info?.state === 'parked') facts.push('put away');
  facts.push(`${s.done.length} of ${total} done`);
  const nChg = g.entries.filter((e) => ctx.changes.map[e.row.no]).length;
  if (nChg) facts.unshift(plural(nChg, 'change'));
  if (g.tag) facts.unshift(g.tag);
  facts.push(...counts(s));
  if (g.info?.criteria) facts.push(`${plural(g.info.hold, 'criterion', 'criteria')} of ${g.info.criteria} hold${g.info.hold === 1 ? 's' : ''}`);
  return `${indent}${g.name}${SEP}${facts.join(SEP)}`;
}

function leaf(g, ctx, indent) {
  const s = g.shaped;
  const out = [];
  const flat = g.level === 'area';
  for (const { e, cut: under } of s.reqs) {
    out.push(rowLine(e, ctx, indent));
    for (const c of under) out.push(rowLine(c, ctx, `${indent}  `));
    const elsewhere = e.row.to.filter((n) => !under.some((c) => c.row.no === n) && !s.done.some((d) => d.row.no === n) && !s.away.some((d) => d.row.no === n)).length;
    if (elsewhere) out.push(`${indent}  ${plural(elsewhere, 'card')} cut from it ${elsewhere === 1 ? 'stands' : 'stand'} in other groups`);
  }
  for (const e of s.others) out.push(rowLine(e, ctx, indent, flat));
  if (s.done.length) {
    if (ctx.done) {
      out.push(`${indent}${plural(s.done.length, 'card')} done:`);
      for (const e of s.done) out.push(rowLine(e, ctx, `${indent}  `));
    } else out.push(`${indent}${plural(s.done.length, 'card')} done (plan --done shows them)`);
  }
  if (!s.open.length && !s.done.length) out.push(`${indent}${s.away.length ? 'Only cards put away or dropped carry it.' : 'No card carries it.'}`);
  return out;
}

function walk(groups, depth, ctx, out) {
  const indent = '  '.repeat(depth);
  for (const g of groups) {
    out.push(head(g, ctx, indent));
    const next = ctx.levels[depth + 1];
    if (next !== undefined && g.entries.length) {
      const sub = cut(next, g.entries, ctx.plan, ctx.changes, true);
      walk(sub, depth + 1, ctx, out);
    } else if (!(g.info?.state === 'closed' && !ctx.narrowed && depth === ctx.levels.length - 1)) {
      out.push(...leaf(g, ctx, `${indent}  `));
    }
  }
}

function sinceText(ch) {
  return ch.start ? 'Since the board started (you have not marked anything seen yet)' : `Since you last marked these seen${ch.ago ? `, ${ch.ago}` : ''}`;
}

function strip(ch) {
  const n = ch.cards.length;
  const c = COUNTS.filter((k) => ch.counts[k[0]]).map((k) => `${ch.counts[k[0]]} ${ch.counts[k[0]] === 1 ? k[1] : k[2]}`);
  const lines = [n ? `${sinceText(ch)}: ${c.join(SEP)}` : `Nothing in the plan changed. ${sinceText(ch)}.`];
  const others = OTHERS.filter((k) => ch.others?.[k[0]]).map((k) => `${ch.others[k[0]]} ${ch.others[k[0]] === 1 ? k[1] : k[2]}`);
  if (others.length) lines.push(`Also in your name since then: ${others.join(', ')}`);
  return lines;
}

// `input`: { plan, titles, ago }; `opts`: { by: [level…], keep: (row) => bool, done }
export function planText(input, opts) {
  const { plan, titles } = input;
  const { rows, list } = rowsOf(plan, titles);
  const keep = opts.keep ?? (() => true);
  const changes = changesOf(plan, rows, keep);
  changes.ago = input.ago;
  const levels = opts.by?.length ? opts.by : [''];
  const shown = list.filter(keep);
  const out = [];
  const open = shown.filter((r) => !DONE.includes(r.column) && !AWAY.includes(r.column)).length;
  const done = shown.filter((r) => DONE.includes(r.column)).length;
  const away = shown.filter((r) => AWAY.includes(r.column) && !changes.map[r.no]?.struck).length;
  out.push(`Plan${SEP}${open ? `${plural(open, 'card')} not done` : 'Nothing is planned'}${SEP}grouped by ${levels.map((l) => l || 'the tags with no family').join(', then ')}${SEP}${done} done${away ? `${SEP}${away} put away or dropped, not shown` : ''}`);
  out.push(...strip(changes));
  if (!shown.length) {
    out.push('Nothing is planned. Cards you add or accept stand here, grouped by their tags.');
    return out;
  }
  const entries = shown.map((r) => ({ row: r, also: [] }));
  const top = cut(levels[0], entries, plan, changes, !!opts.narrowed);
  const tags = Object.fromEntries((plan.tags ?? []).map((t) => [t.tag, t]));
  const ctx = { plan, rows, changes, levels, tags, top, done: !!opts.done, narrowed: !!opts.narrowed };
  out.push('');
  for (const g of top) {
    ctx.here = g;
    walk([g], 0, ctx, out);
  }
  return out;
}

export function changesText(input, opts) {
  const { plan, titles } = input;
  const { rows } = rowsOf(plan, titles);
  const ch = changesOf(plan, rows, opts.keep ?? (() => true));
  ch.ago = input.ago;
  const out = strip(ch);
  for (const x of ch.cards) {
    const r = rows[x.no];
    out.push('', `${r.no} ${textOf(r)}${SEP}${marks(x).join(' ')}`);
    for (const l of x.diff ?? []) out.push(`    ${l}`);
    if (x.more) out.push(`    … ${plural(x.more, 'more changed line')}`);
  }
  return out;
}
