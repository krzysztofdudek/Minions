import { cardsAbout } from './about.mjs';
import { siftLog, writeLog } from './logs.mjs';
import { spawnSync } from './spawns.mjs';
import { randomUUID } from 'node:crypto';
import { clockMs, realMs } from './clock.mjs';
import { git } from './git.mjs';
import { parseLabel } from './ids.mjs';
import { criterionText } from './input.mjs';
import { oneRef } from './refs.mjs';
import { candidatesOf, candidateCriteria } from './candidates.mjs';
import { targetOf } from './batches.mjs';
import { placesOf } from './places.mjs';
import { unreadText } from './history.mjs';
import { changedSinceAgreed } from './state.mjs';
import { isMatter } from './door.mjs';
import { treeIndex, homeOf, fixedHome } from './tree.mjs';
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
function call(ctx, request) {
  const b = ctx.board();
  const cmd = b.config.get('sift.cmd');
  const limit = (b.config.get('sift.timeout') ?? 120) * 1000;
  const grouped = process.platform !== 'win32';
  const started = realMs();
  const r = spawnSync(cmd, {
    cwd: ctx.root, env: { ...process.env, ...ctx.env }, input: JSON.stringify(request),
    shell: b.config.get('shell') || true, encoding: 'utf8', timeout: limit, windowsHide: true, detached: grouped, maxBuffer: 16 * 1024 * 1024,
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
export function ask(ctx, { task, on, state, questions, extra = {} }, who) {
  const asked = Object.keys(questions).length;
  const got = call(ctx, { state, questions });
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

export function siftCard(ctx, card) {
  const f = { title: card.title, plain: card.plain ?? null, why: card.why ?? null, breaks: card.breaks ?? null, argues: card.argues ?? null, beyond: !!card.beyond };
  return siftFindings(ctx, [{ card: card.id, finding: f }]);
}

function requirementText(c) {
  return [`"${c.title}"`, c.plain ? `In plain words: ${c.plain}` : null, ...c.criteria.map((k) => `- ${criterionText(k)}`)].filter(Boolean).join('\n');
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
function offerFor(ctx, { task, on, text, skip = new Set(), branches = null }) {
  const b = ctx.board();
  const { subs } = treeIndex(b);
  const events = [];
  const run = randomUUID().slice(0, 8);
  let picked = branches;
  // a board with no branches yet offers among every agreed requirement's criteria, in one step
  const flatOptions = subs.length ? null : requirementsOf(b, (c) => c.accepted && !skip.has(c.id)).flatMap((r) => r.criteria.map((k, i) => ({ id: `R${r.no}.${i + 1}`, req: r, index: i, text: `requirement ${r.no} (${cut(r.title, 80)}): ${cut(criterionText(k), 200)}` })));
  if (flatOptions && !flatOptions.length) return { criteria: [], events };
  if (!picked && !flatOptions) {
    const options = subs.slice(0, HOME_BRANCHES);
    const criteria = { ...Object.fromEntries(options.map((c) => [`R${c.no}`, branchText(b, c)])), none: 'None of these branches' };
    const e = ask(ctx, { task: 'offer', on, state: `The goal of a software project: ${b.goal}. What the project promises its owner is a tree of requirements.`, questions: { branch: { type: 'choice', instructions: `${text}\nUnder which branch of the requirement tree does it belong?`, criteria } }, extra: { step: 'branch', of: task, run } });
    events.push(e);
    picked = likeliest(e.answers?.branch).filter((x) => x !== 'none').slice(0, 2).map((x) => b.find('card', Number(x.slice(1)))).filter(Boolean);
  }
  const options = flatOptions ?? picked.flatMap((r) => criteriaUnder(b, r.id)).filter((x) => !skip.has(x.req.id));
  if (!options.length) return { criteria: [], events, branches: picked };
  const got = askOptions(ctx, { task: 'offer', on, state: `The goal of a software project: ${b.goal}.`, extra: { step: 'criteria', of: task, run } }, `${text}\nWhich criterion of the project's requirements does it come nearest to?`, options);
  events.push(...got.events);
  return { criteria: got.top.slice(0, OFFERS).map(([id, p]) => ({ ...options.find((x) => x.id === id), p })), events, branches: picked };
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

// the likeliest criteria for each card filed with no requirement behind it; homes: what siftHomes asked, whose answers name each card's likeliest branches
export function siftOffers(ctx, cards, homes, who) {
  const b = ctx.board();
  if (!siftOn(b)) return [];
  const lines = [];
  for (const c of cards.map((x) => b.cards.get(x.id)).filter((x) => x && x.kind !== 'requirement')) {
    const e = (homes?.events ?? []).find((x) => (x.cards ?? []).includes(c.id) && x.answers?.[`c${c.no}`]);
    if (!e) continue;
    const branches = likeliest(e.answers[`c${c.no}`]).filter((x) => x !== 'none').slice(0, 2).map((x) => b.find('card', Number(x.slice(1)))).filter(Boolean);
    if (!branches.length) continue;
    const got = offerFor(ctx, { task: 'card', on: c.id, text: cardText(c).replace(/ Under which branch.*$/, ''), branches });
    const lost = got.events.filter((x) => x.failed && !(x.refused && x.asked > 1));
    const what = !got.criteria.length && lost.length && lost.length === got.events.filter((x) => !(x.refused && x.asked > 1)).length ? `the likeliest criteria: ${failedText(lost.at(-1))}` : offersText(got.criteria);
    lines.push(`sifted, card ${c.no}: ${what} (${tokensText({ tokens: sumTokens(got.events) })}; ${NOT_PROOF})`);
  }
  return lines;
}

function offersText(list) {
  return list.length ? `the likeliest criteria: ${list.map((x) => `${pickName(x.id)}${prOf(x.p)}`).join(', ')}` : 'no criterion of its likeliest branches comes near it';
}

// the newest offer of the decision model for a card: the three likeliest criteria with their requirements, as the record keeps them
export function offersOf(b, card) {
  const all = b.siftsOn(card.id).filter((e) => e.task === 'offer' && e.step === 'criteria');
  if (!all.length) return null;
  const last = all.at(-1);
  const top = all.filter((e) => e.run === last.run).flatMap((e) => { const a = e.answers?.pick; return !a ? [] : a.top?.length ? a.top : [[a.choice, a.p ?? null]]; }).filter(([id]) => id !== 'none').sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0)).slice(0, OFFERS);
  return top.map(([id, p]) => {
    const [no, n] = id.slice(1).split('.').map(Number);
    const r = b.find('card', no);
    return { id, requirement: no, criterion: n, title: r?.title ?? null, text: r?.criteria[n - 1]?.text ?? null, p, day: localDay(last.at) };
  });
}

export function offerLines(ctx, card) {
  const list = offersOf(ctx.board(), card);
  if (!list) return [];
  if (!list.length) return [`offered by the decision model: no criterion of its likeliest branches comes near it (${NOT_PROOF})`];
  return [`offered by the decision model, the likeliest criteria (${NOT_PROOF}; ${ctx.m} home ${card.no} <requirement> puts it under one):`, ...list.map((x, i) => `  ${i + 1}. criterion ${x.criterion} of requirement ${x.requirement}${x.title ? ` (${cut(x.title, 60)})` : ''}: "${cut(x.text ?? '', 120)}"${prOf(x.p)}`)];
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

export function siftCode(ctx, r) {
  const b = ctx.board();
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
  for (const file of places) {
    const shown = git(dir, ['show', `${target.ref}:${file}`], { allowFail: true, raw: true });
    if (!shown.ok || !shown.out || shown.out.length > FILE_BYTES || shown.out.includes('\0')) continue;
    events.push(ask(ctx, { task: 'code', on: r.id, state: `The file ${file} of the project's code, as the branch ${target.name} holds it:\n${shown.out}`, questions, extra: { file, run } }));
  }
  return { read: events.length, places: places.length, doubt, events };
}

const HOME_BRANCHES = 80;
// 20 cards of an 80-branch tree stay under 200,000 tokens in one call
const HOME_CARDS = 20;

// a call repeats every branch's text in every question, so it stays short: 200 characters at most
function branchText(b, c) {
  const under = b.ledTo(c).filter((x) => x.kind === 'requirement' && x.accepted && !x.mark).slice(0, 3).map((x) => cut(x.title, 40));
  return cut(`requirement ${c.no}: ${cut(c.title, 120)}${under.length ? `; it covers: ${under.join('; ')}` : ''}`, 200);
}

function cardText(c) {
  return [`A card of the project: "${c.title}".`, c.plain ? `In plain words: ${cut(c.plain, 400)}` : null, c.why ? `Why: ${cut(c.why, 400)}` : null, 'Under which branch of the project\'s requirement tree does it belong?'].filter(Boolean).join(' ');
}

// where each card belongs in the requirement tree, for cards that hang in it neither by where they came from nor by hand;
// options are the branches right under the top ones, the first 80 by number; up to 20 cards a call
export function siftHomes(ctx, cards, who) {
  const b = ctx.board();
  if (!siftOn(b)) return { asked: 0, events: [] };
  const { subs } = treeIndex(b);
  // a requirement hangs in the tree by what it came from, so the decision model is not asked where it goes
  const todo = cards.map((c) => b.cards.get(c.id)).filter((c) => c && c.kind !== 'requirement' && !isMatter(c) && !homeOf(b, c) && !c.home?.hand);
  if (!subs.length || !todo.length) return { asked: 0, events: [] };
  const options = subs.slice(0, HOME_BRANCHES);
  const criteria = { ...Object.fromEntries(options.map((c) => [`R${c.no}`, branchText(b, c)])), none: 'None of these branches' };
  const state = `The goal of a software project: ${b.goal}. What the project promises its owner is a tree of requirements; each answer names the branch of that tree a card belongs under, or none.`;
  const events = [];
  const askPart = (part) => {
    const questions = Object.fromEntries(part.map((c) => [`c${c.no}`, { type: 'choice', instructions: cardText(c), criteria }]));
    const e = ask(ctx, { task: 'home', on: 'tree', state, questions, extra: { cards: part.map((c) => c.id) } }, who);
    events.push(e);
    if (e.refused && part.length > 1) {
      const half = Math.ceil(part.length / 2);
      askPart(part.slice(0, half));
      askPart(part.slice(half));
      return;
    }
    const nb = ctx.board();
    const homes = part.filter((c) => e.answers?.[`c${c.no}`]).map((c) => {
      const a = e.answers[`c${c.no}`];
      const req = a.choice === 'none' ? null : nb.find('card', Number(a.choice.slice(1)));
      return { do: 'card.home', card: c.id, home: req?.id ?? null, ...(a.p != null ? { p: a.p } : {}), sift: e.id };
    });
    if (homes.length) ctx.append(homes, who);
  };
  for (let i = 0; i < todo.length; i += HOME_CARDS) askPart(todo.slice(i, i + HOME_CARDS));
  return { asked: todo.length, events };
}

export function homeLines(ctx, cards, ev) {
  const b = ctx.board();
  return ev.events.flatMap((e) => {
    if (e.refused && e.asked > 1) return [];
    if (e.failed) return [`sifted, the place in the tree of ${(e.cards ?? []).map((id) => `card ${b.cards.get(id)?.no}`).join(', ')}: ${failedText(e)} (${tokensText(e)}; ${NOT_PROOF})`];
    return (e.cards ?? []).map((id) => b.cards.get(id)).filter((c) => c && cards.some((x) => x.id === c.id) && !fixedHome(b, c)).map((c) => {
      const a = e.answers?.[`c${c.no}`];
      const req = a && a.choice !== 'none' ? b.find('card', Number(a.choice.slice(1))) : null;
      const what = !a ? 'no answer' : req ? `it belongs under requirement ${req.no}${prOf(a.p)}, "${cut(req.title, 60)}"` : `it fits no branch${prOf(a.p)}`;
      return `sifted, card ${c.no}: ${what} (${tokensText(e)}; ${NOT_PROOF})`;
    });
  });
}

const RULES = 40;
const PRIOR = 60;
const EARLIER = 50;
// the cuts of the trial on 680 questions of a board: moving differ or undo by 0.1 moved the matters that wait on the owner by at most one, or to 4 and 11
const CUT = { differ: 0.5, undo: 0.5, rule: 0.7, prior: 0.6, same: 0.6, stranger: 0.5 };
const QUESTION_KINDS = {
  product: 'What the product does or shows to the person who uses it: a new feature, a changed behaviour, something he ordered being left out',
  scope: 'What goes into a release, when it goes out, or which work comes first',
  outward: 'Something that leaves the machine or cannot be undone: a release, publishing, a message in his name, deleting data, spending money, access',
  protection: 'Removing a check, a test or a safeguard with nothing equal in its place, or making it easier to pass, so that less is guarded than before',
  resources: "Use of the owner's own computer, subscription or time",
  taste: "How something looks or feels, which only a person's eyes can judge, or something only the owner can do himself",
  conflict: 'Two goals or rules of the owner cannot both hold here, and one of them has to give way',
  meaning: 'What the owner meant by a rule or by his words, when they can be read in two ways that lead to different results',
  authority: "who may decide, approve or agree something in the owner's place: giving an agent or a session a right that only his own words have today, or taking one back",
  technical: 'How to build, test, order, prove or repair something; which of several workable ways to take; replacing a faulty check by one that guards the same thing',
  defect: 'Whether or when to fix a fault in something already ordered',
  process: 'How the agents work the board: retry, wait, take over, who answers, a stalled piece of work',
};
const OWNER_WHY = {
  product: 'it changes what the product does', scope: 'it changes what goes into a release or when', outward: 'it goes out or cannot be taken back', protection: 'it leaves less guarded than before',
  resources: 'it uses your machine, subscription or time', taste: 'only your eye can judge it', conflict: 'two of your rules cannot both hold', meaning: 'your words can be read two ways', authority: 'who may decide in your place',
};
const AGENT_WHY = { technical: 'a choice of how to build, test or repair', defect: 'a choice of when to fix a fault in what you ordered', process: 'a choice of how the agents work the board' };
export const READINGS = { hard: 'yours and hard to undo', easy: 'yours and easy to undo', agent: 'an agent could decide this' };
const AGREEMENT = { kind: 'agreement', why: 'only your words agree a requirement here' };

const ownerSaid = (d) => d.by === 'owner' && !!d.words;
const notOneCard = (d) => !(d.scope ?? []).length || d.scope.some((s) => !s.startsWith('card:') && s !== 'once');
const flat = (t, n) => cut(String(t ?? '').replace(/\s+/g, ' ').trim(), n);

function questionState(b, q, rules, prior, earlier) {
  const card = q.card ? b.cards.get(q.card) : cardsAbout(b, q)[0] ?? null;
  return [
    'The owner of a software product works with coding agents through a board. He has little time. He wants to be asked only what he alone can decide.',
    '',
    `His standing rules in force:\n${rules.map((d) => `D${d.no}: ${flat(d.text, 320)}`).join('\n') || '(none yet)'}`,
    '',
    `What he has decided before, oldest first:\n${prior.map((d) => `D${d.no}: ${flat(d.text, 260)}`).join('\n') || '(nothing yet)'}`,
    '',
    `Questions agents have asked before, oldest first:\n${earlier.map((o) => `Q${o.no}: ${flat(o.text, 240)}`).join('\n') || '(none yet)'}`,
    '',
    `A question that an agent wants answered:\n"${q.text}"`,
    q.context ? `Context: ${flat(q.context, 900)}` : null,
    q.options.length ? `Options:\n${q.options.map((o, i) => `${i + 1}. ${flat(o, 200)}${q.leads[i] ? ` => ${flat(q.leads[i], 200)}` : ''}`).join('\n')}` : null,
    q.recommend ? `The agent recommends option ${q.recommend}${q.because ? `, because ${flat(q.because, 300)}` : ''}.` : null,
    card ? `It is about the card: "${flat(card.title, 200)}" (${card.kind}).` : null,
  ].filter((l) => l != null).join('\n');
}

function questionAsks(b, before) {
  const said = [...b.decisions.values()].filter(ownerSaid).sort((x, y) => x.n - y.n);
  const rules = said.filter((d) => b.decisionInForce(d) && notOneCard(d)).slice(-RULES);
  const prior = said.slice(-PRIOR);
  const earlier = [...b.questions.values()].filter(before).sort((x, y) => x.n - y.n).slice(-EARLIER);
  const yesNo = (instructions, yes, no) => ({ type: 'choice', instructions, criteria: { yes, no } });
  const questions = {
    kind: { type: 'choice', instructions: 'What is really being decided by this question?', criteria: QUESTION_KINDS },
    differ: yesNo('Would the options lead to a product, a cost or a risk that the owner would notice as different?', 'He would notice the difference in what he gets, pays or risks', 'The result for him is the same; only the way there differs'),
    undo: yesNo('If an agent chose by itself, could the choice be undone later in one step with nothing lost?', 'Easy to undo, nothing is lost', 'Hard to undo, or something is lost or goes out'),
  };
  const among = (list, label, n, none) => Object.fromEntries([...list.map((x) => [`${label}${x.no}`, flat(x.text, n)]), ['none', none]]);
  if (rules.length) questions.rule = { type: 'choice', instructions: 'Does one of his standing rules in force already give the answer to this question?', criteria: among(rules, 'D', 160, 'No rule in force answers it') };
  if (prior.length) questions.prior = { type: 'choice', instructions: 'Has he already decided this very matter in one of the decisions he made before, so that asking again would repeat a question he answered?', criteria: among(prior, 'D', 120, 'No: this matter is new to him') };
  if (earlier.length) questions.same = { type: 'choice', instructions: 'Does the new question ask for the same decision about the same thing as one of the questions asked before, so that one answer would settle both?', criteria: among(earlier, 'Q', 110, 'No: nobody has asked this before') };
  return { rules, prior, earlier, questions };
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

// a question to the owner that an agent wants filed, read before it is filed: what it decides, and part by part whether a person who has read nothing could understand it; one call
export function readDraft(ctx, q) {
  const b = ctx.board();
  if (!siftOn(b)) return null;
  const { rules, prior, earlier, questions } = questionAsks(b, () => true);
  Object.assign(questions, strangerAsks(q));
  const got = call(ctx, { state: questionState(b, q, rules, prior, earlier), questions });
  const answers = got.answers ?? {};
  const parts = strangerParts(q);
  const read = parts.some(([id]) => answers[id]);
  return { got, asked: Object.keys(questions).length, read, unclear: parts.filter(([id]) => answers[id] && yesOf(answers[id]) < CUT.stranger).map(([, , name]) => name) };
}

// a question to the lead, read the way a question to the owner is read: what it decides, and nothing about a stranger; one call
export function readLead(ctx, q, before = () => true) {
  const b = ctx.board();
  if (!siftOn(b)) return null;
  const { rules, prior, earlier, questions } = questionAsks(b, before);
  const got = call(ctx, { state: questionState(b, { options: [], leads: [], blocks: [], refs: [], ...q }, rules, prior, earlier), questions });
  return { got, asked: Object.keys(questions).length };
}

// the reading of a question not filed yet: every answer recorded so far was given before it
export function draftReading(b, r, q) {
  if (!r || r.got.failed) return null;
  return readingOf(b, { answers: r.got.answers ?? {}, n: Infinity }, { options: [], leads: [], blocks: [], refs: [], ...q });
}

// a question to the lead filed by a report, read once it stands in the record
export function readFiled(ctx, id) {
  const r = readLead(ctx, ctx.board().questions.get(id), (x) => x.id !== id);
  return r ? recordDraft(ctx, r, { task: 'question', on: id }) : null;
}

export function recordDraft(ctx, r, { task, on, unclear }) {
  const { got } = r;
  const [e] = ctx.append([{ do: 'sift', task, on, asked: r.asked, answers: got.answers ?? {}, tokens: got.tokens ?? null, secs: got.secs, ...(got.failed ? { failed: got.failed } : {}), ...(unclear?.length ? { unclear } : {}) }]);
  return e;
}

// what the agent that asked reads once its question is filed: the reading for the owner
export function readingLines(ctx, q, e) {
  if (!e || e.failed) return [];
  const r = questionReading(ctx.board(), ctx.board().questions.get(q.id), e);
  return r ? [`sifted, Q${q.no}, read for the owner: ${r.text} (${tokensText(e)}; ${NOT_PROOF})`] : [];
}

// refusals of a question about the same card, or by the same agent when it names no card, since a question was last filed after a reading under that key
export function strangerStreak(b, key) {
  const filed = [...b.questions.values()].filter((q) => q.read === key).reduce((n, q) => Math.max(n, q.n), 0);
  return b.siftsOn(key).filter((e) => e.task === 'stranger' && e.unclear?.length && e.n > filed).length;
}

const yesOf = (a) => (a ? (a.choice === 'yes' ? a.p ?? 1 : 1 - (a.p ?? 1)) : null);
const pointed = (a, at) => (a && a.choice !== 'none' && (a.p ?? 1) >= at ? a.choice : null);

// a requirement that waits to be agreed, which only the owner's words agree: a question that holds it is his, whatever the model answers
const waitsToBeAgreed = (c) => c.kind === 'requirement' && c.mark !== 'dropped' && (!c.accepted || changedSinceAgreed(c));
const agreedByOwnerOnly = (b, q) => cardsAbout(b, q).some(waitsToBeAgreed);

// the reading of one call, from its answers alone: a question asked before counts only once it was answered before this call
function readingOf(b, e, q) {
  if (q && agreedByOwnerOnly(b, q)) return { reading: 'hard', kind: AGREEMENT.kind, why: AGREEMENT.why, same: null };
  const a = e.answers ?? {};
  const kind = a.kind?.choice;
  if (!kind) return null;
  const agent = (why) => ({ reading: 'agent', kind, why, same: null });
  if (!(kind in OWNER_WHY)) return agent(AGENT_WHY[kind] ?? `a ${kind} choice`);
  // a right that only his words give is his, whatever the differ and undo answers say
  const gives = kind === 'authority';
  if (!gives && (yesOf(a.differ) ?? 1) < CUT.differ) return agent('you would not notice the difference');
  const rule = pointed(a.rule, CUT.rule) ?? pointed(a.prior, CUT.prior);
  if (rule) return agent(`${rule} already answers it`);
  const same = pointed(a.same, CUT.same);
  const before = same ? b.findLabel?.(parseLabel(same)) : null;
  if (before?.answer && !before.answer.rewritten && before.answer.n < e.n) return agent(`asked before as ${same}`);
  const hard = gives || (yesOf(a.undo) ?? 0) < CUT.undo;
  return { reading: hard ? 'hard' : 'easy', kind, why: OWNER_WHY[kind], same: before ? before.id : null };
}

const readingText = (r, matter = []) => `${READINGS[r.reading]} · ${r.kind}: ${r.why}${matter.length ? `; the same matter as ${matter.join(' ')}` : ''}`;

function lastQuestionSift(b, q) {
  return b.siftsOn(q.id).filter((e) => e.task === 'question' && !e.failed).at(-1) ?? null;
}

export function questionReading(b, q, e = lastQuestionSift(b, q)) {
  const r = e ? readingOf(b, e, q) : null;
  return r ? { ...r, text: readingText(r), at: e.at, tokens: e.tokens } : null;
}

// the readings of the questions waiting on the owner: questions of one matter (asked as the same, or his on the same card and of the same kind) take the hardest reading among them
export function waitingReadings(b, qs) {
  const read = new Map();
  for (const q of qs) {
    const e = lastQuestionSift(b, q);
    const r = e ? readingOf(b, e, q) : null;
    if (r) read.set(q.id, { q, r, e });
  }
  const up = new Map([...read.keys()].map((id) => [id, id]));
  const top = (id) => (up.get(id) === id ? id : top(up.get(id)));
  const join = (x, y) => up.set(top(y), top(x));
  const byCard = new Map();
  for (const [id, { q, r }] of read) {
    if (r.reading === 'agent') continue;
    if (r.same && read.has(r.same)) join(r.same, id);
    if (!q.card) continue;
    const k = `${q.card}|${r.kind}`;
    if (byCard.has(k)) join(byCard.get(k), id);
    else byCard.set(k, id);
  }
  const out = new Map();
  for (const [id, { q, r, e }] of read) {
    const mates = r.reading === 'agent' ? [] : [...read.values()].filter((x) => x.q.id !== id && x.r.reading !== 'agent' && top(x.q.id) === top(id));
    const hard = r.reading === 'hard' || mates.some((x) => x.r.reading === 'hard');
    const r2 = { ...r, reading: r.reading === 'agent' ? 'agent' : hard ? 'hard' : 'easy' };
    out.set(id, { level: 'sifted', task: 'question', reading: r2.reading, kind: r.kind, text: readingText(r2, mates.map((x) => `Q${x.q.no}`)), at: e.at, tokens: e.tokens, matter: mates.map((x) => `Q${x.q.no}`) });
  }
  return out;
}

export const ownersReading = (r) => !!r && r.reading !== 'agent';

const samePointed = (b, e) => {
  const same = pointed(e?.answers?.same, CUT.same);
  return same ? b.findLabel?.(parseLabel(same))?.id ?? null : null;
};

// the answer that decided a question in the owner's place: an agent's, not a withdrawal, a rewrite or a pass to him that he has not answered yet
function agentAnswer(q) {
  const a = q.answer;
  if (!a || a.by === 'owner' || a.by === 'engine' || a.rewritten || (a.points && !a.relayed)) return null;
  return a;
}

// one decision taken without the owner: an agent's answer, or a question to the lead or outside that runs on its default meanwhile
function decisionsOf(b, q) {
  const a = agentAnswer(q);
  if (a) return [{ q, by: a.by, at: a.at, how: 'answered' }];
  if (!q.answer && q.to === 'lead' && q.default && b.awaitsAnswer(q)) return [{ q, by: q.by, at: q.at, how: 'runs on its default' }];
  return [];
}

// matters: one question, or several the reading joins as asking the same decision about the same thing (named as the same, or the owner's on one card and of one kind)
export function questionMatters(b) {
  return b.m('question-matters', () => {
    const read = new Map();
    for (const q of b.questions.values()) {
      const e = lastQuestionSift(b, q);
      const r = e ? readingOf(b, e, q) : null;
      if (r) read.set(q.id, { q, r, same: samePointed(b, e) });
    }
    const up = new Map([...read.keys()].map((id) => [id, id]));
    const top = (id) => (up.get(id) === id ? id : top(up.get(id)));
    const join = (x, y) => { const a = top(x); const c = top(y); if (a !== c) up.set(c, a); };
    const byCard = new Map();
    for (const [id, { q, r, same }] of read) {
      if (same && read.has(same)) join(same, id);
      if (r.reading === 'agent' || !q.card) continue;
      const k = `${q.card}|${r.kind}`;
      if (byCard.has(k)) join(byCard.get(k), id);
      else byCard.set(k, id);
    }
    const groups = new Map();
    for (const id of read.keys()) {
      const t = top(id);
      if (!groups.has(t)) groups.set(t, []);
      groups.get(t).push(read.get(id));
    }
    const byQ = new Map();
    const list = [];
    for (const members of groups.values()) {
      members.sort((x, y) => x.q.n - y.q.n);
      const owners = members.filter((x) => x.r.reading !== 'agent');
      const lead = owners.find((x) => x.r.reading === 'hard') ?? owners[0] ?? members[0];
      const told = members.flatMap((x) => [x.q.told ? { told: x.q.told, n: x.q.n } : null, x.q.answer?.told ? { told: x.q.answer.told, n: x.q.answer.n } : null]).filter(Boolean).sort((x, y) => y.n - x.n)[0]?.told ?? null;
      const m = {
        questions: members.map((x) => x.q),
        reading: owners.some((x) => x.r.reading === 'hard') ? 'hard' : owners.length ? 'easy' : 'agent',
        kind: lead.r.kind, why: lead.r.why,
        owner: members.some((x) => x.q.answer?.by === 'owner' && !x.q.answer.rewritten),
        told,
        decisions: members.flatMap((x) => decisionsOf(b, x.q)).sort((x, y) => Date.parse(x.at) - Date.parse(y.at)),
      };
      list.push(m);
      for (const x of members) byQ.set(x.q.id, m);
    }
    return { list, byQ };
  });
}

// the matter a question not filed yet would join, from its reading: the one it is named the same as, or the owner's on its card and of its kind
export function draftMatter(b, r, q, got) {
  const { list, byQ } = questionMatters(b);
  const same = samePointed(b, { answers: got?.answers });
  if (same && byQ.has(same)) return byQ.get(same);
  if (!ownersReading(r) || !q.card) return null;
  return list.find((m) => m.reading !== 'agent' && m.kind === r.kind && m.questions.some((x) => x.card === q.card)) ?? null;
}

// what an agent who settles a question in the owner's place still owes him: nothing when the reading leaves it to an agent, when he answered the matter himself or when it has a write-up
export function writeUpOwed(b, q) {
  const r = questionReading(b, q);
  if (!ownersReading(r)) return null;
  const m = questionMatters(b).byQ.get(q.id);
  if (m?.owner || m?.told) return null;
  const mates = (m?.questions ?? []).filter((x) => x.id !== q.id).map((x) => `Q${x.no}`);
  return { ...r, reading: m?.reading ?? r.reading, text: readingText({ ...r, reading: m?.reading ?? r.reading }, mates) };
}

export const PERIODS = { day: { ms: 24 * 3600000, text: 'in the last 24 hours' }, week: { ms: 7 * 24 * 3600000, text: 'in the last 7 days' }, all: { ms: null, text: 'since the board began' } };

// the matters decided without the owner in a period: his and hard to undo first, then the rest by reason, and the count of the other questions an agent could decide
export function decidedWithout(b, period = 'day', now = clockMs()) {
  const p = PERIODS[period] ?? PERIODS.day;
  const from = p.ms == null ? null : new Date(now - p.ms).toISOString();
  const inside = (d) => from == null || Date.parse(d.at) >= Date.parse(from);
  const taken = questionMatters(b).list.filter((m) => !m.owner && m.decisions.some(inside));
  const last = (m) => m.decisions.filter(inside).at(-1);
  const row = (m) => {
    const d = last(m);
    return { label: `Q${m.questions[0].no}`, questions: m.questions.map((q) => `Q${q.no}`), cards: [...new Set(m.questions.flatMap((q) => [q.card, ...(q.blocks ?? [])]).map((id) => b.cards.get(id)?.no).filter((no) => no != null))], asked: m.questions.length, reading: m.reading, kind: m.kind, why: m.why, told: m.told, by: d.by, at: d.at, how: d.how };
  };
  const newest = (x, y) => Date.parse(y.at) - Date.parse(x.at);
  const owners = taken.filter((m) => m.reading !== 'agent').map(row).sort(newest);
  const hard = owners.filter((x) => x.reading === 'hard');
  const reasons = new Map();
  for (const x of owners.filter((y) => y.reading === 'easy')) {
    if (!reasons.has(x.kind)) reasons.set(x.kind, { kind: x.kind, why: x.why, matters: [] });
    reasons.get(x.kind).matters.push(x);
  }
  const others = taken.filter((m) => m.reading === 'agent').reduce((n, m) => n + m.questions.length, 0);
  const texts = broughtInPlace(b).filter(inside);
  return { period: p === PERIODS[period] ? period : 'day', text: p.text, from, matters: owners.length, hard, reasons: [...reasons.values()].sort((x, y) => y.matters.length - x.matters.length), others, texts };
}

// the texts the session brought in the owner's place, each with its write-up: a requirement it agreed, or criteria it added; only records written before the owner alone agreed requirements hold them
export function broughtInPlace(b) {
  const out = [];
  for (const c of b.cards.values()) {
    if (c.kind === 'requirement' && c.accepted?.told) out.push({ label: `requirement ${c.no}`, what: 'requirement', requirement: c.no, criteria: c.criteria.length, told: c.accepted.told, by: c.accepted.by, at: c.accepted.at });
  }
  for (const ch of b.changes.values()) {
    if (ch.applied?.told) out.push({ label: `C${ch.no}`, what: 'criteria', requirement: b.cards.get(ch.on)?.no ?? null, criteria: ch.applied.added, told: ch.applied.told, by: ch.applied.by, at: ch.applied.at });
  }
  return out.sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
}

export const TOLD_PARTS = [['about', 'what it was about'], ['decided', 'what was decided'], ['means', 'what it means for him']];

export function decidedWithoutLines(x) {
  const out = [`decided without you ${x.text}: ${plural(x.matters, 'matter')} that look${x.matters === 1 ? 's' : ''} like yours, ${x.hard.length} hard to undo; ${plural(x.others, 'other question')} an agent could decide`];
  const one = (m) => {
    out.push(`- ${m.label}${m.reading === 'hard' ? ` · ${m.kind}, ${m.why}` : ''}${m.asked > 1 ? ` · asked ${m.asked} times (${m.questions.join(' ')})` : ''} · ${m.how === 'runs on its default' ? `runs on its default since ${m.at}, asked by ${m.by}` : `${m.how} by ${m.by}, ${m.at}`}`);
    if (!m.told) out.push('  no write-up yet');
    else for (const [k, name] of TOLD_PARTS) out.push(`  ${name.replace(/him$/, 'you')}: ${m.told[k]}`);
  };
  if (x.hard.length) {
    out.push('hard to undo:');
    x.hard.forEach(one);
  }
  for (const r of x.reasons) {
    out.push(`${r.kind}, ${r.why} (${r.matters.length}):`);
    r.matters.forEach(one);
  }
  const texts = x.texts ?? [];
  if (texts.length) {
    out.push(`what you are promised, written in your place for a fault a person using the product would meet (${texts.length}):`);
    for (const t of texts) {
      out.push(`- ${t.what === 'requirement' ? `requirement ${t.requirement}, new` : `${plural(t.criteria, 'criterion', 'criteria')} added to requirement ${t.requirement} (${t.label})`} · by ${t.by}, ${t.at}`);
      for (const [k, name] of TOLD_PARTS) out.push(`  ${name.replace(/him$/, 'you')}: ${t.told[k]}`);
    }
  }
  return x.matters || x.others || texts.length ? out : [];
}

export function questionStats(b) {
  const out = {};
  for (const q of b.questions.values()) {
    if (q.to !== 'owner') continue;
    const r = questionReading(b, q);
    if (!r) continue;
    const t = (out[r.reading] ??= { read: 0, ownWay: 0, recommended: 0, open: 0 });
    t.read++;
    const a = q.answer;
    if (!a) {
      if (!b.withdrawnOf?.(q)) t.open++;
    } else if (a.by === 'owner' && !a.rewritten) {
      if (q.recommend != null && a.pick === q.recommend) t.recommended++;
      else t.ownWay++;
    }
  }
  return Object.keys(out).length ? Object.fromEntries(Object.keys(READINGS).filter((k) => out[k]).map((k) => [k, out[k]])) : null;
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

function questionText(b, e, on) {
  if (e.failed) return failedText(e);
  const waiting = b.ownerQuestions();
  const shown = waiting.some((q) => q.id === on) ? waitingReadings(b, waiting).get(on) : null;
  if (shown && lastQuestionSift(b, b.questions.get(on)) === e) return shown.text;
  const r = readingOf(b, e, b.questions.get(on));
  return r ? readingText(r) : 'no answer it can show';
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
export function siftedOf(b, on) {
  const all = b.siftsOn(on);
  if (!all.length) return [];
  const out = [];
  const newest = new Map();
  for (const e of all) if (e.task !== 'code' && e.task !== 'offer') newest.set(`${e.task}:${e.finding ?? ''}`, e);
  for (const e of newest.values()) {
    // a change asked in parts reads as one: every call of its newest run
    const run = e.task === 'change' && e.run ? all.filter((x) => x.task === 'change' && x.run === e.run) : [e];
    const text = e.task === 'finding' ? findingText(b, e) : e.task === 'change' ? (e.run ? changeRunText(run) : changeText(e)) : e.task === 'source' ? sourceText(e) : e.task === 'question' ? questionText(b, e, on) : null;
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
  const questions = questionStats(b);
  const strangers = strangerStats(b);
  return { calls: all.length, failed: all.filter((e) => e.failed).length, tokens: all.reduce((x, e) => x + (e.tokens ?? 0), 0), tasks, ...(questions ? { questions } : {}), ...(strangers ? { strangers } : {}) };
}

export const siftedMark = (x) => `sifted: ${x.text}`;

export const unclearMark = (parts) => `hard to follow: after ${STRANGER_TRIES_TEXT}, the decision model still read ${parts.join(', ')} as not understandable to a person who has read nothing of the board`;
const STRANGER_TRIES_TEXT = 'three tries';

// questions to the owner the decision model read as a stranger would: refused, rewritten after a refusal and filed, and filed marked as hard to follow
export function strangerStats(b) {
  const refused = b.sifts.filter((e) => e.task === 'stranger' && e.unclear).length;
  const read = [...b.questions.values()].filter((q) => q.read);
  if (!refused && !read.length) return null;
  return { refused, rewritten: read.filter((q) => q.refused > 0 && !q.unclear).length, marked: read.filter((q) => q.unclear).length };
}

export const strangerStatsText = (x) => `questions to the owner read as a stranger would: refused ${x.refused} · rewritten after a refusal and filed ${x.rewritten} · filed marked as hard to follow ${x.marked}`;

export function questionStatsText(q) {
  return `questions read by the decision model: ${Object.entries(q).map(([k, v]) => `${READINGS[k]} ${v.read} (the owner answered ${v.ownWay} his own way and ${v.recommended} with the recommended option, ${v.open} open)`).join(' · ')}`;
}

export function offText(ctx) {
  return new Refusal(`the decision model is off on this board: the owner turns it on by naming the command that reaches it; ${NONE}`, ctx.cmd('set sift.cmd "<command>" --words "<the owner\'s exact words>"'));
}

// sift <card | C<n> | <system>:<key>>: asks the decision model again, or reads a requirement against its places in code
export function cmdSift(ctx) {
  const raw = ctx.args.pos[0];
  if (!raw) throw new UsageError('sift needs what the decision model looks at: a requirement, a card, a change C<n> or a source <system>:<key>', `${ctx.m} sift <card | C<n> | <system>:<key>>`);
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
    if (c.kind === 'requirement' && !c.beyond && !c.argues) {
      const got = siftCode(ctx, c);
      if (got.unread) throw new Refusal(`requirement ${c.no} has places in code that are ${unreadText(got.unread, ' of its cards')}; ${NONE}`, ctx.cmd(`show ${c.no}`));
      if (!got.places && got.doubt) throw new Refusal(`requirement ${c.no} has places in code that are ${unreadText(got.doubt)}; ${NONE}`, ctx.cmd(`show ${c.no}`));
      if (!got.places) throw new Refusal(`requirement ${c.no} has no places in code yet: no card that delivered it has landed; ${NONE}`, ctx.cmd(`show ${c.no}`));
      if (!got.read) throw new Refusal(`none of the ${plural(got.places, 'file')} of requirement ${c.no} could be read on ${targetOf(b, c.repo ?? null).name}; ${NONE}`, ctx.cmd(`show ${c.no}`));
      const nb = ctx.board();
      ctx.out(`sifted, requirement ${c.no}: read against ${plural(got.read, 'file')} of its ${plural(got.places, 'place')} in code (${tokensText({ tokens: sumTokens(got.events) })} in ${plural(got.read, 'call')}; ${NOT_PROOF})`);
      if (got.doubt) ctx.out(`  its places may be incomplete: ${got.doubt}`);
      for (const t of codeTexts(nb, c, got.events)) ctx.out(`  ${t}`);
      return { sifted: siftedJson(nb, c.id) };
    }
    const lines = siftCard(ctx, c);
    if (!lines.length) throw new Refusal(`card ${c.no} quotes nothing and no pruning is in force: there is nothing to ask; ${NONE}`, ctx.cmd(`show ${c.no}`));
    lines.forEach((l) => ctx.out(l));
    return { sifted: siftedJson(ctx.board(), c.id) };
  }
  const ref = oneRef(ctx, raw, 'sift <system>:<key>');
  if (!b.sources.get(ref)) throw new Refusal(`no copy of ${ref} is kept: the session brings its text first; ${NONE}`, ctx.cmd(`source ${ref} --file <path>`));
  const lines = siftSource(ctx, ref);
  if (!lines.length) throw new Refusal(`no line of ${ref} waits to be decomposed, or no requirement stands on the board: there is nothing to ask; ${NONE}`, ctx.cmd(`show source ${ref}`));
  lines.forEach((l) => ctx.out(l));
  return { sifted: siftedJson(ctx.board(), `source:${ref}`) };
}
