import { cardsAbout } from './about.mjs';
import { LIMITS } from './question-form.mjs';
import { siftLog, writeLog } from './logs.mjs';
import { spawnSync } from './spawns.mjs';
import { randomUUID } from 'node:crypto';
import { realMs } from './clock.mjs';
import { git } from './git.mjs';
import { parseLabel } from './ids.mjs';
import { criterionText } from './input.mjs';
import { oneRef } from './refs.mjs';
import { candidatesOf, candidateCriteria } from './candidates.mjs';
import { targetOf } from './batches.mjs';
import { placesOf } from './places.mjs';
import { changedSinceAgreed } from './state.mjs';
import { nearestRequirements } from './door.mjs';
import { unreadText } from './history.mjs';
import { treeIndex } from './tree.mjs';
import { Refusal, UsageError, cut, plural, localDay, stopGroup } from './util.mjs';

const PRUNINGS = 40;
const LINES = 80;
const MOUNTS = 40;
const FILE_BYTES = 512 * 1024;
const NONE = 'nothing is recorded';
export const NOT_PROOF = 'not proof: it creates, closes and changes nothing; the lead or the owner decides';

export const siftOn = (b) => !!b.config.get('sift.cmd');

const live = (c) => c.mark !== 'dropped';
const requirementsOf = (b, pred = () => true) => [...b.cards.values()].filter((c) => c.kind === 'requirement' && live(c) && pred(c)).sort((x, y) => Number(x.no) - Number(y.no));
const prOf = (x) => (typeof x === 'number' ? ` (${x.toFixed(2)})` : '');

function parseAnswer(text) {
  const t = String(text ?? '').trim();
  for (const s of [t, ...t.split('\n').reverse().map((l) => l.trim()).filter((l) => l.startsWith('{'))]) {
    try {
      const o = JSON.parse(s);
      if (o && typeof o === 'object' && !Array.isArray(o)) return o;
    } catch {}
  }
  return null;
}

function tokensOf(o) {
  const u = o.usage;
  if (u && typeof u === 'object') {
    const n = ['input_tokens', 'output_tokens'].map((k) => u[k]).filter((v) => Number.isFinite(v));
    if (n.length) return n.reduce((x, y) => x + y, 0);
  }
  return Number.isFinite(o.tokens) ? o.tokens : null;
}

function answersOf(o, questions) {
  const out = {};
  for (const [id, q] of Object.entries(questions)) {
    const a = o.answers?.[id];
    const choice = a?.choice;
    if (typeof choice !== 'string' || !(choice in q.criteria)) continue;
    const probs = a.probabilities ?? a.p;
    const p = probs && typeof probs === 'object' ? probs[choice] : null;
    const top = probs && typeof probs === 'object' ? Object.entries(probs).filter(([k, v]) => k in q.criteria && Number.isFinite(v)).sort((x, y) => y[1] - x[1]).slice(0, TOP) : [];
    out[id] = { choice, ...(Number.isFinite(p) ? { p: Math.round(p * 10000) / 10000 } : {}), ...(top.length > 1 ? { top: top.map(([k, v]) => [k, Math.round(v * 10000) / 10000]) } : {}) };
  }
  return out;
}

// the choices kept with their probabilities beside the one picked: the offers take the likeliest few
const TOP = 3;

// the words the decision model uses when it refuses a call for the size of what it is given
const SIZE_REFUSAL = /token limit|too (long|large)|context (length|window)/i;

// it runs in the board's folder, so a board kept outside its repository names its own files by a relative path
function call(ctx, request, left) {
  const b = ctx.board();
  const cmd = b.config.get('sift.cmd');
  const limit = (b.config.get('sift.timeout') ?? 120) * 1000;
  const grouped = process.platform !== 'win32';
  const timeout = left === undefined ? limit : Math.ceil(left);
  const started = realMs();
  const r = spawnSync(cmd, {
    cwd: ctx.root, env: { ...process.env, ...ctx.env }, input: JSON.stringify(request),
    shell: b.config.get('shell') || true, encoding: 'utf8', timeout, windowsHide: true, detached: grouped, maxBuffer: 16 * 1024 * 1024,
  });
  const secs = Math.round((realMs() - started) / 100) / 10;
  const timedOut = r.error?.code === 'ETIMEDOUT';
  if (timedOut && grouped && r.pid) stopGroup(r.pid);
  const said = cut(String(r.stderr || r.error?.message || r.stdout || '').trim().split('\n')[0] ?? '', 200);
  if (timedOut) return { secs, failed: `no answer within ${limit / 1000} s (sift.timeout)` };
  if (r.status !== 0) {
    const failed = `the command ended with ${r.status ?? 'no exit code'}${said ? `: ${said}` : ''}`;
    return SIZE_REFUSAL.test(said) ? { secs, failed, refused: 'size' } : { secs, failed };
  }
  const o = parseAnswer(r.stdout);
  if (!o) return { secs, failed: 'it printed no JSON object: {"answers": {"<id>": {"choice": "<answer>", "probabilities": {…}}}, "usage": {"input_tokens": <n>, "output_tokens": <n>}}' };
  const answers = answersOf(o, request.questions);
  const tokens = tokensOf(o);
  if (!Object.keys(answers).length) return { secs, tokens, failed: 'it answered none of the questions with one of their answers' };
  return { secs, tokens, answers };
}

