import { sweepLogs } from './logs.mjs';

const SWEEP_EVERY = 60 * 60 * 1000;
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { ownerItems, ownJson, putOffItems, roleNames, intakeOf, carriedCards, carriedJson } from './views.mjs';
import { saidToday } from './filed.mjs';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { engineStatus, boardLead, standsOn, STANDS, outsideWaitText } from './live.mjs';
import { holds, holdJson } from './holds.mjs';
import { sessionName } from './moves.mjs';
import { releaseItems } from './owed.mjs';
import { engineDriver, driverText, drivenElsewhere, orphaned, serverRecord, ENGINE_NODE_FLAGS, CARRY_WAITS, engineEnv } from './engine.mjs';
import { LANE_REST_MS } from './lander.mjs';
import { eachEvent, localDir, awaitsFirstSync, unsyncedClone } from './store.mjs';
import { compareEvents } from './ids.mjs';
import { asset, sendAsset } from './wire.mjs';
import { SCRIPT } from './context.mjs';
import { engineApplies } from './state.mjs';
import { isSharedRecord, syncInBackground } from './sync.mjs';
import { makeLeadSender } from './leadthread.mjs';
import { leadSilence } from './watch.mjs';
import {
  PAGE_DIR, TYPES, NO_FRAMES, send, sendJson, sendPacked, sendStill, sendFont, pageWithToken, hostAllowed, makeServer, rootCtx, changeSignature, listenFree, stopPid, runningServer, lookForServer, silentStatus, silentRefusal, settle,
  actAllowed, readBody, isItemAct, itemAct,
} from './server.mjs';
import { userDir, settingsFile, readSettings, machineName } from './machine.mjs';
import { seatsView, machineCap, capSetting } from './seats.mjs';
import { suitesView, suitesSetting, holderText } from './suites.mjs';
import { RESOURCE_RE, SUITES, SUITES_DEFAULT, SUITES_WHAT, resourcesOf, setResource, keeperOf, unreachableOf, UNREACHABLE } from './resources.mjs';
import { keeperAddress, lookAtKeeper } from './keeper.mjs';
import { useView, entryText, resourcesFile } from './use.mjs';
import { keyCmd, makeDoor, DOOR_PORT, resourceLines, hubKey } from './peers.mjs';
import { patternsOf, expandPattern, matchDirs, findBoards, boardKey } from './boards.mjs';
import { readJson, writeJson, nowIso, randomBase36, Refusal, UsageError, plural, pidAlive, samePath, lockHolder } from './util.mjs';
import { commonDir } from './git.mjs';
import { clockNow, realMs } from './clock.mjs';

export { userDir, patternsOf, expandPattern, matchDirs, findBoards, boardKey };

export const HUB_PORT = 4516;
export const HUB_PAGE = path.join(PAGE_DIR, 'hub.html');
export const COLUMNS = ['ideas', 'ready', 'doing', 'checking', 'done', 'parked'];

const SCAN_EVERY = 5000;
const CARRY_EVERY = 60 * 1000;
export const SYNC_EVERY = 60;
export const SYNC_LIMIT = 300;

export function hubPage(token) {
  return pageWithToken(token, HUB_PAGE).replace(/\r\n/g, '\n');
}

export const hubFile = (env) => path.join(userDir(env), 'hub.json');
const stopFile = (env) => path.join(userDir(env), 'hub-stop.json');

function savePatterns(env, list) {
  const s = readSettings(env);
  s.hub = { ...(s.hub ?? {}), find: list };
  fs.mkdirSync(userDir(env), { recursive: true });
  writeJson(settingsFile(env), s);
}

function cardIndex(b) {
  const byNo = new Map();
  for (const c of b.cards.values()) byNo.set(c.no, c);
  return byNo;
}

function leadOf(ctx, b) {
  const lead = boardLead(ctx);
  if (lead.who === 'engine') {
    const away = drivenElsewhere(b, ctx.env);
    const line = away ? `the engine on ${away}` : `the engine: ${engineStatus(ctx).why ?? 'at work'}`;
    return { who: 'engine', line, at: b.engine.at ?? null };
  }
  if (lead.who === 'session') {
    const who = lead.sessions.join(', ');
    const last = [...b.events].reverse().find((e) => e.by && lead.sessions.includes(sessionName(e.by, e.via)));
    return { who, line: `${who} at the console`, at: last?.at ?? null };
  }
  if (b.engine.on) return { who: null, line: 'nobody: the engine is on, but nothing drives it', at: b.engine.at ?? null };
  return { who: null, line: 'nobody', at: null };
}

function itemId(w) {
  if (w.kind === 'question') return w.label;
  return `${w.kind}-${w.label}`;
}

function boardItems(ctx, b, key, name) {
  const byNo = cardIndex(b);
  const roles = roleNames(b);
  const asked = ownerItems(ctx).map(({ kind, item, label, name, say, tick, title, default: def, options, parts, sifted, unclear, since, holds: held, cards, by, card, url, base, look, lookParts, branch, why, plains, touches, today, will, alters, builds, branches, told, about, gist }) => (
    { kind, item, label, name, say, tick, title, default: def, options, ...(told ? { told, about, gist } : {}), ...(kind === 'question' ? { parts, ...(sifted ? { sifted } : {}), ...(unclear ? { unclear } : {}) } : { url, base, look, lookParts, branch }),...(kind === 'idea' ? { why, plains } : {}), ...(kind === 'change' ? { touches, today, will, alters, builds, branches } : {}), since, holds: held, cards, by, card }
  ));
  const own = ownJson(b).map((t) => ({
    kind: 'task', item: String(t.no), label: String(t.no), name: t.name, say: t.say, title: t.title, plain: t.plain, why: t.why, proposed: t.proposed, since: t.since,
    holds: t.holds.length, waits: t.holds, cards: [t.no], by: t.by, card: t.no,
  }));
  return [...asked, ...own].map((w) => ({
    board: key, boardName: name, ...w,
    titles: Object.fromEntries([...w.cards, ...(w.waits ?? [])].filter((n) => byNo.has(n)).map((n) => [n, byNo.get(n).title])),
    roles: roles[w.by] ? { [w.by]: roles[w.by] } : {},
    open: `#/b/${key}/turn/${encodeURIComponent(itemId(w))}`,
  }));
}

function turnOf(ctx, b) {
  const row = (c) => ({ no: c.no, title: c.title });
  return {
    engine: { on: !!b.engine.on, why: engineStatus(ctx).why ?? null, stop: engineStatus(ctx).stop }, engineAt: b.engine.at ?? null, wip: b.config.get('wip'),
    holds: holds(b).map(holdJson), lead: boardLead(ctx).who,
    ready: b.cardsIn('ready').map((c) => ({ ...row(c), blocked: b.blocked(c), unshaped: b.unshaped(c), outside: b.outsideEngine(c) })),
    doing: b.openBatches().flatMap((x) => b.cardsOf(x.active)).map(row),
    carried: carriedCards(b).map((c) => ({ ...row(c), ...carriedJson(c) })),
  };
}

export function stopCount(turn) {
  if (!turn) return 0;
  const left = turn.ready.filter((c) => !c.blocked && !c.unshaped && !c.outside).length + turn.doing.length;
  return (turn.holds.some((h) => h.kind === 'credit' && h.stops) ? 1 : 0) + (!turn.engine.on && turn.lead !== 'session' && left ? 1 : 0);
}

