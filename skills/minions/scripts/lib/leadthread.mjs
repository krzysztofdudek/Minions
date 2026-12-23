import { Ctx } from './context.mjs';
import { parseArgs } from './args.mjs';
import { spawn } from './spawns.mjs';
import { launchSpec } from './runners.mjs';
import { SEND_LIMIT_MS, carryLetter, letterEnd } from './letters.mjs';
import { eventsMark } from './store.mjs';
import { realMs } from './clock.mjs';
import { watchEvents, leadThread, lookOf, silentSince, SENT_FILE } from './watch.mjs';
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

function boardCtx(root, env, boardOf) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: root, env, stdin: () => '', command: 'watch' });
  ctx.root = root;
  ctx.boardOf = boardOf;
  return ctx;
}

// Sends the events of a board's watch to its lead's thread, each once, and one message at a time: the board keeps the keys it sent in its own folder, and the message
// on its way, so a restart of the hub sends none of them again, and forgets a key that is gone from the watch. The events that come while the lead has run no command since the last
// message wait and join the next one, which goes once the lead has run a command, or once it has run none for lead.silent minutes after that message.
export function makeLeadSender({ env = process.env, send = null, say = () => {}, now = realMs, gather = watchEvents, boardOf = null } = {}) {
  const looks = new Map();
  const busy = new Set();

  // what is known of a message on its way goes into the state: its keys count as sent, or it may be sent again, or it stays on its way. True once it is settled
  const settle = (root, file, state, r) => {
    const { thread, sent = {}, last = null, onWay } = state;
    if (r.ok) {
      const stamp = nowIso(new Date(now()));
      writeJson(file, { thread, sent: { ...sent, ...Object.fromEntries(onWay.keys.map((k) => [k, stamp])) }, last: { look: onWay.look, at: stamp } });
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
    const look = lookOf(ctx);
    const mark = `${eventsMark(root)}\n${look ?? ''}`;
    const last = looks.get(root);
    if (last && at < last.retry) return 0;
    const file = ctx.local(SENT_FILE);
    // a hub that is gone left a message on its way: until it is known how that ended, nothing else goes
    const left = readJson(file, {});
    if (left.onWay) {
      const end = letterEnd(env, root, left.onWay);
      if (!end || !settle(root, file, left, end)) return 0;
    }
    // while nothing may go to a lead that has run no command since the last message, what is new is only counted: a look a minute does
    const soon = mark !== last?.mark && !(last?.waits && last.look === look);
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
      return { sent, fresh, sends: fresh.length > 0 && !waits };
    };
    let { sent, fresh, sends } = weigh();
    // gathering takes a while on a large board: what was answered meanwhile is not sent
    if (sends && eventsMark(root) !== read) {
      ctx.invalidate();
      ({ sent, fresh, sends } = weigh());
    }
    if (!sends) {
      if (Object.keys(sent).length !== Object.keys(before).length) writeJson(file, { thread, sent, last: same ? state.last ?? null : null });
      return 0;
    }
    const onWay = { id: randomBase36(12), thread, message: messageOf(fresh), keys: fresh.map((it) => it.key), look, begun: realMs() };
    const going = { thread, sent, last: same ? state.last ?? null : null, onWay };
    // before it goes, so that a hub that starts while it goes does not send it again
    writeJson(file, going);
    const r = await (send ? send(env, thread, onWay.message) : carryLetter(env, root, onWay));
    if (!settle(root, file, going, r)) return 0;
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
