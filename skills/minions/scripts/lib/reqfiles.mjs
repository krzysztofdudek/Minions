import fs from 'node:fs';
import path from 'node:path';
import { readEvents } from './store.mjs';
import { probesDir } from './runs.mjs';
import { firstWorked } from './shipping.mjs';
import { parseArgs } from './args.mjs';
import { Ctx } from './context.mjs';
import { parseCriterion, emptyCriterion, criterionText } from './input.mjs';
import { parseRef, refProblem } from './refs.mjs';
import { sameCriterion } from './rebase.mjs';
import { agreedText, sameLine, byRank, quotePoint, partOn, changeAgreed, changedSinceAgreed } from './state.mjs';
import { holdsMatters, isMatter, NO_PRODUCT, nameProduct } from './door.mjs';
import { Refusal, UsageError, plural, cut, localDay } from './util.mjs';
import { linesText } from './sources.mjs';
import { fileStem } from './relink.mjs';
import * as B from './cmd-board.mjs';
import * as S from './sources.mjs';
import { cmdMove } from './reqmove.mjs';
import { homeOf } from './tree.mjs';

const NONE = 'nothing is recorded';
const KEYS = ['no', 'board', 'title', 'stage', 'parent', 'tags', 'refs', 'change', 'version', 'after', 'related', 'cause', 'travels', 'changed', 'difficulty', 'area'];
const CARD_KEYS = ['no', 'board', 'kind', 'title', 'stage', 'brings', 'test', 'parent', 'home', 'after', 'related', 'cause', 'tags', 'refs', 'class', 'difficulty', 'area', 'breaks'];
const SECTIONS = ['For the owner', 'Why', 'Criteria', 'Tests', 'Agreed', 'Quotes', 'Document'];
const CARD_SECTIONS = ['For the owner', 'Why', 'Criteria', 'Tests', 'Probes', 'Document'];
// what a card that names criteria may hold besides its header: none of it is its own text
const NOT_TEXT = ['Probes'];
export const PROBE_FILES_DIR = 'Probe files';
export const CARDS_DIR = 'Open cards';
const live = (c) => c.mark !== 'dropped';

function dirArg(ctx, verb) {
  const raw = ctx.args.pos[1];
  if (!raw) throw new UsageError(`requirements ${verb} needs the folder of the files`, `${ctx.m} requirements ${verb} <folder>${verb === 'import' ? ' [--dry]' : ''}`);
  return path.resolve(ctx.cwd, raw);
}

// what a requirement reads with the edits that wait on it applied: the files hold the text a change proposed, so that importing them again files it no second time
function effective(b, card) {
  const changes = b.pendingChanges(card.id).filter((ch) => ch.what === 'edit' && ch.set);
  return { ...card, ...Object.assign({}, ...changes.map((ch) => ch.set)), change: changes.at(-1) ?? null };
}

function stageOf(b, c) {
  const stage = b.requirementStage(c) ?? b.column(c);
  return `${stage}${c.mark === 'deferred' ? ', parked' : ''}`;
}

// a card's own stage, apart from its being parked: a parked card keeps what it was before the mark
function cardStage(b, c) {
  const base = c.for === 'owner' ? 'owner' : !c.accepted ? 'ideas' : b.inOpenBatch(c) || c.carried ? 'doing' : 'ready';
  return `${base}${c.mark === 'deferred' ? ', parked' : ''}`;
}

export function fileName(c) {
  return `${fileStem(c.no, c.title)}.md`;
}

function pointHead(card, q) {
  const at = quotePoint(card, q);
  return at == null ? '' : at < 0 ? `point ${q.point.n} (gone): ` : `point ${at + 1}: `;
}

// the tests each criterion of the file names, read by the criterion the card holds them under
function testLines(card, criteria) {
  return Object.entries(card.named ?? {}).flatMap(([k, x]) => {
    const i = card.criteria[k] ? criteria.findIndex((y) => sameCriterion(y, card.criteria[k])) : -1;
    return i < 0 ? [] : [[i, JSON.stringify({ check: x.check, tests: x.tests, ...(x.every ? { every: true } : {}), ...(x.why ? { why: x.why } : {}) })]];
  }).sort((x, y) => x[0] - y[0]).map(([i, v]) => `- ${i + 1} ${v}`);
}

// a change that travels with cards is agreed before it comes into force, and the act that pins its text holds no words: they stand on the change
function wordsInForce(b, card) {
  const g = card.agreed;
  if (g?.by !== 'owner' || g.words) return g;
  // a change that brings a new requirement is agreed by the yes to that requirement, which changeAgreed reads for every part of it
  return [...b.changes.values()].filter((x) => partOn(x, card)).map((x) => ({ x, a: changeAgreed(b, x) })).filter(({ x, a }) => a?.words && (x.inForce?.n === g.n || a.n === g.n)).sort((x, y) => x.a.n - y.a.n).at(-1)?.a ?? g;
}

// his words and the day: of the first yes, and of the yes to the text as it reads now where that is another one
function agreedLines(b, card) {
  const a = card.accepted;
  const g = card.agreed;
  const now = wordsInForce(b, card);
  const said = (x, at) => (x?.by === 'owner' && x.words && at ? `- ${localDay(at)} ${JSON.stringify(x.words)}` : null);
  return [...new Set([said(a, a?.at ?? (g && g.n === a?.n ? g.at : null)), said(now, now?.at)].filter(Boolean))];
}

