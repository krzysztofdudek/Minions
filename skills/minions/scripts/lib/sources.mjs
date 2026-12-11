import fs from 'node:fs';
import path from 'node:path';
import { parseLabel } from './ids.mjs';
import { oneRef, refProblem, parseRef } from './refs.mjs';
import { Refusal, UsageError, localDay, plural, cut } from './util.mjs';
import { sameLine, quotePoint } from './state.mjs';
import { siftSource, sourceMounts, NOT_PROOF } from './sift.mjs';

const NONE = 'nothing is recorded';
export const LINE_STATES = ['quoted', 'pruned', 'proposed', 'context', 'not decomposed yet'];

function copyText(ctx) {
  const a = ctx.args;
  const v = a.get('file');
  if (v === '-') return ctx.stdin();
  const f = path.resolve(ctx.cwd, String(v ?? ''));
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    throw new Refusal(`cannot read ${f}; ${NONE}`, ctx.retry('--file <path>', { drop: ['file'] }));
  }
}

function dayArg(ctx) {
  if (!ctx.args.has('day')) return localDay();
  const day = String(ctx.args.get('day') ?? '').trim();
  const at = new Date(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day) throw new Refusal(`--day ${day || '""'} is no date of the calendar: give the day the text was copied, as YYYY-MM-DD; ${NONE}`, ctx.retry('--day <YYYY-MM-DD>', { drop: ['day'] }));
  if (day > localDay()) throw new Refusal(`--day ${day} is after today: a copy is made on a day that has come; ${NONE}`, ctx.retry('--day <YYYY-MM-DD>', { drop: ['day'] }));
  return day;
}

const quoterText = (b, x) => (x.kind_ === 'pruning' ? `X${x.no}` : `${x.kind === 'requirement' ? 'requirement' : 'card'} ${x.no}`);

// The session brings the text of a source: the tool keeps the copy and reads no outside system.
export function cmdSource(ctx) {
  const a = ctx.args;
  const raw = a.pos[0];
  if (!raw) throw new UsageError('source needs the reference of the text, such as jira:ABC-12', `${ctx.m} source <system>:<key> --file <path>|- [--day <YYYY-MM-DD>]`);
  const ref = oneRef(ctx, raw, 'source <system>:<key>');
  if (!a.has('file')) throw new UsageError(`source ${ref} needs its text: --file <path>, or --file - for the standard input; ${ctx.m} show source ${ref} reads back what is kept`, ctx.retry('--file <path>'));
  const text = copyText(ctx);
  const lines = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  if (!lines.some((l) => sameLine(l))) throw new Refusal(`the text of ${ref} holds no line with words; ${NONE}`, ctx.retry('--file <path>'));
  const day = dayArg(ctx);
  const before = ctx.board();
  const was = before.sources.get(ref)?.copies.at(-1) ?? null;
  const staleBefore = new Set(staleUnder(before, ref).map((x) => x.id));
  ctx.append([{ do: 'source.copy', ref, day, lines }]);
  const b = ctx.board();
  const s = b.sourceLines(ref);
  ctx.out(`${ref}: the copy of ${day} is kept, ${plural(s.lines.length, 'line')}${was ? ` (copy ${s.copies.length}; the one before is of ${was.day})` : ''}`);
  ctx.out(countsLine(s));
  const stale = staleUnder(b, ref).filter((x) => !staleBefore.has(x.id));
  for (const x of stale) {
    const gone = [...new Set(x.quotes.filter((y) => y.ref === ref).flatMap((y) => b.quoteChanges(y)))];
    ctx.out(`${quoterText(b, x)} (${cut(x.title, 60)}) is stale: this copy no longer holds ${gone.length === 1 ? 'the line' : `${gone.length} lines`} it quotes (${gone.map((t) => `"${cut(t, 60)}"`).join(', ')}); nobody builds toward it until it quotes this copy again (${ctx.m} quote ${x.no} ${ref}#<lines>), is rewritten or pruned`);
  }
  siftSource(ctx, ref).forEach((l) => ctx.out(l));
  return { ref, day, copies: s.copies.length, stale: stale.map((x) => x.no) };
}