function laterRows(b, key, name) {
  const byNo = new Map([...b.cards.values()].map((c) => [c.no, c]));
  return putOffItems(b).map((x) => {
    const cards = x.cards.map((n) => byNo.get(n)).filter(Boolean);
    return {
      board: key, boardName: name, kind: x.kind, item: x.label, name: x.name, title: x.title, text: x.text, words: x.words, since: x.since,
      tags: [...new Set(cards.flatMap((c) => c.tags ?? []))].sort(), refs: [...new Set(cards.flatMap((c) => c.refs ?? []))].sort(),
    };
  });
}

export function boardSummary(root, hubPid = process.pid, held = null) {
  const key = boardKey(root);
  const name = path.basename(root) || root;
  const base = { key, name, root, url: `/b/${key}/` };
  try {
    if (awaitsFirstSync(root)) throw unsyncedClone(root);
    const ctx = held ?? rootCtx(root);
    const b = ctx.board();
    const columns = Object.fromEntries(COLUMNS.map((c) => [c, b.cardsIn(c).length]));
    const items = boardItems(ctx, b, key, name);
    const turn = turnOf(ctx, b);
    const later = laterRows(b, key, name);
    const release = releaseItems(b).map((x) => ({ board: key, boardName: name, ...x }));
    const answered = saidToday(b).map((x) => ({ board: key, boardName: name, ...x }));
    const tags = [...new Set([...b.series.keys(), ...[...b.cards.values()].flatMap((c) => c.tags ?? [])])].sort();
    const d = engineDriver(root);
    const driver = d ? { via: d.via, url: d.url, pid: d.parent ?? d.pid, here: d.parent === hubPid, text: driverText(d) } : null;
    return {
      ...base, goal: b.goal ?? null, columns, batches: b.openBatches().length, lead: leadOf(ctx, b), silence: leadSilence(ctx), waiting: items.length + stopCount(turn), stops: stopCount(turn), turn,
      engine: { on: !!b.engine.on, machine: b.engine.machine ?? null, elsewhere: drivenElsewhere(b, ctx.env), driver }, stands: standsOn(ctx), tags, items, later, release, answered, intake: intakeOf(ctx, b), error: null,
    };
  } catch (e) {
    return { ...base, goal: null, columns: null, lead: null, waiting: 0, stops: 0, turn: null, engine: null, stands: null, tags: [], items: [], later: [], release: [], answered: [], error: e.message || String(e) };
  }
}

// A state request reads the change the hub's poll took and never stats the agent logs itself: taken on each request,
// the logs of every board would be stat-ed again and again as the runs grow.
function boardSignature(root) {
  let srv = '';
  for (const f of [['server.json'], ['engine.lock', 'holder.json']]) {
    try { srv += `${fs.statSync(path.join(root, '.minions', 'local', ...f)).mtimeMs};`; } catch {}
  }
  return `${root}#${changeSignature(root)}#${srv}`;
}

function signaturesOf(roots) {
  return new Map(roots.map((root) => [root, boardSignature(root)]));
}

// a board the hub serves a page of has a thread that holds its build: its summary is made there, from that build, and the
// answer waits for it; the hub's own thread would otherwise hold the board a second time. With such a board it is a promise.
export function hubState(roots, cache = new Map(), patterns = [], hubPid = process.pid, processes = new Map(), env = process.env, { servedBy = () => null, sigOf = () => null } = {}) {
  const made = (root, sig, t0, summary) => {
    cache.set(root, { sig, at: realMs(), summary, took: realMs() - t0 });
    return summary;
  };
  const boards = roots.map((root) => {
    const sig = sigOf(root);
    const hit = cache.get(root);
    // a board whose change the poll has not taken is built again: nothing is held for a change nobody has seen
    if (hit && sig != null && realMs() - hit.at < (hit.sig === sig ? 15000 : settle(hit))) return hit.summary;
    const t0 = realMs();
    const state = servedBy(root);
    if (state) return state.summary(hubPid).then((summary) => made(root, sig, t0, summary), () => made(root, sig, t0, boardSummary(root, hubPid)));
    return made(root, sig, t0, boardSummary(root, hubPid));
  });
  for (const k of cache.keys()) if (!roots.includes(k)) cache.delete(k);
  const shaped = (boards) => shapeHub(boards, patterns, processes, env);
  if (boards.some((x) => x instanceof Promise)) return Promise.all(boards).then(shaped);
  return shaped(boards);
}

function shapeHub(boards, patterns, processes, env) {
  const order = (x, y) => y.holds - x.holds || String(x.since ?? '').localeCompare(String(y.since ?? ''));
  return {
    at: nowIso(), patterns, machine: machineStands(boards, machineName(env), seatsView(env)), resources: resourceLines(env),
    later: boards.flatMap((b) => b.later),
    release: boards.flatMap((b) => b.release).sort((x, y) => Date.parse(x.since) - Date.parse(y.since)),
    answered: boards.flatMap((b) => b.answered).sort((x, y) => Date.parse(y.at) - Date.parse(x.at)),
    boards: boards.map(({ items: _i, later: _l, release: _r, answered: _a, ...b }) => (b.engine ? { ...b, engine: { ...b.engine, process: processes.get(b.root) ?? null } } : b)),
    items: boards.flatMap((b) => b.items).sort(order),
  };
}

