import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { spawnLock, releaseSpawnLock } from './spawns.mjs';
import { clockMs } from './clock.mjs';
import { threadKeeper } from './trial.mjs';

// A pass folds the whole board in its thread, a second on a long record, so a lane runs one only for work it has: when what it
// reads changed since its last pass began (the record, a target's tip) and the engine's board shows work there, when that pass
// asked for another, or once this long has passed: a push tried again after its pause, what the board did not show.
export const LANE_REST_MS = 5 * 60000;

// The engine's landings and its standing-probe sweeps each run in a thread of their own (a lane), one pass at a time, so a landing check or a sweep of minutes holds back nothing else.
export class Lander {
  constructor(root, { log, ended, lane = 'land', stopFile = null }) {
    this.root = root;
    this.lane = lane;
    this.stopFile = stopFile;
    if (stopFile) fs.rmSync(stopFile, { force: true });
    this.log = log;
    this.ended = ended;
    this.told = new Int32Array(new SharedArrayBuffer(4));
    this.busy = false;
    this.checking = false;
    this.again = false;
    this.owed = true;
    this.mark = null;
    this.began = 0;
    this.waiting = [];
    // opened with the engine, so both run the same code: a landing can replace the files on disk later
    this.worker = this.open();
  }

  open() {
    const w = new Worker(new URL('./lane-thread.mjs', import.meta.url), { workerData: { root: this.root, told: this.told, lane: this.lane, stopFile: this.stopFile, spawnLock }, ...threadKeeper() });
    const thread = w.threadId;
    this.thread = thread;
    w.on('message', (m) => {
      if (m.said != null) this.log(m.said);
      if (m.checking != null) this.checking = m.checking;
      if (m.ended) this.end();
      else this.wake();
    });
    w.on('error', (e) => this.log(`engine: the thread that lands ended: ${e.message}`));
    w.on('exit', () => {
      releaseSpawnLock(thread);
      if (this.worker === w) this.worker = null;
      if (this.busy) this.end();
    });
    return w;
  }

  due(mark, work) {
    return this.owed || (work && mark !== this.mark) || clockMs() - this.began >= LANE_REST_MS;
  }

  start(mark = null) {
    this.mark = mark;
    this.began = clockMs();
    this.owed = false;
    this.busy = true;
    this.again = false;
    this.worker ??= this.open();
    this.worker.postMessage('land');
  }

  end() {
    this.busy = false;
    this.checking = false;
    this.owed ||= this.again;
    this.wake();
    this.ended();
  }

  wake() {
    if (this.busy && !this.checking) return;
    for (const r of this.waiting.splice(0)) r();
  }

  // resolves once no pass runs, or the one that runs is in a check: never while a landing merges, moves the target or is written down
  quiet() {
    return new Promise((r) => {
      this.waiting.push(r);
      this.wake();
    });
  }

  // the pass ends after the landing it is in; a sweep, once the probes it runs have ended: the process that runs them is told through the stop file
  stop() {
    Atomics.store(this.told, 0, 1);
    if (this.stopFile) {
      try {
        fs.writeFileSync(this.stopFile, '');
      } catch {}
    }
  }

  // a thread ended in the middle of starting a process never lets go of the lock itself
  close() {
    this.worker?.terminate();
    if (this.worker) releaseSpawnLock(this.thread);
    if (this.stopFile) fs.rmSync(this.stopFile, { force: true });
  }
}