function staleUnder(b, ref) {
  return [...b.cards.values()].filter((c) => c.mark !== 'dropped' && b.requirementStage(c) === 'stale' && b.staleQuotes(c).some((q) => q.ref === ref)).sort((x, y) => x.no - y.no);
}

function countsOf(s) {
  return Object.fromEntries(LINE_STATES.map((st) => [st, s.lines.filter((l) => l.state === st).length]));
}

function countsLine(s) {
  const k = countsOf(s);
  return LINE_STATES.map((st) => `${k[st]} ${st}`).join(' · ');
}

export function showSource(ctx, raw) {
  const ref = oneRef(ctx, raw, 'show source <system>:<key>');
  const b = ctx.board();
  const s = b.sourceLines(ref);
  if (!s) throw new Refusal(`no copy of ${ref} is kept: the session brings its text with ${ctx.m} source ${ref} --file <path>`, ctx.cmd(`source ${ref} --file <path>`));
  const stale = staleUnder(b, ref);
  const mounts = sourceMounts(b, ref);
  const mount = (l) => (l.state === 'not decomposed yet' ? mounts.get(l.no) ?? null : null);
  if (ctx.json) {
    return {
      ref, day: s.copy.day, copies: s.copies.map((c) => ({ day: c.day, lines: c.lines.length, by: c.by })), counts: countsOf(s),
      lines: s.lines.map((l) => ({ no: l.no, text: l.text, state: l.state, by: l.by.map((x) => (x.kind_ === 'pruning' ? `X${x.no}` : x.no)), ...(mount(l) ? { sifted: { level: 'sifted', requirement: mount(l).requirement, p: mount(l).p } } : {}) })),
      stale: stale.map((c) => c.no),
    };
  }
  ctx.out(`source ${ref} · the copy of ${s.copy.day}${s.copies.length > 1 ? ` (${plural(s.copies.length, 'copy', 'copies')})` : ''} · ${countsLine(s)}`);
  const width = String(s.lines.at(-1)?.no ?? 1).length;
  for (const l of s.lines) {
    const m = mount(l);
    ctx.out(`  ${String(l.no).padStart(width)} · ${l.state}${l.by.length ? ` by ${l.by.map((x) => quoterText(b, x)).join(', ')}` : ''}${m ? ` · sifted: under requirement ${m.requirement}${m.p != null ? ` (${m.p.toFixed(2)})` : ''}` : ''} · ${l.text.trim()}`);
  }
  if (s.lines.some((l) => mount(l))) ctx.out(`the sifted lines are the decision model's answers, ${NOT_PROOF}: a line is mounted only by a quote (${ctx.m} quote <card> ${ref}#<lines>)`);
  for (const c of stale) ctx.out(`stale: ${quoterText(b, c)} (${cut(c.title, 60)}) quotes lines this copy no longer holds: ${ctx.m} quote ${c.no} ${ref}#<lines>`);
}

function parseLines(spec, max) {
  const out = new Set();
  for (const part of String(spec).split(',')) {
    const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return { problem: `"${part.trim()}" is no line or range of lines, such as 3 or 3-5` };
    const from = Number(m[1]);
    const to = m[2] ? Number(m[2]) : from;
    if (from < 1 || to < from) return { problem: `${part.trim()} is no range of lines: it starts at 1 and goes up` };
    if (to > max) return { problem: `the copy has ${plural(max, 'line')}, and ${part.trim()} goes past them` };
    for (let i = from; i <= to; i++) out.add(i);
  }
  return { lines: [...out].sort((x, y) => x - y) };
}

function quoteTarget(ctx, raw) {
  const p = parseLabel(raw);
  if (p?.kind === 'pruning') {
    const x = ctx.resolve(raw, ['pruning']);
    if (x.lifted) throw new Refusal(`X${x.no} is lifted: it holds nothing any more; ${NONE}`, ctx.cmd(`show X${x.no}`));
    if (x.dropped) throw new Refusal(`X${x.no} is dropped: it holds nothing any more; ${NONE}`, ctx.cmd(`show X${x.no}`));
    return x;
  }
  if (!p || p.kind !== 'card') throw new Refusal(`${raw} is no card and no pruning: a quote stands on a requirement, a card or a pruning; ${NONE}`, ctx.cmd('requirements'));
  const c = ctx.resolve(raw, ['card']);
  if (c.mark === 'dropped') throw new Refusal(`card ${c.no} is dropped; ${NONE}`, ctx.cmd(`show ${c.no}`));
  return c;
}

