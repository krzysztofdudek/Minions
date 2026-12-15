import { Ctx } from './context.mjs';
import { parseArgs } from './args.mjs';
import { spawn } from './spawns.mjs';
import { launchSpec } from './runners.mjs';
import { eventsMark } from './store.mjs';
import { realMs } from './clock.mjs';
import { watchEvents, reactionOf, leadThread, HOWS, UNAGREED } from './watch.mjs';
import { ownerItemLines } from './views.mjs';
import { readJson, writeJson, nowIso, cut } from './util.mjs';

const SENT_FILE = 'lead-thread-sent.json';

// the record is read again when it changed, at most every lookMs, and in any case every idleLookMs, for what comes due with time; a failed send is tried again after retryMs
export const LEAD_SEND = { lookMs: 15000, idleLookMs: 60000, retryMs: 60000, timeoutMs: 60000 };

export function eventMessage(b, it) {
  const d = reactionOf(b, it.event);
  const how = d ? `agreed with the owner (D${d.no}): ${HOWS[d.react.how]}` : UNAGREED;
  const body = it.owned ? ownerItemLines(it).join('\n') : `${it.line}   → ${it.cmd}`;
  return `Minions here, from the board's watch: ${it.event}\n${body}\n${how}`;
}

// T3 takes a message to a busy thread as its next turn: nothing is interrupted
export function sendToThread(env, thread, message) {
  return new Promise((resolve) => {
    const launch = launchSpec(['t3', 'thread', 'send', thread, '-', '--json'], env);
    let said = '';
    let child;
    try {
      child = spawn(launch.argv[0], launch.argv.slice(1), { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: launch.verbatim, timeout: LEAD_SEND.timeoutMs });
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

function boardCtx(root, env) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: root, env, stdin: () => '', command: 'watch' });
  ctx.root = root;
  return ctx;
}

// Sends each event of a board's watch to the lead's thread once: the board keeps the keys it sent in its own folder, so a restart of the hub sends none of them again,
// and forgets a key that is gone from the watch
export function makeLeadSender({ env = process.env, send = sendToThread, say = () => {}, now = realMs } = {}) {
  const looks = new Map();
  const busy = new Set();

  const pass = async (root) => {
    const ctx = boardCtx(root, env);
    const thread = leadThread(ctx);
    if (!thread) {
      looks.delete(root);
      return 0;
    }
    const at = now();
    const mark = eventsMark(root);
    const last = looks.get(root);
    if (last && at < last.retry) return 0;
    if (last && last.thread === thread && at - last.at < (mark !== last.mark ? LEAD_SEND.lookMs : LEAD_SEND.idleLookMs)) return 0;
    looks.set(root, { at, mark, thread, retry: 0 });
    const items = watchEvents(ctx);
    const b = ctx.board();
    const file = ctx.local(SENT_FILE);
    const before = readJson(file, {}).sent ?? {};
    const keys = new Set(items.map((it) => it.key));
    const sent = Object.fromEntries(Object.entries(before).filter(([k]) => keys.has(k)));
    let count = 0;
    let failed = null;
    for (const it of items) {
      if (Object.hasOwn(sent, it.key)) continue;
      const r = await send(env, thread, eventMessage(b, it));
      if (!r.ok) {
        failed = r.said;
        break;
      }
      sent[it.key] = nowIso();
      count++;
      writeJson(file, { thread, sent });
    }
    if (Object.keys(sent).length !== Object.keys(before).length && !count) writeJson(file, { thread, sent });
    if (failed != null) {
      looks.set(root, { ...looks.get(root), retry: now() + LEAD_SEND.retryMs });
      say(root, `the watch's events could not be sent to the T3 thread ${thread}: ${cut(failed.split('\n')[0] ?? '', 200)}`);
    }
    return count;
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
