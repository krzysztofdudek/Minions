import { aboutOf, cardsHeld, meanwhileOf, wentOnWith } from './about.mjs';
import { jargonProblem } from './plain.mjs';
import { overLimits } from './question-form.mjs';
import { hasWords } from './util.mjs';
import { lookWords, lookJson } from './lookplan.mjs';
import { exhibitFile } from './carried.mjs';
import { actJson, actText } from './optacts.mjs';

export const PARTS_HOW = 'a question to the owner has five parts: the question, ending with one question mark; --context, what he needs to know to answer it; two to four --option "<choice> => <what it leads to>"; --recommend <n> with --because, the option you advise and why; and what happens meanwhile: --blocks <cards or references> or --tag <tag> (those cards wait), --nothing-waits (the question is about no card), or --meanwhile <n> with --allowed-by "<the owner\'s sentence that lets such work go on>" (the work goes on with that option, and no card waits)';

export const PARTS_TEXT = 'five parts: the question, ending with one question mark; its context, what he needs to know to answer; two to four options, each with what it leads to; the option you recommend and why; and what happens meanwhile: the cards it is about wait, it is about no card and nothing waits, or his own sentence lets the work go on with one option';

export function splitOption(raw) {
  if (raw && typeof raw === 'object') return { choice: String(raw.choice ?? '').trim(), leads: raw.leads == null ? null : String(raw.leads).trim() || null, ...(raw.act && typeof raw.act === 'object' ? { act: raw.act } : {}), ...(Array.isArray(raw.preview) ? { preview: raw.preview } : {}) };
  const s = String(raw ?? '');
  const i = s.indexOf('=>');
  if (i < 0) return { choice: s.trim(), leads: null };
  return { choice: s.slice(0, i).trim(), leads: s.slice(i + 2).trim() || null };
}

export function waitsOf(p) {
  const given = [p.meanwhile != null ? 'option' : null, p.meanwhile == null && (p.held || p.tag || p.named) ? 'held' : null, p.nothing ? 'nothing' : null].filter(Boolean);
  return given;
}

// each part that holds words only an agent reads, all of them at once, so that one rewrite settles every one
function jargonParts(p) {
  const texts = [['the question', p.text], ['the context', p.context], ...(p.options ?? []).flatMap((o, i) => [[`option ${i + 1}`, o.choice], [`option ${i + 1}`, o.leads]]), ['the reason', p.because], ['the short name', p.asked?.short], ['what stands still', p.asked?.stands], ['what stands still in short', p.asked?.stands_short], ['what is done meanwhile', p.asked?.meanwhile], ['what happens without an answer', p.asked?.without], ...(p.options ?? []).flatMap((o, i) => (o.preview ?? []).flat().map((t) => [`option ${i + 1}`, t]))];
  const found = [];
  for (const [part, t] of texts) {
    if (typeof t !== 'string' || !t.trim()) continue;
    const problem = jargonProblem(t);
    if (!problem) continue;
    const same = found.find((f) => f.part === part);
    if (same) same.problem = `${same.problem.replace(/: the owner reads it, not an agent$/, '')}, and ${problem.replace(/^it holds /, '')}`;
    else found.push({ part, problem });
  }
  return found;
}

// Every fault of the parts at once, each part named once, so that one rewrite settles them all. `found` are those of the file they came
// in; a part that does not stand there is not told again as missing.
export function partsProblem(p, { waits: asksWaits = true, found = [], strict = true, unreadable = false } = {}) {
  const faults = [...found];
  const say = (part, problem) => faults.push({ part, problem });
  const lacks = (part, problem, field) => { if (!found.some((f) => f.part === part && (!field || !f.field || f.field === field))) say(part, problem); };
  if (!unreadable) {
    faults.push(...overLimits(p));
    if (!String(p.text ?? '').trim()) lacks('the question', 'it is missing');
    if (strict) wholeParts(p, asksWaits, say, lacks);
  }
  if (!faults.length) return null;
  const parts = new Map();
  for (const f of faults) parts.set(f.part, [...(parts.get(f.part) ?? []), f.problem]);
  const [[part, problems], ...rest] = [...parts];
  return { part, problem: [problems.join(', and '), ...rest.map(([name, list]) => `${name} does not stand: ${list.join(', and ')}`)].join('; ') };
}