// A requirement, a card or a pruning quotes lines of the newest copy of a source; quoting it again replaces what it quoted there.
export function cmdQuote(ctx) {
  const a = ctx.args;
  const [label, ...specs] = a.pos;
  if (!label || !specs.length) throw new UsageError('quote needs what quotes and the lines it quotes', `${ctx.m} quote <card or X> <system>:<key>#<lines>   or   ${ctx.m} quote <card>.<point> <system>:<key>#<lines>   or   ${ctx.m} quote context <system>:<key>#<lines>   (lines such as 3, 3-5 or 2,7-9)`);
  if (label === 'context') return markContext(ctx, specs);
  const pm = String(label).match(/^(.+)\.(\d+)$/);
  const on = quoteTarget(ctx, pm ? pm[1] : label);
  const b = ctx.board();
  let point = null;
  if (pm) {
    const n = Number(pm[2]);
    if (on.kind_ === 'pruning') throw new Refusal(`X${on.no} has no numbered points: a pruning is quoted whole; ${NONE}`, ctx.cmd(`quote X${on.no} <system>:<key>#<lines>`));
    const crit = on.criteria[n - 1];
    if (!crit) throw new Refusal(`${quoterText(b, on)} has ${on.criteria.length ? `points 1 to ${on.criteria.length}` : 'no numbered point'}, not ${pm[2]}; ${NONE}`, ctx.cmd(`show ${on.no}`));
    point = { n, text: crit.text };
  }
  const who = point ? `${quoterText(b, on)}, point ${point.n},` : quoterText(b, on);
  const events = [];
  const said = [];
  for (const spec of specs) {
    const i = spec.lastIndexOf('#');
    const rawRef = i < 0 ? spec : spec.slice(0, i);
    const problem = refProblem(rawRef);
    if (problem) throw new Refusal(`${problem}; ${NONE}`, ctx.retry('<system>:<key>#<lines>'));
    const { ref } = parseRef(rawRef);
    const copy = b.sources.get(ref)?.copies.at(-1);
    if (!copy) throw new Refusal(`no copy of ${ref} is kept, so there is nothing to quote: the session brings its text first; ${NONE}`, ctx.cmd(`source ${ref} --file <path>`));
    if (i < 0 || !spec.slice(i + 1).trim()) throw new UsageError(`${ref} needs the lines quoted, such as ${ref}#3-5; ${ctx.m} show source ${ref} numbers them`, ctx.retry(`${ref}#<lines>`));
    const off = spec.slice(i + 1).trim() === 'none';
    if (off) {
      const taken = (on.quotes ?? []).filter((q) => q.ref === ref && (point ? quotePoint(on, q) === point.n - 1 : !q.point || quotePoint(on, q) < 0));
      if (!taken.length) {
        const pointed = !point && (on.quotes ?? []).some((q) => q.ref === ref);
        throw new Refusal(`${who} quotes nothing of ${ref}${pointed ? ' as a whole: its points quote it, each taken off by its own number' : ''}; ${NONE}`, pointed ? ctx.cmd(`quote ${on.no}.<point> ${ref}#none`) : ctx.cmd(`show ${b.label(on)}`));
      }
      events.push({ do: 'quote', on: on.id, ref, lines: [], ...(point ? { point: point.n, pointText: point.text } : {}) });
      said.push(`${who} no longer quotes ${ref}`);
      continue;
    }
    const got = parseLines(spec.slice(i + 1), copy.lines.length);
    if (got.problem) throw new Refusal(`${got.problem}; ${NONE}`, ctx.cmd(`show source ${ref}`));
    const lines = got.lines.filter((n) => sameLine(copy.lines[n - 1]));
    if (!lines.length) throw new Refusal(`lines ${spec.slice(i + 1)} of ${ref} hold no words; ${NONE}`, ctx.cmd(`show source ${ref}`));
    events.push({ do: 'quote', on: on.id, ref, day: copy.day, copy: copy.n, lines, text: lines.map((n) => copy.lines[n - 1]), ...(point ? { point: point.n, pointText: point.text } : {}) });
    said.push(`${who} quotes ${ref}, ${linesText(lines)} of the copy of ${copy.day}`);
  }
  ctx.append(events);
  said.forEach((l) => ctx.out(l));
  return { on: b.label(on) };
}

