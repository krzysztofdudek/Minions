import fs from 'node:fs';
import path from 'node:path';
import { NEXT, readEvents, writerId } from './store.mjs';
import { numberingWriter } from './ids.mjs';
import { probesDir } from './runs.mjs';
import { PROBE_FILES_DIR } from './reqfiles.mjs';
import { sha256File } from './util.mjs';
import { KINDS, CLASSES, normDoc } from './cmd-board.mjs';
import { DIFFICULTIES } from './agents.mjs';
import { parseCriterion } from './input.mjs';
import { checkOfTest } from './bring.mjs';
import { OWN_TESTS } from './state.mjs';
import { Refusal, plural } from './util.mjs';

const NONE = 'nothing is recorded';
const REQUIREMENT_STAGES = ['proposed', 'agreed', 'delivered', 'stale', 'pruned'];
const CARD_STAGES = ['ideas', 'ready', 'doing', 'owner'];
const AGREED = ['agreed', 'delivered', 'stale', 'ready', 'doing'];
// a file written while boards still had a column for analysis may say "in consideration": its card arrives as an idea, not agreed
const MORE = ['in consideration', 'parked'];

function stageOf(f) {
  const [base, ...more] = String(f.stage ?? (f.card ? 'ideas' : 'proposed')).split(',').map((s) => s.trim()).filter(Boolean);
  return { base, analysed: more.includes('in consideration'), parked: more.includes('parked'), unknown: more.filter((m) => !MORE.includes(m)) };
}

// a file's quotes as the record holds them: one per source and point, a gone point's lines left behind with the point
function quoteGroups(f, land) {
  const out = new Map();
  for (const q of f.quotes) {
    if (q.gone) continue;
    const k = `${q.ref}\0${q.point ?? 0}`;
    const g = out.get(k) ?? out.set(k, { ref: q.ref, point: q.point, lines: [] }).get(k);
    if (!g.lines.some((x) => x.n === q.n)) g.lines.push(q);
  }
  return [...out.values()].map((g) => {
    const lines = g.lines.sort((x, y) => x.n - y.n);
    const point = g.point ? { point: g.point, pointText: parseCriterion(f.criteria[g.point - 1], land).c.text } : {};
    return { ref: g.ref, lines: lines.map((q) => q.n), text: lines.map((q) => q.text), ...point };
  });
}

function check(ctx, b, all, old, here) {
  const errors = [];
  const key = (no) => `board:${old}#${no}`;
  const byNo = new Map(all.filter((f) => f.no != null).map((f) => [f.no, f]));
  const known = (n) => byNo.get(n) ?? here.get(key(n)) ?? null;
  const isRequirement = (x) => (x.card === undefined ? x.kind === 'requirement' : !x.card);
  for (const f of all) {
    if (f.errors.length) continue;
    if (f.no == null) {
      errors.push(`${f.name}: it has no number: a move brings the files an export wrote, and a new requirement is filed on this board after it`);
      continue;
    }
    if (f.board !== old) errors.push(`${f.name}: ${f.board ? `board: ${f.board} is not the board the other files come from` : 'it names no board'}: export the board it comes from again`);
    if (f.travels) errors.push(`${f.name}: ${f.travels}, agreed by the owner, is still on its way and its text is in no file: land or drop it on board ${old}, then export that board again`);
    const s = stageOf(f);
    const stages = f.card ? CARD_STAGES : REQUIREMENT_STAGES;
    if (!stages.includes(s.base) || s.unknown.length) errors.push(`${f.name}: stage: ${f.stage} is no stage of ${f.card ? 'an open card' : 'a requirement'}: ${stages.join(', ')}, then ", parked"`);
    if (f.card && (f.kind === 'requirement' || !KINDS.includes(f.kind))) errors.push(`${f.name}: kind: ${f.kind} is no kind of an open card: task, defect or idea`);
    if (f.class && !CLASSES.includes(f.class)) errors.push(`${f.name}: class: ${f.class} is routine, standard or critical`);
    if (f.difficulty && !DIFFICULTIES.includes(f.difficulty)) errors.push(`${f.name}: difficulty: ${f.difficulty} is ${DIFFICULTIES.join(', ')}`);
    for (const p of f.parents) {
      const to = known(p);
      if (!to) errors.push(`${f.name}: parent ${p} is in no file of the folder and was not moved here before: export the board it comes from again`);
      else if (!f.card && !isRequirement(to)) errors.push(`${f.name}: parent ${p} is an open card, and a requirement hangs only under requirements`);
    }
    for (const { no, n } of f.brings) {
      const to = known(no);
      if (!to) errors.push(`${f.name}: brings ${no} is in no file of the folder and was not moved here before: export the board it comes from again`);
      else if (!isRequirement(to)) errors.push(`${f.name}: brings ${no} is an open card, and a card brings the code to a requirement`);
      else if (n != null && (n < 1 || n > to.criteria.length)) errors.push(`${f.name}: brings ${no}.${n} is no criterion of the requirement: it has ${to.criteria.length ? `criteria 1 to ${to.criteria.length}` : 'none'}`);
    }
    if (f.home) {
      const to = known(f.home.no);
      if (!to) errors.push(`${f.name}: home ${f.home.no} is in no file of the folder and was not moved here before: export the board it comes from again`);
      else if (!isRequirement(to)) errors.push(`${f.name}: home ${f.home.no} is an open card, and a card is placed only under a requirement`);
    }
    if (f.breaks?.no != null && !known(f.breaks.no)) errors.push(`${f.name}: breaks ${f.breaks.no} is in no file of the folder and was not moved here before: export the board it comes from again`);
    for (const k of ['after', 'related', 'cause']) {
      for (const n of f[k]) if (!known(n)) errors.push(`${f.name}: ${k} ${n} is in no file of the folder and was not moved here before: export the board it comes from again`);
    }
    for (const q of f.quotes) if (q.point != null && !q.gone && (q.point < 1 || q.point > f.criteria.length)) errors.push(`${f.name}:${q.line}: point ${q.point} is no point of the requirement: it has ${f.criteria.length ? `points 1 to ${f.criteria.length}` : 'no numbered point'}`);
    for (const tag of new Set(f.tags)) {
      const closed = [tag, ...b.tagAncestors(tag)].find((t) => b.series.get(t)?.state === 'closed');
      if (closed) errors.push(`${f.name}: ${closed === tag ? `the tag ${tag} is closed on this board` : `the tag ${tag} stands under ${closed}, which is closed on this board`}, so nothing can be filed under it: reopen it (${ctx.cmd(`tag ${closed} --reopen --words "<the owner's exact words>"`)}) or take the tag off the file`);
    }
  }
  return errors;
}