function wholeParts(p, asksWaits, say, lacks) {
  for (const j of jargonParts(p)) say(j.part, j.problem);
  const wordless = (part, t) => { if (t && !hasWords(t)) say(part, 'it holds no letter or digit'); };
  const text = String(p.text ?? '').trim();
  if (text) {
    wordless('the question', text);
    if (!text.endsWith('?')) say('the question', 'it does not end with a question mark: ask one thing, as a question');
    else if ((text.match(/\?/g) ?? []).length > 1) say('the question', 'it holds two questions: ask one at a time');
  }
  if (p.context == null || !String(p.context).trim()) lacks('the context', 'it is missing: say what he needs to know to answer');
  else wordless('the context', p.context);
  const options = p.options ?? [];
  if (options.length < 2) lacks('the number of options', `there ${options.length === 1 ? 'is one' : `are ${options.length}`}: give two to four`);
  for (const [i, o] of options.entries()) {
    const at = `option ${i + 1}`;
    if (!o.choice) lacks(at, 'it has no choice before =>', 'choice');
    else wordless(at, o.choice);
    if (!o.leads) lacks(at, 'it does not say what it leads to: write "<choice> => <what it leads to>"', 'leads');
    else wordless(at, o.leads);
  }
  const names = (n) => Number.isInteger(n) && n >= 1 && n <= options.length;
  if (p.recommend == null || p.recommend === '') lacks('the recommendation', 'it is missing: --recommend <n> names the option you advise');
  else if (!names(Number(p.recommend))) say('the recommendation', `it is ${p.recommend}: name an option from 1 to ${options.length}`);
  if (p.because == null || !String(p.because).trim()) {
    if (p.recommend != null && p.recommend !== '') lacks('the reason', 'it is missing: --because says why you advise that option');
  } else wordless('the reason', p.because);
  if (!asksWaits) return;
  const waits = waitsOf(p);
  if (!waits.length) say('what happens meanwhile', 'it is not said: give --blocks <cards or references> or --tag <tag>, or --nothing-waits, or --meanwhile <n> with --allowed-by');
  else if (waits.length > 1) say('what happens meanwhile', 'it is said more than once: the work goes on with --meanwhile <n>, or its cards wait, or it is about no card and nothing waits');
  else if (p.meanwhile != null && !names(Number(p.meanwhile))) say('what happens meanwhile', `--meanwhile is ${p.meanwhile}: name an option from 1 to ${options.length}`);
}

export function partsComplete(q) {
  return !!(q.context && q.options.length >= 2 && q.options.length <= 4 && q.leads.every(Boolean) && q.recommend && q.because && q.waits);
}

export function partsJson(b, q) {
  return {
    question: q.text,
    context: q.context,
    options: q.options.map((choice, i) => ({ choice, leads: q.leads[i] ?? null, act: actJson(b, q.acts?.[i]), ...(q.previews?.[i] ? { preview: q.previews[i] } : {}) })),
    ...q.asked,
    recommend: q.recommend,
    because: q.because,
    waits: waitsJson(b, q),
    scope: q.scope ? b.scopeCardNumbers(q.scope) : null,
    look: q.look.map((l) => lookJson(b, l)),
    complete: partsComplete(q),
  };
}

function waitsJson(b, q) {
  const kind = meanwhileOf(b, q);
  if (kind === 'option') {
    const [w] = wentOnWith(b, q);
    return { kind: 'meanwhile', option: w.option, choice: w.text, allowed_by: w.allowed };
  }
  if (kind !== 'held') return kind ? { kind } : null;
  const { refs, tags } = aboutOf(b, q);
  return { kind, refs: [...refs], cards: cardsHeld(b, q).map((c) => c.no), ...(tags.size ? { tag: [...tags][0] } : {}) };
}

