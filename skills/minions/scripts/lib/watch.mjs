import fs from 'node:fs';
import { waitingOnOwner, ownerItemLines, ownerStands } from './views.mjs';
import { staleBatches, staleSince, backReason } from './moves.mjs';
import { eventsMark, localDir, writerId } from './store.mjs';
import { splitId } from './ids.mjs';
import { realMs, clockNow } from './clock.mjs';
import { holds, ENGINE_WAITS } from './holds.mjs';
import { clock } from './credit.mjs';
import { leadMatters, escalationWhy } from './matters.mjs';
import { cardsAbout, isAbout, leftToDo, unreadWords } from './about.mjs';
import { lookFirst } from './sync.mjs';
import { isPresent } from './trial.mjs';
import { readingCmd, saidLine } from './spoken.mjs';
import { threadInfo } from './t3flow.mjs';
import { cut, short, nowIso, Refusal, UsageError, dirLock, readJson, writeJson, randomBase36, localDay, personAt } from './util.mjs';

// A newer wait on this machine replaces an older one, which ends saying only that it was replaced: an older wait left running must not take an item that nobody hears of.
// Reading the whole record takes about half a second on a large board. So the record is read again when it changed, at most every lookMs, and in any case every idleLookMs, for what comes due with time.
const WAIT = { checkMs: 1000, lookMs: 5000, idleLookMs: 60000, gatherMs: 2000 };

// Agent hosts stop a command left running in the background after half an hour (Claude Code by default), and a lead does not always start it again.
// The watch ends a little before that by itself and says how to go on, and the next one prints whatever came meanwhile.
export const WATCH_MINUTES = 25;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function state(ctx, name, gather, file) {
  ctx.invalidate();
  const waiting = gather(ctx);
  const printed = file.printed ?? {};
  const keys = new Set(waiting.map((it) => it.key));
  return { waiting, printed, fresh: waiting.filter((it) => !Object.hasOwn(printed, it.key)), gone: Object.keys(printed).some((k) => !keys.has(k)) };
}

// The lock keeps two commands on this machine from working on the file at once.
function underLock(ctx, name, fn) {
  const release = dirLock(ctx.local(`${name}.lock`));
  try {
    return fn();
  } finally {
    release();
  }
}

const fileOf = (ctx, name) => readJson(ctx.local(`${name}.json`), {});

function claim(ctx, name, gather, token) {
  return underLock(ctx, name, () => {
    const file = fileOf(ctx, name);
    if (file.waiter !== token) return { replaced: true, fresh: [] };
    const { waiting, printed, fresh, gone } = state(ctx, name, gather, file);
    if (!fresh.length && !gone) return { replaced: false, fresh: [] };
    const at = nowIso();
    const kept = {};
    for (const it of waiting) kept[it.key] = Object.hasOwn(printed, it.key) ? printed[it.key] : at;
    writeJson(ctx.local(`${name}.json`), { waiter: token, printed: kept });
    return { replaced: false, fresh };
  });
}

// Waits until something gathered is new on this machine and returns each new thing once; the machine keeps the keys it printed in <name>.json and forgets one that is gone.
// With forMs it gives up after that long with nothing new: { ended: true }.
async function waitFor(ctx, { name, gather, forMs = null }) {
  const token = randomBase36(12);
  underLock(ctx, name, () => writeJson(ctx.local(`${name}.json`), { waiter: token, printed: fileOf(ctx, name).printed ?? {} }));
  const start = realMs();
  let mark = null;
  let looked = -Infinity;
  for (;;) {
    if (fileOf(ctx, name).waiter !== token) return { replaced: true, items: [] };
    lookFirst(ctx.root, WAIT.idleLookMs);
    const now = realMs();
    const next = eventsMark(ctx.root);
    if (now - looked >= (next !== mark ? WAIT.lookMs : WAIT.idleLookMs)) {
      mark = next;
      looked = now;
      const { fresh, gone } = state(ctx, name, gather, fileOf(ctx, name));
      if (fresh.length || gone) {
        if (fresh.length) await pause(WAIT.gatherMs);
        const got = claim(ctx, name, gather, token);
        if (got.replaced) return { replaced: true, items: [] };
        if (got.fresh.length) return { replaced: false, items: got.fresh };
      }
    }
    if (forMs != null && realMs() - start >= forMs) return { replaced: false, items: [], ended: true };
    await pause(Math.max(1, Math.min(WAIT.checkMs, forMs != null ? start + forMs - realMs() : WAIT.checkMs)));
  }
}

