import { fold } from './state.mjs';
import { parseRef, refSystem, cardsWithRef, refStand } from './refs.mjs';
import { Refusal, UsageError, cut, plural } from './util.mjs';
import { parseLabel } from './ids.mjs';

export const OWED_COLUMNS = ['ideas', 'considering', 'ready', 'doing', 'checking', 'done', 'parked', 'dropped'];
const BY = { by: 'minions' };

export function parseMoment(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'done' || s === 'back') return { moment: s };
  const m = s.match(/^(enters?|leaves?)[:\s]+([a-z]+)$/);
  if (!m) return { error: `"${cut(String(raw ?? ''), 40)}" is no moment: write enter:<column>, leave:<column>, done or back` };
  if (!OWED_COLUMNS.includes(m[2])) return { error: `${m[2]} is no column: the columns are ${OWED_COLUMNS.join(', ')}` };
  return { moment: `${m[1].startsWith('enter') ? 'enter' : 'leave'}:${m[2]}` };
}

export function momentText(moment, { past = false } = {}) {
  const [kind, col] = String(moment).split(':');
  if (kind === 'enter') return past ? `the first card entered ${col}` : `when the first card enters ${col}`;
  if (kind === 'leave') return past ? `the last card left ${col}` : `when the last card leaves ${col}`;
  if (kind === 'done') return past ? 'all its cards are done' : 'when all its cards are done';
  return past ? 'a card went back' : 'when a card goes back (a return or a revert)';
}

export function fillText(text, ref) {
  const system = refSystem(ref);
  const key = ref.slice(system.length + 1);
  return String(text).split('{ref}').join(ref).split('{key}').join(key).split('{system}').join(system);
}

function refNow(b, ref) {
  const cards = cardsWithRef(b, ref);
  const occupied = new Set(cards.map((c) => b.column(c)));
  return {
    cards,
    columns: OWED_COLUMNS.filter((c) => occupied.has(c)),
    done: refStand(b, cards) === 'all done',
    backN: cards.reduce((m, c) => Math.max(m, c.backN ?? 0), 0),
  };
}

function carriers(b, cards) {
  const live = cards.filter((c) => b.column(c) !== 'dropped');
  return (live.length ? live : cards).map((c) => c.id);
}

const RANK = ['dropped', 'parked', 'ideas', 'considering', 'ready', 'doing', 'checking', 'done'];
const WEIGHT = { done: 3, back: 2, enter: 1, leave: 0 };

function stateLine(lines, due, now) {
  const parts = (l) => l.moment.split(':');
  const weight = (l) => WEIGHT[parts(l)[0]] * 100 + RANK.indexOf(parts(l)[1]);
  const best = due.reduce((x, l) => (!x || weight(l) > weight(x) ? l : x), null);
  if (!best) return null;
  const [kind, col] = parts(best);
  if (kind !== 'enter' && kind !== 'leave') return best;
  const further = lines.some((l) => {
    const [k, c] = parts(l);
    return k === 'enter' && now.columns.includes(c) && RANK.indexOf(c) > RANK.indexOf(col);
  });
  return further ? null : best;
}

const repointed = (b, ref, prev) => (b.repointed.get(ref) ?? 0) > (prev?.n ?? 0);

const sameState = (a, b) => a.done === b.done && a.columns.join(' ') === b.columns.join(' ');

function reached(line, prev, now) {
  const [kind, col] = line.moment.split(':');
  if (kind === 'enter') return !prev.columns.includes(col) && now.columns.includes(col);
  if (kind === 'leave') return prev.columns.includes(col) && !now.columns.includes(col);
  if (kind === 'done') return !prev.done && now.done;
  return now.backN > Math.max(prev.n, line.n);
}

function systemRefs(b, systems) {
  const refs = new Set([...b.cards.values()].flatMap((c) => c.refs ?? []));
  for (const ref of [...b.refStates.keys(), ...b.repointed.keys()]) refs.add(ref);
  return [...refs].filter((r) => systems.has(refSystem(r))).sort();
}

export function owedItems(b) {
  const lines = [...b.owedLines.values()];
  if (!lines.length || b.closed) return [];
  const items = [];
  for (const ref of systemRefs(b, new Set(lines.map((l) => l.system)))) {
    const now = refNow(b, ref);
    const prev = b.refStates.get(ref) ?? { columns: [], done: false, n: 0 };
    const state = { do: 'ref.state', ref, columns: now.columns, done: now.done, ...BY };
    const open = openDuties(b).filter((d) => d.ref === ref);
    const undone = () => (now.done ? [] : open.filter((x) => x.moment === 'done').map((d) => ({ do: 'duty.skip', duty: d.id, why: `the cards of ${ref} are not all done any more`, ...BY })));
    if (repointed(b, ref, prev)) {
      items.push(state, ...undone());
      continue;
    }
    if (!now.cards.length) {
      if (prev.columns.length || prev.done) items.push(state);
      continue;
    }
    const mine = lines.filter((l) => l.system === refSystem(ref));
    const due = mine.filter((l) => reached(l, prev, now));
    if (sameState(prev, now) && !due.length) continue;
    items.push(state);
    const line = stateLine(mine, due, now);
    if (!line) {
      items.push(...undone());
      continue;
    }
    const text = fillText(line.text, ref);
    if (open.length === 1 && open[0].text === text) continue;
    for (const d of open) items.push({ do: 'duty.skip', duty: d.id, why: `replaced by what ${ref} should be now`, ...BY });
    items.push({ do: 'duty', no: '+', system: line.system, moment: line.moment, ref, text, line: line.id, cards: carriers(b, now.cards), ...BY });
  }
  return items;
}

