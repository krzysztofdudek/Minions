import fs from 'node:fs';
import path from 'node:path';
import { git, mergeBase } from './git.mjs';
import { sameLine, byRank } from './state.mjs';
import { refSystem } from './refs.mjs';
import { parseLabel } from './ids.mjs';
import { jargonHits } from './plain.mjs';
import { inForceTest } from './shipping.mjs';
import { cut, plural } from './util.mjs';

// The product's written description is rendered from the requirement tree. Its hand-written text is kept as sources of this system, one per file,
// and the release writes the file named by the setting description only once every line of them is decided and each quoted line is carried by
// a requirement's document; from then on a batch that edits the file by hand is refused at the landing, as one that edits the changelog is.
export const SYSTEM = 'description';

const LABEL = 'a label such as B12 or V3';
const NUMBER_KINDS = new Set(['a card or batch number', 'a card number', LABEL]);
const REQUIREMENT_NO = /\brequirements?\s+#?\d+\b/gi;
const SHOWN = 10;

export const descriptionFile = (b) => b.config.get('description') ?? null;

export const descriptionSources = (b) => [...b.sources.keys()].filter((ref) => refSystem(ref) === SYSTEM).sort();

const inTree = (b, c) => c.kind === 'requirement' && !!c.accepted && !c.mark && !['pruned', 'proposed'].includes(b.requirementStage(c));

function docLines(b) {
  const out = new Set();
  for (const c of b.cards.values()) {
    if (!c.doc || !inTree(b, c)) continue;
    for (const l of c.doc.split('\n')) {
      const s = sameLine(l);
      if (s) out.add(s);
    }
  }
  return out;
}

// how far the hand-written description is decomposed: its lines not decided yet (not decomposed, or held only by what is not agreed) and its
// quoted lines that no agreed requirement's document carries; it is decomposed once a copy of it is kept and neither list holds a line
export function decomposition(b) {
  return b.m('description', () => decompose(b));
}

function decompose(b) {
  const refs = descriptionSources(b);
  const carried = refs.length ? docLines(b) : new Set();
  const undecided = [];
  const uncarried = [];
  let lines = 0;
  for (const ref of refs) {
    for (const l of b.sourceLines(ref)?.lines ?? []) {
      lines++;
      if (l.state === 'not decomposed yet' || l.state === 'proposed') undecided.push({ ref, ...l });
      else if (l.state === 'quoted' && !carried.has(sameLine(l.text))) uncarried.push({ ref, ...l });
    }
  }
  return { refs, lines, undecided, uncarried, done: refs.length > 0 && !undecided.length && !uncarried.length };
}

// whether a line of a kept copy of the description is quoted and still carried by no requirement's document
export function uncarriedLines(b, ref) {
  if (refSystem(ref) !== SYSTEM) return new Set();
  return new Set(decomposition(b).uncarried.filter((l) => l.ref === ref).map((l) => l.no));
}

// the rendered file the landing guards: only once the hand-written text is decomposed, so that nothing is refused before it can be rendered
export function guardedDescription(b) {
  const file = descriptionFile(b);
  return file && decomposition(b).done ? file : null;
}

// a letter and digits are a number of the board only when the board holds the record they name: P95, Q3, V8 or D3 are product terms until it does
const holdsRecord = (b, said) => !!b?.findLabel(parseLabel(said));

export function boardNumbers(text, b = null) {
  const said = [];
  for (const line of String(text ?? '').split('\n')) {
    for (const h of jargonHits(line)) {
      if (!NUMBER_KINDS.has(h.what) || (h.what === LABEL && !holdsRecord(b, h.said))) continue;
      said.push(h.said);
    }
    for (const m of line.matchAll(REQUIREMENT_NO)) said.push(m[0]);
  }
  return [...new Set(said)];
}

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

// a document's own headings sit under its requirement's heading; one that only repeats the title is left out
function docBody(doc, title, level) {
  const lines = String(doc ?? '').replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex((l) => l.trim());
  const m = first >= 0 ? HEADING.exec(lines[first]) : null;
  if (m && sameLine(m[2]).toLowerCase() === sameLine(title).toLowerCase()) lines.splice(first, 1);
  let fence = null;
  const out = lines.map((l) => {
    const f = FENCE.exec(l);
    if (f && (!fence || f[1] === fence)) {
      fence = fence ? null : f[1];
      return l;
    }
    const h = fence ? null : HEADING.exec(l);
    return h ? `${'#'.repeat(Math.min(6, level + Math.max(1, h[1].length - 1)))} ${h[2]}` : l;
  });
  // a block a document leaves open would swallow every text after it
  return fence ? [...out, fence] : out;
}

