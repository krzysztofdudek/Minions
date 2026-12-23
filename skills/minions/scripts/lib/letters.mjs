import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from './spawns.mjs';
import { launchSpec } from './runners.mjs';
import { localDir } from './store.mjs';
import { realMs } from './clock.mjs';
import { pidAlive, readJson, writeJson } from './util.mjs';

// A message to a lead goes to T3 in a process of its own, which outlives the hub: T3 may take seconds, and a hub that stops or starts again meanwhile must
// neither lose the message nor send it again. The sender writes the message down as on its way first (watch.mjs, SENT_FILE); its carrier writes here who it
// is and how it ended, and whichever hub runs then reads that.
export const SEND_LIMIT_MS = 60000;
const STARTS_MS = 15000;
const CARRIER = fileURLToPath(new URL('./letter-carrier.mjs', import.meta.url));
const letterFile = (root) => localDir(root, 'lead-thread-letter.json');

// never makes the folder: that of a board moved away meanwhile does not come back
export function noteLetter(root, letter) {
  try {
    writeJson(letterFile(root), letter, { make: false });
  } catch {}
}

// whether the thread holds the message among its latest; null when T3 does not say
function arrived(env, thread, message) {
  const launch = launchSpec(['t3', 'thread', 'show', thread, '--json'], env);
  const r = spawnSync(launch.argv[0], launch.argv.slice(1), { env, encoding: 'utf8', input: '', timeout: SEND_LIMIT_MS, windowsHide: true, windowsVerbatimArguments: launch.verbatim });
  try {
    const { messages } = JSON.parse(r.stdout);
    return r.status === 0 && Array.isArray(messages) ? messages.some((m) => m.role === 'user' && String(m.text).includes(message.trim())) : null;
  } catch {
    return null;
  }
}

// how a message on its way ended: { ok, said }, with ok null when nobody can say; null while it still goes.
// T3 is asked only when the carrier ended without a word, as after a crash of the machine
export function letterEnd(env, root, way) {
  const l = readJson(letterFile(root), null);
  const mine = l?.id === way.id ? l : null;
  if (mine?.ok != null) return { ok: mine.ok, said: mine.said ?? '' };
  const age = realMs() - way.begun;
  if (mine?.pid ? age < 3 * SEND_LIMIT_MS && pidAlive(mine.pid) : age < STARTS_MS) return null;
  const there = arrived(env, way.thread, way.message);
  return { ok: there, said: there == null ? 'the process that sent it ended without a word, and T3 does not say whether it arrived' : 'the process that sent it ended before it arrived' };
}

export function carryLetter(env, root, way) {
  return new Promise((resolve) => {
    // from no folder of the board, which can be removed once the hub is stopped
    const child = spawn(process.execPath, [CARRIER, root], { cwd: os.tmpdir(), env, stdio: 'ignore', detached: true, windowsHide: true });
    child.once('error', (e) => resolve({ ok: false, said: e.message }));
    child.once('close', () => resolve(letterEnd(env, root, { ...way, begun: 0 })));
  });
}