// The events every lead of a board watches, one list for every board. Each names the waits it covers, keyed by the kind that raises one.
export const WATCH_EVENTS = [
  { name: 'owner', waits: { owner: 'a question or anything else waiting for the owner' } },
  { name: 'answer', waits: { answer: 'an answer of the owner that the lead has not taken, or his own words that no lead has read' } },
  { name: 'stuck', waits: {
    card: 'work that stands still: a card its worker reported stuck',
    stale: 'a batch with no agent, commit or event for too long',
    runner: 'a setting or a runner that cannot start',
    budget: 'the daily budget of agents used',
    pr: 'a pull request its last visit left as it found it',
    tries: 'a batch that used its tries',
  } },
  { name: 'red', waits: { gate: 'a red check on the target' } },
  { name: 'delivery', waits: {
    remote: 'the remote the board delivers to not answering',
    push: 'a push of the target that failed or was refused',
    held: 'a CI that does not answer',
    ci: 'a red CI',
    blind: 'a CI that cannot be followed',
  } },
  { name: 'decide', waits: {
    stuck: 'a question an agent asked the lead',
    escalated: 'a batch that used its tries or review rounds',
    stalled: 'a stalled review',
    tick: 'something to look at, with a question to the owner',
    markers: 'conflict markers',
    refs: 'missing references',
    away: 'a missing checkout',
    wait: 'work that stands still with nobody holding it',
    drift: 'work beyond the order',
    doubt: 'a doubt of a reviewer about a changed test or other safeguard',
    red: 'a red check that no requirement names',
  } },
];

export const eventCovers = (e) => Object.values(e.waits).join('; ');

function closed(b, c) {
  return !c || c.done || c.landed || ['done', 'dropped', 'parked'].includes(b.column(c));
}

// a stop whose question went to the lead, and a batch the lead is to decide about, reach it once, as the decide event that names the command
const askedLead = (b, c) => [...b.questions.values()].some((q) => q.to === 'lead' && q.card === c.id && q.n >= c.stuck.n);

// since when a card is stuck: its worker stopped, or the card or a tag of it was brought back after that
function stuckSince(b, c) {
  const tags = c.tags.flatMap((t) => [t, ...b.tagAncestors(t)]).map((t) => b.series.get(t)).filter((s) => s?.state === 'open').map((s) => s.stateAt);
  return [c.stuck.since ?? c.stuck.at, c.mark ? null : c.markAt, ...tags].filter(Boolean).sort().at(-1);
}