// blank lines run together into one outside a fenced block, where the text stays as written
function squeeze(lines) {
  const out = [];
  let fence = null;
  for (const l of lines) {
    const f = FENCE.exec(l);
    if (f && (!fence || f[1] === fence)) fence = fence ? null : f[1];
    else if (!fence && !l.trim()) {
      if (out.length && out.at(-1) !== '') out.push('');
      continue;
    }
    out.push(fence || f ? l : l.replace(/\s+$/, ''));
  }
  while (out.length && out.at(-1) === '') out.pop();
  return out;
}

// The texts in force, in the tree's order: each requirement as a heading, its document under it, then its criteria. A requirement whose text is
// not in force is passed through, so what stands under it keeps its place; tags and the line for the owner are the board's and stay out.
export function renderDescription(b, { repo = null } = {}) {
  const inForce = inForceTest(b);
  const mine = (c) => c.kind === 'requirement' && (c.repo ?? null) === (repo ?? null);
  const shown = (c) => mine(c) && inForce(c);
  const aboveShown = (c, seen = new Set([c.id])) => b.requirementsOf(c).some((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return shown(p) || aboveShown(p, seen);
  });
  const tops = [...b.cards.values()].filter((c) => shown(c) && !aboveShown(c)).sort(byRank);
  const done = new Set();
  const visited = new Set();
  const texts = [];
  const lines = [];
  const left = { onItsWay: 0, stale: 0 };
  for (const c of b.cards.values()) {
    if (!mine(c) || !c.accepted || c.mark || inForce(c)) continue;
    const stage = b.requirementStage(c);
    if (stage === 'stale') left.stale++;
    else if (stage !== 'pruned' && stage !== 'proposed') left.onItsWay++;
  }
  // a heading with nothing under it, a holder whose requirements are all on their way, is left out
  const write = (c, depth) => {
    done.add(c.id);
    const at = { lines: lines.length, texts: texts.length };
    texts.push(c);
    const level = Math.min(6, depth + 1);
    lines.push(`${'#'.repeat(level)} ${sameLine(c.title)}`, '');
    if (c.doc) lines.push(...docBody(c.doc, c.title, level), '');
    if (c.criteria.length) lines.push(...c.criteria.map((x) => `- ${sameLine(x.text)}`), '');
    const own = lines.length;
    under(c, depth + 1);
    if (own === at.lines + 2 && lines.length === own) {
      lines.length = at.lines;
      texts.length = at.texts;
    }
  };
  const under = (c, depth) => {
    if (visited.has(c.id)) return;
    visited.add(c.id);
    for (const k of b.ledTo(c)) {
      if (!mine(k) || done.has(k.id)) continue;
      if (shown(k)) write(k, depth);
      else under(k, depth);
    }
  };
  for (const top of tops) if (!done.has(top.id)) write(top, 0);
  const numbers = [];
  for (const c of texts) {
    const parts = [['its title', c.title], ...c.criteria.map((x, i) => [`criterion ${i + 1}`, x.text]), ['its document', c.doc ?? '']];
    for (const [where, text] of parts) {
      const said = boardNumbers(text, b);
      if (said.length) numbers.push({ card: c, where, said });
    }
  }
  const body = squeeze(lines);
  return { text: body.length ? `${body.join('\n')}\n` : '', count: texts.length, left, numbers };
}

// what the release does with the description: nothing when no file is named, held while its hand-written text is not decomposed or a text in
// force carries a number of the board, and otherwise the rendering it writes with the changelog section
export function releaseDescription(b, { repo = null, top = null } = {}) {
  const file = descriptionFile(b);
  if (!file) return null;
  const d = decomposition(b);
  const where = top ? path.join(top, file) : file;
  if (!d.done) return { file, where, written: false, held: 'decomposition', decomposition: d };
  const r = renderDescription(b, { repo });
  if (r.numbers.length) return { file, where, written: false, held: 'numbers', decomposition: d, render: r };
  const now = top && fs.existsSync(where) ? fs.readFileSync(where, 'utf8') : null;
  return { file, where, written: false, held: null, decomposition: d, render: r, same: now === r.text };
}

export function writeDescription(x) {
  fs.mkdirSync(path.dirname(x.where), { recursive: true });
  fs.writeFileSync(x.where, x.render.text);
  x.written = true;
}

const lineRef = (l) => `${l.ref} line ${l.no} ("${cut(l.text.trim(), 60)}")`;