// One call to the decision model, recorded with its token count whatever it answered.
export function ask(ctx, { task, on, state, questions, extra = {} }, who, left) {
  const asked = Object.keys(questions).length;
  const got = call(ctx, { state, questions }, left);
  const [e] = ctx.append([{ do: 'sift', task, on, ...extra, asked, answers: got.answers ?? {}, tokens: got.tokens ?? null, secs: got.secs, ...(got.failed ? { failed: got.failed } : {}), ...(got.refused ? { refused: got.refused } : {}) }], who);
  writeLog(ctx.root, siftLog(e), JSON.stringify({ asked: { state, questions }, got }, null, 2));
  return e;
}

const prunings = (b) => [...b.prunings.values()].filter((p) => b.pruningInForce(p)).sort((x, y) => x.n - y.n).slice(-PRUNINGS);

function namedText(b, x) {
  const ent = b.entity(x.ref);
  if (!ent) return 'something that is gone';
  if (ent.kind_ !== 'card') return `the owner's words in ${b.label(ent)}`;
  return x.criterion ? `criterion ${x.criterion} of card ${ent.no} ("${ent.criteria[x.criterion - 1]?.text ?? ''}")` : `requirement ${ent.no} (${ent.title})`;
}

function findingState(b, f) {
  const named = f.breaks ?? f.argues;
  return [
    `A finding was reported about the work on a software project: "${f.title}".`,
    f.plain ? `In plain words: ${f.plain}` : null,
    f.why ? `Why: ${f.why}` : null,
    named?.test != null ? `It says it breaks the test "${named.test}".` : named ? `It says it ${f.breaks ? 'breaks' : 'argues with'} ${namedText(b, named)}, quoting: "${named.quote}"` : f.beyond ? 'It says it breaks nothing written.' : null,
  ].filter(Boolean).join('\n');
}

// items: [{ card: <id>, finding: { title, plain, why, breaks, argues, beyond } }]
export function siftFindings(ctx, items, who) {
  if (!siftOn(ctx.board()) || !items.length) return [];
  const lines = [];
  for (const { card, finding: f } of items) {
    const b = ctx.board();
    const named = f.breaks ?? f.argues;
    const questions = {};
    if (named && named.test == null) {
      questions.quote = {
        type: 'choice',
        instructions: `The finding quotes these words of what is written: "${named.quote}". Do the quoted words ${f.breaks ? 'promise what the finding says is broken' : 'decide what the finding argues with'}?`,
        criteria: { covers: 'The quoted words promise or decide exactly what the finding is about', misses: 'The quoted words are about something else, or do not decide what the finding describes' },
      };
    }
    for (const p of prunings(b)) {
      questions[`X${p.no}`] = {
        type: 'choice',
        instructions: `The owner pruned this out of the product: "${p.what}"${p.why ? ` (why: ${p.why})` : ''}. Does the finding ask for what this pruning put out?`,
        criteria: { under: 'The finding asks for, or depends on, what this pruning put out of the product', apart: 'The finding is about something else' },
      };
    }
    if (!Object.keys(questions).length) continue;
    const e = ask(ctx, { task: 'finding', on: card, state: findingState(b, f), questions, extra: { finding: f.title } }, who);
    lines.push(`sifted, card ${ctx.board().cards.get(card)?.no}: ${findingText(ctx.board(), e)} (${tokensText(e)}; ${NOT_PROOF})`);
  }
  return lines;
}

// The likeliest criteria a change meets, and the owner's rules that reach it, each get one pick: the same, contradicts, narrows or unrelated.
// The criteria are those of the requirements its lookups name, and the likeliest the model offers for its text in two steps.
// detail: the lines that show what the change would make of the text
export function siftChange(ctx, ch, detail = []) {
  const b = ctx.board();
  if (!siftOn(b)) return [];
  const state = [`A change is proposed to what a software project promises: ${ch.summary}.`, ...detail].join('\n');
  const k = candidatesOf(b, ch);
  const own = candidateCriteria(b, k);
  const offered = offerFor(ctx, { task: 'change', on: ch.id, text: state, skip: new Set([ch.on]) });
  const seen = new Set(own.map((x) => x.id));
  const items = [...own, ...offered.criteria.filter((x) => !seen.has(x.id)).map((x) => ({ ...x, offered: true }))].slice(0, CHANGE_CRITERIA);
  const rules = k.rules.slice(0, RULES).map((d) => ({ id: `D${d.no}`, text: `a rule of the owner: ${flat(d.text, 300)}` }));
  if (!items.length && !rules.length) return offered.events.length ? [`sifted, C${ch.no}: no criterion and no rule of the owner comes near it (${tokensText({ tokens: sumTokens(offered.events) })}; ${NOT_PROOF})`] : [];
  const run = randomUUID().slice(0, 8);
  const events = askSized(ctx, { task: 'change', on: ch.id, state, extra: { run } }, [...items, ...rules], (x) => ({
    type: 'choice',
    instructions: `${x.text}\nHow does it stand to the change?`,
    criteria: FOUR,
  }));
  return [`sifted, C${ch.no}: ${changeRunText(events)} (${tokensText({ tokens: sumTokens([...offered.events, ...events]) })}${events.length > 1 ? ` in ${plural(events.length, 'call')}` : ''}; ${NOT_PROOF})`];
}

