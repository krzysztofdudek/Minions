import { plainProblem, jargonProblem } from './plain.mjs';
import { cut } from './util.mjs';
import { lookWords, lookJson } from './lookplan.mjs';
import { actJson, actText } from './optacts.mjs';

const times = (n) => `${n} ${n === 1 ? 'time' : 'times'}`;

function about(cards) {
  const said = cards
    .map((c) => cut(String(c.plain ?? c.title ?? '').replace(/\s+/g, ' ').replace(/"/g, "'").trim(), 160))
    .find((s) => !plainProblem(s) && !/[$\\]/.test(s));
  if (!said) return '';
  const more = cards.length - 1;
  return ` This is about: “${said}”${more ? ` (and ${more} more)` : ''}`;
}

const opt = (choice, leads) => ({ choice, leads });

export function takeoverQuestion(b, batch) {
  const n = batch.takeovers.length;
  const cards = b.cardsOf(batch.active);
  const came = n ? `Work came back after being handed to a new worker ${times(n)}, the most allowed` : 'Work came back, and handing it to a new worker is not allowed';
  return {
    text: `${came}: drop it, or allow more tries and hand it over again?`,
    context: `${n ? 'Each worker who took it over sent it back unfinished, and no further handover is allowed without you.' : 'Handing work to a new worker is switched off here, so the work waits for you.'}${about(cards)}`,
    options: [opt('drop it', 'it leaves the board, and nobody works on it'), opt('allow more tries', 'a new worker takes it over from where it stands')],
    recommend: 2,
    because: 'the work is under way, and a fresh worker often finishes what the earlier ones could not',
  };
}

export const PARTS_HOW = 'a question to the owner has five parts: the question, ending with one question mark; --context, what he needs to know to answer it; two to four --option "<choice> => <what it leads to>"; --recommend <n> with --because, the option you advise and why; and what happens meanwhile, exactly one of --meanwhile <n> (the work goes on with that option), --blocks <cards or references> (they wait) or --nothing-waits';

export const PARTS_TEXT = 'five parts: the question, ending with one question mark; its context, what he needs to know to answer; two to four options, each with what it leads to; the option you recommend and why; and what happens meanwhile: the work goes on with one option, named cards wait, or nothing waits';

export const WHOSE_HOW = 'ask him only what he can decide from knowing the product alone; what needs the code, the tool or the board to answer is yours or the lead\'s';

export function splitOption(raw) {
  if (raw && typeof raw === 'object') return { choice: String(raw.choice ?? '').trim(), leads: raw.leads == null ? null : String(raw.leads).trim() || null, ...(raw.act && typeof raw.act === 'object' ? { act: raw.act } : {}) };
  const s = String(raw ?? '');
  const i = s.indexOf('=>');
  if (i < 0) return { choice: s.trim(), leads: null };
  return { choice: s.slice(0, i).trim(), leads: s.slice(i + 2).trim() || null };
}

export function waitsOf(p) {
  const given = [p.meanwhile != null ? 'option' : null, p.held ? 'held' : null, p.nothing ? 'nothing' : null].filter(Boolean);
  return given;
}

// each part that holds words only an agent reads, all of them at once, so that one rewrite settles every one
function jargonParts(p) {
  const texts = [['the question', p.text], ['the context', p.context], ...(p.options ?? []).flatMap((o, i) => [[`option ${i + 1}`, o.choice], [`option ${i + 1}`, o.leads]]), ['the reason', p.because]];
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

export function partsProblem(p) {
  const text = String(p.text ?? '').trim();
  const say = (part, problem) => ({ part, problem });
  const jargon = jargonParts(p);
  if (jargon.length) return say(jargon[0].part, [jargon[0].problem, ...jargon.slice(1).map((j) => `${j.part} does not stand: ${j.problem}`)].join('; '));
  if (!text) return say('the question', 'it is missing');
  const q = plainProblem(text);
  if (q) return say('the question', q);
  if (!text.endsWith('?')) return say('the question', 'it does not end with a question mark: ask one thing, as a question');
  if ((text.match(/\?/g) ?? []).length > 1) return say('the question', 'it holds two questions: ask one at a time');
  if (p.context == null || !String(p.context).trim()) return say('the context', 'it is missing: say what he needs to know to answer');
  const c = plainProblem(p.context);
  if (c) return say('the context', c);
  const options = p.options ?? [];
  if (options.length < 2) return say('the number of options', `there ${options.length === 1 ? 'is one' : `are ${options.length}`}: give two to four`);
  if (options.length > 4) return say('the number of options', `there are ${options.length}: give two to four`);
  for (const [i, o] of options.entries()) {
    if (!o.choice) return say(`option ${i + 1}`, 'it has no choice before =>');
    const pc = plainProblem(o.choice);
    if (pc) return say(`option ${i + 1}`, pc);
    if (!o.leads) return say(`option ${i + 1}`, 'it does not say what it leads to: write "<choice> => <what it leads to>"');
    const pl = plainProblem(o.leads);
    if (pl) return say(`option ${i + 1}`, pl);
  }
  if (p.recommend == null || p.recommend === '') return say('the recommendation', 'it is missing: --recommend <n> names the option you advise');
  const r = Number(p.recommend);
  if (!Number.isInteger(r) || r < 1 || r > options.length) return say('the recommendation', `it is ${p.recommend}: name an option from 1 to ${options.length}`);
  if (p.because == null || !String(p.because).trim()) return say('the reason', 'it is missing: --because says why you advise that option');
  const bc = plainProblem(p.because);
  if (bc) return say('the reason', bc);
  const waits = waitsOf(p);
  if (!waits.length) return say('what happens meanwhile', 'it is not said: give one of --meanwhile <n>, --blocks <cards or references> or --nothing-waits');
  if (waits.length > 1) return say('what happens meanwhile', 'it is said more than once: give only one of --meanwhile <n>, --blocks <cards or references> or --nothing-waits');
  if (p.meanwhile != null) {
    const m = Number(p.meanwhile);
    if (!Number.isInteger(m) || m < 1 || m > options.length) return say('what happens meanwhile', `--meanwhile is ${p.meanwhile}: name an option from 1 to ${options.length}`);
  }
  return null;
}

export function partsComplete(q) {
  return !!(q.context && q.options.length >= 2 && q.options.length <= 4 && q.leads.every(Boolean) && q.recommend && q.because && q.waits);
}

export function partsJson(b, q) {
  return {
    question: q.text,
    context: q.context,
    options: q.options.map((choice, i) => ({ choice, leads: q.leads[i] ?? null, act: actJson(b, q.acts?.[i]) })),
    recommend: q.recommend,
    because: q.because,
    waits: q.waits === 'option' ? { kind: 'meanwhile', option: q.meanwhile, choice: q.options[q.meanwhile - 1] ?? null }
      : q.waits === 'held' ? { kind: 'held', refs: q.refs, cards: b.heldCards(q).map((c) => c.no) }
      : q.waits === 'nothing' ? { kind: 'nothing' } : null,
    look: q.look.map((l) => lookJson(b, l)),
    complete: partsComplete(q),
  };
}

export function waitsText(b, q) {
  if (q.waits === 'option') return `meanwhile the work goes on with option ${q.meanwhile}: ${q.options[q.meanwhile - 1]}`;
  if (q.waits === 'held') {
    const cards = b.heldCards(q).map((c) => c.no);
    const named = [cards.length ? `${cards.length === 1 ? 'card' : 'cards'} ${cards.join(' ')}` : null, q.refs.length ? q.refs.join(' ') : null].filter(Boolean);
    if (!named.length) return 'meanwhile nothing waits';
    return `meanwhile ${named.join(' and ')} wait${cards.length + q.refs.length === 1 ? 's' : ''}`;
  }
  if (q.waits === 'nothing') return 'nothing waits for the answer';
  return null;
}

export function partsLines(b, q) {
  const out = [];
  if (q.context) out.push(`context: ${q.context}`);
  q.options.forEach((o, i) => out.push(`option ${i + 1}: ${o}${q.leads[i] ? ` => ${q.leads[i]}` : ''}${q.acts?.[i] ? ` · picking it ${actText(b, q.acts[i])}` : ''}`));
  if (q.recommend) out.push(`recommended: option ${q.recommend}${q.because ? `, because ${q.because}` : ''}`);
  const w = waitsText(b, q);
  if (w) out.push(w);
  if (q.look.length) out.push(`to look at: ${q.look.map(lookWords).join(' · ')}`);
  return out;
}

export function askCommand(ctx, p, extra = []) {
  const qt = (s) => '"' + String(s).replace(/(["\\$`])/g, '\\$1') + '"';
  const parts = ['ask', qt(p.text || '<the question>?')];
  parts.push('--context', qt(p.context || '<what he needs to know to answer>'));
  const opts = [...(p.options ?? [])];
  while (opts.length < 2) opts.push({ choice: '', leads: null });
  for (const o of opts) parts.push('--option', qt(`${o.choice || '<choice>'} => ${o.leads || '<what it leads to>'}`));
  parts.push('--recommend', p.recommend != null && p.recommend !== '' ? String(p.recommend) : '<n>');
  parts.push('--because', qt(p.because || '<why you advise it>'));
  if (p.meanwhile != null) parts.push('--meanwhile', String(p.meanwhile));
  if (p.held) parts.push('--blocks', p.held);
  if (p.nothing) parts.push('--nothing-waits');
  if (!waitsOf(p).length) parts.push('--meanwhile <n>|--blocks <cards or references>|--nothing-waits');
  for (const l of p.look ?? []) parts.push('--look', qt(l));
  for (const x of p.actSpecs ?? []) parts.push('--act', qt(x));
  parts.push(...extra);
  return ctx.cmd(parts.join(' '));
}

export function partsEvent(p) {
  const options = (p.options ?? []).map(splitOption).map((o, i) => (p.acts?.[i] ? { ...o, act: p.acts[i] } : o));
  const meanwhile = p.meanwhile != null && p.meanwhile !== '' ? Number(p.meanwhile) : undefined;
  const waits = meanwhile != null ? 'option' : p.held ? 'held' : p.nothing ? 'nothing' : undefined;
  return {
    text: p.text,
    context: p.context || undefined,
    options: options.length ? options : undefined,
    recommend: p.recommend != null && p.recommend !== '' ? Number(p.recommend) : undefined,
    because: p.because || undefined,
    waits,
    meanwhile,
    default: meanwhile != null ? options[meanwhile - 1]?.choice : undefined,
    look: p.look?.length ? p.look : undefined,
  };
}