// what one export holds, by id: a link to anything else is left out
const heldBy = (b) => b.m('reqfiles.held', () => new Set([...treeCards(b), ...openCards(b)].map((c) => c.id)));
const heldNos = (b, ids, held) => b.cardsOf(ids).filter((x) => held.has(x.id)).map((x) => x.no);
const linkLines = (b, c, held) => [['after', c.after], ['related', c.related], ['cause', c.caused_by]].flatMap(([k, ids]) => {
  const nos = heldNos(b, ids, held);
  return nos.length ? [`${k}: ${nos.join(' ')}`] : [];
});

// what a defect says it breaks: a criterion of a thing the export holds, or a test; the owner's words of a decision stay with the board
function breaksLine(b, c, held) {
  const x = c.breaks;
  if (!x) return [];
  if (x.test != null) return [`breaks: ${JSON.stringify({ test: x.test })}`];
  return held.has(x.ref) ? [`breaks: ${JSON.stringify({ no: b.cards.get(x.ref).no, ...(x.criterion ? { criterion: x.criterion } : {}), quote: x.quote })}`] : [];
}

export function fileText(b, card, version = card.firstVersion) {
  const c = effective(b, card);
  const parents = b.requirementsOf(card).map((r) => r.no);
  const travels = b.onItsWay(card).filter((w) => w.agreed).map((w) => `C${w.ch.no}`);
  const head = [
    `no: ${card.no}`,
    ...(b.loop ? [`board: ${b.loop}`] : []),
    `title: ${c.title}`,
    `stage: ${stageOf(b, card)}`,
    ...(parents.length ? [`parent: ${parents.join(' ')}`] : []),
    ...(c.tags.length ? [`tags: ${c.tags.join(' ')}`] : []),
    ...(c.refs.length ? [`refs: ${c.refs.join(' ')}`] : []),
    ...(c.change ? [`change: C${c.change.no}`] : []),
    ...(version ? [`version: ${version}`] : []),
    ...linkLines(b, card, heldBy(b)),
    ...(travels.length ? [`travels: ${travels.join(' ')}`] : []),
    ...(changedSinceAgreed(card) ? ['changed: since agreed'] : []),
    ...(card.difficulty !== 'ordinary' ? [`difficulty: ${card.difficulty}`] : []),
    ...(card.area ? [`area: ${card.area}`] : []),
  ];
  const out = ['---', ...head, '---'];
  const section = (name, body) => out.push('', `## ${name}`, '', body);
  if (c.plain) section('For the owner', c.plain);
  if (c.why) section('Why', c.why);
  if (c.criteria.length) section('Criteria', c.criteria.map((x) => `- ${criterionText(x)}`).join('\n'));
  const tests = testLines(card, c.criteria);
  if (tests.length) section('Tests', tests.join('\n'));
  const agreed = agreedLines(b, card);
  if (agreed.length) section('Agreed', agreed.join('\n'));
  const rank = (q) => { const at = quotePoint(card, q); return at == null ? 0 : at < 0 ? 1e6 + q.point.n : at + 1; };
  const quotes = (card.quotes ?? []).filter((q) => q.lines.length).sort((x, y) => x.ref.localeCompare(y.ref) || rank(x) - rank(y)).flatMap((q) => q.lines.map((n, i) => `- ${pointHead(card, q)}${q.ref}#${n} · ${String(q.text[i] ?? '').trim()}`));
  if (quotes.length) section('Quotes', quotes.join('\n'));
  if (c.doc) section('Document', c.doc);
  return `${out.join('\n')}\n`;
}

// the criteria a card names, by the numbers they have in the requirements' files: one no file holds yet is named by its requirement alone
function namedInFiles(b, c, held) {
  return (c.brings ?? []).filter((x) => held.has(x.ref)).flatMap((x) => {
    const req = b.cards.get(x.ref);
    const { criteria } = effective(b, req);
    const ns = x.whole ? [] : x.points.map((p) => (p.c ? criteria.findIndex((y) => sameCriterion(y, p.c)) : -1)).filter((i) => i >= 0);
    return ns.length ? ns.map((i) => `${req.no}.${i + 1}`) : [`${req.no}`];
  });
}

// an open card under the tree, with the links that stay among what an export holds; one that names criteria has its text in the files of their requirements
export function cardFileText(b, c, held) {
  const brings = namedInFiles(b, c, held);
  const line = (k, v) => (v.length ? [`${k}: ${v.join(' ')}`] : []);
  const h = homeOf(b, c);
  const placed = h && (h.by === 'hand' || h.by === 'sifted') && held.has(h.req.id) ? [`home: ${h.req.no} ${h.by === 'hand' ? 'by hand' : `sifted${h.p != null ? ` ${h.p}` : ''}`}`] : [];
  const head = [
    `no: ${c.no}`,
    ...(b.loop ? [`board: ${b.loop}`] : []),
    `kind: ${c.kind}`,
    `title: ${c.title}`,
    `stage: ${cardStage(b, c)}`,
    ...line('brings', brings),
    ...(brings.length && c.redTest ? [`test: ${c.redTest.test}`] : []),
    ...line('parent', heldAbove(b, c, held).map((x) => x.no)),
    ...placed,
    ...linkLines(b, c, held),
    ...breaksLine(b, c, held),
    ...line('tags', c.tags),
    ...line('refs', c.refs ?? []),
    `class: ${c.class}`,
    `difficulty: ${c.difficulty}`,
    ...(c.area ? [`area: ${c.area}`] : []),
  ];
  const out = ['---', ...head, '---'];
  const section = (name, body) => out.push('', `## ${name}`, '', body);
  const probes = shownBy(b, c);
  const probeSection = () => probes.length && section('Probes', probes.map((p) => `- ${p.criterion != null ? p.criterion + 1 : '-'} ${JSON.stringify({ cmd: p.cmd, ...(p.files.length ? { files: p.files } : {}) })}`).join('\n'));
  if (brings.length) {
    probeSection();
    return `${out.join('\n')}\n`;
  }
  if (c.plain) section('For the owner', c.plain);
  if (c.why) section('Why', c.why);
  if (c.criteria.length) section('Criteria', c.criteria.map((x) => `- ${criterionText(x)}`).join('\n'));
  const tests = testLines(c, c.criteria);
  if (tests.length) section('Tests', tests.join('\n'));
  probeSection();
  if (c.doc) section('Document', c.doc);
  return `${out.join('\n')}\n`;
}