const CHANGE_CRITERIA = 80;
const FOUR = { same: 'It says the same as the change', contradicts: 'The change contradicts it', narrows: 'The change narrows it, or it narrows the change', unrelated: 'It is about something else' };
const PICKS = [['contradicts', 'it contradicts'], ['narrows', 'it narrows'], ['same', 'it says the same as']];

function pickName(id) {
  if (id.startsWith('D')) return `rule ${id}`;
  const [no, n] = id.slice(1).split('.');
  return n ? `criterion ${n} of requirement ${no}` : `requirement ${no}`;
}

function changeRunText(events) {
  const answered = events.filter((e) => !e.failed);
  // a call refused for its size and split in halves is answered by its halves
  const lost = events.filter((e) => e.failed && !(e.refused && e.asked > 1));
  if (!answered.length) return failedText(lost.at(-1) ?? events.at(-1) ?? { failed: 'no call was made' });
  const all = Object.assign({}, ...answered.map((e) => e.answers ?? {}));
  const looked = Object.keys(all).length;
  const parts = PICKS.map(([choice, say]) => {
    const hit = Object.entries(all).filter(([, a]) => a.choice === choice).sort((x, y) => (y[1].p ?? 0) - (x[1].p ?? 0));
    return hit.length ? `${say} ${hit.map(([id, a]) => `${pickName(id)}${prOf(a.p)}`).join(', ')}` : null;
  }).filter(Boolean);
  return `${parts.length ? `${parts.join('; ')}; ` : ''}of ${plural(looked, 'criterion and rule', 'criteria and rules')} it was asked about, ${parts.length ? 'the rest are' : 'all are'} unrelated${lost.length ? `; ${plural(lost.length, 'call')} got no answer` : ''}${events.some((e) => e.refused && e.asked > 1) ? '; a call refused for its size was asked again in halves' : ''}`;
}

// What a call may hold, in characters of its request: under 200,000 tokens with room to answer. A call the model refuses for its size is halved.
const CALL_CHARS = 480000;

// Asks about items in calls sized to what the model takes; a call refused for its size is split in halves and each half asked again.
function askSized(ctx, { task, on, state, extra = {} }, items, questionOf, who) {
  const events = [];
  const sizeOf = (x) => JSON.stringify(questionOf(x)).length + 16;
  const askPart = (part) => {
    const questions = Object.fromEntries(part.map((x) => [x.id, questionOf(x)]));
    const e = ask(ctx, { task, on, state, questions, extra }, who);
    events.push(e);
    if (e.refused && part.length > 1) {
      const half = Math.ceil(part.length / 2);
      askPart(part.slice(0, half));
      askPart(part.slice(half));
    }
  };
  let part = [];
  let size = state.length;
  for (const x of items) {
    const n = sizeOf(x);
    if (part.length && size + n > CALL_CHARS) {
      askPart(part);
      part = [];
      size = state.length;
    }
    part.push(x);
    size += n;
  }
  if (part.length) askPart(part);
  return events;
}

// the criteria under a branch of the tree, each with the line of its requirement
function criteriaUnder(b, top) {
  const { at } = treeIndex(b);
  const out = [];
  for (const [id, x] of at) {
    if (x.sub !== top && id !== top) continue;
    const r = b.cards.get(id);
    r.criteria.forEach((k, i) => out.push({ id: `R${r.no}.${i + 1}`, req: r, index: i, text: `requirement ${r.no} (${cut(r.title, 80)}): ${cut(criterionText(k), 200)}` }));
  }
  return out.sort((x, y) => x.req.no - y.req.no || x.index - y.index);
}