export function machineStands(boards, name = machineName(), seats = null) {
  const read = boards.filter((b) => b.stands);
  const counts = Object.fromEntries(STANDS.map((k) => [k, read.reduce((n, b) => n + (b.stands.counts[k] ?? 0), 0)]));
  const waits = counts.owner + read.reduce((n, b) => n + (b.stops ?? 0), 0);
  const agents = read.reduce((n, b) => n + b.stands.agents, 0);
  const waiting = read.reduce((n, b) => n + (b.stands.waiting ?? 0), 0);
  const stale = read.flatMap((b) => b.stands.stale.map((x) => ({ ...x, board: b.key, boardName: b.name })));
  const live = read.filter((b) => b.engine?.on);
  const held = (k) => live.filter((b) => b.stands.on === k);
  const heldBy = (why) => read.filter((b) => b.stands.held === why).length;
  const starting = live.filter((b) => b.stands.starting).length;
  const off = heldBy('off');
  const offOwner = read.filter((b) => !b.engine?.on && b.stands.on === 'owner').length;
  let on = STANDS.find((k) => held(k).length) ?? (agents || starting ? 'nothing' : offOwner ? 'owner' : 'nothing');
  const owner = () => {
    const parts = [
      counts.owner ? plural(counts.owner, 'thing') : null,
      heldBy('undriven') ? `${plural(heldBy('undriven'), 'board')} with the engine on that nothing drives` : null,
      off ? `${plural(off, 'board')} with work left and the engine off` : null,
    ].filter(Boolean);
    return `the owner: ${parts.join(', ')}`;
  };
  const say = {
    credit: () => 'credit',
    owner,
    gates: () => `the gates of ${plural(counts.gates, 'pull request')}`,
    outside: () => `people outside: ${plural(counts.outside, 'question')}`,
    away: () => 'a place this machine cannot reach',
  };
  const holding = on === 'owner' ? read.filter((b) => b.stands.on === 'owner').length : held(on).length;
  let line;
  if (on !== 'nothing') line = `${say[on]()}${read.length > 1 ? ` · holds ${holding} of ${plural(read.length, 'board')}` : ''}`;
  else if (agents) line = `nothing: ${plural(agents, 'agent')} at work`;
  else if (starting) line = `nothing: work is starting on ${plural(starting, 'board')}`;
  else line = read.length ? (waiting ? `nothing: ${outsideWaitText(waiting, [...new Set(read.flatMap((b) => b.stands?.engineTags ?? []))].sort())}` : 'nothing: nothing is left to do') : 'nothing: no board yet';
  const also = STANDS.filter((k) => k !== on && k !== 'credit' && counts[k]).map((k) => (k === 'owner' ? `the owner: ${plural(counts.owner, 'thing')}` : say[k]()));
  const driven = read.filter((b) => b.engine?.driver?.here).length;
  const head = [
    agents ? `${plural(agents, 'agent')} at work` : 'no agent at work',
    seats?.cap != null ? `${seats.running} of ${seats.cap} at once on this machine${seats.waiting.length ? `, ${seats.waiting.map((w) => w.name).join(', ')} ${seats.waiting.length === 1 ? 'waits' : 'wait'} for a seat` : ''}` : null,
    waits ? `${plural(waits, 'thing')} ${waits === 1 ? 'waits' : 'wait'} on you` : 'nothing waits on you',
    counts.credit ? 'out of credit' : null,
    off ? `engine off on ${plural(off, 'board')} with work left` : null,
    heldBy('undriven') ? `nothing drives ${plural(heldBy('undriven'), 'board')}` : null,
    counts.away ? 'a place this machine cannot reach' : null,
  ].filter(Boolean).join(' · ').replace(/^n/, 'N');
  return { name, on, line: `${name} stands on ${line}${also.length ? ` · also ${also.join(', ')}` : ''}`, head, counts, agents, driven, stale, seats };
}