// the commands that show an open defect broken
const shownBy = (b, c) => (c.kind === 'defect' ? b.liveProbes(c) : []);

// the nearest cards above a card that the export holds: a card filed from finished work hangs under what that work came from
function heldAbove(b, card, held) {
  const out = [];
  const seen = new Set([card.id]);
  for (let level = b.cameFrom(card); level.length;) {
    const next = [];
    for (const x of level) {
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      if (held.has(x.id)) out.push(x);
      else next.push(...b.cameFrom(x));
    }
    level = next;
  }
  return out.sort((x, y) => Number(x.no) - Number(y.no));
}

// the cards still to do that hang under a requirement, or that the tree gives a place by hand or by the decision model
export function openCards(b) {
  return [...b.cards.values()].filter((c) => c.kind !== 'requirement' && !isMatter(c) && live(c) && !c.done && !c.landed && (!b.boundaryOf(c).own || homeOf(b, c))).sort(byRank);
}

function treeCards(b) {
  return [...b.cards.values()].filter((c) => c.kind === 'requirement' && live(c)).sort(byRank);
}

function mdFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md') && fs.statSync(path.join(dir, f)).isFile()).sort();
}

function headerNo(text) {
  const m = String(text).match(/^---\n(?:.*\n)*?no:[ \t]*(\d+)[ \t]*\n/);
  return m ? Number(m[1]) : null;
}

function headerBoard(text) {
  const head = String(text).match(/^---\n((?:.*\n)*?)---\n/);
  const m = head && head[1].match(/^board:[ \t]*(.+?)[ \t]*$/m);
  return m ? m[1] : null;
}

export function cmdExport(ctx) {
  const dir = dirArg(ctx, 'export');
  const b = ctx.board();
  if (fs.existsSync(dir) && !fs.statSync(dir).isDirectory()) throw new Refusal(`${dir} is a file, not a folder; ${NONE}`, ctx.retry());
  const cards = treeCards(b);
  const names = new Map(cards.map((c) => [fileName(c), c]));
  const byNo = new Map(cards.map((c) => [c.no, c]));
  const open = openCards(b);
  const held = new Set([...cards, ...open].map((c) => c.id));
  const sub = path.join(dir, CARDS_DIR);
  const opened = new Map(open.map((c) => [fileName(c), c]));
  const mine = (text) => headerBoard(text) == null || headerBoard(text) === b.loop;
  const taken = [...[...names.keys()].map((n) => path.join(dir, n)), ...[...opened.keys()].map((n) => path.join(sub, n))]
    .filter((file) => fs.existsSync(file) && !mine(fs.readFileSync(file, 'utf8')));
  if (taken.length) throw new Refusal(`the folder holds files of another board under the names this save writes: ${taken.map((f) => path.relative(dir, f)).join(', ')}; a save never changes another board's files, so ${NONE}`, `do: save into a fresh folder: ${ctx.m} requirements export <folder>`);
  fs.mkdirSync(dir, { recursive: true });
  for (const file of open.flatMap((c) => shownBy(b, c)).flatMap((p) => p.files)) {
    const from = path.join(probesDir(ctx.root), ...file.path.split('/'));
    if (!fs.existsSync(from)) continue;
    const to = path.join(dir, PROBE_FILES_DIR, ...file.path.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
  const worked = firstWorked(b, readEvents(ctx.root));
  const onWay = [...new Set(cards.flatMap((c) => b.onItsWay(c).filter((w) => w.agreed).map((w) => `C${w.ch.no}`)))];
  let written = 0;
  let same = 0;
  const removed = [];
  const fresh = [];
  for (const f of mdFiles(dir)) {
    if (names.has(f)) continue;
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    if (!mine(text)) continue;
    const no = headerNo(text);
    if (no == null) {
      fresh.push(f);
      continue;
    }
    if (byNo.has(no) || b.find('card', no)) {
      fs.rmSync(path.join(dir, f));
      removed.push(f);
    }
  }
  for (const [name, c] of names) {
    const file = path.join(dir, name);
    const text = fileText(b, c, c.firstVersion ?? worked.get(c.id));
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) {
      same++;
      continue;
    }
    fs.writeFileSync(file, text);
    written++;
  }
  for (const f of mdFiles(sub)) {
    if (opened.has(f)) continue;
    const text = fs.readFileSync(path.join(sub, f), 'utf8');
    const no = headerNo(text);
    if (no == null || !b.find('card', no) || !mine(text)) continue;
    fs.rmSync(path.join(sub, f));
    removed.push(`${CARDS_DIR}/${f}`);
  }
  if (open.length) fs.mkdirSync(sub, { recursive: true });
  for (const [name, c] of opened) {
    const file = path.join(sub, name);
    const text = cardFileText(b, c, held);
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) {
      same++;
      continue;
    }
    fs.writeFileSync(file, text);
    written++;
  }
  if (fs.existsSync(sub) && !fs.readdirSync(sub).length) fs.rmSync(sub, { recursive: true });
  const cardsSaid = open.length ? ` and ${plural(open.length, 'open card')} under them to ${CARDS_DIR} in it` : '';
  if (ctx.json) return { dir, requirements: cards.length, cards: open.length, written, unchanged: same, removed, new: fresh, onTheirWay: onWay };
  ctx.out(`exported ${plural(cards.length, 'requirement')} to ${dir}${cardsSaid}: ${written} written, ${same} unchanged${removed.length ? `, ${removed.length} removed (renamed, dropped or done): ${removed.join(', ')}` : ''}`);
  if (onWay.length) ctx.out(`agreed by the owner and still on their way, so not in these files: ${onWay.join(' ')}; another board refuses the files until each has landed or is dropped and they are saved again`);
  if (fresh.length) ctx.out(`left as they are, with no number yet, for an import to file: ${fresh.join(', ')}`);
}