export function descriptionLines(ctx, x, { write }) {
  if (!x) return [];
  const d = x.decomposition;
  if (x.held === 'decomposition') {
    if (!d.refs.length) return [`description ${x.file}: not written: its hand-written text is not kept yet; keep each of its files as a source, ${ctx.cmd(`source ${SYSTEM}:<its path> --file <its path>`)}, and decide every line (quote, prune or context)`];
    const out = [`description ${x.file}: not written: its hand-written text (${d.refs.join(', ')}) is not decomposed yet: ${plural(d.undecided.length, 'line')} not decided, ${plural(d.uncarried.length, 'quoted line')} no requirement's document carries`];
    for (const l of [...d.undecided, ...d.uncarried].slice(0, SHOWN)) out.push(`  ${lineRef(l)}: ${l.state === 'quoted' ? 'quoted, and no requirement\'s document holds it' : l.state}`);
    if (d.undecided.length + d.uncarried.length > SHOWN) out.push(`  … and ${d.undecided.length + d.uncarried.length - SHOWN} more: ${ctx.cmd(`show source ${d.refs[0]}`)}`);
    out.push(`do: quote each line by the requirement whose document carries it, or prune it, or mark it context (${ctx.cmd(`quote context ${d.refs[0]}#<lines>`)}); until then the release leaves ${x.file} as it is and the landing refuses no edit of it`);
    return out;
  }
  const r = x.render;
  const left = [r.left.onItsWay ? `${r.left.onItsWay} on ${r.left.onItsWay === 1 ? 'its' : 'their'} way` : null, r.left.stale ? `${r.left.stale} stale` : null].filter(Boolean);
  const from = `${plural(r.count, 'requirement')} in force${left.length ? ` (left out: ${left.join(', ')})` : ''}`;
  if (x.held === 'numbers') {
    const out = [`description ${x.file}: not written: ${plural(r.numbers.length, 'text')} in force carr${r.numbers.length === 1 ? 'ies' : 'y'} a number of the board, which the description never holds`];
    for (const n of r.numbers.slice(0, SHOWN)) out.push(`  requirement ${n.card.no}, ${n.where}: ${n.said.map((s) => `"${s}"`).join(', ')}`);
    if (r.numbers.length > SHOWN) out.push(`  … and ${r.numbers.length - SHOWN} more`);
    out.push(`do: say the same without the number in each text (${ctx.cmd('edit <requirement> --replace-c "…"')} or --doc, then ${ctx.cmd('change apply C<n> --note "the same promise, without a number of the board"')}), then run the release again`);
    return out;
  }
  if (write) return [`${x.where}: the description is written from ${from}`];
  return [`description ${x.file}: ${x.same ? 'the release writes it unchanged' : 'the release writes it'} from ${from}`];
}

export function descriptionJson(x) {
  if (!x) return null;
  const d = x.decomposition;
  return {
    file: x.file,
    written: x.written,
    held: x.held,
    sources: d.refs,
    undecided: d.undecided.map((l) => ({ ref: l.ref, line: l.no, state: l.state })),
    uncarried: d.uncarried.map((l) => ({ ref: l.ref, line: l.no })),
    ...(x.render ? { requirements: x.render.count, left: x.render.left, numbers: x.render.numbers.map((n) => ({ requirement: n.card.no, where: n.where, said: n.said })) } : {}),
    ...(x.render && !x.held ? { text: x.render.text } : {}),
  };
}

function blobOf(dir, rev, file) {
  const r = git(dir, ['rev-parse', '--verify', '-q', `${rev}:${file}`], { allowFail: true });
  return r.ok ? r.out.trim() : null;
}

// A branch that took the target's file back as it stands now brings nothing to it, even when the target changed it after the branch parted.
export function fileTouched(dir, from, to, file) {
  if (!dir || !from || !to || !file) return false;
  const base = mergeBase(dir, from, to);
  if (!base) return false;
  const mine = blobOf(dir, to, file);
  return mine !== blobOf(dir, base, file) && mine !== blobOf(dir, from, file);
}

export function fileMerged(dir, tip, commit, file) {
  if (!file) return false;
  const r = git(dir, ['diff', '--name-only', tip, commit, '--', file], { allowFail: true });
  return r.ok && !!r.out.trim();
}

export function descriptionRefusal(batch, file) {
  return `B${batch.no} edits ${file}, the product's description, and a batch does not: the release writes it from the requirement tree, so what it should say goes into a requirement's title, criteria or document`;
}

export function descriptionUndo(batch, target, file) {
  return `take the change to ${file} out of ${batch.branch ?? 'the branch'} (git checkout ${target} -- ${file}, then commit), report again; a requirement whose text should change is a finding in the report`;
}