function stuckEvents(ctx, b) {
  const out = [];
  for (const c of b.cards.values()) {
    if (c.stuck?.state !== 'stuck' || closed(b, c) || askedLead(b, c)) continue;
    const batch = b.batches.get(c.stuck.batch);
    out.push({ key: `stuck:card:${c.id}:${c.stuck.n}`, stands: `stuck:card:${c.id}:${c.stuck.batch}:${stuckSince(b, c)}`, line: `card ${c.no} (${cut(c.title, 60)}): its worker${batch ? ` in B${batch.no}` : ''} reported it stuck${c.stuck.note ? `: ${cut(c.stuck.note, 160)}` : ''}`, cmd: ctx.cmd(`show ${c.no}`) });
  }
  for (const x of staleBatches(b).filter((y) => !escalationWhy(ctx, b, y))) {
    out.push({ key: `stuck:stale:${x.id}`, stands: `stuck:stale:${x.id}:${staleSince(b, x)}`, line: `B${x.no} (cards ${b.cardsOf(x.active).map((c) => c.no).join(' ')}) has had no agent, commit or event for ${b.config.get('stale')} min${x.state === 'back' ? `, since it came back: ${backReason(b, x)}` : ''}`, cmd: ctx.cmd(`show B${x.no}`) });
  }
  for (const h of holds(b).filter((x) => ENGINE_WAITS.includes(x.kind) && !(x.kind === 'tries' && escalationWhy(ctx, b, b.batches.get(x.ref))))) {
    const key = h.kind === 'budget' ? `stuck:wait:budget:${localDay(clockNow())}` : h.kind === 'runner' ? `stuck:wait:runner:${h.role}:${h.since}` : `stuck:wait:${h.kind}:${h.key}`;
    out.push({ key, ...(h.stands ? { stands: `stuck:wait:${h.kind}:${h.stands}` } : {}), line: `the engine waits: ${h.line(clock)}`, cmd: ctx.cmd(h.batch ? `show ${h.batch}` : 'next') });
  }
  return out;
}

const where = (repo) => (repo ? ` of ${repo}` : '');

function redEvents(ctx, b) {
  const out = [];
  for (const now of new Map(b.gateRuns.map((g) => [`${b.repoKey(g.repo)}\0${g.gate}`, g])).values()) {
    if (now.state !== 'red') continue;
    const parts = (now.red ?? []).map(String);
    out.push({ key: `red:gate:${now.repo ?? ''}:${now.gate}:${now.since}`, stands: `red:gate:${now.repo ?? ''}:${now.gate}:${now.sinceAt}`, line: `the check ${now.gate}${where(b.otherRepo(now.repo))} is red on ${b.branchOf(now.repo ?? null)}${now.commit ? ` at ${short(now.commit)}` : ''}${parts.length ? `: ${cut(parts.join(', '), 160)}` : ''}`, cmd: ctx.cmd('health') });
  }
  return out;
}

function deliveryEvents(ctx, b) {
  const out = [];
  for (const [repo, r] of b.remotes) out.push({ key: `delivery:remote:${repo}:${r.since}`, line: `the remote ${r.remote}${where(repo)} does not answer since ${r.since}${r.said ? `: ${cut(r.said, 160)}` : ''}`, cmd: ctx.cmd('health') });
  for (const [repo, p] of b.pushes) {
    if (p.state === 'failed' || p.state === 'refused') out.push({ key: `delivery:push:${repo}:${p.n}`, stands: `delivery:push:${repo}:${p.state}:${p.since}`, line: `${p.target ?? 'the target'}${where(repo)} ${p.state === 'refused' ? `was refused by ${p.remote}/${p.branch}, which holds commits it lacks` : `could not be pushed to ${p.remote}/${p.branch}`}${p.said ? `: ${cut(p.said, 160)}` : ''}`, cmd: ctx.cmd('health') });
  }
  for (const [repo, h] of b.pushHolds) {
    if (h.said && h.n > (b.pushes.get(repo)?.n ?? 0)) out.push({ key: `delivery:held:${repo}:${h.since}`, line: `the CI${where(repo)} does not answer since ${h.since}: ${cut(h.said, 160)}`, cmd: ctx.cmd('health') });
  }
  for (const [repo, c] of b.cis) {
    if (c.state === 'red') out.push({ key: `delivery:ci:${repo}:${c.commit}`, stands: `delivery:ci:${repo}:${c.commit}:${c.since}`, line: `the CI${where(repo)} is red on ${c.branch} at ${short(c.commit)}${c.said ? `: ${cut(c.said, 160)}` : ''}`, cmd: ctx.cmd('health') });
    if (c.state === 'blind') out.push({ key: `delivery:blind:${repo}:${c.said ?? ''}`, stands: `delivery:blind:${repo}:${c.said ?? ''}:${c.since}`, line: `the CI${where(repo)} cannot be followed on ${c.branch}${c.said ? `: ${cut(c.said, 160)}` : ''}`, cmd: ctx.cmd('health') });
  }
  return out;
}

