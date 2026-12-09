import cp from 'node:child_process';
import { threadId, workerData } from 'node:worker_threads';
import { sleepSync, pidAlive } from './util.mjs';

// Windows gives a new process every handle that can be inherited at that moment, also the ends of the pipes another thread of this
// process is making for its own child: a check or an agent started then holds that pipe open, and the thread whose command already
// ended waits for the pipe to close until the check or the agent ends. So no thread starts a process while another makes its pipes.
const SHARED = process.platform === 'win32';

export const spawnLock = workerData?.spawnLock instanceof Int32Array ? workerData.spawnLock : new Int32Array(new SharedArrayBuffer(4));

const me = threadId + 1;

function held(fn) {
  if (!SHARED || Atomics.load(spawnLock, 0) === me) return fn();
  for (;;) {
    const holder = Atomics.compareExchange(spawnLock, 0, 0, me);
    if (holder === 0) break;
    Atomics.wait(spawnLock, 0, holder, 1000);
  }
  try {
    return fn();
  } finally {
    Atomics.store(spawnLock, 0, 0);
    Atomics.notify(spawnLock, 0);
  }
}

// a thread that ended while it started a process lets go of the lock through the thread that opened it
export function releaseSpawnLock(thread) {
  if (Atomics.compareExchange(spawnLock, 0, thread + 1, 0) === thread + 1) Atomics.notify(spawnLock, 0);
}

export function spawnSync(...args) {
  return held(() => cp.spawnSync(...args));
}

export function spawn(...args) {
  return held(() => cp.spawn(...args));
}

// for a process that runs for minutes and hands its result through a file: on Windows it is started under the lock and waited for
// outside it, so the other threads start their own processes meanwhile
export function runToEnd(file, args, opts) {
  if (!SHARED) {
    cp.spawnSync(file, args, opts);
    return;
  }
  const child = spawn(file, args, opts);
  child.on('error', () => {});
  if (!child.pid) return;
  for (let delay = 5; pidAlive(child.pid); delay = Math.min(delay * 2, 100)) sleepSync(delay);
}