function framed(headers) {
  if (!headers || typeof headers !== 'object' || headers['x-frame-options'] !== 'DENY') return headers;
  return { ...headers, 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': "frame-ancestors 'self'" };
}

function ownWriter(root) {
  try {
    return fs.readFileSync(localDir(root, 'writer'), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

function engineWanted(root, cache, env) {
  const sig = changeSignature(root);
  const hit = cache.get(root);
  if (hit && hit.sig === sig) return hit;
  let on = false;
  let mode = 'local';
  let machine = null;
  const writer = ownWriter(root);
  const own = writer ? `${writer}.` : null;
  const switches = [];
  const seen = new Set();
  const started = new Set();
  const ended = new Set();
  const branches = [];
  try {
    eachEvent(root, (e) => {
      if (e.do === 'config' && /^push\.branch(\.|$)/.test(e.key)) {
        branches.push(e);
        return;
      }
      if (e.do === 'init' || e.do === 'share' || e.do === 'engine') {
        if (!seen.has(e.id)) {
          seen.add(e.id);
          switches.push(e);
        }
        return;
      }
      if (!own) return;
      if ((e.do === 'agent.start' || (e.do === 'run' && e.state === 'running')) && e.id.startsWith(own)) started.add(e.id);
      else if (e.do === 'agent.end' && String(e.agent).startsWith(own)) ended.add(e.agent);
      else if (e.do === 'run.end' && String(e.run).startsWith(own)) ended.add(e.run);
    });
    switches.sort(compareEvents);
    for (const e of switches) {
      if (e.do === 'init') mode = e.mode ?? mode;
      else if (e.do === 'share') mode = 'shared';
      else if (engineApplies({ on, machine }, e)) {
        on = !!e.on;
        machine = e.machine ?? null;
      }
    }
  } catch {
    on = false;
    branches.length = 0;
  }
  const running = [...started].filter((id) => !ended.has(id));
  const pushes = new Map(branches.sort(compareEvents).map((e) => [e.key, e.value]));
  const v = { sig, on, pushes: [...pushes.values()].some(Boolean), elsewhere: drivenElsewhere({ mode, engine: { on, machine } }, env), own: running.length };
  cache.set(root, v);
  return v;
}

// a signal on Windows ends a process outright, before the engine lets go of its lock; the end of its input reaches it on every system,
// and it stops after its current step
export function endEngine(child) {
  try {
    child.stdin.end();
  } catch {}
}

export function makeDriver({ env = process.env, log = () => {}, carryEvery = CARRY_EVERY } = {}) {
  const engines = new Map();
  const carriers = new Map();
  const wanted = new Map();
  let url = null;
  let paused = false;
  const say = (root, line) => log(`${path.basename(root)}: ${line}`);

  const stop = (root) => {
    const e = engines.get(root);
    if (e?.child && e.child.exitCode == null && e.child.signalCode == null) endEngine(e.child);
  };

  const start = (root) => {
    const key = boardKey(root);
    // Windows ends every child that is not detached together with the hub, before the engine can let go of its lock;
    // a lock left behind whose process number a new process takes makes the board look driven while nothing drives it.
    // Windows also gives a freed process number to the next new process at once, so the engine learns that the hub is gone
    // from the end of its input, which only the hub holds open, and not from the hub's process number alone
    const child = spawn(process.execPath, [...ENGINE_NODE_FLAGS, SCRIPT, '_engine', '--root', root, '--parent', String(process.pid), '--parent-pipe', '--via', 'hub', '--url', `${url}b/${key}/`], {
      cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform === 'win32', env: engineEnv(env),
    });
    // a write to an engine that has just ended fails here, and its exit is handled below
    child.stdin.on('error', () => {});
    const e = engines.get(root) ?? { fails: 0, next: 0 };
    Object.assign(e, { child, started: realMs() });
    engines.set(root, e);
    for (const stream of [child.stdout, child.stderr]) readline.createInterface({ input: stream }).on('line', (l) => say(root, l));
    child.once('exit', () => {
      const lived = realMs() - e.started;
      e.fails = lived < 30000 ? e.fails + 1 : 0;
      e.next = realMs() + (e.fails ? Math.min(60000, 1000 * 2 ** e.fails) : 0);
      e.child = null;
    });
  };

  // With the engine off, what landed is still pushed and its CI run still read, in a process of its own, at most once a minute. A pass that left nothing
  // to wait for is made again once the record changes, or after a longer rest, for a target moved outside the board.
  const carry = (root, sig) => {
    const c = carriers.get(root) ?? { child: null, at: 0, quiet: null };
    const since = realMs() - c.at;
    if (c.child || since < carryEvery || (c.quiet === sig && since < LANE_REST_MS) || engineDriver(root)) return;
    const child = spawn(process.execPath, [...ENGINE_NODE_FLAGS, SCRIPT, '_engine', '--carry', '--root', root, '--parent', String(process.pid)], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform === 'win32', env: engineEnv(env),
    });
    Object.assign(c, { child, at: realMs(), quiet: null });
    carriers.set(root, c);
    for (const stream of [child.stdout, child.stderr]) readline.createInterface({ input: stream }).on('line', (l) => say(root, l));
    child.once('error', () => { c.child = null; });
    child.once('exit', (code) => {
      c.child = null;
      c.quiet = code === 0 ? sig : null;
      if (code !== 0 && code !== CARRY_WAITS) say(root, `the pass that pushes landed work ended with exit ${code}`);
    });
  };

  const pass = (roots) => {
    if (!url) return;
    for (const root of [...engines.keys()]) if (!roots.includes(root)) stop(root);
    for (const root of roots) {
      const w = engineWanted(root, wanted, env);
      const mine = engines.get(root);
      const live = !!mine?.child;
      if (!w.own && (!w.on || w.elsewhere)) {
        if (live) stop(root);
        else if (!w.on && w.pushes && !paused) carry(root, w.sig);
        continue;
      }
      if (live || paused || realMs() < (mine?.next ?? 0)) continue;
      if (engineDriver(root)) continue;
      start(root);
    }
    for (const m of [wanted, carriers]) for (const k of m.keys()) if (!roots.includes(k) && !m.get(k).child) m.delete(k);
  };

  // each engine ends the step and the landing it is in and begins no other; only a restart of the hub follows a pause
  const pause = () => {
    paused = true;
    for (const { child } of engines.values()) if (child?.stdin.writable) child.stdin.write('pause\n');
  };

  const close = () => {
    const kids = [...engines.values()].map((e) => e.child).filter(Boolean);
    for (const c of kids) endEngine(c);
    return Promise.all([...kids, ...[...carriers.values()].map((c) => c.child).filter(Boolean)].map((c) => (c.exitCode != null || c.signalCode != null ? null : new Promise((r) => c.once('exit', r)))));
  };

  const processes = () => new Map([...engines].filter(([, e]) => e.child).map(([root, e]) => [root, e.child.pid]));
  return { pass, pause, close, begin: (u) => { url = u; }, processes, driving: () => [...processes().keys()] };
}

export function makeHub({ env = process.env, token = randomBase36(24), id = randomBase36(16), allowHosts = [], scanEvery = SCAN_EVERY, driver = null, syncEvery = SYNC_EVERY * 1000, syncLimit = SYNC_LIMIT * 1000 } = {}) {
  let roots = [];
  let byKey = new Map();
  let lastScan = 0;
  let sig = '';
  let sigs = new Map();
  const cache = new Map();
  const served = new Map();
  const clients = new Set();

  const scan = () => {
    lastScan = realMs();
    roots = findBoards(patternsOf(env), env);
    byKey = new Map(roots.map((r) => [boardKey(r), r]));
    for (const [key, s] of served) {
      if (byKey.get(key) === s.root) continue;
      s.changes.close();
      s.state.close();
      served.delete(key);
    }
    driver?.pass(roots);
  };
  const fresh = () => {
    if (realMs() - lastScan >= scanEvery) scan();
  };
  // the machine's queue of resources changes the page as a board does
  const queueSig = () => {
    try {
      return String(fs.statSync(resourcesFile(env)).mtimeMs);
    } catch {
      return '';
    }
  };
  scan();
  sigs = signaturesOf(roots);
  sig = [...sigs.values(), queueSig()].join('\n');

  const broadcast = (text) => {
    for (const res of clients) res.write(text);
  };
  const tick = () => {
    fresh();
    sigs = signaturesOf(roots);
    const now = [...sigs.values(), queueSig()].join('\n');
    if (now === sig) return;
    sig = now;
    broadcast(`event: change\ndata: ${JSON.stringify({ boards: roots.length })}\n\n`);
  };
  const poll = setInterval(tick, 2000);
  const keep = setInterval(() => broadcast(': ping\n\n'), 20000);
  const syncing = new Set();
  const syncAll = () => {
    fresh();
    for (const root of roots) {
      if (syncing.has(root) || !isSharedRecord(root)) continue;
      syncing.add(root);
      syncInBackground(root, env, { limit: typeof syncLimit === 'function' ? syncLimit() : syncLimit }).then(() => syncing.delete(root));
    }
  };
  const syncs = syncEvery > 0 ? setInterval(syncAll, syncEvery) : null;

  const servedBy = (root) => {
    const s = served.get(boardKey(root));
    return s && s.root === root ? s.state : null;
  };

  const boardServer = (key) => {
    const root = byKey.get(key);
    if (!root) return null;
    let s = served.get(key);
    if (!s) {
      const made = makeServer(root, { token, id: randomBase36(16), allowHosts, hubbed: true });
      s = { root, server: made.server, changes: made.changes, state: made.state };
      served.set(key, s);
    }
    return s;
  };

  const actOnItem = async (req, res) => {
    let body;
    try {
      body = JSON.parse((await readBody(req)) || '{}');
    } catch {
      body = null;
    }
    if (!isItemAct(body)) return send(res, 404, 'not found');
    const why = actAllowed(req, token);
    if (why) return sendJson(res, 403, { ok: false, said: why });
    if (!byKey.has(body.board)) scan();
    const root = byKey.get(body.board);
    if (!root) return sendJson(res, 422, { ok: false, said: 'the hub holds no such board' });
    const r = await itemAct(root, body);
    // the page reads the list again right after the answer, before the poll has seen the change
    cache.delete(root);
    const s = served.get(body.board);
    s?.state.drop();
    s?.changes.soon();
    return sendJson(res, r.ok ? 200 : 422, r);
  };

  const server = http.createServer((req, res) => {
    try {
      if (!hostAllowed(req.headers.host, allowHosts)) return send(res, 403, 'this server answers only on the loopback address');
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      let m;
      if ((m = p.match(/^\/b\/([^/]+)(\/.*)?$/))) {
        let key;
        try { key = decodeURIComponent(m[1]); } catch { return send(res, 404, 'not found'); }
        if (!byKey.has(key)) scan();
        const s = boardServer(key);
        if (!s) return send(res, 404, 'the hub holds no such board');
        if (!m[2]) {
          res.writeHead(301, { location: `/b/${m[1]}/${url.search}`, 'cache-control': 'no-store', ...NO_FRAMES });
          return res.end();
        }
        req.url = m[2] + url.search;
        const acted = req.method === 'POST' && m[2] === '/act';
        const writeHead = res.writeHead;
        res.writeHead = function (status, ...rest) {
          // a summary held from before the switch would show the old engine for three times its build, seconds on a slow machine
          if (acted && status === 200) cache.delete(s.root);
          const i = rest.length - 1;
          if (i >= 0 && rest[i] && typeof rest[i] === 'object') rest[i] = framed(rest[i]);
          return writeHead.call(this, status, ...rest);
        };
        s.server.emit('request', req, res);
        return;
      }
      if (req.method === 'POST' && p === '/act') {
        actOnItem(req, res).catch((e) => sendJson(res, 500, { ok: false, said: `internal error: ${e.message}` }));
        return;
      }
      if (req.method !== 'GET') return send(res, 404, 'not found');
      if (p === '/ping') return sendJson(res, 200, { id, hub: true, pid: process.pid });
      if (p === '/' || p === '/index.html') return sendAsset(res, asset(`hub:${token}`, Buffer.from(hubPage(token))), TYPES['.html'], NO_FRAMES);
      if (p === '/icon.svg') return sendStill(res, null, path.join(PAGE_DIR, 'yggdrasil.svg'));
      if (p.startsWith('/fonts/')) return sendFont(res, p.slice(7));
      if (p === '/state') {
        if (url.searchParams.has('scan')) scan();
        else fresh();
        const st = hubState(roots, cache, patternsOf(env), process.pid, driver?.processes(), env, { servedBy, sigOf: (root) => sigs.get(root) ?? null });
        if (!(st instanceof Promise)) return sendPacked(res, JSON.stringify(st));
        return st.then((x) => sendPacked(res, JSON.stringify(x)), (err) => sendJson(res, 500, { ok: false, said: `internal error: ${err.message}` }));
      }
      if (p === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', ...NO_FRAMES });
        res.write(`event: hello\ndata: ${JSON.stringify({ boards: roots.length })}\n\n`);
        clients.add(res);
        res.on('close', () => clients.delete(res));
        return;
      }
      send(res, 404, 'not found');
    } catch (e) {
      if (!res.headersSent) sendJson(res, 500, { ok: false, said: `internal error: ${e.message}` });
      else res.end();
    }
  });
  server.on('close', () => {
    clearInterval(poll);
    clearInterval(keep);
    if (syncs) clearInterval(syncs);
    for (const res of clients) res.end();
    for (const s of served.values()) {
      s.changes.close();
      s.state.close();
    }
    served.clear();
  });
  return { server, token, id, boards: () => roots, scan };
}

function hubAt(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/ping', headers: { host: `127.0.0.1:${port}` }, timeout: 1500 }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => {
        try {
          const p = JSON.parse(data);
          resolve(p.hub ? `http://127.0.0.1:${port}/ (pid ${p.pid ?? '?'})` : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

function driveText(b) {
  const e = b.engine;
  if (!e?.on) return 'engine off';
  if (e.elsewhere) return `driven on ${e.elsewhere}`;
  if (!e.driver) return 'engine on, nothing drives it';
  return e.driver.here ? 'driven by this hub' : `driven by ${e.driver.text}`;
}

export const CODE_DIR = path.dirname(SCRIPT);
const CODE_EVERY = 2000;
const RESTART = 75;
const PLUGIN = 'minions@minions-marketplace';
const PLUGIN_ROOT = path.resolve(path.dirname(SCRIPT), '..', '..', '..');

export function codeSignature(dir = CODE_DIR) {
  const files = [path.join(dir, 'minions.mjs')];
  try {
    for (const f of fs.readdirSync(path.join(dir, 'lib'), { recursive: true })) if (String(f).endsWith('.mjs')) files.push(path.join(dir, 'lib', String(f)));
  } catch {}
  return files.sort().map((f) => {
    try {
      const st = fs.statSync(f);
      return `${f}:${st.size}:${st.mtimeMs}`;
    } catch {
      return `${f}:-`;
    }
  }).join('\n');
}

// a landing into the repository the code runs from writes the new code file by file, and a round cut by the restart ends halfway:
// the hub restarts only between them. The engine of a stopped hub or server ends by itself: its round is not waited for
export function restartWaits(roots, dir = CODE_DIR) {
  for (const root of roots) {
    const r = readJson(localDir(root, 'engine.round.json'), null);
    const d = r?.busy ? engineDriver(root) : null;
    if (d?.parent && d.pid === r.busy && !orphaned(d)) return `a round runs on ${path.basename(root)}`;
  }
  for (const c of new Set([...roots, dir].map((d) => commonDir(d)).filter(Boolean))) {
    const pid = lockHolder(path.join(c, 'minions-land.lock'));
    if (pid && pidAlive(pid)) return `a landing runs in ${path.basename(path.dirname(c))}`;
  }
  return null;
}

function versionOf(dir) {
  return readJson(path.join(dir, 'plugin.json'), {}).version ?? null;
}

// a version that does not read as x.y.z is never newer; a release is newer than its own prerelease
export function newerVersion(a, b) {
  const read = (v) => {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(String(v ?? ''));
    return m ? { core: m.slice(1, 4).map(Number), pre: m[4] ?? null } : null;
  };
  const x = read(a);
  const y = read(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] > y.core[i];
  if (x.pre === y.pre) return false;
  if (x.pre == null || y.pre == null) return x.pre == null;
  return x.pre.localeCompare(y.pre, undefined, { numeric: true }) > 0;
}

// the copy of the plugin the owner installed, when it lies in the same folder of the cache as the copy this hub runs from:
// a hub run from a checkout keeps its own code
export function installedCopy(env = process.env, own = PLUGIN_ROOT) {
  const claude = env.CLAUDE_CONFIG_DIR || path.join(env.HOME || env.USERPROFILE || os.homedir(), '.claude');
  const dir = readJson(path.join(claude, 'plugins', 'installed_plugins.json'), {})?.plugins?.[PLUGIN]?.[0]?.installPath;
  if (!dir || samePath(dir, own) || !samePath(path.dirname(dir), path.dirname(own))) return null;
  const script = path.join(dir, 'skills', 'minions', 'scripts', 'minions.mjs');
  return fs.existsSync(script) ? { dir, script, version: versionOf(dir) } : null;
}

export function newerInstalled(env = process.env, own = PLUGIN_ROOT) {
  const copy = installedCopy(env, own);
  return copy && newerVersion(copy.version, versionOf(own)) ? copy : null;
}

// a new file is restarted on only once it has stayed the same for one look, so a checkout that writes many files is not caught halfway;
// a newer installed copy of the plugin is restarted on without that look.
// The engines are paused first and looked at from the next look on, when the pause has reached them; a paused engine does not go on,
// so the restart comes even when the old code is back by then
function watchCode(roots, say, pause, restart, env) {
  const code = codeSignature();
  let seen = code;
  let told = null;
  let paused = false;
  return setInterval(() => {
    const now = codeSignature();
    const steady = now === seen;
    seen = now;
    const newer = newerInstalled(env);
    if (!newer && (!steady || (now === code && !paused))) return;
    if (!paused) {
      paused = true;
      pause();
      return;
    }
    const waits = restartWaits(roots());
    if (waits) {
      if (told !== waits) say(newer ? `the plugin is now ${newer.version}: the hub restarts once nothing runs (${waits})` : `the hub's code changed: it restarts once nothing runs (${waits})`);
      told = waits;
      return;
    }
    say(newer ? `the plugin is now ${newer.version}: the hub restarts on it` : `the hub's code changed: the hub restarts on it`);
    restart();
  }, CODE_EVERY);
}

function argsWithPort(port) {
  const argv = process.argv.slice(2);
  const kept = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port') i++;
    else if (!argv[i].startsWith('--port=')) kept.push(argv[i]);
  }
  return [...kept, '--port', String(port)];
}

function nextScript(env) {
  return newerInstalled(env)?.script ?? SCRIPT;
}

function codeOf(script) {
  return `${script}\n${codeSignature(path.dirname(script))}`;
}

function codeChangedFrom(before, env, stopped) {
  return new Promise((resolve) => {
    let seen = codeOf(nextScript(env));
    const look = setInterval(() => {
      if (stopped()) {
        clearInterval(look);
        resolve(false);
        return;
      }
      const now = codeOf(nextScript(env));
      const steady = now === seen;
      seen = now;
      if (steady && now !== before) {
        clearInterval(look);
        resolve(true);
      }
    }, CODE_EVERY);
  });
}

// a stop is read from its file, not from how the process ended: Windows ends a killed process with exit code 1 and no signal, as a crash does
function endedByStop(env, pid) {
  if (pid == null || readJson(stopFile(env), null)?.pid !== pid) return false;
  fs.rmSync(stopFile(env), { force: true });
  return true;
}

// the first hub process stays and runs each new one, so the terminal, its signals and whoever waits for the hub keep the same process
async function runRestarts(ctx, port, say) {
  const env = { ...process.env, MINIONS_HUB_RESTART: String(process.pid) };
  let child = null;
  let stopping = false;
  const pass = () => {
    stopping = true;
    try { child?.kill('SIGTERM'); } catch {}
  };
  process.on('SIGINT', pass);
  process.on('SIGTERM', pass);
  if (process.platform === 'win32') process.on('SIGBREAK', pass);
  const end = (code) => {
    ctx.exitCode = code;
    setTimeout(() => process.exit(code), 2000).unref();
    return null;
  };
  for (;;) {
    const script = nextScript(env);
    const before = codeOf(script);
    fs.rmSync(stopFile(env), { force: true });
    child = spawn(process.execPath, [...process.execArgv, script, ...argsWithPort(port)], { stdio: 'inherit', env, windowsHide: true });
    const { code, signal } = await new Promise((r) => {
      child.once('error', () => r({ code: 1, signal: null }));
      child.once('exit', (c, sig) => r({ code: c, signal: sig }));
    });
    if (stopping || endedByStop(env, child.pid)) return end(0);
    if (code === RESTART) continue;
    // a stop may come as a kill: stopPid gives the hub five seconds to end, then kills it
    if (signal || code === 0) return end(code ?? 1);
    say(`the hub ended with exit ${code}: it starts again once its code changes`);
    if (!(await codeChangedFrom(before, env, () => stopping))) return end(0);
    say(`the hub's code changed: the hub starts again`);
  }
}

export async function runningHub(env = process.env) {
  return runningServer(hubFile(env));
}

export async function hubHolding(root, env = process.env) {
  const hub = await runningHub(env);
  if (!hub) return null;
  const roots = findBoards(patternsOf(env), env);
  if (!roots.includes(root)) return null;
  return { hub, url: `${hub.url}b/${boardKey(root)}/` };
}

function findCmd(ctx) {
  const env = ctx.env;
  const [, verb, ...rest] = ctx.args.pos;
  const list = patternsOf(env);
  const count = (p) => findBoards([p], env).length;
  if (!verb || verb === 'list') {
    if (!list.length) {
      ctx.out(`no patterns: ${ctx.m} hub find add "<folder pattern>", such as "~/repos/*/*"`);
      return { patterns: [] };
    }
    const rows = list.map((p) => ({ pattern: p, boards: count(p) }));
    for (const r of rows) ctx.out(`${r.pattern} · ${plural(r.boards, 'board')}`);
    ctx.out(`settings: ${settingsFile(env)}`);
    return { patterns: rows };
  }
  const pattern = rest.join(' ').trim();
  if (verb === 'add') {
    if (!pattern) throw new UsageError('hub find add needs a folder pattern', `${ctx.m} hub find add "~/repos/*/*"`);
    if (list.includes(pattern)) {
      ctx.out(`already there: ${pattern} · ${plural(count(pattern), 'board')}`);
      return { pattern, added: false };
    }
    savePatterns(env, [...list, pattern]);
    const n = count(pattern);
    ctx.out(`added: ${pattern} · finds ${plural(n, 'board')} now`);
    return { pattern, added: true, boards: n };
  }
  if (verb === 'remove') {
    if (!pattern) throw new UsageError('hub find remove needs a pattern', `${ctx.m} hub find list`);
    if (!list.includes(pattern)) throw new Refusal(`no such pattern: ${pattern}`, list.length ? `${ctx.m} hub find remove "${list[0]}"` : `${ctx.m} hub find list`);
    savePatterns(env, list.filter((p) => p !== pattern));
    ctx.out(`removed: ${pattern}`);
    return { pattern, removed: true };
  }
  throw new UsageError(`hub find takes add, remove or list, got ${verb}`, `${ctx.m} hub find list`);
}

function agentsCmd(ctx) {
  const env = ctx.env;
  const [, value, ...extra] = ctx.args.pos;
  if (extra.length) throw new UsageError(`hub agents takes one value, got ${ctx.args.pos.slice(1).join(' ')}`, `${ctx.m} hub agents 4`);
  if (value != null) {
    const none = value === 'none';
    const n = Number(value);
    if (!none && !(Number.isInteger(n) && n >= 0 && String(value).trim() !== '')) throw new UsageError(`hub agents takes a whole number or none, got ${value}`, `${ctx.m} hub agents 4`);
    capSetting(env, none ? null : n);
  }
  const v = seatsView(env);
  ctx.out(v.cap == null ? `no limit: every board's engine raises agents up to its own wip · ${plural(v.running, 'agent')} at once now` : v.text);
  for (const w of v.waiting) ctx.out(`- ${w.name} waits for a seat since ${w.since}`);
  ctx.out(`settings: ${settingsFile(env)}`);
  return { cap: machineCap(env), running: v.running, waiting: v.waiting };
}

function suitesCmd(ctx) {
  const env = ctx.env;
  const [, value, ...extra] = ctx.args.pos;
  const eg = `${ctx.m} hub suites ${SUITES_DEFAULT}`;
  if (extra.length) throw new UsageError(`hub suites takes one value, got ${ctx.args.pos.slice(1).join(' ')}`, eg);
  if (value != null) {
    const none = value === 'none';
    const n = Number(value);
    if (!none && !(Number.isInteger(n) && n >= 1 && String(value).trim() !== '')) throw new UsageError(`hub suites takes a whole number from 1, or none, got ${value}`, eg);
    suitesSetting(env, none ? 0 : n === SUITES_DEFAULT ? undefined : n);
  }
  const v = suitesView(env);
  ctx.out(v.text);
  const said = (h) => holderText(h, v);
  const goesFirst = (w) => (w.first ? ' (a landing goes first)' : '');
  for (const h of v.running) ctx.out(`- runs: ${said(h)}`);
  for (const w of v.waiting) ctx.out(`- waits${goesFirst(w)}: ${said(w)}`);
  for (const h of v.there.running) ctx.out(`- runs, with a place at the keeper: ${said(h)}`);
  for (const w of v.there.waiting) ctx.out(`- waits at the keeper${goesFirst(w)}: ${said(w)}`);
  ctx.out(`settings: ${settingsFile(env)}`);
  return { cap: v.cap, running: v.running.map(said), waiting: v.waiting.map(said), ...(v.keeper ? { keeper: { address: v.keeper, running: v.there.running.map(said), waiting: v.there.waiting.map(said) } } : {}) };
}

function keeperLine(env, name) {
  const keeper = keeperOf(env, name);
  if (!keeper) return `${name} is kept on ${machineName(env)}: its queue is this machine's own`;
  const when = unreachableOf(env, name) === 'wait' ? 'a command waits until it answers' : 'a command takes its place in this machine\'s own queue';
  return `${name} is kept by ${keeper}; when the keeper does not answer, ${when}`;
}

async function resourceCmd(ctx) {
  const env = ctx.env;
  const a = ctx.args;
  const [, name, ...extra] = a.pos;
  const eg = `${ctx.m} hub resource gpu --what "loading or running a model"`;
  if (extra.length) throw new UsageError(`hub resource takes one name, got ${a.pos.slice(1).join(' ')}`, eg);
  const all = resourcesOf(env);
  const setting = ['what', 'keeper', 'unreachable'].filter((k) => a.has(k));
  if (name == null) {
    if (setting.length || a.bool('drop')) throw new UsageError(`${[...setting.map((k) => `--${k}`), ...(a.bool('drop') ? ['--drop'] : [])].join(' and ')} act on one resource: give its name`, eg);
    const names = Object.keys(all);
    if (!names.length) ctx.out(`no resources on this machine: ${eg} names one`);
    const view = useView(env);
    const of = (n) => view[n] ?? { using: [], waiting: [] };
    const shown = (e) => ({ machine: e.machine, board: e.board ?? null, batch: e.batch ?? null, folder: e.folder, cmd: e.cmd, since: new Date(e.since).toISOString() });
    const looks = await Promise.all(names.map((n) => (keeperOf(env, n) ? lookAtKeeper(env, n, keeperOf(env, n)) : null)));
    const out = names.map((n, i) => {
      const keeper = keeperOf(env, n);
      ctx.out(`${n} · ${all[n] || '(no sentence: --what gives one)'}`);
      const here = (e) => !e.keeper;
      const using = of(n).using.filter(here);
      const waiting = of(n).waiting.filter(here);
      const there = { using: of(n).using.filter((e) => e.keeper), waiting: of(n).waiting.filter((e) => e.keeper) };
      if (keeper) {
        const look = looks[i];
        ctx.out(`  kept by ${keeper}: ${look.answers ? 'it answers' : look.text}; when it does not answer, ${unreachableOf(env, n) === 'wait' ? 'a command waits for it' : 'a command takes its place in this machine\'s own queue'}`);
        if (!there.using.length && !there.waiting.length) ctx.out(`  no command of ${machineName(env)} waits or holds there`);
        for (const e of there.using) ctx.out(`  holds there: ${entryText(e)}`);
        for (const e of there.waiting) ctx.out(`  waits there: ${entryText(e)}${e.users?.length ? `, used by ${e.users.map(entryText).join(', ')}` : ''}`);
        if (using.length || waiting.length) ctx.out('  in this machine\'s own queue, while the keeper did not answer:');
      } else if (!using.length && !waiting.length) ctx.out('  free: no command uses it');
      for (const e of using) ctx.out(`  used by ${entryText(e)}`);
      for (const e of waiting) ctx.out(`  waits: ${entryText(e)}`);
      return {
        name: n, what: all[n], using: using.map(shown), waiting: waiting.map(shown),
        ...(keeper ? { keeper: { address: keeper, answers: looks[i].answers, cause: looks[i].cause ?? null, unreachable: unreachableOf(env, n), holds: there.using.map(shown), waits: there.waiting.map(shown) } } : {}),
      };
    });
    ctx.out(`settings: ${settingsFile(env)}`);
    return { resources: out };
  }
  if (name === SUITES) {
    if (a.has('what') || a.bool('drop')) throw new UsageError(`every machine has the resource ${SUITES} by itself (${SUITES_WHAT}): it takes no sentence and is not removed; hub suites sets how many run at once`, `${ctx.m} hub suites`);
    all[SUITES] = SUITES_WHAT;
  }
  if (!RESOURCE_RE.test(name)) throw new UsageError(`a resource is one word of letters, digits, . - and _, got ${name}`, eg);
  if (a.bool('drop')) {
    if (setting.length) throw new UsageError(`--drop removes a resource and ${setting.map((k) => `--${k}`).join(' and ')} set${setting.length > 1 ? '' : 's'} it: give one of them`, eg);
    if (!Object.hasOwn(all, name)) throw new Refusal(`no resource ${name} on this machine`, `${ctx.m} hub resource`);
    setResource(env, name, null);
    ctx.out(`removed: ${name}`);
    return { name, removed: true };
  }
  if (setting.length) {
    const fields = {};
    if (a.has('what')) {
      const what = String(a.get('what')).trim();
      if (!what) throw new UsageError('--what is one sentence that says what loads the resource, got nothing', eg);
      fields.what = what;
    }
    if (a.has('keeper')) {
      const raw = String(a.get('keeper')).trim();
      if (raw === 'none') fields.keeper = null;
      else {
        const keeper = keeperAddress(raw);
        if (!keeper) throw new UsageError(`--keeper takes the address of the door of the hub that keeps the queue, such as http://host.internal:${DOOR_PORT}, or none, got ${raw || 'nothing'}`, `${ctx.m} hub resource ${name} --keeper http://host.internal:${DOOR_PORT}`);
        fields.keeper = keeper;
      }
    }
    if (a.has('unreachable')) {
      const v = String(a.get('unreachable')).trim();
      if (!UNREACHABLE.includes(v)) throw new UsageError(`--unreachable takes run or wait, got ${v || 'nothing'}`, `${ctx.m} hub resource ${name} --unreachable run`);
      fields.unreachable = v === 'run' ? null : v;
    }
    if (!Object.hasOwn(all, name) && !fields.what && !fields.keeper) throw new Refusal(`${name} is no resource of this machine yet: name it with the sentence that says what loads it, or with the keeper that keeps its queue`, `${ctx.m} hub resource ${name} --what "<what loads it>"`);
    setResource(env, name, fields);
    const what = name === SUITES ? SUITES_WHAT : resourcesOf(env)[name];
    ctx.out(`${name} · ${what || '(no sentence: --what gives one)'}`);
    ctx.out(keeperLine(env, name));
    ctx.out(`every board on ${machineName(env)} reaches ${name} · settings: ${settingsFile(env)}`);
    return { name, what, keeper: keeperOf(env, name), unreachable: unreachableOf(env, name) };
  }
  if (!Object.hasOwn(all, name)) throw new Refusal(`${name} is no resource of this machine yet`, `${ctx.m} hub resource ${name} --what "<what loads it>"`);
  ctx.out(`${name} · ${all[name] || '(no sentence: --what gives one)'}`);
  ctx.out(keeperLine(env, name));
  return { name, what: all[name], keeper: keeperOf(env, name), unreachable: unreachableOf(env, name) };
}

export async function cmdHub(ctx) {
  const a = ctx.args;
  const env = ctx.env;
  if (a.pos[0] === 'find') return findCmd(ctx);
  if (a.pos[0] === 'agents') return agentsCmd(ctx);
  if (a.pos[0] === 'suites') return suitesCmd(ctx);
  if (a.pos[0] === 'resource') return resourceCmd(ctx);
  if (a.pos[0] === 'key') return keyCmd(ctx);
  if (a.pos.length) throw new UsageError(`hub takes find, agents, suites, resource, key, --status or --stop, got ${a.pos[0]}`, `${ctx.m} hub --status`);
  const file = hubFile(env);
  const { running, silent } = await lookForServer(file);
  if (a.bool('status')) {
    if (silent) return silentStatus(ctx, silent);
    if (!running) {
      ctx.out('not running');
      return { running: false };
    }
    const roots = findBoards(patternsOf(env), env);
    const st = hubState(roots, new Map(), patternsOf(env), running.pid, new Map(), env);
    ctx.out(running.url);
    if (running.door) ctx.out(`door for other machines: ${running.door}${hubKey(env).key ? '' : ' · no key is set, so it refuses every request'}`);
    ctx.out(`holds ${plural(roots.length, 'board')}, drives ${st.machine.driven} · patterns in ${settingsFile(env)}`);
    ctx.out(st.machine.line);
    if (st.machine.seats.cap != null) ctx.out(st.machine.seats.text);
    for (const b of st.boards) ctx.out(`- ${b.name}: ${b.error ? `cannot be read: ${b.error}` : `${driveText(b)} · stands on ${b.stands.line}`}`);
    for (const x of st.machine.stale) ctx.out(`stale: ${x.boardName}: ${x.text}   → ${x.move}`);
    return { url: running.url, door: running.door ?? null, pid: running.pid, port: running.port, started: running.started, boards: roots.length, machine: st.machine, stands: st.boards.map((b) => ({ key: b.key, name: b.name, engine: b.engine, stands: b.stands })) };
  }
  if (a.bool('stop')) {
    if (silent) throw silentRefusal(ctx, 'hub', silent, file, 'hub --stop');
    if (!running) {
      fs.rmSync(file, { force: true });
      ctx.out('not running');
      return { running: false };
    }
    writeJson(stopFile(env), { pid: running.pid });
    stopPid(running.pid);
    fs.rmSync(file, { force: true });
    ctx.out(`stopped the hub at ${running.url}; every engine stays on in its record`);
    return { stopped: running.url };
  }
  if (running) {
    ctx.out(`the hub runs already: ${running.url}`);
    return { url: running.url, pid: running.pid, port: running.port, started: running.started };
  }
  const host = a.get('host') ?? '127.0.0.1';
  const raw = a.get('port') ?? readSettings(env).hub?.port ?? HUB_PORT;
  let port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(`--port is a number, got ${raw}`, ctx.retry(`--port ${HUB_PORT}`, { drop: ['port'] }));
  const shown = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host;
  const allowHosts = [...a.all('allow-host').map(String).filter(Boolean), shown];
  let syncEvery = SYNC_EVERY;
  if (a.has('sync-every')) {
    syncEvery = Number(a.get('sync-every'));
    if (!Number.isFinite(syncEvery) || syncEvery < 0) throw new UsageError(`--sync-every is a number of seconds, got ${a.get('sync-every')}`, ctx.retry(`--sync-every ${SYNC_EVERY}`, { drop: ['sync-every'] }));
  }
  const doorHost = a.has('door') ? String(a.get('door')).trim() : null;
  if (a.has('door') && !doorHost) throw new UsageError('--door takes the address the door for other machines listens on, such as 0.0.0.0', ctx.retry('--door 0.0.0.0', { drop: ['door'] }));
  if (a.has('door-port') && !doorHost) throw new UsageError('--door-port sets the port of the door, and --door opens it', ctx.retry('--door 0.0.0.0', { drop: ['door-port'] }));
  const rawDoor = a.get('door-port') ?? DOOR_PORT;
  const doorPort = Number(rawDoor);
  if (!Number.isInteger(doorPort) || doorPort < 0 || doorPort > 65535) throw new UsageError(`--door-port is a number, got ${rawDoor}`, ctx.retry(`--door-port ${DOOR_PORT}`, { drop: ['door-port'] }));
  const say = (l) => process.stdout.write(`${clockNow().toISOString().slice(11, 19)} ${l}\n`);
  const driver = makeDriver({ env, log: say });
  const hub = makeHub({ env, allowHosts, driver, syncEvery: syncEvery * 1000 });
  const { server, id } = hub;
  try {
    port = await listenFree(server, host, port);
  } catch (e) {
    server.close();
    const first = e.code === 'EADDRINUSE' ? await hubAt(port) : null;
    if (first) throw new Refusal(`another hub runs on port ${port}: ${first}`, `do: stop that one first, or ${ctx.retry('--port <another port>', { drop: ['port'] })}`);
    throw new Refusal(`cannot listen on ${host}:${port}: ${e.code ?? e.message}`, ctx.retry('--port <another port>', { drop: ['port'] }));
  }
  const url = `http://${shown}:${port}/`;
  let door = null;
  let doorUrl = null;
  if (doorHost) {
    door = makeDoor({ env }).server;
    try {
      const at = await listenFree(door, doorHost, doorPort);
      doorUrl = `http://${doorHost.includes(':') ? `[${doorHost}]` : doorHost}:${at}/`;
    } catch (e) {
      door.close();
      server.close();
      throw new Refusal(`cannot open the door for other machines on ${doorHost}:${doorPort}: ${e.code ?? e.message}`, ctx.retry('--door-port <another port>', { drop: ['door-port'] }));
    }
  }
  fs.mkdirSync(userDir(env), { recursive: true });
  writeJson(file, { pid: process.pid, port, url, ...(doorUrl ? { door: doorUrl } : {}), started: nowIso(), id, hub: true });
  process.stdout.write(`${url}\n`);
  if (doorUrl) process.stdout.write(`door for other machines: ${doorUrl}${hubKey(env).key ? '' : ` · no key is set, so it refuses every request until ${ctx.m} hub key --new`}\n`);
  if (!patternsOf(env).length) process.stdout.write(`no patterns yet: ${ctx.m} hub find add "<folder pattern>"\n`);
  driver.begin(url);
  driver.pass(hub.boards());
  const sweep = () => {
    for (const root of hub.boards()) {
      try {
        sweepLogs(root, rootCtx(root).board().config.get('log.days'));
      } catch (e) {
        say(`${path.basename(root)}: the logs were not cleared: ${e.message.split('\n')[0]}`);
      }
    }
  };
  sweep();
  const sweeps = setInterval(sweep, SWEEP_EVERY);
  const sender = makeLeadSender({ env, say: (root, l) => say(`${path.basename(root)}: ${l}`) });
  const sends = setInterval(() => sender.pass(hub.boards()), SCAN_EVERY);
  ctx.quiet = true;
  const ended = await new Promise((resolve) => {
    let stopping = false;
    const stop = (why) => {
      if (stopping) return;
      stopping = true;
      clearInterval(code);
      clearInterval(sends);
      clearInterval(sweeps);
      const cur = readJson(file, null);
      if (cur?.pid === process.pid) fs.rmSync(file, { force: true });
      server.closeAllConnections?.();
      door?.closeAllConnections?.();
      const closed = Promise.all([new Promise((r) => server.close(r)), door ? new Promise((r) => door.close(r)) : null]);
      const engines = Promise.race([driver.close(), new Promise((r) => setTimeout(r, 5000).unref())]);
      Promise.all([closed, engines]).then(() => resolve(why));
      // a restart listens on the same port, so it waits until the port is free
      if (why !== 'restart') setTimeout(() => resolve(why), 5000).unref();
    };
    const code = watchCode(hub.boards, say, driver.pause, () => stop('restart'), env);
    for (const sig of ['SIGINT', 'SIGTERM', ...(process.platform === 'win32' ? ['SIGBREAK'] : [])]) process.once(sig, () => stop('stop'));
  });
  if (ended !== 'restart') return null;
  if (env.MINIONS_HUB_RESTART === String(process.ppid)) {
    ctx.exitCode = RESTART;
    setTimeout(() => process.exit(RESTART), 2000).unref();
    return null;
  }
  return runRestarts(ctx, port, say);
}