// an owner's answer the lead did not record from its own thread, until it has arrived there
const untaken = (b) => [...b.questions.values()].filter((q) => leftToDo(b, q).includes('hear'));

// his own words on a question, which wait for a reader and which nobody was given yet
const wordsUnheard = (b, q) => {
  const words = unreadWords(b, q);
  return !!words?.take && !words.taken;
};

// The answers `next` named as waiting because its room was full, by their ids: no act takes one of these
const LEFT_FILE = 'answers-left.json';

// His words count as heard only when somebody was given them whole: by `next`, by `show` of the question, or by a message in the lead's thread. An answer that waited when
// the thread was named, or that no message could bring, is heard by the first two. Whoever writes an answer down with `answer` heard him say it, so with no lead thread
// an act of the same machine on what it is about counts as well, unless `next` has said since that the answer waits; one that came from another program is taken by no
// act. A question that a lead thread of another machine asked waits for that thread, as long as another machine has one.
// His own words that no lead has read are heard in the same way, and never by an act; heard, they still wait for a lead to record how they read, and whoever does has heard
// the answer that this makes.
// acts: the entries of an act, none for what `next` and `show` print
export function heardBy(ctx, acts = null) {
  const lead = leadThread(ctx);
  if (lead ? acts || ctx.env.T3CODE_THREAD_ID !== lead : !(ctx.isSession || ['lead', 'console'].includes(ctx.who.via))) return [];
  const b = ctx.board();
  const left = acts ? untaken(b) : [...b.questions.values()].filter((q) => wordsUnheard(b, q) || leftToDo(b, q).includes('hear'));
  if (!left.length || ctx.agentHere()) return [];
  const named = new Set(acts?.flatMap((e) => [e.card, e.question, e.from, e.on, ...(Array.isArray(e.cards) ? e.cards : [])]).filter(Boolean));
  const met = (q) => named.has(q.id) || [...named].some((id) => b.cards.has(id) && isAbout(b, q, b.cards.get(id)));
  const mine = writerId(ctx.root);
  const elsewhere = !lead && [...b.leadThreads.keys()].some((writer) => writer !== mine);
  const waits = acts ? readJson(ctx.local(LEFT_FILE), []) : [];
  const writtenHere = ({ answer }) => (!answer.said || !!answer.spoken) && splitId(answer.id)[0] === mine && !waits.includes(answer.id);
  return left.filter((q) => !(elsewhere && b.waits.get(q.id)?.asks) && (!acts || (writtenHere(q) && met(q)))).map((q) => ({ do: 'answer.taken', by: 'minions', question: q.id, answer: (unreadWords(b, q) ?? q.answer).id, ...(lead ? { thread: lead } : {}) }));
}

const ANSWERS_AT_ONCE = 4000;

// The answers `next` gives here, each with its words whole: as many as fit, the oldest question first and one at least. What did not fit stays unheard, and the next `next`
// goes on with it. `words`: his own words that no lead has read, which its moves give.
export function answersHere(ctx) {
  const heard = ctx.heardWith?.(null) ?? [];
  const b = ctx.board();
  const isWords = (act) => !!unreadWords(b, b.questions.get(act.question));
  const told = new Map(heard.length ? answerEvents(ctx).map((x) => [x.answer, x]) : []);
  const all = heard.filter((act) => !isWords(act)).map((act) => ({ ...told.get(act.answer), act }));
  let room = ANSWERS_AT_ONCE;
  const fits = all.findIndex((x, i) => (room -= x.line.length) < 0 && i > 0);
  const shown = fits < 0 ? all : all.slice(0, fits);
  return { shown, left: all.slice(shown.length), words: heard.filter(isWords) };
}

