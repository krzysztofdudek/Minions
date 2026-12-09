import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realMs } from './clock.mjs';
import { git } from './git.mjs';
import { parseLabel } from './ids.mjs';
import { criterionText } from './input.mjs';
import { oneRef } from './refs.mjs';
import { touchOf } from './changes.mjs';
import { placesOf } from './requirements.mjs';
import { Refusal, UsageError, cut, plural, localDay, stopGroup } from './util.mjs';

const PRUNINGS = 40;
const REQUIREMENTS = 80;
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
    out[id] = { choice, ...(Number.isFinite(p) ? { p: Math.round(p * 10000) / 10000 } : {}) };
  }
  return out;
}

function call(ctx, request) {
  const b = ctx.board();
  const cmd = b.config.get('sift.cmd');
  const limit = (b.config.get('sift.timeout') ?? 120) * 1000;
  const grouped = process.platform !== 'win32';
  const started = realMs();
  const r = spawnSync(cmd, {
    cwd: ctx.repoDir(null, { quiet: true }) ?? ctx.root, env: { ...process.env, ...ctx.env }, input: JSON.stringify(request),
    shell: b.config.get('shell') || true, encoding: 'utf8', timeout: limit, windowsHide: true, detached: grouped, maxBuffer: 16 * 1024 * 1024,
  });
  const secs = Math.round((realMs() - started) / 100) / 10;
  const timedOut = r.error?.code === 'ETIMEDOUT';
  if (timedOut && grouped && r.pid) stopGroup(r.pid);
  const said = cut(String(r.stderr || r.error?.message || r.stdout || '').trim().split('\n')[0] ?? '', 200);
  if (timedOut) return { secs, failed: `no answer within ${limit / 1000} s (sift.timeout)` };
  if (r.status !== 0) return { secs, failed: `the command ended with ${r.status ?? 'no exit code'}${said ? `: ${said}` : ''}` };
  const o = parseAnswer(r.stdout);
  if (!o) return { secs, failed: 'it printed no JSON object: {"answers": {"<id>": {"choice": "<answer>", "probabilities": {…}}}, "usage": {"input_tokens": <n>, "output_tokens": <n>}}' };
  const answers = answersOf(o, request.questions);
  const tokens = tokensOf(o);
  if (!Object.keys(answers).length) return { secs, tokens, failed: 'it answered none of the questions with one of their answers' };
  return { secs, tokens, answers };
}

// One call to the decision model, recorded with its token count whatever it answered.
function ask(ctx, { task, on, state, questions, extra = {} }, who) {
  const asked = Object.keys(questions).length;
  const got = call(ctx, { state, questions });
  const [e] = ctx.append([{ do: 'sift', task, on, ...extra, asked, answers: got.answers ?? {}, tokens: got.tokens ?? null, secs: got.secs, ...(got.failed ? { failed: got.failed } : {}) }], who);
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
    named ? `It says it ${f.breaks ? 'breaks' : 'argues with'} ${namedText(b, named)}, quoting: "${named.quote}"` : f.beyond ? 'It says it breaks nothing written.' : null,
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
    if (named) {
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

// detail: the lines that show what the change would make of the text
export function siftChange(ctx, ch, detail = []) {
  const b = ctx.board();
  if (!siftOn(b)) return [];
  const inside = new Set([ch.on, ...touchOf(b, ch).requirements.map((c) => c.id)]);
  const others = requirementsOf(b, (c) => c.accepted && !inside.has(c.id)).slice(0, REQUIREMENTS);
  if (!others.length) return [];
  const questions = Object.fromEntries(others.map((c) => [`R${c.no}`, {
    type: 'choice',
    instructions: `Another requirement of the same project:\n${requirementText(c)}\nHow does it stand to the change?`,
    criteria: { unrelated: 'It is about something else', agrees: 'It holds as it stands after the change', stale: 'The change contradicts it or makes it obsolete, so it cannot stay as it is' },
  }]));
  const state = [`A change is proposed to what a software project promises: ${ch.summary}.`, ...detail].join('\n');
  const e = ask(ctx, { task: 'change', on: ch.id, state, questions });
  return [`sifted, C${ch.no}: ${changeText(e)} (${tokensText(e)}; ${NOT_PROOF})`];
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
  const places = placesOf(ctx, r).files;
  const dir = ctx.repoDir(r.repo ?? null, { quiet: true });
  const branch = b.branchOf(r.repo ?? null);
  if (!places.length || !dir || !branch) return { read: 0, places: places.length, events: [] };
  const promises = r.criteria.length ? r.criteria.map((k, i) => [`c${i + 1}`, criterionText(k)]) : [['title', r.title]];
  const questions = Object.fromEntries(promises.map(([id, text]) => [id, {
    type: 'choice',
    instructions: `The project promises: "${text}". How does this file stand to it?`,
    criteria: { unrelated: 'The file has no part in it', holds: 'The file takes part in it and keeps it', contradicts: 'The file does something that breaks it' },
  }]));
  const run = randomUUID().slice(0, 8);
  const events = [];
  for (const file of places) {
    const shown = git(dir, ['show', `${branch}:${file}`], { allowFail: true, raw: true });
    if (!shown.ok || !shown.out || shown.out.length > FILE_BYTES || shown.out.includes('\0')) continue;
    events.push(ask(ctx, { task: 'code', on: r.id, state: `The file ${file} of the project's code, as the branch ${branch} holds it:\n${shown.out}`, questions, extra: { file, run } }));
  }
  return { read: events.length, places: places.length, events };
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
export function siftedOf(b, on) {
  const all = b.siftsOn(on);
  if (!all.length) return [];
  const out = [];
  const newest = new Map();
  for (const e of all) if (e.task !== 'code') newest.set(`${e.task}:${e.finding ?? ''}`, e);
  for (const e of newest.values()) {
    const text = e.task === 'finding' ? findingText(b, e) : e.task === 'change' ? changeText(e) : e.task === 'source' ? sourceText(e) : null;
    if (text) out.push({ task: e.task, text, at: e.at, day: localDay(e.at), tokens: e.tokens, calls: 1, failed: e.failed ?? null });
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
  return { calls: all.length, failed: all.filter((e) => e.failed).length, tokens: all.reduce((x, e) => x + (e.tokens ?? 0), 0), tasks };
}

function offText(ctx) {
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
    if (!lines.length) throw new Refusal(`no agreed requirement stands outside what C${ch.no} touches: there is nothing to ask; ${NONE}`, ctx.cmd(`show C${ch.no}`));
    lines.forEach((l) => ctx.out(l));
    return { sifted: siftedJson(ctx.board(), ch.id) };
  }
  if (p?.kind === 'card') {
    const c = ctx.resolve(raw, ['card']);
    if (c.kind === 'requirement' && !c.beyond && !c.argues) {
      const got = siftCode(ctx, c);
      if (!got.places) throw new Refusal(`requirement ${c.no} has no places in code yet: no card that delivered it has landed; ${NONE}`, ctx.cmd(`show ${c.no}`));
      if (!got.read) throw new Refusal(`none of the ${plural(got.places, 'file')} of requirement ${c.no} could be read on ${b.branchOf(c.repo ?? null)}; ${NONE}`, ctx.cmd(`show ${c.no}`));
      const nb = ctx.board();
      ctx.out(`sifted, requirement ${c.no}: read against ${plural(got.read, 'file')} of its ${plural(got.places, 'place')} in code (${tokensText({ tokens: sumTokens(got.events) })} in ${plural(got.read, 'call')}; ${NOT_PROOF})`);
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