export function sweepOwed(ctx) {
  let b;
  try {
    b = ctx.board();
  } catch {
    return [];
  }
  if (!b.owedLines.size || b.closed) return [];
  const oracle = b.oracle;
  try {
    return ctx.appendBuilt((events) => {
      const fresh = fold(events);
      fresh.oracle = oracle;
      return owedItems(fresh);
    }, BY);
  } catch (e) {
    if (process.env.MINIONS_DEBUG) throw e;
    return [];
  }
}

function baseline(b, system) {
  const items = [];
  for (const ref of systemRefs(b, new Set([system]))) {
    const now = refNow(b, ref);
    const prev = b.refStates.get(ref);
    if (!repointed(b, ref, prev)) {
      if (prev && sameState(prev, now)) continue;
      if (!prev && !now.cards.length) continue;
    }
    items.push({ do: 'ref.state', ref, columns: now.columns, done: now.done, ...BY });
  }
  return items;
}

function lineJson(l) {
  return { system: l.system, moment: l.moment, when: momentText(l.moment), text: l.text, words: l.words ?? null, via: l.via ?? null, at: l.at };
}

export function owedTable(b) {
  return [...b.owedLines.values()].sort((x, y) => x.system.localeCompare(y.system) || x.n - y.n);
}

export function cmdOwed(ctx) {
  const a = ctx.args;
  const [rawSystem, rawMoment, ...rest] = a.pos;
  if (rawSystem == null) {
    const b = ctx.board();
    const lines = owedTable(b);
    if (ctx.json) return { lines: lines.map(lineJson) };
    if (!lines.length) {
      ctx.out('no line: nothing is owed outside when cards move');
      ctx.out(`set one with the owner's words: ${ctx.m} owed <system> enter:<column>|leave:<column>|done|back "<text with {ref} or {key}>" --words "…"`);
      return;
    }
    ctx.out('owed outside when cards move (the owner\'s table):');
    for (const l of lines) ctx.out(`${l.system} · ${momentText(l.moment)}: "${l.text}" (owner via ${l.via ?? 'lead'}: "${cut(l.words ?? '', 60)}")`);
    return;
  }
  const usage = 'owed <system> <enter:<column>|leave:<column>|done|back> "<text>" --words "…"   or   owed <system> <moment> --off --words "…"';
  const ref = parseRef(`${rawSystem}:x`);
  if (!ref) throw new Refusal(`"${cut(rawSystem, 40)}" is no system: a system is one word of letters, digits, dots, dashes or underscores that starts with a letter, as in a reference jira:ABC-12`, ctx.cmd(usage));
  if (rawMoment == null) throw new UsageError('owed needs a moment: enter:<column>, leave:<column>, done or back', ctx.cmd(usage));
  const { moment, error } = parseMoment(rawMoment);
  if (error) throw new Refusal(error, ctx.cmd(usage));
  const off = a.bool('off');
  const text = rest.join(' ').trim();
  if (!off && !text) throw new UsageError(`owed ${ref.system} ${moment} needs the text that is owed outside, such as "Move {key} to In Progress"`, ctx.cmd(`owed ${ref.system} ${moment} "<text>" --words "…"`));
  if (off && text) throw new Refusal('--off removes the line: it takes no text', ctx.cmd(`owed ${ref.system} ${moment} --off --words "…"`));
  ctx.requireOwner('the table of what is owed outside');
  const b = ctx.board();
  const key = `${ref.system} ${moment}`;
  const had = b.owedLines.get(key);
  if (off && !had) throw new Refusal(`the table has no line for ${ref.system} ${momentText(moment)}`, ctx.cmd('owed'));
  if (!off && had?.text === text) {
    ctx.out(`${ref.system} · ${momentText(moment)}: "${text}" is in the table already`);
    return;
  }
  ctx.append([...(off ? [] : baseline(b, ref.system)), { do: 'owed.line', system: ref.system, moment, text: off ? null : text }]);
  if (off) {
    ctx.out(`${ref.system} · ${momentText(moment)}: the line is off; open duties stay until someone marks them`);
    return;
  }
  ctx.out(`${ref.system} · ${momentText(moment)}: "${text}" is owed outside${had ? ` (was "${cut(had.text, 60)}")` : ''}`);
  const there = moment === 'back' ? [] : systemRefs(ctx.board(), new Set([ref.system])).filter((r) => {
    const now = refNow(ctx.board(), r);
    const [kind, col] = moment.split(':');
    if (kind === 'enter') return now.columns.includes(col);
    if (kind === 'done') return now.done;
    return false;
  });
  if (there.length) ctx.out(`${plural(there.length, 'reference')} stand${there.length === 1 ? 's' : ''} there already, so nothing is owed for ${there.length === 1 ? 'it' : 'them'} until ${there.length === 1 ? 'it leaves' : 'they leave'} and come${there.length === 1 ? 's' : ''} back: ${cut(there.join(' '), 200)}`);
}