// An offer, in two steps: the branch of the tree it belongs under, then the criteria of its two likeliest branches; the three likeliest criteria are offered.
// It records only its calls: no link, no place.
function offerFor(ctx, { task, on, text, skip = new Set() }) {
  const b = ctx.board();
  const { subs } = treeIndex(b);
  const events = [];
  const run = randomUUID().slice(0, 8);
  let picked = null;
  // a board with no branches yet offers among every agreed requirement's criteria, in one step
  const flatOptions = subs.length ? null : requirementsOf(b, (c) => c.accepted && !skip.has(c.id)).flatMap((r) => r.criteria.map((k, i) => ({ id: `R${r.no}.${i + 1}`, req: r, index: i, text: `requirement ${r.no} (${cut(r.title, 80)}): ${cut(criterionText(k), 200)}` })));
  if (flatOptions && !flatOptions.length) return { criteria: [], events };
  if (!flatOptions) {
    const options = subs.slice(0, HOME_BRANCHES);
    const criteria = { ...Object.fromEntries(options.map((c) => [`R${c.no}`, branchText(b, c)])), none: 'None of these branches' };
    const e = ask(ctx, { task: 'offer', on, state: `The goal of a software project: ${b.goal}. What the project promises its owner is a tree of requirements.`, questions: { branch: { type: 'choice', instructions: `${text}\nUnder which branch of the requirement tree does it belong?`, criteria } }, extra: { step: 'branch', of: task, run } });
    events.push(e);
    picked = likeliest(e.answers?.branch).filter((x) => x !== 'none').slice(0, 2).map((x) => b.find('card', Number(x.slice(1)))).filter(Boolean);
  }
  const options = flatOptions ?? picked.flatMap((r) => criteriaUnder(b, r.id)).filter((x) => !skip.has(x.req.id));
  if (!options.length) return { criteria: [], events };
  const got = askOptions(ctx, { task: 'offer', on, state: `The goal of a software project: ${b.goal}.`, extra: { step: 'criteria', of: task, run } }, `${text}\nWhich criterion of the project's requirements does it come nearest to?`, options);
  events.push(...got.events);
  return { criteria: got.top.slice(0, OFFERS).map(([id, p]) => ({ ...options.find((x) => x.id === id), p })), events };
}

const OFFERS = 3;
const likeliest = (a) => (!a ? [] : a.top?.length ? a.top.map(([k]) => k) : [a.choice]);

// one question whose options may be more than a call takes: the options go in parts sized to what the model takes, a part refused for its size is halved,
// and the likeliest of every part's answer are put together
function askOptions(ctx, base, instructions, options, who) {
  const events = [];
  const top = [];
  const askPart = (part) => {
    const criteria = { ...Object.fromEntries(part.map((x) => [x.id, x.text])), none: 'None of these' };
    const e = ask(ctx, { ...base, questions: { pick: { type: 'choice', instructions, criteria } } }, who);
    events.push(e);
    if (e.refused && part.length > 1) {
      const half = Math.ceil(part.length / 2);
      askPart(part.slice(0, half));
      askPart(part.slice(half));
      return;
    }
    const a = e.answers?.pick;
    if (!a) return;
    const got = a.top?.length ? a.top : [[a.choice, a.p ?? null]];
    for (const [id, p] of got) if (id !== 'none') top.push([id, p]);
  };
  let part = [];
  let size = base.state.length + instructions.length;
  for (const x of options) {
    const n = x.text.length + x.id.length + 8;
    if (part.length && size + n > CALL_CHARS) {
      askPart(part);
      part = [];
      size = base.state.length + instructions.length;
    }
    part.push(x);
    size += n;
  }
  if (part.length) askPart(part);
  return { events, top: top.sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0)) };
}

export function siftSource(ctx, ref) {
  const b = ctx.board();
  if (!siftOn(b)) return [];
  const s = b.sourceLines(ref);
  const open = (s?.lines ?? []).filter((l) => l.state === 'not decomposed yet').slice(0, LINES);
  const reqs = requirementsOf(b).slice(-MOUNTS);
  if (!open.length || !reqs.length) return [];
  const criteria = { ...Object.fromEntries(reqs.map((c) => [`R${c.no}`, `requirement ${c.no}: ${cut(c.title, 200)}`])), none: 'None of these: it needs a requirement of its own, or none' };
  const questions = Object.fromEntries(open.map((l) => [`L${l.no}`, { type: 'choice', instructions: `Line ${l.no} of the text: "${l.text.trim()}". Under which requirement of the project does it belong?`, criteria }]));
  const state = [`The text of ${ref}, copied on ${s.copy.day}, line by line:`, ...s.lines.map((l) => `${l.no}: ${l.text}`)].join('\n');
  const e = ask(ctx, { task: 'source', on: `source:${ref}`, state, questions, extra: { copy: s.copy.n } });
  return [`sifted, ${ref}: ${sourceText(e)} (${tokensText(e)}; ${NOT_PROOF})`];
}

function siftCode(ctx, r) {
  const b = ctx.board();
  // sift.timeout is the time of the whole command: the places and the files are read on this clock, and its end is kept for stopping a call and writing what it got
  const limit = (b.config.get('sift.timeout') ?? 120) * 1000;
  const until = realMs() + limit - Math.min(1000, limit / 5);
  const { files: places, unread, doubt } = placesOf(ctx, r);
  if (unread) return { read: 0, places: places.length, unread, events: [] };
  const dir = ctx.repoDir(r.repo ?? null, { quiet: true });
  const target = targetOf(b, r.repo ?? null);
  if (!places.length || !dir || !target.branch) return { read: 0, places: places.length, doubt, events: [] };
  const promises = r.criteria.length ? r.criteria.map((k, i) => [`c${i + 1}`, criterionText(k)]) : [['title', r.title]];
  const questions = Object.fromEntries(promises.map(([id, text]) => [id, {
    type: 'choice',
    instructions: `The project promises: "${text}". How does this file stand to it?`,
    criteria: { unrelated: 'The file has no part in it', holds: 'The file takes part in it and keeps it', contradicts: 'The file does something that breaks it' },
  }]));
  const run = randomUUID().slice(0, 8);
  const events = [];
  let unreached = 0;
  for (const [i, file] of places.entries()) {
    if (realMs() >= until) {
      unreached = places.length - i;
      break;
    }
    const shown = git(dir, ['show', `${target.ref}:${file}`], { allowFail: true, raw: true });
    if (!shown.ok || !shown.out || shown.out.length > FILE_BYTES || shown.out.includes('\0')) continue;
    const left = until - realMs();
    if (left <= 0) {
      unreached = places.length - i;
      break;
    }
    events.push(ask(ctx, { task: 'code', on: r.id, state: `The file ${file} of the project's code, as the branch ${target.name} holds it:\n${shown.out}`, questions, extra: { file, run } }, undefined, left));
  }
  return { read: events.length, unreached, places: places.length, doubt, events };
}

