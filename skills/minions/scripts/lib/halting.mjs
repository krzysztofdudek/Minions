// The stop and the start of the board on one clone. Both are the board's, and each clone carries them out for its own agents: at once where the command is given,
// and at its next sync or round elsewhere.
import fs from 'node:fs';
import { haltRuns } from './runs.mjs';
import { stopAgentTree, reconcileAgents, runnerOf, lingeringThreadOf, startedElsewhere, markPaused, askToStop, agentThread, resumeStopped, isT3Runner } from './runners.mjs';
import { writerId } from './store.mjs';
import { splitId } from './ids.mjs';
import { cut, dirLock, readJson, writeJson } from './util.mjs';

// { n, agents }: the stop this clone has said it carried out, and its agents that the stop ended, which its start resumes
const stopFile = (ctx) => ctx.local('board-stop.json');

export const forgetBoardStop = (ctx) => fs.rmSync(stopFile(ctx), { force: true });

export function stopOwnAgents(ctx) {
  haltRuns(ctx);
  const b = ctx.board();
  const told = readJson(stopFile(ctx), null)?.agents ?? [];
  const lines = [];
  const stopped = [];
  for (const a of b.agents.values()) {
    if (a.state !== 'running' || startedElsewhere(ctx, a)) continue;
    const on = a.ref ? ` on ${b.label(a.ref)}` : '';
    // T3's command line can cancel a workflow run but not interrupt a thread: a thread that works on past its run, or a plain thread, is asked to stop as well
    const lingering = lingeringThreadOf(ctx, a);
    const plain = !lingering && isT3Runner(runnerOf(b, a.role)?.cmd ?? '') && !runnerOf(b, a.role)?.stop ? agentThread(ctx, a) : null;
    const asked = (lingering || plain) && !told.includes(a.id) ? askToStop(ctx, a) : null;
    markPaused(ctx, a);
    stopAgentTree(ctx, a, 'the board was stopped');
    stopped.push(a);
    if (asked?.thread) lines.push(`${b.label(a)}${on}: T3's command line cannot interrupt its thread ${asked.thread}, so the thread was ${asked.sent ? 'asked to stop and ends its current turn by itself' : `not reached: ${cut(asked.said ?? '', 160)}`}`);
  }
  reconcileAgents(ctx);
  writeJson(stopFile(ctx), { n: ctx.board().paused.n, agents: [...new Set([...told, ...stopped.map((a) => a.id)])] });
  return { stopped, lines };
}

// the last agent of each batch or review goes on; also what else the start writes is written with them
export function resumeAgents(ctx, stopped, also = []) {
  const latest = new Map();
  for (const a of stopped) if (!latest.has(a.ref ?? a.id) || latest.get(a.ref ?? a.id).n < a.n) latest.set(a.ref ?? a.id, a);
  const resumed = [];
  const replaced = [];
  for (const a of latest.values()) {
    const r = resumeStopped(ctx, a);
    if (r) resumed.push([a, r]);
    else if (a.ref) replaced.push(a);
  }
  // a start that another clone gave resumes nobody once a later stop stands; the start given here writes its own end of the stop with them
  let now = null;
  const made = resumed.map(([, r]) => { let event = null; return () => (!also.length && now.paused ? null : (event ??= r.make(now))); });
  ctx.append([...made, ...also], undefined, { check: (b) => { now = b; } });
  return { resumed, replaced };
}

// What another clone said of the board, carried out on this one; the lines say what was done
export function obeyBoardStop(ctx) {
  const seen = () => {
    const paused = ctx.board().paused;
    const was = readJson(stopFile(ctx), null);
    // whatever still runs on a stopped board is stopped, however it came to run
    const works = () => [...ctx.board().agents.values()].some((a) => a.state === 'running' && !startedElsewhere(ctx, a));
    if (paused && !paused.soft) return was?.n === paused.n && !works() ? null : 'stop';
    return !paused && was ? 'start' : null;
  };
  if (!seen()) return [];
  const release = dirLock(ctx.local('board-stop.lock'), { pidCheck: true });
  try {
    ctx.invalidate();
    const due = seen();
    if (due === 'stop') {
      const was = readJson(stopFile(ctx), null);
      const all = stopOwnAgents(ctx);
      const told = was?.n === ctx.board().paused.n ? was.agents : [];
      const stopped = all.stopped.filter((a) => !told.includes(a.id));
      const lines = stopped.length ? all.lines : [];
      const b = ctx.board();
      return [...(stopped.length ? [`the board is stopped: stopped ${stopped.map((a) => b.label(a)).join(', ')} here`] : []), ...lines];
    }
    if (due !== 'start') return [];
    reconcileAgents(ctx);
    const b = ctx.board();
    const writer = writerId(ctx.root);
    const ids = new Set(readJson(stopFile(ctx), {}).agents ?? []);
    const { resumed } = resumeAgents(ctx, [...b.agents.values()].filter((a) => ids.has(a.id) && a.state === 'paused' && splitId(a.id)[0] === writer));
    if (ctx.board().paused) return [];
    forgetBoardStop(ctx);
    return resumed.length ? [`the board is started again: ${resumed.map(([a]) => b.label(a)).join(', ')} ${resumed.length === 1 ? 'goes' : 'go'} on here`] : [];
  } finally {
    release();
  }
}
