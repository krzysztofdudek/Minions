import { createHash } from 'node:crypto';
import { partsLinesOf, readParts } from './parts.mjs';
import { ITEM_PARTS, goingOut } from './state.mjs';
import { parseRef, refSystem, cardsWithRef, refStand } from './refs.mjs';
import { Refusal, UsageError, cut, plural, nowIso } from './util.mjs';
import { parseLabel } from './ids.mjs';
import { NEXT } from './store.mjs';
import { readBoard } from './record/door.mjs';
import { isMatter } from './door.mjs';
import { clockMs } from './clock.mjs';
import { refuseDropped } from './input.mjs';
import { unreadWords } from './about.mjs';
import { readingCmd, refuseUnread } from './spoken.mjs';

const OWED_COLUMNS = ['ideas', 'ready', 'doing', 'checking', 'done', 'parked', 'dropped'];
const BY = { by: 'minions' };

function parseMoment(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'done' || s === 'back') return { moment: s };
  const m = s.match(/^(enters?|leaves?)[:\s]+([a-z]+)$/);
  if (!m) return { error: `"${cut(String(raw ?? ''), 40)}" is no moment: write enter:<column>, leave:<column>, done or back` };
  if (!OWED_COLUMNS.includes(m[2])) return { error: `${m[2]} is no column: the columns are ${OWED_COLUMNS.join(', ')}` };
  return { moment: `${m[1].startsWith('enter') ? 'enter' : 'leave'}:${m[2]}` };
}

function momentText(moment, { past = false } = {}) {
  const [kind, col] = String(moment).split(':');
  if (kind === 'enter') return past ? `the first card entered ${col}` : `when the first card enters ${col}`;
  if (kind === 'leave') return past ? `the last card left ${col}` : `when the last card leaves ${col}`;
  if (kind === 'done') return past ? 'all its cards are done' : 'when all its cards are done';
  return past ? 'a card went back' : 'when a card goes back (a return or a revert)';
}

