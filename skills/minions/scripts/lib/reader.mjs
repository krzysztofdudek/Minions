import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { followRecord, localDir } from './store.mjs';
import { fold, engineApplies } from './state.mjs';
import { recordSignature } from './server.mjs';
import { drivenElsewhere } from './engine.mjs';
import { keySpec } from './config.mjs';
import { sweepLogs, sweepDue } from './logs.mjs';
import { spawnLock, releaseSpawnLock } from './spawns.mjs';

function ownWriter(root) {
  try {
    return fs.readFileSync(localDir(root, 'writer'), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

const newFacts = (writer) => ({ writer, place: null, mode: 'local', on: false, machine: null, pushes: new Map(), logDays: null, open: new Set() });

// what the hub has to know of a board to drive it and to clear its logs, without the whole board
function note(f, e) {
  const own = (id) => f.writer != null && String(id).startsWith(`${f.writer}.`);
  if (e.do === 'init') f.mode = e.mode ?? f.mode;
  else if (e.do === 'share') f.mode = 'shared';
  else if (e.do === 'engine') {
    if (!engineApplies(f, e)) return;
    f.on = !!e.on;
    f.machine = e.machine ?? null;
  } else if (e.do === 'config') {
    if (/^push\.branch(\.|$)/.test(e.key)) f.pushes.set(e.key, e.value);
    if (e.key === 'log.days') f.logDays = e.value;
  } else if ((e.do === 'agent.start' || (e.do === 'run' && e.state === 'running')) && own(e.id)) f.open.add(e.id);
  else if (e.do === 'agent.end') f.open.delete(e.agent);
  else if (e.do === 'run.end') f.open.delete(e.run);
}

// The one reader of the records in a hub: whatever asks about a board asks it, so an entry is read when it comes and never again. It adds what came to what it
// holds, and starts a board again only when the record was rewritten or an entry came that belongs before the last. A record that did not change is not read.
export function makeReader({ env = process.env } = {}) {
  const held = new Map();
  const of = (root) => held.get(root) ?? held.set(root, { record: followRecord(root), sig: null, wanted: null, facts: null, board: null, place: null }).get(root);

  const factsOf = (x, root) => {
    const writer = ownWriter(root);
    if (x.facts?.writer !== writer) x.facts = newFacts(writer);
    const came = x.record.after(x.facts.place);
    if (came.whole) x.facts = newFacts(writer);
    for (const e of came.events) note(x.facts, e);
    x.facts.place = came.place;
    return x.facts;
  };

  // whether the hub runs an engine on the board, whether what lands is pushed, and how many of its own agents and runs are open
  const wanted = (root) => {
    const x = of(root);
    const sig = recordSignature(root);
    if (x.wanted && x.sig === sig) return x.wanted;
    let f;
    try {
      f = factsOf(x, root);
    } catch {
      f = x.facts = null;
    }
    x.sig = sig;
    x.wanted = f
      ? { sig, on: f.on, pushes: [...f.pushes.values()].some(Boolean), elsewhere: drivenElsewhere({ mode: f.mode, engine: f }, env), own: f.open.size }
      : { sig, on: false, pushes: false, elsewhere: null, own: 0 };
    return x.wanted;
  };

  const letGo = (root) => {
    const x = of(root);
    x.board = null;
    x.place = null;
  };

  const board = (root) => {
    const x = of(root);
    const { board: was, place } = x;
    // a board that failed halfway through what came is not the board of any record
    letGo(root);
    const came = x.record.after(place);
    const b = came.whole || !was ? fold(came.events) : came.events.length ? was.more(came.events) : was.reused();
    x.board = b;
    x.place = came.place;
    return b;
  };

  const sweep = (root) => {
    wanted(root);
    if (sweepDue(root, of(root).facts?.logDays ?? keySpec('log.days').def)) sweepLogs(root, board(root));
  };

  // a board that left the hub is let go of
  const only = (roots) => {
    for (const root of held.keys()) if (!roots.includes(root)) held.delete(root);
  };

  return { wanted, board, letGo, sweep, only };
}

// The hub's reader in a thread beside it, so the hub answers while a record is read and while git, a lock or a disk is waited for: what waits in place, waits
// there. It finds the boards too, since git names their folders. It is asked for one look at a time: what comes while it works waits for the next.
export class ReaderBeside {
  constructor({ env = process.env, say = () => {}, told = () => {} } = {}) {
    this.env = env;
    this.say = say;
    this.told = told;
    this.boards = new Map();
    this.sending = new Int32Array(new SharedArrayBuffer(4));
    this.busy = false;
    this.sweeps = false;
    this.closed = false;
    // opened with the hub, so both run the same code: a landing can replace the files on disk later
    this.worker = this.open();
  }

  open() {
    const w = new Worker(new URL('./reader-thread.mjs', import.meta.url), { workerData: { env: { ...this.env }, sending: this.sending, spawnLock } });
    const thread = w.threadId;
    this.gone = new Promise((resolve) => {
      w.on('exit', () => {
        releaseSpawnLock(thread);
        if (this.worker === w) this.worker = null;
        this.busy = false;
        resolve();
      });
    });
    w.on('message', (m) => {
      if (m.said != null) this.say(m.root, m.said);
      if (m.boards) {
        this.boards = new Map(m.boards);
        if (!this.closed) this.told();
      }
      if (m.looked) this.busy = false;
    });
    w.on('error', (e) => this.say(null, `the thread that reads the boards ended: ${e.message}`));
    return w;
  }

  roots() {
    return [...this.boards.keys()];
  }

  wanted(root) {
    return this.boards.get(root)?.wanted ?? null;
  }

  commonOf(root) {
    return this.boards.get(root)?.common ?? null;
  }

  look({ sweep = false } = {}) {
    this.sweeps ||= sweep;
    if (this.busy || this.closed) return;
    this.busy = true;
    this.worker ??= this.open();
    this.worker.postMessage({ sweep: this.sweeps });
    this.sweeps = false;
  }

  // A message on its way to a lead is waited for, or the next hub would send it again; anything else is only a reading, and ends at once.
  async close(patience) {
    this.closed = true;
    if (!this.worker) return;
    if (Atomics.load(this.sending, 0)) {
      this.worker.postMessage({ end: true });
      await Promise.race([this.gone, patience]);
    }
    // a thread that waits for a program ends only with it
    await Promise.race([this.worker?.terminate(), patience]);
  }
}