// `next` prints only its first moves, and folds those that are alike: words count as heard only when they stand whole in what it printed
export function answersGiven(ctx, { shown, left, words }, lines) {
  const b = ctx.board();
  const page = words.length ? lines.join('\n') : '';
  const given = words.filter((act) => {
    const q = b.questions.get(act.question);
    return page.includes(saidLine(b, q, unreadWords(b, q)));
  });
  const acts = [...given, ...shown.map((x) => x.act)];
  if (!acts.length) return;
  if (left.length) writeJson(ctx.local(LEFT_FILE), left.map((x) => x.answer));
  else fs.rmSync(ctx.local(LEFT_FILE), { force: true });
  ctx.append(acts, undefined, { here: true });
}

export function answerShown(ctx, q) {
  const acts = (ctx.heardWith?.(null) ?? []).filter((e) => e.question === q.id);
  if (acts.length) ctx.append(acts, undefined, { here: true });
}

// words of his that nobody has read are told once, and stay among the moves of `next` until a lead records how they read
function unreadEvents(ctx, b) {
  return [...b.spoken].filter(([, words]) => words.take).flatMap(([id, words]) => {
    const x = b.entity(id);
    return x ? [{ event: 'answer', key: `words:${id}:${words.id}`, ...(x.kind_ === 'question' ? { question: id } : {}), answer: words.id, line: `${saidLine(b, x, words).replace(/\s*\n\s*/g, ' ')} · nothing it decides goes on before that`, cmd: readingCmd(ctx, x, words) }] : [];
  });
}

export function answerEvents(ctx) {
  const b = ctx.board();
  return [...unreadEvents(ctx, b), ...untaken(b).map((q) => {
    const a = q.answer;
    const picked = a.pick ? q.options[a.pick - 1] : null;
    const free = cardsAbout(b, q).filter((c) => c.mark !== 'dropped' && !b.isDone(c) && !b.blockers(c).length).map((c) => c.no);
    const said = [
      picked != null ? `option ${a.pick} "${picked}"` : null,
      a.text !== picked ? `the answer "${a.text}"` : null,
      // what another program gave as words is the option picked
      a.words && !a.said ? `his words "${a.words}"` : null,
    ].filter(Boolean).join(', ').replace(/\s*\n\s*/g, ' ');
    const line = `Q${q.no} "${q.asked?.short ?? cut(q.text, 80)}" answered by ${personAt(a)?.name ?? a.who ?? 'the owner'} at ${personAt(a)?.at ?? a.at}: ${said} · ${free.length ? `free now: card${free.length > 1 ? 's' : ''} ${free.join(' ')}` : 'no card of it is free now'}`;
    return { event: 'answer', key: `answer:${q.id}:${a.id}`, question: q.id, no: `Q${q.no}`, answer: a.id, line, cmd: ctx.cmd(`show Q${q.no}`) };
  })];
}

// Each event has a key that says what stands and since when, so that a matter which ended and came back while nobody looked is another one, whatever number its act has
// now (stands). A board kept as the entries of its past goes on with the keys its machines have written down.
export function watchEvents(ctx) {
  const b = ctx.board();
  const owner = waitingOnOwner(ctx).map((it) => ({ ...it, key: `owner:${it.kind}:${it.ref}`, stands: `owner:${ownerStands(b, it)}`, event: 'owner', owned: true }));
  const of = (event, list) => list.map((x) => ({ ...x, event }));
  const decide = leadMatters(ctx).map((m) => ({ key: `decide:${m.key}`, ...(m.stands ? { stands: `decide:${m.stands}` } : {}), line: `${m.kind} · ${m.line}`, cmd: m.cmd }));
  const all = [...owner, ...answerEvents(ctx), ...of('stuck', stuckEvents(ctx, b)), ...of('red', redEvents(ctx, b)), ...of('delivery', deliveryEvents(ctx, b)), ...of('decide', decide)];
  const byStanding = isPresent(ctx.root);
  return all.map(({ stands, ...it }) => (byStanding && stands ? { ...it, key: stands } : it));
}

