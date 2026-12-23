import { Ctx } from './context.mjs';
import { parseArgs } from './args.mjs';
import { spawn } from './spawns.mjs';
import { launchSpec } from './runners.mjs';
import { SEND_LIMIT_MS, carryLetter, letterEnd } from './letters.mjs';
import { eventsMark } from './store.mjs';
import { realMs } from './clock.mjs';
import { watchEvents, answerEvents, leadThread, leadOf, setLeadThread, lookOf, silentSince, SENT_FILE } from './watch.mjs';
import { ownerItemLines } from './views.mjs';
import { readJson, writeJson, nowIso, cut, randomBase36 } from './util.mjs';

// the record is read again when it changed, at most every lookMs, and in any case every idleLookMs, for what comes due with time; a failed send is tried again after retryMs
export const LEAD_SEND = { lookMs: 15000, idleLookMs: 60000, retryMs: 60000 };

export function eventMessage(it) {
  const body = it.owned ? ownerItemLines(it).join('\n') : `${it.line}   → ${it.cmd}`;
  return `Minions here, from the board's watch: ${it.event}\n${body}`;
}

// several things in one message: one line each, with the command that settles it
export function batchMessage(items) {
  const one = (s) => s.replace(/\s*\n\s*/g, ' ');
  const lines = items.map((it) => `${it.event} · ${one(it.owned ? ownerItemLines(it)[0] : `${it.line}   → ${it.cmd}`)}`);
  return [`Minions here, from the board's watch: ${items.length} new things`, ...lines].join('\n');
}

export const messageOf = (items) => (items.length === 1 ? eventMessage(items[0]) : batchMessage(items));

// T3 takes a message to a busy thread as its next turn: nothing is interrupted
export function sendToThread(env, thread, message) {
  return new Promise((resolve) => {
    const launch = launchSpec(['t3', 'thread', 'send', thread, '-', '--json'], env);
    let said = '';
    let child;
    try {
      child = spawn(launch.argv[0], launch.argv.slice(1), { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: launch.verbatim, timeout: SEND_LIMIT_MS });
    } catch (e) {
      resolve({ ok: false, said: e.message });
      return;
    }
    child.stdout.on('data', (c) => (said += c));
    child.stderr.on('data', (c) => (said += c));
    child.stdin.on('error', () => {});
    child.once('error', (e) => resolve({ ok: false, said: e.code === 'ENOENT' ? 'the program t3 is not on the PATH' : e.message }));
    child.once('close', (code) => resolve({ ok: code === 0, said: said.trim() }));
    child.stdin.end(message);
  });
}

function askT3(env, args) {
  return new Promise((resolve) => {
    const launch = launchSpec(['t3', ...args, '--json'], env);
    let out = '';
    let said = '';
    let child;
    try {
      child = spawn(launch.argv[0], launch.argv.slice(1), { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: launch.verbatim, timeout: SEND_LIMIT_MS });
    } catch (e) {
      resolve({ said: e.message });
      return;
    }
    child.stdout.setEncoding('utf8').on('data', (c) => (out += c));
    child.stderr.on('data', (c) => (said += c));
    child.once('error', (e) => resolve({ said: e.message }));
    child.once('close', () => {
      try {
        resolve({ data: JSON.parse(out), said });
      } catch {
        resolve({ said: said || out });
      }
    });
  });
}

const isOpen = (t) => !t.settled && !t.settledAt && !t.archived;

const known = (t) => ({ title: t.title, project: t.projectId });

