import path from 'node:path';
import { waitingOnOwner, ownerItemLines } from './views.mjs';
import { staleBatches, backReason } from './moves.mjs';
import { eventsMark, NEXT } from './store.mjs';
import { realMs, clockNow } from './clock.mjs';
import { holds, ENGINE_WAITS } from './holds.mjs';
import { clock } from './credit.mjs';
import { leadMatters, escalationWhy } from './matters.mjs';
import { findBoards, patternsOf, boardKey } from './boards.mjs';
import { userDir } from './machine.mjs';
import { cut, short, nowIso, Refusal, UsageError, dirLock, readJson, writeJson, randomBase36, localDay, pidAlive } from './util.mjs';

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
  const release = dirLock(ctx.local(`${name}.lock`), { waitMs: 10000, staleMs: 60000, pidCheck: true });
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
export async function waitFor(ctx, { name, gather, forMs = null }) {
  const token = randomBase36(12);
  underLock(ctx, name, () => writeJson(ctx.local(`${name}.json`), { waiter: token, printed: fileOf(ctx, name).printed ?? {} }));
  const start = realMs();
  let mark = null;
  let looked = -Infinity;
  for (;;) {
    if (fileOf(ctx, name).waiter !== token) return { replaced: true, items: [] };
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

// The events every lead of a board watches. The list is the board's, the same for every lead; what the lead does with each one the owner agrees per board.
export const WATCH_EVENTS = [
  { name: 'owner', what: 'a question or anything else waiting for the owner' },
  { name: 'stuck', what: 'work that stands still and is not sent as decide: a card its worker reported stuck, a batch with no agent, commit or event for too long, or a wait the engine cannot move by itself (a batch that used its tries, the daily budget used, a runner that cannot start, a pull request its last visit left as it found it)' },
  { name: 'red', what: 'a check on the target that turned red' },
  { name: 'board', what: 'a report from another board about a card sent there' },
  { name: 'delivery', what: 'the place the board delivers to, or its CI, not answering or going red' },
  { name: 'decide', what: 'a matter only the lead decides, with the command that settles it: a question an agent asked the lead, a batch that used its tries or rounds, a stalled review, a tick, conflict markers, references, a missing checkout, a wait nobody holds, a drift entry or a doubt of a review' },
];

const EVENT_NAMES = WATCH_EVENTS.map((e) => e.name);
export const HOWS = { act: 'the lead acts on it alone', tell: 'the lead tells the owner' };
export const DEFAULT_HOWS = { owner: 'tell', stuck: 'act', red: 'act', board: 'act', delivery: 'act', decide: 'act' };

function closed(b, c) {
  return !c || c.done || c.landed || ['done', 'dropped', 'parked'].includes(b.column(c));
}

// a stop whose question went to the lead, and a batch the lead is to decide about, reach it once, as the decide event that names the command
const askedLead = (b, c) => [...b.questions.values()].some((q) => q.to === 'lead' && q.card === c.id && q.n >= c.stuck.n);

function stuckEvents(ctx, b) {
  const out = [];
  for (const c of b.cards.values()) {
    if (c.stuck?.state !== 'stuck' || closed(b, c) || askedLead(b, c)) continue;
    const batch = b.batches.get(c.stuck.batch);
    out.push({ key: `stuck:card:${c.id}:${c.stuck.n}`, line: `card ${c.no} (${cut(c.title, 60)}): its worker${batch ? ` in B${batch.no}` : ''} reported it stuck${c.stuck.note ? `: ${cut(c.stuck.note, 160)}` : ''}`, cmd: ctx.cmd(`show ${c.no}`) });
  }
  for (const x of staleBatches(b).filter((y) => !escalationWhy(ctx, b, y))) {
    out.push({ key: `stuck:stale:${x.id}`, line: `B${x.no} (cards ${b.cardsOf(x.active).map((c) => c.no).join(' ')}) has had no agent, commit or event for ${b.config.get('stale')} min${x.state === 'back' ? `, since it came back: ${backReason(b, x)}` : ''}`, cmd: ctx.cmd(`show B${x.no}`) });
  }
  for (const h of holds(b).filter((x) => ENGINE_WAITS.includes(x.kind) && !(x.kind === 'tries' && escalationWhy(ctx, b, b.batches.get(x.ref))))) {
    const key = h.kind === 'budget' ? `stuck:wait:budget:${localDay(clockNow())}` : h.kind === 'runner' ? `stuck:wait:runner:${h.role}:${h.since}` : `stuck:wait:${h.kind}:${h.key}`;
    out.push({ key, line: `the engine waits: ${h.line(clock)}`, cmd: ctx.cmd(h.batch ? `show ${h.batch}` : 'next') });
  }
  return out;
}

const where = (repo) => (repo ? ` of ${repo}` : '');

function redEvents(ctx, b) {
  const out = [];
  const last = new Map();
  for (const g of b.gateRuns) {
    const k = `${g.repo ?? ''}\0${g.gate}`;
    const runs = last.get(k) ?? [];
    runs.push(g);
    last.set(k, runs);
  }
  for (const runs of last.values()) {
    if (runs[runs.length - 1].state !== 'red') continue;
    let i = runs.length - 1;
    while (i > 0 && runs[i - 1].state === 'red') i--;
    const first = runs[i];
    const now = runs[runs.length - 1];
    const parts = (now.red ?? []).map(String);
    out.push({ key: `red:gate:${now.repo ?? ''}:${now.gate}:${first.n}`, line: `the check ${now.gate}${where(now.repo)} is red on ${b.branchOf(now.repo ?? null)}${now.commit ? ` at ${short(now.commit)}` : ''}${parts.length ? `: ${cut(parts.join(', '), 160)}` : ''}`, cmd: ctx.cmd('health') });
  }
  return out;
}

function boardEvents(ctx, b) {
  const out = [];
  for (const c of b.cards.values()) {
    if (closed(b, c)) continue;
    for (const s of Object.values(c.said ?? {})) {
      out.push({ key: `board:${c.id}:${s.board}:${s.n}`, line: `card ${c.no} (${cut(c.title, 60)}): the board ${s.name || s.board} reports it ${s.state}${s.note ? `: ${cut(s.note, 160)}` : ''}`, cmd: ctx.cmd(`show ${c.no}`) });
    }
  }
  return out;
}

function deliveryEvents(ctx, b) {
  const out = [];
  for (const [repo, r] of b.remotes) out.push({ key: `delivery:remote:${repo}:${r.since}`, line: `the remote ${r.remote}${where(repo)} does not answer since ${r.since}${r.said ? `: ${cut(r.said, 160)}` : ''}`, cmd: ctx.cmd('health') });
  for (const [repo, p] of b.pushes) {
    if (p.state === 'failed' || p.state === 'refused') out.push({ key: `delivery:push:${repo}:${p.n}`, line: `${p.target ?? 'the target'}${where(repo)} ${p.state === 'refused' ? `was refused by ${p.remote}/${p.branch}, which holds commits it lacks` : `could not be pushed to ${p.remote}/${p.branch}`}${p.said ? `: ${cut(p.said, 160)}` : ''}`, cmd: ctx.cmd('health') });
  }
  for (const [repo, h] of b.pushHolds) {
    if (h.said && h.n > (b.pushes.get(repo)?.n ?? 0)) out.push({ key: `delivery:held:${repo}:${h.since}`, line: `the CI${where(repo)} does not answer since ${h.since}: ${cut(h.said, 160)}`, cmd: ctx.cmd('health') });
  }
  for (const [repo, c] of b.cis) {
    if (c.state === 'red') out.push({ key: `delivery:ci:${repo}:${c.commit}`, line: `the CI${where(repo)} is red on ${c.branch} at ${short(c.commit)}${c.said ? `: ${cut(c.said, 160)}` : ''}`, cmd: ctx.cmd('health') });
    if (c.state === 'blind') out.push({ key: `delivery:blind:${repo}:${c.said ?? ''}`, line: `the CI${where(repo)} cannot be followed on ${c.branch}${c.said ? `: ${cut(c.said, 160)}` : ''}`, cmd: ctx.cmd('health') });
  }
  return out;
}

// the decision in force that holds the owner's agreed reaction to an event, the newest first
export function reactionOf(b, event) {
  return [...b.decisions.values()].filter((d) => d.react?.event === event && !d.ended && b.decisionInForce(d)).sort((x, y) => y.n - x.n)[0] ?? null;
}

export function howOf(b, event) {
  return reactionOf(b, event)?.react.how ?? DEFAULT_HOWS[event];
}

export function reactionLine(b, event) {
  const d = reactionOf(b, event);
  return d ? `agreed with the owner (D${d.no}): ${HOWS[d.react.how]}` : `no reaction agreed with the owner yet: by default ${HOWS[DEFAULT_HOWS[event]]}`;
}

export function watchEvents(ctx) {
  const b = ctx.board();
  const owner = waitingOnOwner(ctx).map((it) => ({ ...it, key: `owner:${it.kind}:${it.ref}`, event: 'owner', owned: true }));
  const of = (event, list) => list.map((x) => ({ ...x, event }));
  const decide = leadMatters(ctx).map((m) => ({ key: `decide:${m.key}`, line: `${m.kind} · ${m.line}`, cmd: m.cmd }));
  return [...owner, ...of('stuck', stuckEvents(ctx, b)), ...of('red', redEvents(ctx, b)), ...of('board', boardEvents(ctx, b)), ...of('delivery', deliveryEvents(ctx, b)), ...of('decide', decide)];
}

function minutesArg(ctx) {
  const raw = ctx.args.get('for');
  if (raw == null) return WATCH_MINUTES;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new UsageError(`--for is a number of minutes above 0, got ${raw}`, `${ctx.m} watch --for ${WATCH_MINUTES}`);
  return n;
}

function eventArg(ctx, raw) {
  if (EVENT_NAMES.includes(raw)) return raw;
  throw new Refusal(`${raw ? `${raw} is no event of the watch` : 'say which event'}: ${EVENT_NAMES.join(', ')}; nothing is recorded`, ctx.cmd(`watch react <${EVENT_NAMES.join('|')}> act|tell --words "<the owner's exact words>"`));
}

function cmdReact(ctx) {
  const [, rawEvent, how] = ctx.args.pos;
  const event = eventArg(ctx, rawEvent);
  if (!Object.hasOwn(HOWS, how ?? '')) throw new Refusal(`say what the lead does with it: act (it acts alone) or tell (it tells the owner); nothing is recorded`, ctx.cmd(`watch react ${event} act|tell --words "<the owner's exact words>"`));
  ctx.requireOwner('react', 'what the lead does with an event of the watch');
  const b = ctx.board();
  const spec = WATCH_EVENTS.find((e) => e.name === event);
  const old = reactionOf(b, event);
  if (old?.react.how === how) {
    if (ctx.json) return { decision: `D${old.no}`, event, how, recorded: false };
    ctx.out(`D${old.no} already holds it: when the watch sees ${spec.what}, ${HOWS[how]}; nothing is recorded`);
    return;
  }
  const text = `When the board's watch sees ${spec.what}, ${HOWS[how]}.`;
  const [d] = ctx.append([{ do: 'decision', no: NEXT, text, scope: ['lead'], replaces: old ? [old.id] : [], react: { event, how } }]);
  const nd = ctx.board().decisions.get(d.id);
  if (ctx.json) return { decision: `D${nd.no}`, event, how, recorded: true, replaces: old ? `D${old.no}` : null };
  ctx.out(`D${nd.no} recorded: ${text}${old ? ` · replaces D${old.no}` : ''}`);
}

function cmdEvents(ctx) {
  const b = ctx.board();
  const rows = WATCH_EVENTS.map((e) => {
    const d = reactionOf(b, e.name);
    return { event: e.name, what: e.what, reaction: howOf(b, e.name), decision: d ? `D${d.no}` : null };
  });
  if (ctx.json) return { events: rows };
  ctx.out(`what every lead of this board watches, with ${ctx.m} watch:`);
  for (const r of rows) ctx.out(`- ${r.event} · ${r.what} · ${reactionLine(b, r.event)}`);
  ctx.out(`the owner agrees a reaction: ${ctx.cmd('watch react <event> act|tell --words "<his exact words>"')}`);
}

const THREAD_FILE = 'lead-thread.json';
export const SENT_FILE = 'lead-thread-sent.json';
const LOOK_FILE = 'lead-look.json';

export const leadThread = (ctx) => readJson(ctx.local(THREAD_FILE), null)?.thread ?? null;

// the session that starts a board leads it: its T3 thread is the board's lead thread on this machine, where the hub sends the watch's events
export function setLeadThread(ctx, thread) {
  writeJson(ctx.local(THREAD_FILE), { thread, at: nowIso() });
}

// the commands the machine runs for itself, which are no look of the lead
const NOT_LOOKS = new Set(['serve', 'hub', 'hook', 'sync', '_engine']);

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

// the page and the hub show the silence: since when the lead has run no command since its last message, and how many events of the watch wait for it
export function leadSilence(ctx) {
  const thread = leadThread(ctx);
  const state = readJson(ctx.local(SENT_FILE), {});
  const since = thread ? silentSince(state, thread, lookOf(ctx)) : null;
  if (since == null) return null;
  const sent = state.sent ?? {};
  return { since, waiting: watchEvents(ctx).filter((it) => !Object.hasOwn(sent, it.key)).length };
}

// naming a thread sends it nothing for what waits already: those events count as sent, and the thread gets only the ones that come after
function silenceWaiting(ctx, thread) {
  const at = nowIso();
  const sent = Object.fromEntries(watchEvents(ctx).map((it) => [it.key, at]));
  writeJson(ctx.local(SENT_FILE), { thread, sent, last: null });
  return Object.keys(sent).length;
}

// the board's page as the hub that holds the board, or else the server of its record, shows it: the address of a process that runs, or null
function pageOf(ctx) {
  const hub = readJson(path.join(userDir(ctx.env), 'hub.json'), null);
  if (hub?.url && pidAlive(hub.pid) && findBoards(patternsOf(ctx.env), ctx.env).includes(ctx.root)) return `${hub.url}b/${boardKey(ctx.root)}/`;
  const server = readJson(ctx.local('server.json'), null);
  return server?.url && pidAlive(server.pid) ? server.url : null;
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
  setLeadThread(ctx, thread);
  const waiting = silenceWaiting(ctx, thread);
  const page = pageOf(ctx);
  if (ctx.json) return { thread, waiting, page };
  const count = waiting === 0 ? 'nothing waits for the lead' : `${waiting === 1 ? '1 thing waits' : `${waiting} things wait`} for the lead and ${waiting === 1 ? 'is' : 'are'} not sent to it`;
  ctx.out(`the hub sends each event of the watch to the T3 thread ${thread}, once, also across its restarts; ${count}: ${page ? `the board's page is ${page}` : 'the board\'s page is not served now, since no hub or server holds this board'}`);
}

export function cmdWatch(ctx) {
  const sub = ctx.args.pos[0];
  if (sub === 'react') return cmdReact(ctx);
  if (sub === 'events') return cmdEvents(ctx);
  if (sub === 'thread') return cmdLeadThread(ctx);
  if (sub != null) throw new UsageError(`watch takes events, react or thread, got ${sub}`, `${ctx.m} watch [--for <minutes>]   or   ${ctx.m} watch events   or   ${ctx.m} watch react <event> act|tell --words "…"   or   ${ctx.m} watch thread here|<thread>|--off`);
  ctx.shortName();
  return watchOnce(ctx, minutesArg(ctx));
}

async function watchOnce(ctx, minutes) {
  const { replaced, items, ended } = await waitFor(ctx, { name: 'watch', gather: watchEvents, forMs: minutes * 60 * 1000 });
  const b = ctx.board();
  const again = ctx.cmd(`watch${ctx.args.get('for') != null ? ` --for ${ctx.args.get('for')}` : ''}`);
  if (ctx.json) {
    return {
      new: items.map((it) => {
        const d = reactionOf(b, it.event);
        return { event: it.event, line: it.line, cmd: it.cmd, reaction: howOf(b, it.event), decision: d ? `D${d.no}` : null, ...(it.owned ? { kind: it.kind, item: it.item, ...(it.told ? { told: it.told } : {}), says: it.say.map((s) => s.said) } : {}) };
      }),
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
    ctx.out(`   ${reactionLine(b, it.event)}`);
  });
  ctx.out(`then start the watch again   → ${again}`);
}
