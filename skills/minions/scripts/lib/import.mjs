import fs from 'node:fs';
import path from 'node:path';
import { NEXT, recDir } from './store.mjs';
import { KINDS, DOC_MAX, normDoc } from './cmd-board.mjs';
import { parseRef } from './refs.mjs';
import { canonTag, tagsOf } from './tags.mjs';
import { readJarlLoop, readScope, JARL_FORMAT } from './jarl.mjs';
import { snapshot, bringUpToDate } from './reimport.mjs';
import { Refusal, UsageError, plural, cut, nowIso, localDay } from './util.mjs';

export const TABLE_FILE = 'Jarl import.md';
const DEFAULT_KINDS = { bug: 'defect' };
const ANALYSIS_KINDS = ['analysis', 'concern', 'concerns', 'finding', 'findings', 'gap', 'gaps', 'insight', 'insights', 'observation', 'observations'];
export const DIFFICULTY_OF_TIER = { light: 'mechanical', standard: 'ordinary', strong: 'hard' };
const ROLE_OF = { worker: 'worker', reviewer: 'reviewer', jarl: 'lead', coordinator: 'lead', merger: 'lead', takeover: 'lead' };
export const IMPORTER = 'jarl';

const issueOrigin = (i) => `jarl:issue:${i.key ?? `#${i.no}`}`;
const rulingOrigin = (r) => `jarl:ruling:${r.date}:${r.slug}`;

function kindMap(ctx, raw) {
  const map = { ...DEFAULT_KINDS };
  for (const part of raw.flatMap((x) => String(x).split(','))) {
    if (!part.trim()) continue;
    const i = part.indexOf('=');
    const from = i > 0 ? part.slice(0, i).trim().toLowerCase() : '';
    const to = i > 0 ? part.slice(i + 1).trim().toLowerCase() : '';
    if (!from || !KINDS.includes(to)) throw new Refusal(`--kind maps a kind of the Jarl loop to a kind of card, <jarl kind>=<${KINDS.join('|')}>; got ${part.trim()}; nothing is recorded`, ctx.retry());
    map[from] = to;
  }
  return map;
}

function refPatterns(ctx, raw) {
  return raw.map((part) => {
    const i = String(part).indexOf('=');
    const system = i > 0 ? part.slice(0, i).trim() : '';
    if (!parseRef(`${system}:x`)) throw new Refusal(`--ref makes references from tags: <system>=<pattern>, such as jira=^[A-Z]+-[0-9]+$; got ${part}; nothing is recorded`, ctx.retry());
    let re;
    try {
      re = new RegExp(part.slice(i + 1));
    } catch (e) {
      throw new Refusal(`--ref ${part}: the pattern does not read: ${e.message}; nothing is recorded`, ctx.retry());
    }
    return { system: system.toLowerCase(), re };
  });
}

export function tagsAndRefs(tags, patterns) {
  const keep = [];
  const refs = [];
  for (const t of tags) {
    const hit = patterns.map((p) => ({ p, m: p.re.exec(t) })).find((x) => x.m);
    if (!hit) keep.push(canonTag(t));
    else refs.push(`${hit.p.system}:${(hit.m[1] ?? hit.m[0]).trim() || t}`);
  }
  return { tags: [...new Set(keep)], refs: [...new Set(refs)] };
}

export function cardDoc(i) {
  const doc = normDoc(i.doc);
  if (doc.length <= DOC_MAX) return doc || undefined;
  const tail = `\n\n… cut at ${DOC_MAX} characters of ${doc.length}; the whole text is in the Jarl loop, issues/${i.file}`;
  return doc.slice(0, DOC_MAX - tail.length) + tail;
}

// A done issue gets none: Jarl closed it behind these very lines, and a criterion with no tick would reopen it here.
function signOffs(i) {
  if (i.state === 'done' || !i.ownerLines.length) return undefined;
  return i.ownerLines.map((text) => ({ text, by: 'owner' }));
}

// The board stops a decision at the start of its date, and Jarl holds a rule through the one it names.
function dayAfter(date) {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + 1);
  return Number.isNaN(at.getTime()) || at.getUTCFullYear() > 9999 ? null : at.toISOString().slice(0, 10);
}