const HOME_BRANCHES = 80;

const RULES = 40;
// a call repeats every branch's text in every question, so it stays short: 200 characters at most
function branchText(b, c) {
  const under = b.ledTo(c).filter((x) => x.kind === 'requirement' && x.accepted && !x.mark).slice(0, 3).map((x) => cut(x.title, 40));
  return cut(`requirement ${c.no}: ${cut(c.title, 120)}${under.length ? `; it covers: ${under.join('; ')}` : ''}`, 200);
}

// below this a part counts as not understandable
const CUT = 0.5;

const flat = (t, n) => cut(String(t ?? '').replace(/\s+/g, ' ').trim(), n);

function questionState(b, q) {
  const card = q.card ? b.cards.get(q.card) : cardsAbout(b, q)[0] ?? null;
  return [
    'The owner of a software product works with coding agents through a board. He has little time.',
    '',
    `A question that an agent wants answered:\n"${q.text}"`,
    q.context ? `Context: ${flat(q.context, LIMITS.context)}` : null,
    q.options.length ? `Options:\n${q.options.map((o, i) => `${i + 1}. ${flat(o, 200)}${q.leads[i] ? ` => ${flat(q.leads[i], 200)}` : ''}`).join('\n')}` : null,
    q.recommend ? `The agent recommends option ${q.recommend}${q.because ? `, because ${flat(q.because, 300)}` : ''}.` : null,
    card ? `It is about the card: "${flat(card.title, 200)}" (${card.kind}).` : null,
  ].filter((l) => l != null).join('\n');
}

// the parts of a question to the owner as a stranger reads them: [id of the model's question, its words, its name in a refusal]
function strangerParts(q) {
  return [
    ['clear_question', q.text, 'the question'],
    ['clear_context', q.context, 'the context'],
    ...q.options.map((o, i) => [`clear_option_${i + 1}`, `${o}${q.leads[i] ? ` => ${q.leads[i]}` : ''}`, `option ${i + 1}`]),
    ['clear_reason', q.because, 'the reason'],
  ].filter(([, text]) => typeof text === 'string' && text.trim());
}

function strangerAsks(q) {
  return Object.fromEntries(strangerParts(q).map(([id, text, name]) => [id, {
    type: 'choice',
    instructions: `Take ${name} of the question: "${flat(text, 400)}". Think of a person stopped in the street, who has read nothing of this project: not the board, its code, its files or any earlier question. Reading only the question as it is written here (the question, its context, its options and the reason), could that person understand this part well enough to answer?`,
    criteria: { yes: 'Yes: it says in plain words what each thing it names is, so the question alone is enough', no: 'No: it names something only someone who knows the project would understand, or sends him elsewhere to understand it' },
  }]));
}

// a question to the owner that an agent wants filed, read before it is filed: part by part whether a person who has read nothing could understand it; one call
export function readDraft(ctx, q) {
  const b = ctx.board();
  if (!siftOn(b)) return null;
  const questions = strangerAsks(q);
  const got = call(ctx, { state: questionState(b, q), questions });
  const answers = got.answers ?? {};
  const parts = strangerParts(q);
  const read = parts.some(([id]) => answers[id]);
  return { got, asked: Object.keys(questions).length, read, unclear: parts.filter(([id]) => answers[id] && yesOf(answers[id]) < CUT).map(([, , name]) => name) };
}

export function recordDraft(ctx, r, { task, on, unclear }) {
  const { got } = r;
  const [e] = ctx.append([{ do: 'sift', task, on, asked: r.asked, answers: got.answers ?? {}, tokens: got.tokens ?? null, secs: got.secs, ...(got.failed ? { failed: got.failed } : {}), ...(unclear?.length ? { unclear } : {}) }]);
  return e;
}

// refusals of a question about the same card, or by the same agent when it names no card, since a question was last filed after a reading under that key
export function strangerStreak(b, key) {
  const filed = [...b.questions.values()].filter((q) => q.read === key).reduce((n, q) => Math.max(n, q.n), 0);
  return b.siftsOn(key).filter((e) => e.task === 'stranger' && e.unclear?.length && e.n > filed).length;
}