function fillText(text, ref) {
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

const RANK = ['dropped', 'parked', 'ideas', 'ready', 'doing', 'checking', 'done'];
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

function owedItems(b) {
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
    return ctx.appendBuilt(() => {
      const fresh = readBoard(ctx.root);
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

function owedTable(b) {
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
  ctx.requireOwner('owed');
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
  if (d.card) return itemJson(b, d);
  const system = d.system ?? refSystem(d.ref);
  return {
    label: `O${d.no}`, no: d.no, ref: d.ref, system, key: String(d.ref).slice(system.length + 1), moment: d.moment, when: momentText(d.moment, { past: true }), text: d.text,
    since: d.at, cards: b.cardsOf(d.cards).map((c) => c.no), state: d.state, closed: d.closed ? { by: d.closed.by, note: d.closed.note, at: d.closed.at } : null,
  };
}

const standing = (b) => [...b.duties.values()].sort((x, y) => x.n - y.n);

export function openDuties(b) {
  return standing(b).filter((d) => d.state === 'open' && !d.card);
}

// the items still to go out, on every matter that is not dropped
export function openItems(b) {
  return standing(b).filter((d) => d.state === 'open' && d.card && b.cards.get(d.card)?.mark !== 'dropped');
}

// waits: for the owner's yes; agreed: and not out; out; dropped: turned down or given up, so no item any more
function itemStage(d) {
  if (d.state === 'done') return 'out';
  if (d.state === 'skipped') return 'dropped';
  return d.agreed ? 'agreed' : 'waits';
}

export function itemStageText(d, b = null) {
  const stage = itemStage(d);
  if (stage === 'waits' && b && unreadWords(b, d)) return 'answered in his own words, which no lead has read';
  if (stage === 'out') return `out on ${d.out.at} at ${d.out.where}`;
  if (stage === 'dropped') return `does not go out, by ${d.closed.by}: ${d.closed.note}`;
  return stage === 'agreed' ? `agreed by the owner on ${d.agreed.at} and not out` : "waits for the owner's yes";
}

// names the text, the place and whom it goes to as they stand, so that his yes names what he read
export function itemMark(d) {
  const goes = goingOut(d);
  return createHash('sha256').update(JSON.stringify([...ITEM_PARTS.map((k) => d[k]), ...(goes.length ? [goes] : [])])).digest('hex').slice(0, 8);
}

// what records his yes to a text as it reads now
export const agreeMove = (ctx, d) => ctx.cmd(`duty agree O${d.no} --read ${itemMark(d)} --words "…"`);

function itemMove(ctx, d) {
  const stage = itemStage(d);
  const words = stage === 'waits' ? unreadWords(ctx.board(), d) : null;
  if (words) return readingCmd(ctx, d, words);
  if (stage === 'waits') return agreeMove(ctx, d);
  return stage === 'agreed' ? ctx.cmd(`duty done O${d.no} --where "<its link or place>"`) : null;
}

export function itemJson(b, d) {
  return {
    label: `O${d.no}`, no: d.no, card: b.cards.get(d.card)?.no ?? null, text: d.text, place: d.place, to: d.to, stage: itemStage(d), read: itemMark(d), since: d.at, by: d.by,
    ...(d.asked ? { parts: d.asked } : {}), agreed: d.agreed ? { words: d.agreed.words, at: d.agreed.at } : null, out: d.out ? { at: d.out.at, where: d.out.where, by: d.closed.by } : null,
    dropped: d.state === 'skipped' ? { by: d.closed.by, why: d.closed.note, at: d.closed.at } : null,
  };
}

const onOneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

export function itemLine(b, d) {
  return `O${d.no} of card ${b.cards.get(d.card)?.no}, to ${cut(onOneLine(d.to), 60)}, ${cut(onOneLine(d.place), 60)}: "${cut(onOneLine(d.text), 90)}" · ${itemStageText(d, b)}`;
}

function dutyLine(b, d) {
  if (d.card) return itemLine(b, d);
  const cards = b.cardsOf(d.cards).map((c) => c.no);
  return `O${d.no} ${d.ref}: "${cut(d.text, 90)}" · ${momentText(d.moment, { past: true })} · since ${d.at}${cards.length ? ` · cards ${cards.join(' ')}` : ''}`;
}

export function owedLines(ctx, { max = 5, agreedOnly = false } = {}) {
  const b = ctx.board();
  const lines = [];
  const block = (head, list) => {
    if (!list.length) return;
    lines.push(`${head}     → ${ctx.m} duties`, ...list.slice(0, max).map((d) => `- ${dutyLine(b, d)}`));
    if (list.length > max) lines.push(`… ${list.length - max} more: ${ctx.m} duties`);
  };
  const open = openDuties(b);
  block(`owed outside: ${plural(open.length, 'duty', 'duties')}, for a caller with access to that system`, open);
  const items = openItems(b).filter((d) => !agreedOnly || d.agreed);
  const waits = items.filter((d) => !d.agreed).length;
  const agreed = items.length - waits;
  block(`to go out: ${[waits ? `${plural(waits, 'item')} for the owner's yes` : null, agreed ? `${agreed} agreed, for a caller with access to the place` : null].filter(Boolean).join(', ')}`, items);
  return lines;
}

export function cmdDuties(ctx) {
  const all = ctx.args.bool('all');
  const b = all ? ctx.take(ctx.board().past.withEvery('duties')) : ctx.board();
  if (all) for (const card of b.cards.values()) if (card.textNames) b.wholeOf(card);
  const list = all ? standing(b) : [...openDuties(b), ...openItems(b)].sort((x, y) => x.n - y.n);
  if (ctx.json) return { duties: list.map((d) => dutyJson(b, d)) };
  if (!list.length) {
    ctx.out(all ? 'nothing was ever owed outside' : 'nothing is owed outside');
    return;
  }
  for (const d of list) {
    if (d.card) ctx.out(`${dutyLine(b, d)}${itemMove(ctx, d) ? `   → ${itemMove(ctx, d)}` : ''}`);
    else if (d.state === 'open') ctx.out(`${dutyLine(b, d)}   → ${ctx.m} duty done O${d.no} --note "…"`);
    else ctx.out(`${dutyLine(b, d)} · ${d.state} by ${d.closed.by} at ${d.closed.at}${d.closed.note ? `: ${cut(d.closed.note, 80)}` : ''}`);
  }
}

export function itemLines(ctx, d) {
  const b = ctx.board();
  const c = b.cards.get(d.card);
  return [
    `O${d.no} · goes out from card ${c?.no}: ${c?.title} · ${itemStageText(d, b)}`,
    `place: ${d.place}`,
    `to: ${d.to}`,
    'exact text:', ...d.text.split('\n').map((l) => `  ${l}`),
    ...partsLinesOf(d.asked),
    ...(d.agreed ? [`agreed by the owner: "${d.agreed.words}"`] : []),
    ...(itemMove(ctx, d) ? [`next: ${itemMove(ctx, d)}`] : []),
  ];
}

// a product card, a closed matter and a dropped one hold nothing that goes out
function matterOf(ctx, raw) {
  const card = ctx.resolve(raw, ['card']);
  const b = ctx.board();
  if (!isMatter(card)) {
    throw new Refusal(`card ${card.no} ${card.kind === 'requirement' ? 'is a requirement' : 'changes the product'}: only a matter, work that does not change the product (the owner's own task, or a result that is shown or recorded), holds what goes out; nothing is recorded`,
      ctx.cmd('add "<what the matter is about>" --result record --plain "…"'));
  }
  const col = b.column(card);
  if (col === 'dropped') throw new Refusal(`card ${card.no} is dropped: nothing goes out from it; nothing is recorded`, ctx.cmd(`reopen ${card.no}`));
  if (col === 'done') throw new Refusal(`card ${card.no} is done: a closed matter takes no more items; nothing is recorded`, ctx.cmd(`return ${card.no} --words "…"`));
  return card;
}

const DUTY_USAGE = 'duty add <matter> "<the exact text>" --place "<where it goes>" --to "<whom it goes to>" [--parts <file>|-]   or   duty edit <n> ["<the new text>"] [--place "…"] [--to "…"] [--parts <file>|-]   or   duty agree <n> --read <mark> --words "…"   or   duty done <n> --where "<its link or place>" [--at "<when>"]   or   duty done <n> --note "…"   or   duty skip <n> --why "…" [--read <mark>]';

// the text as it was given, every space and line of it; - reads it from standard input
function givenText(ctx, rest) {
  if (rest.length > 1) throw new UsageError('the exact text is one argument: quote it whole, or give - and write it to standard input', ctx.cmd(DUTY_USAGE));
  const text = rest[0] === '-' ? ctx.stdin() : rest[0];
  if (text != null && !String(text).trim()) throw new UsageError('the exact text is empty', ctx.cmd(DUTY_USAGE));
  return text == null ? null : String(text);
}

function givenPart(ctx, flag) {
  if (!ctx.args.has(flag)) return null;
  const v = ctx.args.get(flag);
  if (typeof v !== 'string' || !v.trim()) throw new UsageError(`--${flag} is empty`, ctx.cmd(DUTY_USAGE));
  return v.trim();
}

function givenParts(ctx, rest) {
  if (!ctx.args.has('parts')) return null;
  if (rest.includes('-') && ctx.args.get('parts') === '-') throw new UsageError('standard input holds the text or the parts, not both: give the parts in a file', ctx.retry('--parts <file>', { drop: ['parts'] }));
  return readParts(ctx, 'text');
}

function addItem(ctx, [raw, ...rest]) {
  if (raw == null) throw new UsageError('duty add needs the matter it goes out from', ctx.cmd(DUTY_USAGE));
  const card = matterOf(ctx, raw);
  const set = { text: givenText(ctx, rest), place: givenPart(ctx, 'place'), to: givenPart(ctx, 'to') };
  const asked = givenParts(ctx, rest);
  const lacks = [set.text == null ? 'its exact text' : null, set.place == null ? '--place, where it goes' : null, set.to == null ? '--to, whom it goes to' : null].filter(Boolean);
  if (lacks.length) throw new UsageError(`an item that goes out needs ${lacks.join(' and ')}`, ctx.cmd(DUTY_USAGE));
  const [e] = ctx.append([{ do: 'duty', no: NEXT, card: card.id, ...set, ...(asked ? { asked } : {}) }]);
  return e;
}

// what another process wrote about the item since it was read refuses the act: his yes and what went out stand for the text that was read
function write(ctx, d, item) {
  const stood = (b) => JSON.stringify(b.duties.get(d.id));
  const read = stood(ctx.board());
  ctx.append([item], undefined, {
    check: (now) => {
      if (stood(now) !== read) throw new Refusal(`O${d.no} changed while this was being recorded; nothing is recorded`, ctx.cmd(`show O${d.no}`));
    },
  });
}

function editItem(ctx, d, rest) {
  const given = { text: givenText(ctx, rest), place: givenPart(ctx, 'place'), to: givenPart(ctx, 'to'), asked: givenParts(ctx, rest) };
  const set = Object.fromEntries(Object.entries(given).filter(([, v]) => v != null));
  if (!Object.keys(set).length) throw new UsageError(`duty edit O${d.no} changes nothing: give the new text, --place or --to`, ctx.cmd(DUTY_USAGE));
  if (Object.entries(set).every(([k, v]) => (k === 'asked' ? JSON.stringify(v) === JSON.stringify(d.asked) : d[k] === v))) {
    ctx.out(`O${d.no} reads so already; nothing is recorded`);
    return;
  }
  const goes = set.asked && JSON.stringify(goingOut({ asked: set.asked })) !== JSON.stringify(goingOut(d));
  write(ctx, d, { do: 'duty.edit', duty: d.id, ...set });
  if (d.agreed && (goes || set.text !== undefined || set.place !== undefined || set.to !== undefined)) ctx.out(`O${d.no} changed: his yes was to what it read before, so it waits for his yes again`);
}

const readsNow = (d) => `it reads now, to ${d.to}, ${d.place}:\n${d.text}\nnothing is recorded`;

const readAsNow = (ctx, d) => String(ctx.args.get('read')).trim() === itemMark(d);

function agreeItem(ctx, d) {
  refuseUnread(ctx, d);
  ctx.requireOwner('out', `agreeing what goes out in O${d.no}`);
  matterOf(ctx, String(ctx.board().cards.get(d.card).no));
  const read = ctx.args.get('read');
  const now = readsNow(d);
  const how = `do: show him this text, and record his yes to it: ${agreeMove(ctx, d)}`;
  if (read == null) throw new Refusal(`his yes to O${d.no} names the text he read, by its mark: ${now}`, how);
  if (!readAsNow(ctx, d)) throw new Refusal(`O${d.no} does not read as he read it: ${now}`, how);
  if (d.agreed) {
    ctx.out(`O${d.no} is agreed already; nothing is recorded`);
    return;
  }
  const goes = goingOut(d);
  write(ctx, d, { do: 'duty.agree', duty: d.id, ...Object.fromEntries(ITEM_PARTS.map((k) => [k, d[k]])), ...(goes.length ? { files: goes } : {}) });
}

function outAt(ctx) {
  const raw = givenPart(ctx, 'at');
  if (raw == null) return undefined;
  const ms = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(raw) ? Date.parse(raw.replace(' ', 'T')) : NaN;
  if (Number.isNaN(ms)) throw new Refusal(`--at "${cut(raw, 40)}" is no moment: write it as 2026-12-19 14:05; nothing is recorded`, ctx.retry('--at "<yyyy-mm-dd hh:mm>"', { drop: ['at'] }));
  if (ms > clockMs()) throw new Refusal(`--at "${raw}" is still to come: an item is recorded as out once it is; nothing is recorded`, ctx.retry('', { drop: ['at'] }));
  return nowIso(new Date(ms));
}

function itemOut(ctx, d) {
  if (!d.agreed) throw new Refusal(`O${d.no} waits for the owner's yes to its text: nothing goes out before it, and nothing is recorded`, itemMove(ctx, d));
  const where = givenPart(ctx, 'where');
  if (where == null) throw new UsageError(`duty done O${d.no} needs --where: its link, or the place it went out at`, ctx.cmd(`duty done O${d.no} --where "…"`));
  write(ctx, d, { do: 'duty.done', duty: d.id, where, when: outAt(ctx) });
}

function dutyNamed(ctx, how, raw) {
  if (raw == null) throw new UsageError(`duty ${how} needs the number of a duty`, ctx.cmd('duties'));
  const given = String(raw).trim();
  const p = parseLabel(/^\d+$/.test(given) ? `O${given}` : given);
  if (p?.kind !== 'duty') throw new Refusal(`${raw} is not a duty`, ctx.cmd('duties'));
  const b = ctx.board();
  const d = b.findLabel(p) ?? ctx.goneThing(p);
  if (!d) throw new Refusal(`there is no duty ${b.label({ kind_: 'duty', no: p.no })}`, ctx.cmd('duties'));
  return d;
}

function refuseClosed(ctx, d) {
  if (d.state !== 'open') throw new Refusal(`O${d.no} is ${d.card ? itemStage(d) : d.state} already, by ${d.closed.by} at ${d.closed.at}`, ctx.cmd('duties'));
}

function saidFor(ctx, d, how, flag) {
  const said = ctx.args.get(flag);
  if (said == null || !String(said).trim()) throw new UsageError(`duty ${how} needs --${flag}: ${how === 'done' ? 'what was done outside' : 'why it is not done'}`, ctx.cmd(`duty ${how} O${d.no} --${flag} "…"`));
  return String(said);
}

const VERBS = ['add', 'edit', 'agree', 'done', 'skip'];

export function cmdDuty(ctx) {
  const [how, ...pos] = ctx.args.pos;
  if (!VERBS.includes(how)) throw new UsageError(`duty takes ${VERBS.slice(0, -1).join(', ')} or ${VERBS.at(-1)}`, ctx.cmd(DUTY_USAGE));
  if (how === 'add') return told(ctx, addItem(ctx, pos));
  const [raw, ...rest] = pos;
  const d = dutyNamed(ctx, how, raw);
  if (d.card) {
    refuseClosed(ctx, d);
    if (how === 'done') refuseDropped(ctx, ['note'], 'an obligation to another system, not for what goes out from a matter');
    if (how === 'edit') editItem(ctx, d, rest);
    else if (how === 'agree') agreeItem(ctx, d);
    else if (how === 'done') itemOut(ctx, d);
    else {
      const why = saidFor(ctx, d, how, 'why');
      if (d.agreed) ctx.requireOwner('out', `taking back O${d.no}, which the owner agreed`);
      if (ctx.args.has('read') && !readAsNow(ctx, d)) throw new Refusal(`O${d.no} does not read as it was read: ${readsNow(d)}`, ctx.cmd(`duty skip O${d.no} --read ${itemMark(d)} --why "…"`));
      const words = unreadWords(ctx.board(), d);
      write(ctx, d, { do: 'duty.skip', duty: d.id, why });
      if (words) ctx.out(`O${d.no} does not go out, and his words on it wait for no reading any more: "${words.words}"`);
    }
    return told(ctx, d);
  }
  if (how === 'edit' || how === 'agree') throw new Refusal(`O${d.no} is what ${d.ref} is owed when its cards move: its text comes from the owner's table, and only an item of a matter takes ${how}; nothing is recorded`, ctx.cmd('owed'));
  refuseDropped(ctx, ['where', 'at', 'read'], 'what goes out from a matter');
  const said = saidFor(ctx, d, how, how === 'done' ? 'note' : 'why');
  refuseClosed(ctx, d);
  ctx.append([how === 'done' ? { do: 'duty.done', duty: d.id, note: said } : { do: 'duty.skip', duty: d.id, why: said }]);
  ctx.out(`O${d.no} ${d.ref}: ${how === 'done' ? 'done' : 'skipped'}: ${cut(said, 100)}`);
  if (ctx.json) return { label: `O${d.no}`, state: how === 'done' ? 'done' : 'skipped' };
}

// the item as it stands after the act, and its matter when that act closed it
function told(ctx, { id, no }) {
  const b = ctx.board();
  const d = b.duties.get(id) ?? b.find('duty', no);
  const card = b.cards.get(d.card);
  ctx.out(itemLine(b, d));
  const left = b.itemsToGo(card).length;
  if (card.done?.out && !left) ctx.out(`card ${card.no} is done: everything that was to go out from it is out`);
  else if (d.state !== 'open' && left) ctx.out(`card ${card.no} stays open: ${plural(left, 'item')} still to go out`);
  if (itemMove(ctx, d)) ctx.next(itemMove(ctx, d));
  return { ...itemJson(b, d), matter: { no: card.no, column: b.column(card) } };
}

// nobody closes a matter by hand while an item of it is still to go out
export function refuseUnsent(ctx, card) {
  const left = ctx.board().itemsToGo(card);
  if (!left.length) return;
  throw new Refusal(`card ${card.no} holds ${plural(left.length, 'item')} still to go out (${left.map((d) => `O${d.no}, which ${itemStageText(d)}`).join('; ')}): it closes by itself once all of them are out; nothing is recorded`,
    `${itemMove(ctx, left[0])}   or   ${ctx.cmd(`duty skip O${left[0].no} --why "…"`)}`);
}