function minutesArg(ctx) {
  const raw = ctx.args.get('for');
  if (raw == null) return WATCH_MINUTES;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new UsageError(`--for is a number of minutes above 0, got ${raw}`, `${ctx.m} watch --for ${WATCH_MINUTES}`);
  return n;
}

function cmdEvents(ctx) {
  const rows = WATCH_EVENTS.map((e) => ({ event: e.name, what: eventCovers(e) }));
  if (ctx.json) return { events: rows };
  ctx.out(`what every lead of this board watches, with ${ctx.m} watch:`);
  for (const r of rows) ctx.out(`- ${r.event} · ${r.what}`);
}

const THREAD_FILE = 'lead-thread.json';
export const SENT_FILE = 'lead-thread-sent.json';
export const letterOnWay = (root) => readJson(localDir(root, SENT_FILE), {}).onWay ?? null;
const LOOK_FILE = 'lead-look.json';

export const leadOf = (root) => readJson(localDir(root, THREAD_FILE), null);
export const leadThreadOf = (root) => leadOf(root)?.thread ?? null;
export const leadThread = (ctx) => leadThreadOf(ctx.root);

// the session that starts a board leads it: its T3 thread is the board's lead thread on this machine, where the hub sends the watch's events
// a rotation puts an end date into the title of the thread it replaces
export const endedTitle = (title) => /\buntil \d{4}\.\d{2}\.\d{2}\b/i.test(title ?? '');

// the title and the project are what T3 said of the thread: the lead is found by its title after the owner rotates it. `named` is the title the
// lead was named by, kept beside the one learnt last; a title with an end date is neither
export function setLeadThread(ctx, thread, { title, project, named } = {}) {
  const own = title && !endedTitle(title) ? title : undefined;
  writeJson(ctx.local(THREAD_FILE), { thread, title: own, named: named ?? own, project, at: nowIso() });
}

// the title is kept from the start, so a rotation before the first message is followed too
export function nameLeadThread(ctx, thread) {
  const got = threadInfo(ctx.env, thread);
  setLeadThread(ctx, thread, got.state === 'found' ? { title: got.thread.title, project: got.thread.projectId } : {});
}

// the commands the machine runs for itself, which are no look of the lead
const NOT_LOOKS = new Set(['hub', 'hook', 'sync', '_engine']);

// a command of the lead's own T3 thread writes a new token, so the hub knows that the lead has run a command since its last message; the thread decides it, not who.by: an act with the owner's words records as the owner's, and a reviewer's command in its own thread records as the lead's
export function noteLook(ctx, command) {
  const thread = leadThread(ctx);
  if (NOT_LOOKS.has(command) || !thread || ctx.env.T3CODE_THREAD_ID !== thread) return;
  writeJson(ctx.local(LOOK_FILE), { look: randomBase36(12), at: nowIso() });
}

export const lookOf = (ctx) => readJson(ctx.local(LOOK_FILE), null)?.look ?? null;

// the lead has run no command since its last message to the thread: the time of that message, else null
export function silentSince(state, thread, look) {
  return state.thread === thread && state.last != null && state.last.look === look ? state.last.at : null;
}

// the state shows the silence: since when the lead has run no command since its last message, and how many events of the watch wait for it
export function leadSilence(ctx) {
  const thread = leadThread(ctx);
  const state = readJson(ctx.local(SENT_FILE), {});
  const since = thread ? silentSince(state, thread, lookOf(ctx)) : null;
  if (since == null) return null;
  const sent = state.sent ?? {};
  return { since, waiting: watchEvents(ctx).filter((it) => !Object.hasOwn(sent, it.key)).length };
}

// naming a thread sends it nothing for what waits already, on a shared board also what waits at the place where its machines meet: those events count as sent,
// and the thread gets only the ones that come after
function silenceWaiting(ctx, thread) {
  lookFirst(ctx.root, 0);
  ctx.invalidate();
  const at = nowIso();
  const sent = Object.fromEntries(watchEvents(ctx).map((it) => [it.key, at]));
  writeJson(ctx.local(SENT_FILE), { thread, sent, last: null });
  return Object.keys(sent).length;
}