const yesOf = (a) => (a ? (a.choice === 'yes' ? a.p ?? 1 : 1 - (a.p ?? 1)) : null);
// Readings of whose a question is are made no longer. Those an older record holds still set the order of what waits: hard to undo first,
// also for the other questions of the same matter.
const OLD_KINDS = ['product', 'scope', 'outward', 'protection', 'resources', 'taste', 'conflict', 'meaning', 'authority'];
const pointed = (a, at) => (a && a.choice !== 'none' && (a.p ?? 1) >= at ? a.choice : null);

function oldReading(b, q) {
  const e = b.siftsOn(q.id).filter((x) => x.task === 'question' && !x.failed).at(-1);
  if (!e) return null;
  if (cardsAbout(b, q).some((c) => c.kind === 'requirement' && c.mark !== 'dropped' && (!c.accepted || changedSinceAgreed(c)))) return { kind: 'agreement', hard: true, same: null };
  const a = e.answers ?? {};
  const kind = a.kind?.choice;
  if (!OLD_KINDS.includes(kind)) return null;
  const gives = kind === 'authority';
  if (!gives && (yesOf(a.differ) ?? 1) < 0.5) return null;
  if (pointed(a.rule, 0.7) ?? pointed(a.prior, 0.6)) return null;
  const same = pointed(a.same, 0.6);
  const before = same ? b.findLabel?.(parseLabel(same)) : null;
  if (before?.answer && !before.answer.rewritten && before.answer.n < e.n) return null;
  return { kind, hard: gives || (yesOf(a.undo) ?? 0) < 0.5, same: before?.id ?? null };
}

export function hardFirst(b, qs) {
  const read = new Map(qs.map((q) => [q.id, { q, r: oldReading(b, q) }]).filter(([, x]) => x.r));
  const up = new Map([...read.keys()].map((id) => [id, id]));
  const top = (id) => (up.get(id) === id ? id : top(up.get(id)));
  const byCard = new Map();
  for (const [id, { q, r }] of read) {
    if (r.same && read.has(r.same)) up.set(top(id), top(r.same));
    if (!q.card) continue;
    const k = `${q.card}|${r.kind}`;
    if (byCard.has(k)) up.set(top(id), top(byCard.get(k)));
    else byCard.set(k, id);
  }
  const hard = new Set([...read].filter(([, x]) => x.r.hard).map(([id]) => top(id)));
  return new Set([...read.keys()].filter((id) => hard.has(top(id))));
}