// The files of another board's export: every requirement and open card in them is filed here in one write, under this board's numbers, with the links between them and the stage it had there.
export function cmdMove(ctx, dir, read, from) {
  const dry = ctx.args.bool('dry');
  const b = ctx.board();
  const all = [...read.files, ...read.cards];
  const old = from.length === 1 ? from[0] : null;
  const errors = [...read.errors];
  if (!old) errors.push(`the files come from ${from.length} boards (${from.join(', ')}): a move brings the export of one board`);
  const key = (no) => `board:${old}#${no}`;
  const here = new Map([...b.cards.values()].filter((c) => old && String(c.imported ?? '').startsWith(`board:${old}#`)).map((c) => [c.imported, c]));
  if (old) errors.push(...check(ctx, b, all, old, here));
  if (errors.length) {
    if (ctx.json) return { dir, from: old, errors, recorded: false };
    errors.forEach((l) => ctx.out(l));
    throw new Refusal(`the files cannot move onto this board in ${plural(errors.length, 'place')}; ${NONE}, here and on the board they came from`, `do: mend the files named above, then ${ctx.retry()}`);
  }
  const land = b.config.landCheck();
  const order = (x, y) => Number(x.card) - Number(y.card) || x.no - y.no;
  const plan = all.filter((f) => !here.has(key(f.no))).sort(order).map((f) => {
    const s = stageOf(f);
    const waits = !!f.change && AGREED.includes(s.base);
    const edited = !waits && f.changed && AGREED.includes(s.base);
    const pruned = s.base === 'pruned';
    return { f, agreed: AGREED.includes(s.base) && !waits && !edited && !s.analysed, parked: s.parked, owner: s.base === 'owner', doing: s.base === 'doing', waits, edited, pruned };
  });
  const kept = all.length - plan.length;
  const requirements = plan.filter((p) => !p.f.card).length;
  const counts = `${plural(requirements, 'requirement')} and ${plural(plan.length - requirements, 'open card')}`;
  const stage = (p) => [p.owner ? "the owner's own task" : p.agreed ? (p.f.card ? 'in Ready' : 'agreed') : p.f.card ? 'an idea' : 'proposed', p.parked ? 'parked' : null].filter(Boolean).join(', ');
  const notes = [
    ...(kept ? [`already here, moved before, and left as they are: ${plural(kept, 'file')}`] : []),
    ...plan.filter((p) => p.waits).map((p) => `${p.f.name}: its text is a change that waits for the owner on board ${old}, so it arrives proposed, to be agreed here`),
    ...plan.filter((p) => p.edited).map((p) => `${p.f.name}: changed on board ${old} since the owner agreed it, so it arrives proposed, to be agreed here`),
    ...plan.filter((p) => p.pruned).map((p) => `${p.f.name}: pruned on board ${old}, whose pruning stays there, so it arrives proposed`),
    ...(plan.some((p) => p.doing) ? [`in work on board ${old}, so in Ready here: ${plan.filter((p) => p.doing).map((p) => p.f.no).join(' ')}`] : []),
    ...(plan.some((p) => p.f.quotes.some((q) => !q.gone)) ? [`the quotes come along; this board keeps no copy of a source until it is given one (${ctx.m} source <system>:<key> --file <path>), and only then tells when a quoted line changes`] : []),
  ];
  const unchecked = [...new Set(plan.flatMap((p) => p.f.tests.map((t) => t.check)))].filter((c) => !b.config.check(c));
  if (unchecked.length) notes.push(`tests are named in checks this board does not have: ${unchecked.join(', ')}; configure them, or those criteria read not met`);
  if (!plan.length) {
    if (ctx.json) return { dir, from: old, moved: [], kept, recorded: false };
    ctx.out(`the ${plural(all.length, 'file')} of board ${old} are all on this board already, moved before; ${NONE}`);
    return;
  }
  if (dry) {
    if (ctx.json) return { dir, from: old, moving: plan.map((p) => ({ file: p.f.name, no: p.f.no, stage: stage(p) })), kept, notes, recorded: false };
    ctx.out(`${plural(all.length, 'file')} of board ${old} read: ${counts} would be filed here, under this board's numbers, with the links between them`);
    for (const p of plan) ctx.out(`- ${p.f.name}: ${p.f.card ? `card ${p.f.no}` : `requirement ${p.f.no}`}, ${stage(p)}`);
    notes.forEach((l) => ctx.out(l));
    ctx.out(`--dry: ${NONE}`);
    ctx.next(ctx.retry('--words "<the owner\'s exact words>"', { drop: ['dry', 'words'] }));
    return;
  }
  const probeCopies = [];
  for (const { f } of plan) for (const file of f.probes.flatMap((p) => p.files)) {
    const from = path.join(dir, PROBE_FILES_DIR, ...file.path.split('/'));
    const to = path.join(probesDir(ctx.root), ...file.path.split('/'));
    if (!fs.existsSync(from) || sha256File(from) !== file.sha256) throw new Refusal(`${f.name}: ${PROBE_FILES_DIR}/${file.path}, a file of its command, is missing from the folder or not the one that was saved; ${NONE}`, `do: export the board it comes from again`);
    if (fs.existsSync(to) && sha256File(to) !== file.sha256) throw new Refusal(`${f.name}: this board holds another file at {probes}/${file.path}; ${NONE}`, `do: mend it, then ${ctx.retry()}`);
    probeCopies.push([from, to]);
  }
  ctx.requireOwner('move', 'moving requirements and cards of another board onto this one, in the stage they had there');
  const actor = ctx.who.caller ?? 'lead';
  const idOf = (written, no) => written.find((e) => e.do === 'card.add' && e.imported === key(no))?.id ?? here.get(key(no))?.id ?? null;
  const base = b.maxRank();
  const wordsOf = (f) => ({ title: f.title, why: f.why ?? undefined, plain: f.plain ?? undefined, criteria: f.criteria.map((t) => parseCriterion(t, land).c), doc: f.doc ? normDoc(f.doc) : undefined });
  const fileOf = new Map(all.map((f) => [f.no, f]));
  const criterionAt = ({ no, n }) => {
    const c = n == null ? null : (fileOf.get(no) ?? here.get(key(no))).criteria[n - 1];
    return typeof c === 'string' ? parseCriterion(c, land).c : c;
  };
  const namesOf = (f, written) => {
    const refs = [...new Set(f.brings.map((x) => x.no))];
    const brings = refs.map((no) => ({ ref: idOf(written, no), criteria: f.brings.filter((x) => x.no === no && x.n != null).map((x) => x.n) }));
    return { brings, ...(f.test ? { red_test: { test: f.test, check: checkOfTest(b, f.brings.map((x) => criterionAt(x))) } } : {}) };
  };
  const events = readEvents(ctx.root);
  const numberer = numberingWriter(events);
  const mayKeep = !numberer || numberer.writer === writerId(ctx.root);
  const taken = new Set([...b.cards.values()].map((c) => c.no));
  const keeps = (f) => mayKeep && !taken.has(f.no);
  // the numbers are settled before the write: a number given to another stands above all that are kept, and the requirements stay ahead of the cards that name them
  let top = Math.max(0, ...[...taken, ...plan.filter((p) => keeps(p.f)).map((p) => p.f.no)].filter((n) => typeof n === 'number'));
  const given = new Map(plan.map(({ f }) => [f, keeps(f) ? f.no : mayKeep ? ++top : NEXT]));
  const items = plan.map(({ f, owner }, i) => (written) => ({
    do: 'card.add', no: given.get(f), by: actor, breaks: f.breaks?.test != null ? { test: f.breaks.test } : undefined, first_version: f.version ?? undefined, imported: key(f.no), ...(f.brings.length ? namesOf(f, written) : wordsOf(f)),
    kind: f.kind, class: f.class ?? undefined, difficulty: f.difficulty ?? undefined, area: f.area ?? undefined,
    tags: f.tags, refs: f.refs.length ? f.refs : undefined, rank: base + i + 1,
    ...(owner ? { for: 'owner' } : {}), ...(f.card ? {} : { tests: OWN_TESTS }),
  }));
  const links = { parents: 'from_cards', after: 'after', related: 'related', cause: 'caused_by' };
  for (const { f } of plan) {
    if (!Object.keys(links).some((k) => f[k].length)) continue;
    items.push((written) => {
      const set = {};
      for (const [k, field] of Object.entries(links)) if (f[k].length) set[field] = f[k].map((n) => idOf(written, n));
      return { do: 'card.edit', by: actor, card: idOf(written, f.no), set };
    });
  }
  for (const { f } of plan) if (f.breaks?.no != null) items.push((written) => ({ do: 'card.under', by: actor, card: idOf(written, f.no), on: idOf(written, f.breaks.no), criterion: f.breaks.criterion, quote: f.breaks.quote }));
  for (const { f } of plan) if (f.home) items.push((written) => ({ do: 'card.home', by: actor, card: idOf(written, f.no), home: idOf(written, f.home.no), hand: f.home.hand, ...(f.home.p != null ? { p: f.home.p } : {}) }));
  for (const { f } of plan) for (const q of quoteGroups(f, land)) items.push((written) => ({ do: 'quote', by: actor, on: idOf(written, f.no), ...q }));
  for (const { f } of plan) for (const t of f.tests) items.push((written) => ({ do: 'criterion.tests', by: actor, card: idOf(written, f.no), criterion: t.criterion, check: t.check, tests: t.tests, every: t.every || undefined, why: t.why }));
  for (const { f } of plan) for (const p of f.probes) items.push((written) => ({ do: 'probe.add', no: NEXT, by: actor, card: idOf(written, f.no), cmd: p.cmd, files: p.files, criterion: p.criterion ?? undefined }));
  for (const [from, to] of probeCopies) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
  const ids = (written, list) => list.map((p) => idOf(written, p.f.no));
  const saidOf = (written) => Object.fromEntries(plan.filter((p) => p.agreed && p.f.agreed.length).map((p) => [idOf(written, p.f.no), { first: p.f.agreed[0], text: p.f.agreed.at(-1) }]));
  const agreed = plan.filter((p) => p.agreed);
  if (agreed.length) items.push((written) => ({ do: 'card.accept', by: 'owner', cards: ids(written, agreed), said: saidOf(written), ...(agreed.some((p) => !p.f.card) ? { tests: OWN_TESTS } : {}) }));
  const parked = plan.filter((p) => p.parked);
  if (parked.length) items.push((written) => ({ do: 'card.mark', by: 'owner', cards: ids(written, parked), state: 'deferred', why: `parked on board ${old}, which it moved from` }));
  const written = ctx.append(items);
  const moved = plan.map((p) => ({ file: p.f.name, was: p.f.no, no: written.find((e) => e.do === 'card.add' && e.imported === key(p.f.no)).no }));
  if (ctx.json) return { dir, from: old, moved, kept, notes, recorded: true };
  ctx.out(`moved from board ${old}: ${counts} filed here, with the links between them under this board's numbers${agreed.length ? `; ${agreed.length} of them ${agreed.length === 1 ? 'arrives' : 'arrive'} agreed by the owner's words` : ''}`);
  ctx.out(`numbers, there → here: ${moved.map((m) => `${m.was} → ${m.no}`).join(', ')}`);
  notes.forEach((l) => ctx.out(l));
  const fresh = freshFolder(dir, b);
  ctx.out(`the folder still holds the files of board ${old}, which a save never changes; this board's own: ${ctx.m} requirements export ${JSON.stringify(fresh)}`);
}

// a folder beside the one the files came from, named for this board, that does not exist yet: a save into it never meets another board's files
export function freshFolder(dir, b) {
  const base = `${dir} ${b.loop ?? 'here'}`;
  let folder = base;
  for (let n = 2; fs.existsSync(folder); n++) folder = `${base} ${n}`;
  return folder;
}