// The thread the message goes to. The owner rotates long-lived threads, so an open thread with the learnt title comes first, the kept one among
// several, else the newest. With none, the kept thread is still the lead while it is open: it was renamed. A thread T3 says nothing about is sent
// to by its id, and the send says what is wrong
export async function findLeadThread(env, root, lead) {
  const shown = (await askT3(env, ['thread', 'show', lead.thread])).data?.thread;
  const kept = shown && isOpen(shown) ? { thread: lead.thread, ...known(shown) } : null;
  if (kept && (!lead.title || shown.title === lead.title)) return kept;
  const title = lead.title ?? shown?.title;
  if (!title) return { thread: lead.thread };
  const listed = await askT3(env, ['thread', 'list', '--project', lead.project ?? shown?.projectId ?? root]);
  if (!Array.isArray(listed.data)) return kept ?? { why: `T3 gave no list of threads: ${listed.said.trim().split('\n')[0]}` };
  const titled = listed.data.filter((t) => t.title === title && isOpen(t));
  const newest = titled.find((t) => t.threadId === lead.thread) ?? titled.sort((x, y) => String(y.createdAt ?? '').localeCompare(String(x.createdAt ?? '')))[0];
  if (newest) return { thread: newest.threadId, ...known(newest) };
  return kept ?? { why: `no open T3 thread is titled "${title}" and the kept thread ${lead.thread} is not open` };
}

// a thread named before its title was kept
async function learnTitle(ctx, env) {
  const lead = leadOf(ctx.root);
  const t = (await askT3(env, ['thread', 'show', lead.thread])).data?.thread;
  if (t && isOpen(t)) setLeadThread(ctx, lead.thread, known(t));
}

function boardCtx(root, env, boardOf) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: root, env, stdin: () => '', command: 'watch' });
  ctx.root = root;
  ctx.boardOf = boardOf;
  return ctx;
}