function markContext(ctx, specs) {
  const b = ctx.board();
  const events = [];
  const refs = [];
  for (const spec of specs) {
    const i = spec.lastIndexOf('#');
    const rawRef = i < 0 ? spec : spec.slice(0, i);
    const problem = refProblem(rawRef);
    if (problem) throw new Refusal(`${problem}; ${NONE}`, ctx.retry('<system>:<key>#<lines>'));
    const { ref } = parseRef(rawRef);
    const copy = b.sources.get(ref)?.copies.at(-1);
    if (!copy) throw new Refusal(`no copy of ${ref} is kept, so there is nothing to mark: the session brings its text first; ${NONE}`, ctx.cmd(`source ${ref} --file <path>`));
    if (i < 0 || !spec.slice(i + 1).trim()) throw new UsageError(`${ref} needs the lines marked, such as ${ref}#3-5, or ${ref}#none to take the marks off`, ctx.retry(`${ref}#<lines>`));
    if (spec.slice(i + 1).trim() === 'none') {
      if (!b.sources.get(ref).context) throw new Refusal(`no line of ${ref} is marked context; ${NONE}`, ctx.cmd(`show source ${ref}`));
      events.push({ do: 'source.context', ref, lines: [] });
      refs.push(ref);
      continue;
    }
    const got = parseLines(spec.slice(i + 1), copy.lines.length);
    if (got.problem) throw new Refusal(`${got.problem}; ${NONE}`, ctx.cmd(`show source ${ref}`));
    const lines = got.lines.filter((n) => sameLine(copy.lines[n - 1]));
    if (!lines.length) throw new Refusal(`lines ${spec.slice(i + 1)} of ${ref} hold no words; ${NONE}`, ctx.cmd(`show source ${ref}`));
    const states = new Map(b.sourceLines(ref).lines.map((l) => [l.no, l.state]));
    const quoted = lines.filter((n) => !['not decomposed yet', 'context'].includes(states.get(n)));
    if (quoted.length) throw new Refusal(`${linesText(quoted)} of ${ref} ${quoted.length === 1 ? 'is' : 'are'} quoted, and a quoted line asks for something: it is no context; ${NONE}`, ctx.cmd(`show source ${ref}`));
    events.push({ do: 'source.context', ref, day: copy.day, copy: copy.n, lines, text: lines.map((n) => copy.lines[n - 1]) });
    refs.push(ref);
  }
  ctx.append(events);
  const after = ctx.board();
  // the answer names every context line the source holds after the change, the ones marked before too
  for (const ref of new Set(refs)) {
    const s = after.sourceLines(ref);
    const marked = s.lines.filter((l) => l.state === 'context').map((l) => l.no);
    ctx.out(marked.length
      ? `${ref}: ${linesText(marked)} of the copy of ${s.copy.day} ${marked.length === 1 ? 'is' : 'are'} context: counted as neither quoted nor not decomposed yet`
      : `${ref}: no line is marked context any more`);
  }
  return { context: [...new Set(events.map((e) => e.ref))] };
}

export function linesText(lines) {
  const runs = [];
  for (const n of lines) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return `${lines.length === 1 ? 'line' : 'lines'} ${runs.map(([x, y]) => (x === y ? `${x}` : `${x}-${y}`)).join(',')}`;
}

const quotedText = (q) => `${q.ref}, ${linesText(q.lines)} of the copy of ${q.day}: ${q.text.map((t) => `"${cut(t.trim(), 100)}"`).join(' ')}`;