export function dutyJson(b, d) {
  const system = d.system ?? refSystem(d.ref);
  return {
    label: `O${d.no}`, no: d.no, ref: d.ref, system, key: String(d.ref).slice(system.length + 1), moment: d.moment, when: momentText(d.moment, { past: true }), text: d.text,
    since: d.at, cards: b.cardsOf(d.cards).map((c) => c.no), state: d.state, closed: d.closed ? { by: d.closed.by, note: d.closed.note, at: d.closed.at } : null,
  };
}

export function openDuties(b) {
  return [...b.duties.values()].filter((d) => d.state === 'open' && !d.dup).sort((x, y) => x.n - y.n);
}

export function dutyLine(b, d) {
  const cards = b.cardsOf(d.cards).map((c) => c.no);
  return `O${d.no} ${d.ref}: "${cut(d.text, 90)}" · ${momentText(d.moment, { past: true })} · since ${d.at}${cards.length ? ` · cards ${cards.join(' ')}` : ''}`;
}

export function owedLines(ctx, { max = 5 } = {}) {
  const b = ctx.board();
  const open = openDuties(b);
  if (!open.length) return [];
  const lines = [`owed outside: ${plural(open.length, 'duty', 'duties')}, for a caller with access to that system     → ${ctx.m} duties`];
  for (const d of open.slice(0, max)) lines.push(`- ${dutyLine(b, d)}`);
  if (open.length > max) lines.push(`… ${open.length - max} more: ${ctx.m} duties`);
  return lines;
}

export function cmdDuties(ctx) {
  const b = ctx.board();
  const all = ctx.args.bool('all');
  const list = all ? [...b.duties.values()].filter((d) => !d.dup).sort((x, y) => x.n - y.n) : openDuties(b);
  if (ctx.json) return { duties: list.map((d) => dutyJson(b, d)) };
  if (!list.length) {
    ctx.out(all ? 'nothing was ever owed outside' : 'nothing is owed outside');
    return;
  }
  for (const d of list) {
    if (d.state === 'open') ctx.out(`${dutyLine(b, d)}   → ${ctx.m} duty done O${d.no} --note "…"`);
    else ctx.out(`${dutyLine(b, d)} · ${d.state} by ${d.closed.by} at ${d.closed.at}${d.closed.note ? `: ${cut(d.closed.note, 80)}` : ''}`);
  }
}

export function cmdDuty(ctx) {
  const a = ctx.args;
  const [how, raw] = a.pos;
  const usage = 'duty done <n> --note "…"   or   duty skip <n> --why "…"';
  if (how !== 'done' && how !== 'skip') throw new UsageError('duty takes done or skip', ctx.cmd(usage));
  if (raw == null) throw new UsageError(`duty ${how} needs the number of a duty`, ctx.cmd('duties'));
  const given = String(raw).trim();
  const p = parseLabel(/^\d+$/.test(given) ? `O${given}` : given);
  if (p?.kind !== 'duty') throw new Refusal(`${raw} is not a duty`, ctx.cmd('duties'));
  const b = ctx.board();
  const d = b.findLabel(p);
  if (!d) throw new Refusal(`there is no duty ${b.label({ kind_: 'duty', no: p.no })}`, ctx.cmd('duties'));
  const flag = how === 'done' ? 'note' : 'why';
  const said = a.get(flag);
  if (said == null || !String(said).trim()) throw new UsageError(`duty ${how} needs --${flag}: ${how === 'done' ? 'what was done outside' : 'why it is not done'}`, ctx.cmd(`duty ${how} O${d.no} --${flag} "…"`));
  if (d.state !== 'open') throw new Refusal(`O${d.no} is ${d.state} already, by ${d.closed.by} at ${d.closed.at}`, ctx.cmd('duties'));
  ctx.append([how === 'done' ? { do: 'duty.done', duty: d.id, note: String(said) } : { do: 'duty.skip', duty: d.id, why: String(said) }]);
  ctx.out(`O${d.no} ${d.ref}: ${how === 'done' ? 'done' : 'skipped'}: ${cut(String(said), 100)}`);
  if (ctx.json) return { label: `O${d.no}`, state: how === 'done' ? 'done' : 'skipped' };
}