function parseFile(name, text, card = false) {
  const keys = card ? CARD_KEYS : KEYS;
  const sectionNames = card ? CARD_SECTIONS : SECTIONS;
  const errs = [];
  const err = (line, what) => errs.push(`${name}:${line}: ${what}`);
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const head = {};
  if (lines[0] !== '---') return { errors: [`${name}:1: a file starts with a header between two lines of ---`] };
  let i = 1;
  for (; i < lines.length && lines[i] !== '---'; i++) {
    const m = lines[i].match(/^([a-z]+):[ \t]*(.*)$/);
    if (!m) {
      if (lines[i].trim()) err(i + 1, `"${cut(lines[i], 60)}" is no header line <key>: <value>`);
      continue;
    }
    if (!keys.includes(m[1])) err(i + 1, `${m[1]} is no header key: ${keys.join(', ')}`);
    else if (m[1] in head) err(i + 1, `${m[1]} is given twice`);
    else head[m[1]] = m[2].trim();
  }
  if (i >= lines.length) return { errors: [`${name}: the header has no closing line ---`] };
  const sections = {};
  let current = null;
  for (i++; i < lines.length; i++) {
    const l = lines[i];
    const m = current !== 'Document' && l.match(/^## (.+?)\s*$/);
    if (m) {
      if (!sectionNames.includes(m[1])) err(i + 1, `${m[1]} is no section: ${sectionNames.join(', ')}`);
      else if (m[1] in sections) err(i + 1, `the section ${m[1]} is given twice`);
      current = m[1];
      sections[current] = { line: i + 1, lines: [] };
      continue;
    }
    if (!current) {
      if (l.trim()) err(i + 1, 'text before the first section: it goes under a ## heading');
      continue;
    }
    sections[current].lines.push(l);
  }
  const body = (k) => {
    const s = sections[k];
    if (!s) return null;
    const ls = [...s.lines];
    while (ls.length && !ls[0].trim()) ls.shift();
    while (ls.length && !ls.at(-1).trim()) ls.pop();
    return ls.length ? ls.join('\n') : null;
  };
  const list = (k, each) => {
    const s = sections[k];
    if (!s) return [];
    const out = [];
    s.lines.forEach((l, j) => {
      if (!l.trim()) return;
      const m = l.match(/^- (.+)$/);
      if (!m) return err(s.line + j + 1, `a line of ${k} is a list item "- …"`);
      const got = each(m[1].trim(), s.line + j + 1);
      if (got) out.push(got);
    });
    return out;
  };
  const no = head.no ? Number(head.no) : null;
  if (head.no && !/^\d+$/.test(head.no)) err(2, `no: ${head.no} is no card number`);
  if (!head.title) errs.push(`${name}: the header has no title`);
  const numbers = (k) => {
    const got = (head[k] ?? '').split(/\s+/).filter(Boolean);
    for (const p of got) if (!/^\d+$/.test(p)) errs.push(`${name}: ${k} ${p} is no card number`);
    return got.map(Number);
  };
  const parents = numbers('parent');
  let home = null;
  if (head.home != null) {
    const m = head.home.match(/^(\d+) (?:(by hand)|sifted(?: (\d*\.?\d+))?)$/);
    if (!m) errs.push(`${name}: home: ${head.home} reads "<requirement> by hand" or "<requirement> sifted <how sure, 0 to 1>"`);
    else home = { no: Number(m[1]), hand: !!m[2], p: m[3] != null ? Number(m[3]) : null };
  }
  const brings = (head.brings ?? '').split(/\s+/).filter(Boolean).flatMap((t) => {
    const m = /^(\d+)(?:\.(\d+))?$/.exec(t);
    if (!m) errs.push(`${name}: brings ${t} reads <requirement>.<n>, a criterion the card brings the code to`);
    return m ? [{ no: Number(m[1]), n: m[2] ? Number(m[2]) : null }] : [];
  });
  if (head.test && !brings.length) errs.push(`${name}: test goes with brings, the criterion the failing test shows broken`);
  if (brings.length) for (const k of Object.keys(sections).filter((x) => !NOT_TEXT.includes(x))) errs.push(`${name}:${sections[k].line}: a card that names the criteria it brings the code to holds no text of its own: take the section ${k} out`);
  const links = { after: numbers('after'), related: numbers('related'), cause: numbers('cause') };
  const refs = (head.refs ?? '').split(/\s+/).filter(Boolean);
  for (const r of refs) if (refProblem(r)) errs.push(`${name}: refs: ${refProblem(r)}`);
  let seen = 0;
  const criteria = list('Criteria', (t, line) => {
    seen++;
    const empty = emptyCriterion([t]);
    return empty ? err(line, empty.replace('criterion 1,', `criterion ${seen},`)) : t;
  });
  const quotes = list('Quotes', (t, line) => {
    const m = t.match(/^(?:point (\d+)( \(gone\))?: )?(\S+)#(\d+)(?: · (.*))?$/);
    const r = m && parseRef(m[3]);
    if (!r) return err(line, `a quote reads "- <system>:<key>#<line> · <the text of that line>", or "- point <n>: <system>:<key>#<line> · <the text of that line>" for a line behind point n of the criteria, got "${cut(t, 60)}"`);
    return { ref: r.ref, n: Number(m[4]), text: m[5] ?? '', point: m[1] ? Number(m[1]) : null, gone: !!m[2], line };
  });
  const numbered = (k, what, read) => list(k, (t, line) => {
    const m = t.match(/^(\S+) (.+)$/);
    let v = null;
    try {
      v = m && read(m[1], JSON.parse(m[2]));
    } catch {}
    return v || err(line, `a line of ${k} reads ${what}, got "${cut(t, 60)}"`);
  });
  const at = (n) => (/^\d+$/.test(n) && n >= 1 && n <= criteria.length ? n - 1 : null);
  const tests = numbered('Tests', '"- <criterion> {"check": …, "tests": [...]}"', (n, v) => at(n) != null && typeof v.check === 'string' && Array.isArray(v.tests) && { criterion: at(n), ...v });
  const insideFolder = (p) => typeof p === 'string' && !path.isAbsolute(p) && !p.split(/[\\/]/).includes('..');
  const probes = numbered('Probes', '"- <criterion, or -> {"cmd": …}"', (n, v) => typeof v.cmd === 'string' && (v.files ?? []).every((x) => insideFolder(x.path)) && { criterion: /^\d+$/.test(n) ? n - 1 : null, cmd: v.cmd, files: v.files ?? [] });
  const agreed = list('Agreed', (t, line) => {
    const m = t.match(/^(\d{4}-\d\d-\d\d) (".*")$/);
    try {
      if (m) return { at: `${m[1]}T12:00:00.000Z`, words: JSON.parse(m[2]) };
    } catch {}
    return err(line, `a line of Agreed reads "- <yyyy-mm-dd> "<his words>"", got "${cut(t, 60)}"`);
  });
  let breaks = null;
  if (head.breaks) {
    try {
      const v = JSON.parse(head.breaks);
      if (typeof v.test === 'string' || (Number.isInteger(v.no) && typeof v.quote === 'string')) breaks = v;
    } catch {}
    if (!breaks) errs.push(`${name}: breaks: ${head.breaks} names a test, or a number with its quote`);
  }
  return {
    errors: errs, name, no, tests, breaks, travels: head.travels || null, changed: !!head.changed, probes, agreed, version: head.version || null, change: head.change ?? null, board: head.board ?? null, card, kind: card ? head.kind ?? 'task' : 'requirement', stage: head.stage ?? null,
    class: head.class ?? null, difficulty: head.difficulty ?? null, area: head.area ?? null, brings, test: head.test || null, ...links,
    title: head.title ?? '', parents, home, tags: (head.tags ?? '').split(/\s+/).filter(Boolean), refs: refs.map((r) => parseRef(r)?.ref ?? r),
    plain: body('For the owner'), why: body('Why'), criteria, quotes, doc: body('Document'),
  };
}

// a file's quotes, and a card's, in groups: one per source and point, the whole card's apart and a gone point's apart
const groupKey = (ref, point, gone) => JSON.stringify([ref, point ?? 0, gone ? 1 : 0]);
const keyParts = (k) => { const [ref, point, gone] = JSON.parse(k); return { ref, point: point || null, gone: !!gone }; };

function quotesByGroup(list) {
  const out = new Map();
  for (const q of list) {
    const k = groupKey(q.ref, q.point, q.gone);
    (out.get(k) ?? out.set(k, []).get(k)).push(q);
  }
  return out;
}

function cardGroups(card) {
  const out = new Map();
  for (const q of (card?.quotes ?? []).filter((x) => x.lines.length)) {
    const at = quotePoint(card, q);
    const k = at == null ? groupKey(q.ref, null, false) : at < 0 ? groupKey(q.ref, q.point.n, true) : groupKey(q.ref, at + 1, false);
    const was = out.get(k) ?? out.set(k, { lines: [], text: [] }).get(k);
    q.lines.forEach((n, i) => { if (!was.lines.includes(n)) (was.lines.push(n), was.text.push(q.text[i])); });
  }
  for (const g of out.values()) {
    const order = g.lines.map((n, i) => [n, g.text[i]]).sort((x, y) => x[0] - y[0]);
    g.lines = order.map((x) => x[0]);
    g.text = order.map((x) => x[1]);
  }
  return out;
}

const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const crit = (landCheck) => (t) => criterionText(parseCriterion(t, landCheck).c);

// what one file asks of the board: the steps, each a command with its arguments, and the errors that stop the import before anything is recorded
function planFile(ctx, f, cards) {
  const b = ctx.board();
  const errors = [];
  const norm = crit(b.config.landCheck());
  for (const p of f.parents) {
    const r = b.find('card', p);
    if (!r || r.kind !== 'requirement' || !live(r)) errors.push(`${f.name}: parent ${p} is no requirement on the board: file it first`);
  }
  const card = f.no != null ? cards.get(f.no) : null;
  if (f.no != null && !card) errors.push(`${f.name}: no requirement ${f.no} is on the board${b.find('card', f.no) ? ` (card ${f.no} is no requirement, or it is dropped)` : ''}`);
  const quotes = quotesByGroup(f.quotes);
  const points = f.no != null && cards.get(f.no) ? cards.get(f.no).criteria.length : f.criteria.length;
  for (const q of f.quotes) if (q.point != null && !q.gone && (q.point < 1 || q.point > points)) errors.push(`${f.name}:${q.line}: point ${q.point} is no point of the requirement: it has ${points ? `points 1 to ${points}` : 'no numbered point'}`);
  const quoteSteps = (no, had) => {
    const steps = [];
    const keys = [...new Set([...quotes.keys(), ...had.keys()])].map((k) => ({ k, ...keyParts(k) })).sort((x, y) => x.ref.localeCompare(y.ref) || Number(x.gone) - Number(y.gone) || (x.point ?? 0) - (y.point ?? 0));
    const changed = keys.filter(({ k }) => {
      const want = (quotes.get(k) ?? []).map((q) => q.n).sort((x, y) => x - y);
      const was = had.get(k);
      if (was && same(want, was.lines)) {
        for (const q of quotes.get(k)) {
          const t = was.text[was.lines.indexOf(q.n)];
          if (sameLine(q.text) !== sameLine(t)) errors.push(`${f.name}:${q.line}: ${q.ref}#${q.n} reads "${cut(String(t).trim(), 60)}" where the board quotes it, not "${cut(q.text, 60)}"`);
        }
        return false;
      }
      return want.length || was;
    });
    // taking the whole card's quote of a source off takes the quotes of its gone points with it: a file keeps both or neither
    const resets = new Set();
    for (const x of changed.filter((y) => y.gone)) {
      if ((quotes.get(x.k) ?? []).length) errors.push(`${f.name}: ${x.ref} quoted to point ${x.point}, which is gone, can only be taken away or quoted to a point that stands, not changed`);
      else resets.add(x.ref);
    }
    for (const x of changed.filter((y) => !y.point && !y.gone && !(quotes.get(y.k) ?? []).length)) {
      if (keys.some((y) => y.ref === x.ref && y.gone && (quotes.get(y.k) ?? []).length)) errors.push(`${f.name}: taking off the quote of ${x.ref} takes off its quotes to gone points too: take those lines away as well, or keep the quote`);
      resets.add(x.ref);
    }
    for (const ref of resets) steps.push({ argv: ['quote', String(no), `${ref}#none`], says: `quote nothing of ${ref}${keys.some((y) => y.ref === ref && y.point) ? ' as a whole' : ''} any more` });
    for (const x of changed) {
      if (x.gone) continue;
      const want = (quotes.get(x.k) ?? []).map((q) => q.n).sort((p, q) => p - q);
      const who = x.point ? `${no}.${x.point}` : String(no);
      const what = x.point ? `, to point ${x.point}` : '';
      if (!want.length) {
        if (x.point) steps.push({ argv: ['quote', who, `${x.ref}#none`], says: `quote nothing of ${x.ref} to point ${x.point} any more` });
        continue;
      }
      const copy = b.sources.get(x.ref)?.copies.at(-1);
      if (!copy) {
        errors.push(`${f.name}: no copy of ${x.ref} is kept, so nothing of it can be quoted: ${ctx.m} source ${x.ref} --file <path>`);
        continue;
      }
      for (const q of quotes.get(x.k)) {
        const t = copy.lines[q.n - 1];
        if (t == null) errors.push(`${f.name}:${q.line}: the copy of ${x.ref} of ${copy.day} has ${plural(copy.lines.length, 'line')}, not ${q.n}`);
        else if (sameLine(q.text) !== sameLine(t)) errors.push(`${f.name}:${q.line}: line ${q.n} of the copy of ${x.ref} of ${copy.day} reads "${cut(t.trim(), 60)}", not "${cut(q.text, 60)}"`);
      }
      steps.push({ argv: ['quote', who, `${x.ref}#${want.join(',')}`], says: `quote ${x.ref}, ${linesText(want)}${what}` });
    }
    if (changed.some((x) => x.point) && criteriaChange) errors.push(`${f.name}: the criteria change and so do the quotes to their points: a point is read by its number before the change, so import the criteria first and the quotes to points after`);
    return steps;
  };
  let criteriaChange = false;
  if (f.no == null) {
    if (f.plain == null) errors.push(`${f.name}: a new requirement needs its line for the owner, under ## For the owner`);
    const argv = ['add', f.title, '--kind', 'requirement'];
    if (f.plain != null) argv.push(`--plain=${f.plain}`);
    if (f.why != null) argv.push(`--why=${f.why}`);
    for (const c of f.criteria) argv.push(`--c=${c}`);
    for (const p of f.parents) argv.push(`--from=${p}`);
    for (const t of f.tags) argv.push(`--tag=${t}`);
    for (const r of f.refs) argv.push(`--ref=${r}`);
    if (f.doc != null) argv.push('--doc=-');
    const steps = [{ argv, stdin: f.doc ?? '', says: `file the new requirement "${cut(f.title, 60)}"${f.parents.length ? ` under ${f.parents.join(' ')}` : ''}, into ideas`, adds: true }];
    steps.push(...quoteSteps('{no}', new Map()));
    return { file: f, card: null, steps, errors };
  }
  if (!card) return { file: f, card: null, steps: [], errors };
  const c = effective(b, card);
  if (f.change) {
    const ch = [...b.changes.values()].find((x) => `C${x.no}` === f.change);
    if (ch?.dropped && ch.on === card.id && ch.set && Object.entries(ch.set).every(([k, v]) => same(k === 'criteria' ? f.criteria.map(norm) : f[k] ?? null, k === 'criteria' ? v.map(criterionText) : v ?? null))) {
      return { file: f, card, steps: [], errors, note: `${f.name}: ${f.change} was dropped, and the file still holds what it proposed: export again to take the board's text` };
    }
  }
  const argv = ['edit', String(card.no)];
  const parts = [];
  if (f.title !== c.title) (argv.push(`--title=${f.title}`), parts.push('title'));
  if ((f.plain ?? null) !== (c.plain ?? null)) (argv.push(`--plain=${f.plain ?? ''}`), parts.push('plain line'));
  if ((f.why ?? null) !== (c.why ?? null)) (argv.push(`--why=${f.why ?? ''}`), parts.push('why'));
  if (!same(f.criteria.map(norm), c.criteria.map(criterionText))) {
    criteriaChange = true;
    if (f.criteria.length) for (const x of f.criteria) argv.push(`--replace-c=${x}`);
    else errors.push(`${f.name}: requirement ${card.no} has criteria and the file none: a requirement keeps at least one once it has some`);
    parts.push('criteria');
  }
  let stdin = '';
  if ((f.doc ?? null) !== (c.doc ?? null)) {
    if (f.doc == null) errors.push(`${f.name}: requirement ${card.no} has a document and the file none: an import does not take a document away`);
    else (argv.push('--doc=-'), (stdin = f.doc), parts.push('document'));
  }
  if (!same([...f.tags].sort(), [...c.tags].sort())) {
    if (f.tags.length) for (const t of f.tags) argv.push(`--tag=${t}`);
    else errors.push(`${f.name}: requirement ${card.no} has tags and the file none: an import does not take every tag away`);
    parts.push('tags');
  }
  if (!same([...f.refs].sort(), [...c.refs].sort())) {
    if (f.refs.length) for (const r of f.refs) argv.push(`--replace-ref=${r}`);
    else for (const r of c.refs) argv.push(`--unref=${r}`);
    parts.push('references');
  }
  const was = b.requirementsOf(card).map((r) => r.no);
  const added = f.parents.filter((p) => !was.includes(p));
  const gone = was.filter((p) => !f.parents.includes(p));
  for (const p of added) argv.push(`--from=${p}`);
  for (const p of gone) argv.push(`--unfrom=${p}`);
  if (added.length || gone.length) parts.push('parents');
  const steps = [];
  if (parts.length) {
    const text = card.accepted && agreedText({ ...card, title: f.title, plain: f.plain, criteria: f.criteria.map((x) => parseCriterion(x, b.config.landCheck()).c), doc: f.doc ?? card.doc }) !== agreedText(c);
    steps.push({ argv, stdin, says: `edit ${card.no}: ${parts.join(', ')}${text ? ', filed as a change for the owner, since it is agreed' : ''}` });
  }
  steps.push(...quoteSteps(card.no, cardGroups(card)));
  return { file: f, card, steps, errors };
}

const renames = (p) => p.steps.some((s) => s.argv[0] === 'edit' && s.argv.some((x) => x.startsWith('--title=')));

function readFiles(ctx, dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Refusal(`${dir} is no folder; ${NONE}`, ctx.cmd(`requirements export ${dir}`));
  const files = mdFiles(dir).map((name) => parseFile(name, fs.readFileSync(path.join(dir, name), 'utf8')));
  const sub = path.join(dir, CARDS_DIR);
  const cards = mdFiles(sub).map((name) => parseFile(`${CARDS_DIR}/${name}`, fs.readFileSync(path.join(sub, name), 'utf8'), true));
  const errors = [...files, ...cards].flatMap((f) => f.errors);
  const seen = new Map();
  for (const f of [...files, ...cards]) {
    if (f.no == null) continue;
    if (seen.has(f.no)) errors.push(`${f.name}: no: ${f.no} is also the number of ${seen.get(f.no)}`);
    else seen.set(f.no, f.name);
  }
  return { files, cards, errors };
}

const BOOLEANS = { add: ['top', 'done', 'again', 'once'], edit: [], quote: [] };
const RUN = { add: (x) => B.cmdAdd(x), edit: (x) => B.cmdEdit(x), quote: (x) => S.cmdQuote(x) };

function runStep(ctx, argv, stdin = '') {
  const [command, ...rest] = argv;
  const by = ctx.args.has('by') ? ['--by', ctx.args.get('by')] : [];
  const sub = new Ctx({ args: parseArgs([...rest, ...by], new Set(BOOLEANS[command])), cwd: ctx.cwd, env: ctx.env, stdin: () => stdin, command });
  sub.root = ctx.root;
  sub.importing = true;
  const result = RUN[command](sub);
  ctx.invalidate();
  return { result, lines: sub.lines.filter((l) => !l.startsWith('read as:') && !l.startsWith('next:')) };
}

export function cmdImport(ctx) {
  if (holdsMatters(ctx.board())) throw new Refusal(`${NO_PRODUCT}, and a requirement is a promise of a product; ${NONE}`, `do: name the product, ${nameProduct(ctx)}, then ${ctx.retry()}`);
  const dir = dirArg(ctx, 'import');
  const dry = ctx.args.bool('dry');
  const read = readFiles(ctx, dir);
  const from = [...new Set([...read.files, ...read.cards].map((f) => f.board).filter(Boolean))];
  const b = ctx.board();
  if (from.some((x) => x !== b.loop)) return cmdMove(ctx, dir, read, from);
  if (ctx.args.has('words')) throw new Refusal(`an import files changes and new requirements for the owner to agree, and agrees nothing itself: run it without --words, then his words apply each change (${ctx.m} change apply <C> --words "…") or accept each new requirement (${ctx.m} accept <card> --words "…"); ${NONE}`, ctx.retry('', { drop: ['words'] }));
  const { files } = read;
  const errors = [...read.errors];
  const cards = new Map(treeCards(b).map((c) => [c.no, c]));
  const plans = files.filter((f) => !f.errors.length).map((f) => planFile(ctx, f, cards));
  errors.push(...plans.flatMap((p) => p.errors));
  const inFiles = new Set(files.map((f) => f.no).filter((n) => n != null));
  const missing = [...cards.values()].filter((c) => !inFiles.has(c.no));
  const notes = [...plans.map((p) => p.note).filter(Boolean), ...(missing.length ? [`no file for ${plural(missing.length, 'requirement')} on the board: ${missing.map((c) => c.no).join(' ')}; an import never drops one (${ctx.m} drop <card> --why "…" --words "…")`] : [])];
  const acting = plans.filter((p) => p.steps.length);
  if (errors.length) {
    if (ctx.json) return { dir, errors, steps: [], recorded: false };
    errors.forEach((l) => ctx.out(l));
    throw new Refusal(`the files and the board disagree in ${plural(errors.length, 'place')} the import cannot settle; ${NONE}`, `do: mend the files named above, then ${ctx.retry()}`);
  }
  if (dry) {
    if (ctx.json) return { dir, steps: acting.map((p) => ({ file: p.file.name, card: p.card?.no ?? null, says: p.steps.map((s) => s.says) })), notes, recorded: false };
    ctx.out(acting.length ? `${plural(files.length, 'file')} read; ${plural(acting.length, 'file')} ${acting.length === 1 ? 'differs' : 'differ'} from the board:` : `${plural(files.length, 'file')} read: the files and the board agree`);
    for (const p of acting) for (const s of p.steps) ctx.out(`- ${p.file.name}: ${s.says}`);
    notes.forEach((l) => ctx.out(l));
    ctx.out(`--dry: ${NONE}`);
    return;
  }
  const done = [];
  const worked = firstWorked(b, readEvents(ctx.root));
  const textOf = (board, card) => fileText(board, card, card.firstVersion ?? worked.get(card.id));
  const texts = new Map(plans.filter((p) => p.card).map((p) => [p.card.no, textOf(b, p.card)]));
  const ran = new Set();
  // a rename goes first, and a file read after it is read against the board again: the files that name the requirement by its title follow it
  for (const p of [...acting].sort((x, y) => Number(!renames(x)) - Number(!renames(y)))) {
    let no = p.card?.no ?? null;
    const steps = p.card && done.length ? planFile(ctx, p.file, new Map(treeCards(ctx.board()).map((c) => [c.no, c]))).steps : p.steps;
    if (!steps.length) continue;
    ran.add(p);
    for (const s of steps) {
      const argv = s.argv.map((x) => x.replace(/^\{no\}(?=$|\.\d+$)/, String(no)));
      let got;
      try {
        got = runStep(ctx, argv, s.stdin);
      } catch (e) {
        if (!(e instanceof Refusal || e instanceof UsageError)) throw e;
        done.forEach((l) => ctx.out(l));
        ctx.out(`${p.file.name}: ${s.says}: refused: ${e.message}`);
        throw new Refusal(`the import stopped at ${p.file.name}: what is listed above it is recorded, and an import of the same files goes on from there`, `do: mend ${p.file.name} or the board, then ${ctx.retry()}`);
      }
      if (s.adds) no = got.result.cards[0];
      done.push(...got.lines.map((l) => `${p.file.name}: ${l}`));
    }
    const nb = ctx.board();
    const now = nb.find('card', no);
    const text = textOf(nb, now);
    fs.rmSync(path.join(dir, p.file.name));
    fs.writeFileSync(path.join(dir, fileName(now)), text);
  }
  const nb = ctx.board();
  for (const p of plans) {
    if (!p.card || ran.has(p)) continue;
    const now = nb.cards.get(p.card.id);
    const text = textOf(nb, now);
    if (text === texts.get(p.card.no)) continue;
    fs.rmSync(path.join(dir, p.file.name));
    fs.writeFileSync(path.join(dir, fileName(now)), text);
  }
  const left = readFiles(ctx, dir);
  const after = new Map(treeCards(ctx.board()).map((c) => [c.no, c]));
  const still = left.files.map((f) => planFile(ctx, f, after)).filter((p) => p.steps.length || p.errors.length);
  if (ctx.json) return { dir, done, notes, agree: !still.length, recorded: true };
  done.forEach((l) => ctx.out(l));
  if (!acting.length) ctx.out(`${plural(files.length, 'file')} read: the files and the board agree; ${NONE}`);
  else ctx.out(still.length ? `the files and the board still differ in ${still.map((p) => p.file.name).join(', ')}` : `imported ${plural(acting.length, 'file')}: the files and the board agree, each file it acted on written again as an export writes it`);
  notes.forEach((l) => ctx.out(l));
}