export function waitsText(b, q) {
  const kind = meanwhileOf(b, q);
  if (kind === 'option') return wentOnWith(b, q).map((w) => `meanwhile the work goes on with ${w.option && q.options.length ? `option ${w.option}` : 'a choice this question does not offer'}: ${w.text}${w.allowed ? ` · the owner's sentence that lets it: "${w.allowed}"` : ''}`).join('; ');
  if (kind === 'held') {
    const { refs, tags } = aboutOf(b, q);
    const cards = cardsHeld(b, q).map((c) => c.no);
    const named = [cards.length ? `${cards.length === 1 ? 'card' : 'cards'} ${cards.join(' ')}` : null, refs.size ? [...refs].join(' ') : null, ...(cards.length ? [] : [...tags].map((t) => `the cards of the tag ${t}`))].filter(Boolean);
    if (!named.length) return 'meanwhile nothing waits';
    return `meanwhile ${named.join(' and ')} wait${cards.length + refs.size === 1 ? 's' : ''}`;
  }
  if (kind === 'nothing') return 'nothing waits for the answer';
  return null;
}

export function scopeLine(b, q) {
  return q.scope ? `the answer will hold for: ${b.scopeCardNumbers(q.scope).join(' ')}` : null;
}

// where the file of an exhibit lies on this machine: its own copy, or the one a sync brought
export function exhibitAt(ctx, x) {
  const file = exhibitFile(ctx.root, x);
  return file ? `at ${file}` : 'not on this machine';
}

export function lookLine(ctx, q) {
  const cards = [...ctx.board().cards.values()];
  const at = (l) => {
    if (!l.exhibit) return lookWords(l);
    const x = cards.flatMap((c) => c.exhibits).findLast((y) => y.file === l.exhibit);
    return `${lookWords(l)}, ${x ? exhibitAt(ctx, x) : 'not on this machine'}`;
  };
  return `to look at: ${q.look.map(at).join(' · ')}`;
}

const previewLines = (q, i) => (q.previews?.[i] ?? []).map(([left, right]) => `  preview of option ${i + 1}: ${left} | ${right}`);

// the parts that only the file of a question holds, beside its short name, context, details and previews
export function askedLines(q) {
  const a = q.asked ?? {};
  return [
    a.weight != null ? `urgency: ${a.weight} of 3` : null,
    a.stands ? `stands still: ${a.stands}` : null,
    a.stands_short ? `stands still, in short: ${a.stands_short}` : null,
    a.meanwhile ? `until he answers: ${a.meanwhile}` : null,
    a.without ? `without an answer: ${a.without}` : null,
    a.by ? `answer wanted by: ${a.by}` : null,
    a.permanent != null ? (a.permanent ? 'it cannot be taken back' : 'it can be taken back') : null,
  ].filter(Boolean);
}

export function partsLines(ctx, q) {
  const b = ctx.board();
  const out = [];
  if (q.asked?.short) out.push(`short name: ${q.asked.short}`);
  if (q.context) out.push(`context: ${q.context}`);
  if (q.asked?.details) out.push(`details: ${q.asked.details}`);
  q.options.forEach((o, i) => out.push(`option ${i + 1}: ${o}${q.leads[i] ? ` => ${q.leads[i]}` : ''}${q.acts?.[i] ? ` · picking it ${actText(b, q.acts[i])}` : ''}`, ...previewLines(q, i)));
  if (q.recommend) out.push(`recommended: option ${q.recommend}${q.because ? `, because ${q.because}` : ''}`);
  out.push(...askedLines(q));
  const w = waitsText(b, q);
  if (w) out.push(w);
  const s = scopeLine(b, q);
  if (s) out.push(s);
  if (q.look.length) out.push(lookLine(ctx, q));
  return out;
}

export function askCommand(ctx, p, extra = []) {
  const qt = (s) => '"' + String(s).replace(/(["\\$`])/g, '\\$1') + '"';
  const parts = p.file ? ['ask', ...(p.file === '-' ? ['-'] : ['--file', qt(p.file)])] : ['ask', qt(p.text || '<the question>?')];
  if (!p.file) {
    parts.push('--context', qt(p.context || '<what he needs to know to answer>'));
    const opts = [...(p.options ?? [])];
    while (opts.length < 2) opts.push({ choice: '', leads: null });
    for (const o of opts) parts.push('--option', qt(`${o.choice || '<choice>'} => ${o.leads || '<what it leads to>'}`));
    parts.push('--recommend', p.recommend != null && p.recommend !== '' ? String(p.recommend) : '<n>');
    parts.push('--because', qt(p.because || '<why you advise it>'));
  }
  if (p.meanwhile != null) parts.push('--meanwhile', String(p.meanwhile), '--allowed-by', qt(p.allowed || "<the owner's sentence that lets such work go on>"));
  if (p.held) parts.push('--blocks', p.held);
  if (p.nothing) parts.push('--nothing-waits');
  if (!waitsOf(p).length) parts.push('--blocks <cards or references>|--nothing-waits');
  if (!p.file) for (const l of p.look ?? []) parts.push('--look', qt(l));
  for (const x of p.actSpecs ?? []) parts.push('--act', qt(x));
  parts.push(...extra);
  return ctx.cmd(parts.join(' '));
}

export function partsEvent(p) {
  const options = (p.options ?? []).map(splitOption).map((o, i) => (p.acts?.[i] ? { ...o, act: p.acts[i] } : o));
  const meanwhile = p.meanwhile != null && p.meanwhile !== '' ? Number(p.meanwhile) : undefined;
  const waits = meanwhile != null ? 'option' : p.held || p.tag || p.named ? 'held' : p.nothing ? 'nothing' : undefined;
  return {
    text: p.text,
    context: p.context || undefined,
    options: options.length ? options : undefined,
    recommend: p.recommend != null && p.recommend !== '' ? Number(p.recommend) : undefined,
    because: p.because || undefined,
    waits,
    meanwhile,
    allowed: meanwhile != null ? p.allowed : undefined,
    default: meanwhile != null ? options[meanwhile - 1]?.choice : undefined,
    look: p.look?.length ? p.look : undefined,
    asked: p.asked,
  };
}