// Sends the events of a board's watch to its lead's thread, each once, and one message at a time: the board keeps the keys it sent in its own folder, and the message
// on its way, so a restart of the hub sends none of them again, and forgets a key that is gone from the watch. The events that come while the lead has run no command since the last
// message wait and join the next one, which goes once the lead has run a command, or once it has run none for lead.silent minutes after that message.
// An answer of the owner waits for neither: it goes at once, and once it has arrived the record says which thread took it.
export function makeLeadSender({ env = process.env, send = null, say = () => {}, now = realMs, gather = watchEvents, boardOf = null, find = null } = {}) {
  // a send of the caller's own reaches threads that T3 does not know
  const locate = find ?? (send ? async (e, root, lead) => ({ thread: lead.thread }) : findLeadThread);
  const looks = new Map();
  const busy = new Set();
  const learnt = new Map();

  // what is known of a message on its way goes into the state: its keys count as sent, or it may be sent again, or it stays on its way. True once it is settled
  const settle = (ctx, file, state, r) => {
    const { root } = ctx;
    const { thread, sent = {}, last = null, onWay } = state;
    if (r.ok) {
      const stamp = nowIso(new Date(now()));
      // before the state is written: a crash in between records it again, which changes nothing, and never loses it
      if (onWay.answers?.length) {
        ctx.append(onWay.answers.map((x) => ({ do: 'answer.taken', ...x, thread: onWay.thread })));
        ctx.invalidate();
      }
      writeJson(file, { thread, sent: { ...sent, ...Object.fromEntries(onWay.keys.map((k) => [k, stamp])) }, last: onWay.keep ? last : { look: onWay.look, at: stamp } });
      return true;
    }
    if (r.ok === false) writeJson(file, { thread, sent, last });
    looks.set(root, { ...looks.get(root), retry: now() + LEAD_SEND.retryMs });
    say(root, `the watch's events could not be sent to the T3 thread ${onWay.thread}: ${cut(r.said.split('\n')[0] ?? '', 200)}`);
    return false;
  };

  const pass = async (root) => {
    const ctx = boardCtx(root, env, boardOf);
    const thread = leadThread(ctx);
    if (!thread) {
      looks.delete(root);
      return 0;
    }
    const at = now();
    if (!send && !leadOf(root).title && !(at < learnt.get(root))) {
      learnt.set(root, at + LEAD_SEND.idleLookMs);
      await learnTitle(ctx, env);
    }
    const look = lookOf(ctx);
    const mark = `${eventsMark(root)}\n${look ?? ''}`;
    const last = looks.get(root);
    if (last && at < last.retry) return 0;
    const file = ctx.local(SENT_FILE);
    // a hub that is gone left a message on its way: until it is known how that ended, nothing else goes
    const left = readJson(file, {});
    if (left.onWay) {
      const end = letterEnd(env, root, left.onWay);
      if (!end || !settle(ctx, file, left, end)) return 0;
    }
    // while nothing may go to a lead that has run no command since the last message, what is new is only counted: a look a minute does
    let soon = mark !== last?.mark && !(last?.waits && last.look === look);
    if (!soon && mark !== last?.mark && at - last.at >= LEAD_SEND.lookMs) {
      const known = readJson(file, {}).sent ?? {};
      soon = answerEvents(ctx).some((it) => !Object.hasOwn(known, it.key));
    }
    if (last && last.thread === thread && at - last.at < (soon ? LEAD_SEND.lookMs : LEAD_SEND.idleLookMs)) return 0;
    looks.set(root, { at, mark, thread, look, retry: 0, waits: false });
    const read = eventsMark(root);
    const state = readJson(file, {});
    const same = state.thread === thread;
    const before = state.sent ?? {};
    const silent = silentSince(state, thread, look);
    const weigh = () => {
      const items = gather(ctx);
      const keys = new Set(items.map((it) => it.key));
      const sent = Object.fromEntries(Object.entries(before).filter(([k]) => keys.has(k)));
      const fresh = items.filter((it) => !Object.hasOwn(sent, it.key));
      const waits = silent != null && at - Date.parse(silent) < ctx.board().config.get('lead.silent') * 60000;
      looks.get(root).waits = waits;
      const going = waits ? fresh.filter((it) => it.event === 'answer') : fresh;
      // answers that go ahead of the rest leave the hour of the rest as it was
      return { sent, fresh: going, sends: going.length > 0, keep: waits };
    };
    let { sent, fresh, sends, keep } = weigh();
    // gathering takes a while on a large board: what was answered meanwhile is not sent
    if (sends && eventsMark(root) !== read) {
      ctx.invalidate();
      ({ sent, fresh, sends, keep } = weigh());
    }
    if (!sends) {
      if (Object.keys(sent).length !== Object.keys(before).length) writeJson(file, { thread, sent, last: same ? state.last ?? null : null });
      return 0;
    }
    const lead = leadOf(root);
    const found = await locate(env, root, lead);
    if (!found.thread) {
      looks.get(root).retry = at + LEAD_SEND.retryMs;
      say(root, `the watch's events were not sent: ${found.why}`);
      return 0;
    }
    if (found.thread !== lead.thread || (found.title && found.title !== lead.title)) setLeadThread(ctx, found.thread, found);
    const to = found.thread;
    const answers = fresh.filter((it) => it.event === 'answer').map(({ question, answer }) => ({ question, answer }));
    const onWay = { id: randomBase36(12), thread: to, message: messageOf(fresh), keys: fresh.map((it) => it.key), answers, keep, look, begun: realMs() };
    const going = { thread: to, sent, last: same ? state.last ?? null : null, onWay };
    // before it goes, so that a hub that starts while it goes does not send it again
    writeJson(file, going);
    const r = await (send ? send(env, to, onWay.message) : carryLetter(env, root, onWay));
    if (!settle(ctx, file, going, r)) return 0;
    looks.get(root).waits = true;
    return fresh.length;
  };

  return {
    pass: (roots) => Promise.all(roots.filter((r) => !busy.has(r)).map(async (root) => {
      busy.add(root);
      try {
        return await pass(root);
      } catch (e) {
        say(root, `the watch's events: ${e.message}`);
        return 0;
      } finally {
        busy.delete(root);
      }
    })),
  };
}