function cmdLeadThread(ctx) {
  const [, raw] = ctx.args.pos;
  const off = ctx.args.bool('off');
  if (raw == null && !off) {
    const thread = leadThread(ctx);
    if (ctx.json) return { thread };
    ctx.out(thread ? `the hub sends each event of the watch to the T3 thread ${thread}` : `no thread is set: the hub sends the events of the watch nowhere   → ${ctx.cmd('watch thread here')}`);
    return;
  }
  if (raw != null && off) throw new UsageError('give a thread or --off, not both', ctx.cmd('watch thread --off'));
  ctx.requireConsole("setting the thread the hub sends the watch's events to");
  if (off) {
    setLeadThread(ctx, null);
    if (ctx.json) return { thread: null };
    ctx.out('the hub sends the events of the watch to no thread from now on');
    return;
  }
  const thread = raw === 'here' ? ctx.env.T3CODE_THREAD_ID : raw;
  if (!thread) throw new Refusal('this session runs in no T3 thread, so here names none; nothing is set', ctx.cmd('watch thread <the id of the lead\'s T3 thread>'));
  // before the thread is named, so that no look of the hub in between sends it what waits
  const waiting = silenceWaiting(ctx, thread);
  nameLeadThread(ctx, thread);
  if (ctx.json) return { thread, waiting, ...(waiting ? { cmd: ctx.cmd('next') } : {}) };
  const count = waiting === 0 ? 'nothing waits for the lead' : `${waiting === 1 ? '1 thing waits' : `${waiting} things wait`} for the lead and ${waiting === 1 ? 'is' : 'are'} not sent to it   → ${ctx.cmd('next')}`;
  ctx.out(`the hub sends each event of the watch to the T3 thread ${thread}, once, also across its restarts; ${count}`);
}

export function cmdWatch(ctx) {
  const sub = ctx.args.pos[0];
  if (sub === 'events') return cmdEvents(ctx);
  if (sub === 'thread') return cmdLeadThread(ctx);
  if (sub != null) throw new UsageError(`watch takes events or thread, got ${sub}`, `${ctx.m} watch [--for <minutes>]   or   ${ctx.m} watch events   or   ${ctx.m} watch thread here|<thread>|--off`);
  ctx.shortName();
  return watchOnce(ctx, minutesArg(ctx));
}

async function watchOnce(ctx, minutes) {
  const { replaced, items, ended } = await waitFor(ctx, { name: 'watch', gather: watchEvents, forMs: minutes * 60 * 1000 });
  const again = ctx.cmd(`watch${ctx.args.get('for') != null ? ` --for ${ctx.args.get('for')}` : ''}`);
  if (ctx.json) {
    return {
      new: items.map((it) => ({ event: it.event, line: it.line, cmd: it.cmd, ...(it.owned ? { kind: it.kind, item: it.item, ...(it.told ? { told: it.told } : {}), says: it.say.map((s) => s.said) } : {}) })),
      replaced,
      ended: Boolean(ended),
      again,
    };
  }
  if (replaced) {
    ctx.out('replaced by a newer watch on this machine: nothing is printed here');
    return;
  }
  if (ended) {
    ctx.out(`nothing new on the board for ${minutes} min: start the watch again, and it prints whatever came meanwhile   → ${again}`);
    return;
  }
  ctx.out(`new on the board: ${items.length}`);
  items.forEach((it, i) => {
    if (it.owned) {
      const [head, ...rest] = ownerItemLines(it);
      ctx.out(`${i + 1}. owner · ${head}`);
      rest.forEach((l) => ctx.out(`   ${l}`));
    } else ctx.out(`${i + 1}. ${it.event} · ${it.line}   → ${it.cmd}`);
  });
  ctx.out(`then start the watch again   → ${again}`);
}
