import fs from 'node:fs';
import { userDir, readSettings, settingsFile, machineName } from './machine.mjs';
import { realMs } from './clock.mjs';
import { SUITES, suitesCap, keeperOf, unreachableOf } from './resources.mjs';
import { take, beat, leave, makeWatch, useView, order, lookMs, beatMs, heldIn, holding, IN_USE } from './use.mjs';
import { writeJson, randomBase36, plural, secs } from './util.mjs';

// A full test suite of one board takes several cores for minutes; boards, workers and landings that run theirs at once on one machine
// make a load under which the suites' own timing tests fail. A run of a configured check takes a place of the resource suites, in the
// table the commands under a use stand in: a landing's check before a worker's proof run, else in the order they came. Machines that
// share a host hand the line to one keeper, as they do with a named resource.

// what a check's command inherits: the runs a suite starts itself (a test board's checks) are part of it and never wait for it
const IN_SUITE = 'MINIONS_SUITE';

// what the command of a full run inherits: it is a suite, and it holds the suites beside what the run itself was started under
export const checkEnv = () => ({ [IN_SUITE]: '1' });
export const inCheck = (env) => !!env[IN_SUITE];
export const suiteEnv = (env) => ({ [IN_SUITE]: '1', [IN_USE]: holding(env, SUITES) });

// a run started inside a suite, or under a use of the suites, already has its place
export const inSuite = (env) => !!env[IN_SUITE] || heldIn(env).includes(SUITES);

export function suitesSetting(env, value) {
  const s = readSettings(env);
  const hub = { ...(s.hub ?? {}) };
  if (value === undefined) delete hub.suites;
  else hub.suites = value;
  s.hub = hub;
  fs.mkdirSync(userDir(env), { recursive: true });
  writeJson(settingsFile(env), s);
}

// each run names its machine when runs of more than one machine stand in the line
export function holderText(h, { machines = false } = {}) {
  const what = h.what ?? h.cmd;
  const where = h.pid != null && !h.peer ? ` (pid ${h.pid}${machines ? ` on ${h.machine}` : ''})` : ` (on ${h.machine})`;
  return `${what}${h.board ? ` on ${h.board}` : ''}${where}`;
}

function waitText(w) {
  const now = w.running.length ? `; running now: ${w.running.map((h) => holderText(h)).join(', ')}` : '';
  const ahead = w.ahead ? `; ${plural(w.ahead, 'other run waits', 'other runs wait')} ahead of it` : '';
  const at = w.keeper ? `kept by ${w.keeper}` : `of this machine (${w.cap} at once)`;
  return `minions: waiting for a free place among the full test suites ${at}${now}${ahead}`;
}

const waitedText = (s) => `minions: waited ${secs(s)} for a free place among the full test suites, and runs now`;

const nap = (ms) => new Promise((done) => setTimeout(done, ms));

// waits for a place and returns what frees it; null when told to stop waiting (gone() turned true) before a place was free
export async function takeSuite(env, suite, { say = () => {}, gone = () => false } = {}) {
  const id = randomBase36(12);
  const me = { machine: machineName(env), pid: process.pid, cmd: suite.what, ...suite };
  const keeper = keeperOf(env, SUITES);
  if (keeper) {
    const { waitAtKeeper, beatAtKeeper } = await import('./keeper.mjs');
    const texts = { waiting: (w) => waitText({ running: w.using, ahead: w.ahead, keeper }), waited: waitedText };
    const r = await waitAtKeeper({ env, name: SUITES, id, me, keeper, setting: unreachableOf(env, SUITES), say, nap, stopped: gone, texts });
    if (r.stopped) return null;
    if (r.granted) {
      const held = beatAtKeeper({ env, name: SUITES, id, me, keeper, say });
      return () => held.end();
    }
  }
  const watch = makeWatch(env);
  const started = realMs();
  let told = false;
  for (;;) {
    if (gone()) {
      leave(env, SUITES, id);
      return null;
    }
    const r = take(env, SUITES, id, me, watch);
    if (r?.took) {
      if (told) say(waitedText((realMs() - started) / 1000));
      let lost = false;
      const beating = setInterval(() => {
        try {
          if (lost || beat(env, SUITES, id)) return;
          lost = true;
          say('minions: the place of this run among the full test suites was taken over, since its beat stood still: the run goes on beside the next one');
        } catch {}
      }, beatMs(env));
      beating.unref?.();
      return async () => {
        clearInterval(beating);
        leave(env, SUITES, id);
      };
    }
    if (r && !told) {
      told = true;
      say(waitText({ cap: suitesCap(env), running: r.using, ahead: r.ahead }));
    }
    await nap(lookMs(env));
  }
}

// the line of this machine, or of the keeper's for the runs this machine stands in there
export function suitesView(env) {
  const cap = suitesCap(env);
  const keeper = keeperOf(env, SUITES);
  const x = useView(env)[SUITES] ?? { using: [], waiting: [] };
  const here = (e) => !e.keeper;
  const running = x.using.filter(here);
  const waiting = x.waiting.filter(here).sort(order);
  const there = { running: x.using.filter((e) => e.keeper), waiting: x.waiting.filter((e) => e.keeper) };
  const machines = new Set([...running, ...waiting].map((e) => e.machine)).size > 1;
  const limit = cap == null ? `no limit on full test suites · ${plural(running.length, 'suite')} running now`
    : `${running.length} of ${cap} full test suites at once on this machine${waiting.length ? ` · ${waiting.length} waiting` : ''}`;
  const text = keeper ? `full test suites are kept by ${keeper}; when the keeper does not answer, ${unreachableOf(env, SUITES) === 'wait' ? 'a run waits for it' : `a run takes its place here, where ${limit}`}` : limit;
  return { cap, keeper, running, waiting, there, machines, text };
}