// the lines quoted to each numbered point of a card, the points no line backs and the quotes whose point is gone; null when no quote names a point
export function pointsOf(c) {
  const quotes = (c.quotes ?? []).filter((q) => q.point);
  if (!quotes.length) return null;
  const points = c.criteria.map((cr, i) => ({ point: i + 1, text: cr.text, quotes: quotes.filter((q) => quotePoint(c, q) === i) }));
  return { points, unbacked: points.filter((p) => !p.quotes.length).map((p) => p.point), gone: quotes.filter((q) => quotePoint(c, q) < 0) };
}

function pointLines(c, m) {
  const p = pointsOf(c);
  if (!p) return [];
  const out = ['source lines behind each point:'];
  for (const x of p.points) {
    if (!x.quotes.length) out.push(`  ${x.point}. none`);
    x.quotes.forEach((q, i) => out.push(`  ${i ? ' '.repeat(String(x.point).length + 1) : `${x.point}.`} ${quotedText(q)}`));
  }
  for (const n of p.unbacked) out.push(`finding: point ${n} has no source line behind it: ${m} quote ${c.no}.${n} <system>:<key>#<lines>`);
  for (const q of p.gone) out.push(`finding: ${q.ref}, ${linesText(q.lines)} ${q.lines.length === 1 ? 'is' : 'are'} quoted to point ${q.point.n}, "${cut(q.point.text, 80)}", which card ${c.no} no longer has: quote ${q.lines.length === 1 ? 'it' : 'them'} to a point that stands (${m} quote ${c.no}.<point> ${q.ref}#${q.lines.join(',')}) or take ${q.lines.length === 1 ? 'it' : 'them'} off (${m} quote ${c.no} ${q.ref}#none)`);
  return out;
}

// where a requirement comes from: the quotes of its sources, else the owner's words that agreed it
export function originLines(b, c, m = 'minions') {
  const out = [];
  for (const q of c.quotes ?? []) {
    const gone = b.quoteChanges(q);
    if (!q.point) out.push(`comes from: ${quotedText(q)}`);
    if (gone.length && b.requirementStage(c) === 'stale') out.push(`  stale: the copy of ${b.sources.get(q.ref).copies.at(-1).day} no longer holds ${gone.map((t) => `"${cut(t.trim(), 60)}"`).join(', ')}${q.point ? `, quoted to point ${q.point.n}` : ''}; nobody builds toward it until it quotes that copy again, is rewritten or pruned`);
  }
  out.push(...pointLines(c, m));
  if (!out.length && c.kind === 'requirement') {
    const w = c.accepted?.rule === 'owner' && c.accepted.words ? c.accepted : null;
    out.push(w ? `comes from: the owner's words on ${localDay(w.at)}: "${cut(w.words, 200)}"` : 'comes from: no words of the owner and no quote of a source recorded');
  }
  return out;
}

export function sourceRows(b) {
  const rows = [];
  for (const ref of [...b.sources.keys()].sort()) {
    const s = b.sourceLines(ref);
    if (!s) continue;
    rows.push({ line: `${ref} · the copy of ${s.copy.day} · ${countsLine(s)}`, json: { ref, day: s.copy.day, copies: s.copies.length, counts: countsOf(s) } });
  }
  return rows;
}

export function originJson(b, c) {
  const w = c.accepted?.rule === 'owner' && c.accepted.words ? { words: c.accepted.words, day: localDay(c.accepted.at) } : null;
  return {
    words: w,
    quotes: (c.quotes ?? []).map((q) => ({ ref: q.ref, day: q.day, lines: q.lines, text: q.text, stale: b.quoteChanges(q).length > 0, ...(q.point ? { point: quotePoint(c, q) + 1 || null, quoted_to: { point: q.point.n, text: q.point.text } } : {}) })),
    ...pointsJson(c),
  };
}

function pointsJson(c) {
  const p = pointsOf(c);
  if (!p) return {};
  const one = (q) => ({ ref: q.ref, day: q.day, lines: q.lines, text: q.text });
  return {
    points: p.points.map((x) => ({ point: x.point, text: x.text, quotes: x.quotes.map(one) })),
    findings: [...p.unbacked.map((n) => ({ kind: 'unbacked', point: n })), ...p.gone.map((q) => ({ kind: 'point gone', ...one(q), quoted_to: { point: q.point.n, text: q.point.text } }))],
  };
}
