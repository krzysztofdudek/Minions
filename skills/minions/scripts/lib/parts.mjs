import { clockMs } from './clock.mjs';
import { parseCards, readJsonInput } from './input.mjs';
import { LIMITS, overLimits, partsLimitsLine, readQuestion, PARTS_FILE_FORM } from './question-form.mjs';
import { fileOf } from './shown.mjs';
import { Refusal, UsageError } from './util.mjs';

// The parts only the asker can write on a text that goes out and on a task of the owner's own, read from --parts and kept on the thing as "asked".

function exhibitNamed(ctx, raw, faults) {
  const slash = raw.indexOf('/');
  try {
    if (slash < 1) throw new Refusal(`a file is an exhibit of a card, <card>/<file> as show lists it, not ${raw}`);
    const [card] = parseCards(ctx, [raw.slice(0, slash)], { what: 'card' });
    const file = `${card.no}/${raw.slice(slash + 1)}`;
    const x = card.exhibits.findLast((e) => e.file === file);
    if (!x) throw new Refusal(`card ${card.no} has no exhibit ${raw.slice(slash + 1)}${card.exhibits.length ? `: it has ${card.exhibits.map((e) => e.file).join(', ')}` : ''}`);
    return x;
  } catch (e) {
    if (!(e instanceof Refusal) && !(e instanceof UsageError)) throw e;
    faults.push({ part: 'what there is to look at', problem: e.message });
    return null;
  }
}

// what --parts gives, checked whole and with every fault at once; kind: 'text' or 'task'
export function readParts(ctx, kind) {
  const from = ctx.args.get('parts');
  if (typeof from !== 'string' || !from) throw new UsageError(`--parts is a file of the parts, or - for standard input`, ctx.retry('--parts <file>', { drop: ['parts'] }));
  const { data } = readJsonInput(ctx, null, from);
  const { faults, parts } = readQuestion(data, { now: clockMs(), kind });
  let asked;
  if (parts) {
    const files = parts.files.map((f) => {
      const x = exhibitNamed(ctx, f.file, faults);
      return x && { ...fileOf(x), goes_out: f.goes_out, file: x.file };
    }).filter(Boolean);
    asked = Object.fromEntries(Object.entries({ ...parts.asked, text: parts.text, context: parts.context, files: files.length ? files : undefined, links: parts.links.length ? parts.links : undefined, leads: parts.leads, steps: parts.steps }).filter(([, v]) => v !== undefined));
    faults.push(...overLimits({ text: asked.text, context: asked.context, asked, look: [...(asked.files ?? []).map((f) => f.file)] }));
  }
  if (faults.length) {
    const by = new Map();
    for (const f of faults) by.set(f.part, [...(by.get(f.part) ?? []), f.problem]);
    throw new Refusal(`the owner reads this, and ${[...by].map(([part, list]) => `${part} does not stand: ${list.join(', and ')}`).join('; ')}; ${partsLimitsLine()}. The form of the file, every part being one to leave out where it does not apply: ${PARTS_FILE_FORM}; nothing is recorded`,
      `do: change that in ${from === '-' ? 'what you give' : from}, then ${ctx.retry()}`);
  }
  if (!Object.keys(asked).length) throw new Refusal(`--parts holds no part; nothing is recorded`, ctx.retry('', { drop: ['parts'] }));
  return asked;
}

// every part as it is shown to whoever reads the thing
export function partsLinesOf(asked) {
  const a = asked ?? {};
  return [
    a.short && `short name: ${a.short}`,
    a.text && `what to do: ${a.text}`,
    a.context && `context: ${a.context}`,
    a.details && `details: ${a.details}`,
    a.leads && `what follows: ${a.leads}`,
    ...(a.steps ?? []).flatMap((s, i) => [`step ${i + 1}: ${s.text}`, ...(s.copy ? [`  to copy: ${s.copy}`] : []), ...(s.link ? [`  to open: ${s.link}`] : [])]),
    ...(a.files ?? []).map((f) => `file ${f.file}${f.says ? ` (${f.says})` : ''}: ${f.goes_out ? 'goes out with the text' : 'only to look at'}`),
    ...(a.links ?? []).map((l) => `to open: ${l}`),
    a.weight != null && `urgency: ${a.weight} of 3`,
    a.stands && `stands still: ${a.stands}`,
    a.stands_short && `stands still, in short: ${a.stands_short}`,
    a.meanwhile && `until he answers: ${a.meanwhile}`,
    a.without && `without an answer: ${a.without}`,
    a.by && `answer wanted by: ${a.by}`,
    a.permanent != null && (a.permanent ? 'it cannot be taken back' : 'it can be taken back'),
  ].filter(Boolean);
}