const tokenWords = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'token' : 'tokens'}`;

function tokensText(e) {
  return e.tokens == null ? 'tokens not reported' : tokenWords(e.tokens);
}

function failedText(e) {
  return `the decision model gave no answer: ${e.failed}`;
}

function ranked(e, choice) {
  return Object.entries(e.answers ?? {}).filter(([, a]) => a.choice === choice).sort((x, y) => (y[1].p ?? 0) - (x[1].p ?? 0));
}

function findingText(b, e) {
  if (e.failed) return failedText(e);
  const parts = [];
  const q = e.answers?.quote;
  if (q) parts.push(q.choice === 'covers' ? `its quote covers it${prOf(q.p)}` : `its quote may not cover it${prOf(q.p)}`);
  const under = ranked(e, 'under');
  const looked = Object.keys(e.answers ?? {}).filter((id) => id !== 'quote').length;
  if (under.length) parts.push(`it may fall under ${under.map(([id, a]) => `${id}${prOf(a.p)}${pruningWhat(b, id)}`).join(', ')}`);
  else if (looked) parts.push(`it falls under none of ${plural(looked, 'pruning')} in force`);
  return parts.join('; ') || 'no answer it can show';
}

function pruningWhat(b, id) {
  const p = b.findLabel?.(parseLabel(id));
  return p?.what ? `, "${cut(p.what, 60)}"` : '';
}

function changeText(e) {
  if (e.failed) return failedText(e);
  const stale = ranked(e, 'stale');
  const looked = Object.keys(e.answers ?? {}).length;
  return stale.length
    ? `outside what it touches, it may also turn stale ${stale.map(([id, a]) => `requirement ${id.slice(1)}${prOf(a.p)}`).join(', ')}`
    : `of ${plural(looked, 'requirement')} outside what it touches, it turns none stale`;
}

function sourceText(e) {
  if (e.failed) return failedText(e);
  const mounted = Object.entries(e.answers ?? {}).filter(([, a]) => a.choice !== 'none').sort((x, y) => Number(x[0].slice(1)) - Number(y[0].slice(1)));
  const looked = Object.keys(e.answers ?? {}).length;
  if (!mounted.length) return `of ${plural(looked, 'line')} not decomposed yet, none belongs under a requirement on the board`;
  return `${mounted.map(([id, a]) => `line ${id.slice(1)} under requirement ${a.choice.slice(1)}${prOf(a.p)}`).join(', ')}${mounted.length < looked ? `; ${plural(looked - mounted.length, 'other line')} under none` : ''}`;
}

function codeTexts(b, r, events) {
  const answered = events.filter((e) => !e.failed);
  const out = [];
  const ids = r.criteria.length ? r.criteria.map((_, i) => `c${i + 1}`) : ['title'];
  for (const id of ids) {
    const name = id === 'title' ? 'its title' : `criterion ${id.slice(1)}`;
    const broken = answered.filter((e) => e.answers?.[id]?.choice === 'contradicts').sort((x, y) => (y.answers[id].p ?? 0) - (x.answers[id].p ?? 0));
    const held = answered.filter((e) => e.answers?.[id]?.choice === 'holds');
    out.push(broken.length
      ? `${name} may be broken in ${broken.map((e) => `${e.file}${prOf(e.answers[id].p)}`).join(', ')}`
      : `${name}: held in ${plural(held.length, 'file')} of ${answered.length} read, broken in none`);
  }
  const failed = events.length - answered.length;
  if (failed) out.push(`${plural(failed, 'file')} got no answer: ${events.find((e) => e.failed).failed}`);
  return out;
}

function sumTokens(events) {
  const known = events.filter((e) => e.tokens != null);
  return known.length ? known.reduce((x, e) => x + e.tokens, 0) : null;
}

// the newest answers of the decision model on one thing: on a card, on a change (its id), or on a source (source:<ref>)
function siftedOf(b, on) {
  const all = b.siftsOn(on);
  if (!all.length) return [];
  const out = [];
  const newest = new Map();
  for (const e of all) if (e.task !== 'code' && e.task !== 'offer') newest.set(`${e.task}:${e.finding ?? ''}`, e);
  for (const e of newest.values()) {
    // a change asked in parts reads as one: every call of its newest run
    const run = e.task === 'change' && e.run ? all.filter((x) => x.task === 'change' && x.run === e.run) : [e];
    const text = e.task === 'finding' ? findingText(b, e) : e.task === 'change' ? (e.run ? changeRunText(run) : changeText(e)) : e.task === 'source' ? sourceText(e) : null;
    if (text) out.push({ task: e.task, text, at: e.at, day: localDay(e.at), tokens: run.length > 1 ? sumTokens(run) : e.tokens, calls: run.length, failed: e.failed ?? null });
  }
  const codes = all.filter((e) => e.task === 'code');
  if (codes.length) {
    const run = codes.at(-1).run;
    const last = codes.filter((e) => e.run === run);
    const card = b.cards.get(on);
    if (card) for (const text of codeTexts(b, card, last)) out.push({ task: 'code', text, at: last.at(-1).at, day: localDay(last.at(-1).at), tokens: sumTokens(last), calls: last.length, failed: null });
  }
  return out.sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));
}

// the lines of a source's newest copy that the decision model mounted under a requirement, with how sure it was
export function sourceMounts(b, ref) {
  const copy = b.sources.get(ref)?.copies.at(-1);
  const e = b.siftsOn(`source:${ref}`).filter((x) => x.task === 'source' && !x.failed).at(-1);
  const out = new Map();
  if (!copy || !e || (e.copy != null && e.copy !== copy.n)) return out;
  for (const [id, a] of Object.entries(e.answers)) if (a.choice !== 'none') out.set(Number(id.slice(1)), { requirement: a.choice.slice(1), p: a.p ?? null });
  return out;
}

export function siftedLines(b, on) {
  const list = siftedOf(b, on);
  if (!list.length) return [];
  return [`sifted by the decision model (${NOT_PROOF}):`, ...list.map((x) => `  ${x.text} · ${x.day}${x.tokens == null ? '' : `, ${tokenWords(x.tokens)}`}${x.calls > 1 ? ` in ${plural(x.calls, 'call')}` : ''}`)];
}

export function siftedJson(b, on) {
  return siftedOf(b, on).map((x) => ({ level: 'sifted', task: x.task, text: x.text, at: x.at, tokens: x.tokens, calls: x.calls }));
}

export function siftStats(b) {
  const all = b.sifts;
  if (!all.length) return null;
  const tasks = {};
  for (const e of all) {
    const t = (tasks[e.task] ??= { calls: 0, failed: 0, tokens: 0 });
    t.calls++;
    if (e.failed) t.failed++;
    t.tokens += e.tokens ?? 0;
  }
  const strangers = strangerStats(b);
  return { calls: all.length, failed: all.filter((e) => e.failed).length, tokens: all.reduce((x, e) => x + (e.tokens ?? 0), 0), tasks, ...(strangers ? { strangers } : {}) };
}

export const unclearMark = (parts) => `hard to follow: after ${STRANGER_TRIES_TEXT}, the decision model still read ${parts.join(', ')} as not understandable to a person who has read nothing of the board`;
const STRANGER_TRIES_TEXT = 'three tries';

// questions to the owner the decision model read as a stranger would: refused, rewritten after a refusal and filed, and filed marked as hard to follow
function strangerStats(b) {
  const refused = b.sifts.filter((e) => e.task === 'stranger' && e.unclear).length;
  const read = [...b.questions.values()].filter((q) => q.read);
  if (!refused && !read.length) return null;
  return { refused, rewritten: read.filter((q) => q.refused > 0 && !q.unclear).length, marked: read.filter((q) => q.unclear).length };
}

export const strangerStatsText = (x) => `questions to the owner read as a stranger would: refused ${x.refused} · rewritten after a refusal and filed ${x.rewritten} · filed marked as hard to follow ${x.marked}`;

function offText(ctx) {
  return new Refusal(`the decision model is off on this board: the owner turns it on by naming the command that reaches it; ${NONE}`, ctx.cmd('set sift.cmd "<command>" --words "<the owner\'s exact words>"'));
}

// sift <requirement | C<n> | <system>:<key>>: reads a requirement against its places in code, or asks the decision model again
export function cmdSift(ctx) {
  const raw = ctx.args.pos[0];
  if (!raw) throw new UsageError('sift needs what the decision model looks at: a requirement, a change C<n> or a source <system>:<key>', `${ctx.m} sift <requirement | C<n> | <system>:<key>>`);
  const b = ctx.board();
  if (!siftOn(b)) throw offText(ctx);
  const p = parseLabel(raw);
  if (p?.kind === 'change') {
    const ch = ctx.resolve(raw, ['change']);
    if (ch.applied || ch.dropped) throw new Refusal(`C${ch.no} is ${ch.applied ? 'applied' : 'dropped'}: nothing of it waits; ${NONE}`, ctx.cmd(`show C${ch.no}`));
    const lines = siftChange(ctx, ch);
    if (!lines.length) throw new Refusal(`C${ch.no} names no requirement or rule of the owner, and the tree has no branch to offer criteria from: there is nothing to ask; ${NONE}`, ctx.cmd(`show C${ch.no}`));
    lines.forEach((l) => ctx.out(l));
    return { sifted: siftedJson(ctx.board(), ch.id) };
  }
  if (p?.kind === 'card') {
    const c = ctx.resolve(raw, ['card']);
    if (c.kind !== 'requirement') {
      const reqs = [...new Set([...b.cardsOf((c.brings ?? []).map((x) => x.ref)), ...nearestRequirements(b, c)])].filter((x) => x.kind === 'requirement');
      const brought = reqs.length ? `; card ${c.no} brings the code to requirement ${reqs.map((x) => x.no).join(' ')}` : '';
      throw new Refusal(`card ${c.no} is no requirement: sift reads a requirement against the code, and is asked about a change C<n> or a source <system>:<key>${brought}; ${NONE}`, ctx.cmd(reqs.length ? `sift ${reqs[0].no}` : 'requirements'));
    }
    const got = siftCode(ctx, c);
    if (got.unread) throw new Refusal(`requirement ${c.no} has places in code that are ${unreadText(got.unread, ' of its cards')}; ${NONE}`, ctx.cmd(`show ${c.no}`));
    if (!got.places && got.doubt) throw new Refusal(`requirement ${c.no} has places in code that are ${unreadText(got.doubt)}; ${NONE}`, ctx.cmd(`show ${c.no}`));
    if (!got.places) throw new Refusal(`requirement ${c.no} has no places in code yet: no card that delivered it has landed; ${NONE}`, ctx.cmd(`show ${c.no}`));
    if (!got.read && !got.unreached) throw new Refusal(`none of the ${plural(got.places, 'file')} of requirement ${c.no} could be read on ${targetOf(b, c.repo ?? null).name}; ${NONE}`, ctx.cmd(`show ${c.no}`));
    const nb = ctx.board();
    // a call stopped because the time ran out read nothing: its file counts with those never asked about
    const answered = got.events.filter((e) => !e.failed?.startsWith('no answer within'));
    const late = got.unreached + got.events.length - answered.length;
    const what = late
      ? `read only in part, for the time of sift.timeout (${b.config.get('sift.timeout') ?? 120} s) ran out: ${plural(answered.filter((e) => !e.failed).length, 'file')} read of its ${plural(got.places, 'place')} in code, ${late} not read for lack of time`
      : `read against ${plural(got.read, 'file')} of its ${plural(got.places, 'place')} in code`;
    ctx.out(`sifted, requirement ${c.no}: ${what} (${got.read ? `${tokensText({ tokens: sumTokens(got.events) })} in ${plural(got.read, 'call')}; ` : ''}${NOT_PROOF})`);
    if (got.doubt) ctx.out(`  its places may be incomplete: ${got.doubt}`);
    if (answered.length) for (const t of codeTexts(nb, c, answered)) ctx.out(`  ${t}`);
    return { sifted: siftedJson(nb, c.id) };
  }
  const ref = oneRef(ctx, raw, 'sift <system>:<key>');
  if (!b.sources.get(ref)) throw new Refusal(`no copy of ${ref} is kept: the session brings its text first; ${NONE}`, ctx.cmd(`source ${ref} --file <path>`));
  const lines = siftSource(ctx, ref);
  if (!lines.length) throw new Refusal(`no line of ${ref} waits to be decomposed, or no requirement stands on the board: there is nothing to ask; ${NONE}`, ctx.cmd(`show source ${ref}`));
  lines.forEach((l) => ctx.out(l));
  return { sifted: siftedJson(ctx.board(), `source:${ref}`) };
}
