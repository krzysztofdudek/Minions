// The two that tell what stands on a board, each started anew at every call, so that it knows only what is written down.
import { spawn } from 'node:child_process';
import { LEAD_SEND, makeLeadSender } from '../lib/leadthread.mjs';
import { SCRIPT, track } from './board.mjs';

const THING = /\bthe (door|gate|roof|step|lamp|shelf)\b/i;

export const ask = (what, ...flags) => ['ask', '--scope', 'once', `Which colour is the ${what}?`, '--context', 'It is not said.', '--option', 'red => it is seen', '--option', 'grey => it is quiet', '--recommend', '1', '--because', 'guests look for it', ...(flags.length ? flags : ['--nothing-waits'])];

// the words that name the new things a watch tells, or nothing when it ends with none
export function watch(e, dir = e.dir) {
  const child = track(spawn(process.execPath, [SCRIPT, 'watch', '--for', '0.01', '--json'], { cwd: dir, env: e.env(), stdio: ['ignore', 'pipe', 'inherit'] }));
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  return new Promise((resolve) => child.once('close', () => resolve(JSON.parse(out).new.map((x) => x.line.match(THING)?.[1] ?? x.line).sort())));
}

// the same of what the hub sends to the lead's thread; nameOf: what a line stands for that does not say it in these words
export function leadHub(e, nameOf = () => null, dir = e.dir) {
  // a message about one thing names the event in its first line, one about several at the start of each line
  const sends = [];
  let at = 0;
  return async () => {
    const before = sends.length;
    at += 2 * 60 * LEAD_SEND.idleLookMs;
    await makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sends.push(message), { ok: true, said: '' }), now: () => at }).pass([dir]);
    return sends.slice(before).flatMap((m) => m.replace(/^.* watch: (\w+)\n/, '$1 · ').split('\n')).filter((line) => /^\w+ · /.test(line)).map((line) => nameOf(line) ?? line.match(THING)?.[1]).filter(Boolean).sort();
  };
}