function scopeOf(r, cardOrigin, issueAt) {
  if (!r.appliesTo) return { scope: ['once'], nobody: 'it has no scope' };
  const s = readScope(r.appliesTo);
  // Jarl holds a rule through the day it names and counts that day in UTC.
  if (s.until?.date && nowIso().slice(0, 10) > s.until.date) return { scope: ['once'], nobody: `it ended on ${s.until.date} in the loop` };
  const flat = s.groups.flat();
  const until = s.until?.issue != null ? cardOrigin(s.until.issue) : null;
  const waited = until ? issueAt(s.until.issue) : null;
  if (waited && waited.state !== 'open') return { scope: ['once'], nobody: `it ended when issue ${waited.no} closed in the loop (${waited.status})`, closedIssue: true };
  const day = s.until?.date ? dayAfter(s.until.date) : null;
  const end = day ? `it holds through ${s.until.date}, as in the loop, and ends at the start of ${day}` : s.until?.issue != null && !until ? `it ends when issue ${s.until.issue} closes, which is not in the loop` : null;
  const lost = (why) => ({ scope: ['once'], nobody: why });
  if (flat.length === 1 && flat[0].word === 'loop') return { scope: ['all'], until, day, end };
  if (flat.length === 1 && flat[0].word === 'history') return lost('a one-off decision in the loop');
  const roles = [];
  const filters = [];
  const single = s.groups.every((g) => g.length === 1);
  if (s.groups.length > 1 && !(single && (flat.every((x) => x.word === 'role') || flat.every((x) => x.word === 'issue')))) {
    return lost(`the board has no "or" between other selectors (${r.appliesTo})`);
  }
  const cards = [];
  for (const x of flat) {
    if (x.word === 'role' && ROLE_OF[x.value?.toLowerCase()]) roles.push(ROLE_OF[x.value.toLowerCase()]);
    else if (x.word === 'tag' && x.value) filters.push(`tag:${canonTag(x.value)}`);
    else if (x.word === 'issue' && cardOrigin(Number(String(x.value).replace(/^#/, '')))) cards.push(cardOrigin(Number(String(x.value).replace(/^#/, ''))));
    else return lost(`the board has no scope for ${x.value == null ? x.word : `${x.word} ${x.value}`}`);
  }
  return { scope: [...new Set(roles)], filters, cards, until, day, end };
}

function scopeFor(d, cardIdOf) {
  const scope = [...d.scope];
  if (d.filters?.length) scope.push(...d.filters);
  if (d.cards?.length) scope.push(`card:${d.cards.map((o) => cardIdOf(o)).join(',')}`);
  return scope;
}

const sameScope = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

function supersessionTakenBack(loop, b, old, d) {
  const by = b.decisions.get(old.ended.by);
  if (!by?.imported || by.imported === d.origin) return false;
  const winner = loop.rulings.find((x) => rulingOrigin(x) === by.imported);
  return !winner?.supersedes.includes(d.r.slug);
}

function plan(ctx, loop, kinds, patterns) {
  const b = ctx.board();
  const onBoard = new Map([...b.cards.values()].filter((c) => c.imported).map((c) => [c.imported, c]));
  const decided = new Map([...b.decisions.values()].filter((d) => d.imported).map((d) => [d.imported, d]));
  const inLoop = new Map(loop.issues.map((i) => [i.no, issueOrigin(i)]));
  const fresh = loop.issues.filter((i) => !onBoard.has(issueOrigin(i))).sort((x, y) => (x.priority ?? 9) - (y.priority ?? 9) || x.no - y.no);
  const cards = fresh.map((i) => {
    const { tags, refs } = tagsAndRefs(i.tags, patterns);
    return { i, origin: issueOrigin(i), kind: kinds[String(i.kind ?? '').toLowerCase()] ?? 'task', tags, refs, agreed: !!i.agreed };
  });
  const have = b.seriesTags();
  for (const i of loop.issues) {
    tagsOf(have, tagsAndRefs(i.tags.filter((t) => !have.includes(t)), patterns).tags, (problem) => {
      throw new Refusal(`issue ${i.no} of the loop: ${problem}; nothing is recorded`, ctx.retry());
    });
  }
  const issueAt = (no) => loop.issues.find((i) => i.no === no);
  const reach = loop.rulings.map((r) => ({ r, origin: rulingOrigin(r), ...scopeOf(r, (no) => inLoop.get(no) ?? null, issueAt) }));
  const rulings = reach.filter((d) => !decided.has(d.origin));
  const renewed = [];
  for (const d of reach) {
    const old = decided.get(d.origin);
    if (!old) continue;
    const moved = (d.day ?? null) !== b.endDate(old);
    if (b.decisionInForce(old)) {
      if (d.closedIssue) continue;
      if (!sameScope(old.scope, scopeFor(d, (o) => onBoard.get(o)?.id ?? null))) renewed.push({ ...d, old, change: 'scope' });
      else if (moved) renewed.push({ ...d, old, change: 'end' });
    } else if (!old.ended && b.endDate(old)) {
      if (moved && d.day && d.day > localDay()) renewed.push({ ...d, old, change: 'end' });
    } else if (old.ended && supersessionTakenBack(loop, b, old, d)) renewed.push({ ...d, old, change: 'restored' });
  }
  const known = loop.issues.filter((i) => onBoard.has(issueOrigin(i))).map((i) => ({ i, card: onBoard.get(issueOrigin(i)) }));
  const updates = bringUpToDate(b, known, { kinds, patterns, inLoop });
  const kept = { cards: known.length - updates.filter((u) => u.changed.length).length, rulings: loop.rulings.length - rulings.length - renewed.length };
  return { b, onBoard, decided, inLoop, cards, rulings, renewed, updates, kept };
}

export function cmdImport(ctx) {
  const a = ctx.args;
  const [what, folder] = a.pos;
  if (what !== 'jarl' || !folder) throw new UsageError('import reads a Jarl loop: import jarl <loop folder>', ctx.cmd('import jarl "<loop folder>" --dry'));
  const dry = a.bool('dry');
  const kinds = kindMap(ctx, a.all('kind'));
  const patterns = refPatterns(ctx, a.all('ref'));
  const loop = readJarlLoop(folder, ctx.retry());
  if (!dry) ctx.requireOwner('import', 'importing a Jarl loop onto the board');
  const p = plan(ctx, loop, kinds, patterns);
  const jarlKinds = [...new Set(loop.issues.map((i) => String(i.kind ?? '').toLowerCase()).filter(Boolean))].sort();
  const kindsText = jarlKinds.map((k) => `${k} → ${kinds[k] ?? 'task'}`).join(' · ');
  const analysis = jarlKinds.filter((k) => ANALYSIS_KINDS.includes(k) && !(k in kinds));
  ctx.out(`Jarl loop ${loop.dir} · format ${JARL_FORMAT} · ${plural(loop.issues.length, 'issue')} · ${plural(loop.rulings.length, 'ruling')}`);
  if (dry) return report(ctx, loop, p, kindsText, null, analysis);

  const idOf = (origin, written) => written.find((e) => e.imported === origin)?.id ?? p.onBoard.get(origin)?.id ?? p.decided.get(origin)?.id ?? null;
  const base = p.b.maxRank();
  const items = [];
  p.cards.forEach((c, n) => {
    const by = c.agreed ? 'owner' : IMPORTER;
    items.push({
      do: 'card.add', no: NEXT, by, imported: c.origin, source: snapshot(c.i, p.inLoop), title: c.i.title, why: c.i.why ?? undefined, kind: c.kind,
      difficulty: DIFFICULTY_OF_TIER[c.i.tier] ?? undefined, tags: c.tags, refs: c.refs.length ? c.refs : undefined, criteria: signOffs(c.i), doc: cardDoc(c.i), rank: base + n + 1,
    });
  });
  for (const c of p.cards) {
    const after = c.i.after.map((no) => p.inLoop.get(no)).filter(Boolean);
    const parent = c.i.parent != null ? p.inLoop.get(c.i.parent) : null;
    if (!after.length && !parent) continue;
    items.push((written) => {
      const set = {};
      const ids = after.map((o) => idOf(o, written)).filter(Boolean);
      if (ids.length) set.after = ids;
      const from = parent ? idOf(parent, written) : null;
      if (from) set.from_cards = [from];
      return Object.keys(set).length ? { do: 'card.edit', by: c.agreed ? 'owner' : IMPORTER, card: idOf(c.origin, written), set } : null;
    });
  }
  for (const c of p.cards) {
    if (c.i.state === 'open') continue;
    const by = c.agreed ? 'owner' : IMPORTER;
    items.push((written) => {
      const card = idOf(c.origin, written);
      if (c.i.state === 'done') return { do: 'card.done', by, cards: [card], note: c.i.reason ?? `done in the Jarl loop (${c.i.status})` };
      return { do: 'card.mark', by, cards: [card], state: c.i.state === 'parked' ? 'deferred' : 'dropped', why: c.i.reason ?? `${c.i.status} in the Jarl loop` };
    });
  }
  for (const u of p.updates) items.push(...u.items((origin, written) => idOf(origin, written)));
  const ruling = (d, written, replaces) => {
    const { r } = d;
    const text = d.nobody && r.appliesTo ? `${r.text}\n\n(In the Jarl loop it applied to: ${r.appliesTo}.)` : r.text;
    const owner = r.by === 'owner';
    return {
      do: 'decision', no: NEXT, by: owner ? 'owner' : r.by || IMPORTER, ...(owner && r.quote ? { words: r.quote, via: 'jarl' } : {}),
      imported: d.origin, text: text || r.slug, scope: scopeFor(d, (o) => idOf(o, written)), replaces, until: d.day ? `date:${d.day}` : d.until ? idOf(d.until, written) : undefined,
    };
  };
  for (const d of p.rulings) {
    items.push((written) => ruling(d, written, d.r.supersedes.map((slug) => loop.rulings.find((x) => x.slug === slug)).filter(Boolean).map((x) => idOf(rulingOrigin(x), written)).filter(Boolean)));
  }
  for (const d of p.renewed) {
    items.push((written) => ruling(d, written, d.change === 'restored' ? [] : [d.old.id]));
  }
  const written = items.length ? ctx.append(items) : [];
  const nb = ctx.board();
  const table = writeTable(ctx, loop, nb);
  return report(ctx, loop, { ...p, written }, kindsText, table);
}

function report(ctx, loop, p, kindsText, table, analysis = []) {
  const dry = table == null;
  const renewed = p.renewed;
  const states = { open: 0, done: 0, dropped: 0, parked: 0 };
  let agreed = 0;
  for (const c of p.cards) {
    states[c.i.state] += 1;
    if (c.agreed && c.i.state === 'open') agreed += 1;
  }
  const parts = [
    agreed ? `${agreed} agreed by the owner` : null, states.open - agreed ? `${states.open - agreed} as ${states.open - agreed === 1 ? 'an idea' : 'ideas'}` : null,
    states.done ? `${states.done} done` : null, states.dropped ? `${states.dropped} dropped` : null, states.parked ? `${states.parked} parked` : null,
  ].filter(Boolean);
  const refs = p.cards.reduce((n, c) => n + c.refs.length, 0);
  const nobody = [...p.rulings, ...renewed].filter((d) => d.nobody);
  const ends = [...p.rulings, ...renewed].filter((d) => d.end);
  ctx.out(`${dry ? 'would file' : 'filed'}: ${plural(p.cards.length, 'card')}${parts.length ? ` (${parts.join(', ')})` : ''} · ${plural(p.rulings.length, 'decision')}${refs ? ` · ${plural(refs, 'reference')} from tags` : ''}`);
  const number = (u) => p.b.cards.get(u.card.id).no;
  const changed = p.updates.filter((u) => u.changed.length);
  if (changed.length) {
    ctx.out(`${dry ? 'would bring' : 'brought'} up to date: ${plural(changed.length, 'card')}`);
    for (const u of changed) ctx.out(`  ${number(u)}: ${u.changed.join(', ')}`);
  }
  if (renewed.length) {
    ctx.out(`${dry ? 'would bring' : 'brought'} up to date: ${plural(renewed.length, 'decision')}`);
    for (const d of renewed) {
      const why = { scope: 'the loop changed who it applies to', end: 'the loop has another end date for it than the board', restored: 'the loop no longer has it superseded' }[d.change];
      const now = dry ? 'would be filed again' : `filed again as D${p.written.find((e) => e.do === 'decision' && e.imported === d.origin).no}`;
      ctx.out(`  D${d.old.no} ${d.r.slug}: ${why}; ${now}`);
    }
  }
  for (const u of p.updates) {
    if (u.waits) ctx.out(`note: ${number(u)}: ${u.waits}`);
    if (u.left.length) ctx.out(`note: ${number(u)}: left as the board has it: ${u.left.join(', ')}`);
  }
  const turned = p.cards.filter((c) => c.i.turnedDown && c.i.state === 'open');
  for (const c of turned) ctx.out(`as an idea: issue ${c.i.no}, because the owner's ruling ${c.i.turnedDown} settles it`);
  if (p.kept.cards || p.kept.rulings) ctx.out(`already on the board, left as they are: ${plural(p.kept.cards, 'card')} · ${plural(p.kept.rulings, 'decision')}`);
  if (kindsText) ctx.out(`kinds: ${kindsText}`);
  if (dry && analysis.length) ctx.out(`kinds that read as analysis, not tasks: ${analysis.join(', ')} · to file them as requirements: --kind ${analysis.map((k) => `${k}=requirement`).join(' --kind ')}`);
  const label = (d) => {
    if (dry) return d.r.slug;
    const ev = p.written.find((e) => e.imported === d.origin);
    return ev ? `D${ev.no} ${d.r.slug}` : d.r.slug;
  };
  if (nobody.length) {
    ctx.out(`reaching nobody, ${plural(nobody.length, 'decision')}:`);
    for (const d of nobody) ctx.out(`  ${label(d)}: ${d.nobody}`);
  }
  for (const d of ends) ctx.out(`note: ${label(d)}: ${d.end}`);
  if (table) ctx.out(`table: ${table}`);
  if (dry && (p.cards.length || p.rulings.length || changed.length || renewed.length)) ctx.next(ctx.retry('--words "<the owner\'s exact words>"', { drop: ['dry', 'words'] }));
  return {
    dry, loop: loop.dir, format: JARL_FORMAT, issues: loop.issues.length, rulings: loop.rulings.length,
    cards: { filed: p.cards.length, agreed, ideas: states.open - agreed, done: states.done, dropped: states.dropped, parked: states.parked },
    decisions: { filed: p.rulings.length, renewed: renewed.map((d) => d.r.slug), nobody: nobody.map((d) => d.r.slug) }, kept: p.kept, references: refs, table,
    updated: changed.map((u) => ({ card: number(u), changed: u.changed })),
  };
}

function writeTable(ctx, loop, b) {
  const cards = new Map([...b.cards.values()].filter((c) => c.imported).map((c) => [c.imported, c]));
  const decisions = new Map([...b.decisions.values()].filter((d) => d.imported).map((d) => [d.imported, d]));
  const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const lines = [
    '# Jarl import', '', `Loop: ${loop.dir}`, '',
    '| Issue | Key | Title | Card | Column | References |', '|---|---|---|---|---|---|',
  ];
  for (const i of loop.issues) {
    const c = cards.get(issueOrigin(i));
    lines.push(`| ${i.no} | ${i.key ?? ''} | ${cell(cut(i.title, 120))} | ${c ? c.no : ''} | ${c ? b.column(c) : 'not filed'} | ${c ? cell(c.refs.join(' ')) : ''} |`);
  }
  lines.push('', '| Ruling | Decision | Scope |', '|---|---|---|');
  for (const r of loop.rulings) {
    const d = decisions.get(rulingOrigin(r));
    lines.push(`| ${r.date} · ${cell(r.slug)} | ${d ? `D${d.no}` : ''} | ${d ? cell(d.scope.map((s) => (s.startsWith('card:') ? `card:${b.cardsOf(s.slice(5).split(',')).map((x) => x.no).join(',')}` : s)).join(' ')) : 'not filed'} |`);
  }
  const file = path.join(recDir(ctx.root), TABLE_FILE);
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return file;
}
