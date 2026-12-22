import path from 'node:path';
import { git, revParse, isAncestor, commonDir } from './git.mjs';
import { runCommand, CUT_OFF, notRunOf } from './runs.mjs';
import { checkingPending, runCheckingProbes, runWaitingProbes } from './probes.mjs';
import { fileCards } from './cmd-board.mjs';
import { sweepAt, whileChecking, targetOf, engineLands, landLock } from './batches.mjs';
import { whenText } from './config.mjs';
import { eventsMark } from './store.mjs';
import { cut, short, plural, LockHeld, dirLock, readJson, writeJson, nowIso } from './util.mjs';
import { FIX_PRIORITY } from './state.mjs';
import { sortRedTests, redTests, testCardSpecs, letHeldIn, checkCardNeeded, backingCards, unnamedLine } from './backing.mjs';
import { pushBranch } from './pushes.mjs';

const interval = (g) => typeof g.when === 'number';

export function gateText(g) {
  return `check ${g.name} (${whenText(g.when)})`;
}

// one entry for each commit the target landed at, the oldest first: a batch that brought no commit of its own shares another's
function landings(b, repo, after = 0) {
  const out = [];
  const landed = [...b.batches.values()].filter((x) => x.landed?.commit && x.landed.n > after && (x.repo ?? null) === (repo ?? null)).sort((x, y) => x.landed.n - y.landed.n);
  for (const x of landed) {
    const at = out.find((l) => l.commit === x.landed.commit);
    if (at) at.batches.push(x);
    else out.push({ commit: x.landed.commit, n: x.landed.n, batches: [x] });
  }
  return out;
}

function leftToLand(b, repo) {
  return b.openBatches().some(({ id }) => {
    const x = b.batches.get(id);
    return x.state === 'reported' && (x.repo ?? null) === (repo ?? null) && (x.result ?? 'merge') === 'merge' && !b.needsReview(x) && !b.batchHold(x);
  });
}

export function dueGates(b, repo) {
  const out = [];
  for (const g of b.config.gates()) {
    if (!interval(g)) continue;
    const since = landings(b, repo, b.lastGate(repo, g.name)?.n ?? 0);
    if (!since.length) continue;
    if (since.length >= g.when || !leftToLand(b, repo)) out.push({ ...g, since });
  }
  return out;
}

// a run its time limit stopped twice, or a probe its dev container kept from running, did not run: it is neither red nor green
const isRed = (run) => (run.exit !== 0 && !notRunOf(run)) || !!run.tampered;
const isNotRun = (run) => notRunOf(run) && !run.tampered;
const whyNotRun = (runs) => [...new Set(runs.map((r) => (r.exit === CUT_OFF ? 'stopped at its time limit' : r.waits ? "its dev container waits for the board's start" : 'its dev container could not be brought up')))].join(' and ');

function runCheck(ctx, name, dir, repo, ciBranch) {
  const chk = ctx.board().config.check(name);
  return runCommand(ctx, { check: name, cmd: chk.cmd, cwd: dir, where: 'target', repo, timeout: chk.timeout, exclusive: chk.exclusive, retries: chk.retries, set: ciBranch ? { [CI_BRANCH]: ciBranch } : undefined, ciBranch });
}

function runParts(ctx, g, parts, dir, repo) {
  const runs = [];
  const red = [];
  const notRun = [];
  let i = 0;
  while (i < parts.length && !ctx.halt?.stopped()) {
    const run = runCheck(ctx, parts[i], dir, repo);
    runs.push(run);
    i++;
    if (isRed(run)) red.push({ part: parts[i - 1], run });
    else if (isNotRun(run)) notRun.push({ part: parts[i - 1], run });
  }
  return { runs, red, notRun, cut: i < parts.length && !!ctx.halt?.stopped() };
}

function greenRun(b, g, part, r) {
  if (r.state !== 'done' || r.exit !== 0 || r.dirty || r.tampered || !r.commit || !['target', 'landing'].includes(r.where)) return false;
  return r.check === part && !r.probe && r.configured;
}

// the commits of the target after the last commit each part was seen green at, the oldest first; null when none of them was ever seen green there
function sinceGreen(b, g, parts, tip, repoDir) {
  const runs = [...b.runs.values()].reverse();
  let best = null;
  for (const part of parts) {
    const green = runs.find((r) => greenRun(b, g, part, r) && isAncestor(repoDir, r.commit, tip));
    if (!green) continue;
    const after = git(repoDir, ['rev-list', '--first-parent', '--reverse', `${green.commit}..${tip}`], { allowFail: true }).out.split('\n').filter(Boolean);
    if (!best || after.length > best.after.length) best = { run: green, after };
  }
  if (!best) return null;
  // a commit pushed straight to the target is a step of the halving too: left out, it blames the landing after it
  const byCommit = new Map(landings(b, g.repo ?? null).map((l) => [l.commit, l]));
  const list = best.after.map((c) => byCommit.get(c) ?? { commit: c, batches: [], n: null });
  if (!list.length || list[list.length - 1].commit !== tip) list.push({ commit: tip, batches: [], n: null });
  return { green: best.run, list };
}

function checkoutAt(dir, commit) {
  if (!git(dir, ['checkout', '-q', '-f', '--detach', commit], { allowFail: true }).ok) return false;
  git(dir, ['clean', '-fdq'], { allowFail: true });
  return true;
}

// a halving the engine stopped names no landing: it starts again with the sweep
const CUT = Symbol('cut');

// halving: the commit before the first landing is green, the last is red; each step runs the red parts in the middle
function halve(ctx, g, red, tip, dir, repo, repoDir) {
  const bound = sinceGreen(ctx.board(), { ...g, repo }, red.map((x) => x.part), tip, repoDir);
  if (!bound) return null;
  const { list } = bound;
  let lo = -1;
  let hi = list.length - 1;
  let atHi = red;
  let atLo = null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (!checkoutAt(dir, list[mid].commit)) break;
    const r = runParts(ctx, g, atHi.map((x) => x.part), dir, repo);
    if (r.cut) return CUT;
    // a step the time limit stopped tells nothing: it is neither a red landing nor a green one, so the halving ends at the last red
    if (r.notRun.length) break;
    if (r.red.length) {
      hi = mid;
      atHi = r.red;
    } else {
      lo = mid;
      atLo = r.runs;
    }
  }
  return { landing: list[hi], red: atHi, green: atLo?.[0] ?? bound.green, bound: bound.green };
}

// parts that broke at different landings: each halving names the first of them, and the parts still red after it are halved again
function hunt(ctx, g, red, tip, dir, repo, repoDir) {
  const out = [];
  let left = red;
  while (left.length) {
    const found = halve(ctx, g, left, tip, dir, repo, repoDir);
    if (found === CUT) return CUT;
    if (!found) {
      out.push({ found: null, red: left });
      break;
    }
    out.push({ found, red: found.red });
    const named = new Set(found.red.map((x) => x.part));
    left = left.filter((x) => !named.has(x.part));
  }
  return out;
}

function brokeText(landing, target) {
  return landing.batches.length ? `${landing.batches.map((x) => `B${x.no}`).join(' ')} landed` : `${short(landing.commit)} pushed straight to ${target}`;
}

// one card for each check that broke, or one for each of its red tests
function fileDefects(ctx, g, repo, how) {
  return defectsToFile(ctx.board(), ctx, g, repo, how).map(({ spec, part, card, test, common }) => {
    if (card) {
      letHeldIn(ctx, { test, card }, common);
      return { card, part, found: how.found, held: true };
    }
    const [res] = fileCards(ctx, [spec], { silent: true, titleLine: true });
    return { card: res.card, part, found: how.found };
  });
}

// the cards are written from the board in a call of its own
function defectsToFile(b, ctx, g, repo, { tip, found, red, since }) {
  const target = b.branchOf(repo);
  const named = found?.red ?? red;
  const landing = found?.landing ?? null;
  const cards = landing ? landing.batches.flatMap((x) => b.cardsOf(x.active)) : [];
  const since_ = landing ? ` since ${brokeText(landing, target)}` : '';
  const how = found
    ? `halving the landings since its last green run at ${short(found.bound.commit)} (R${found.bound.no}) found ${brokeText(found.landing, target)}${cards.length ? ` (cards ${cards.map((c) => c.no).join(' ')})` : ''}`
    : `no run of it is known green on ${target}, so no landing is named`;
  const head = `${gateText(g)} ran on ${target} at ${short(tip)} after ${plural(since, 'landing')} and found ${red.map((x) => x.part).join(' ')} red (${red.map((x) => `R${x.run.no}`).join(' ')})`;
  const tail = 'a red interval gate stops no landing: the other agents are told it is known and being fixed';
  const common = { fallback: true, class: null, kind: 'defect', area: null, tags: b.filedTagsOf(cards), after: [], caused_by: cards.map((c) => String(c.no)), repo: repo ?? undefined, top: true, done: false, priority: FIX_PRIORITY };
  const run = named[0].run;
  const sorted = sortRedTests(b, redTests(b, run, { repo }), { repo, check: g.name });
  const testCommon = { ...common, tags: b.filedTagsOf([...cards, ...sorted.named.flatMap((t) => backingCards(t.backers))]) };
  const tests = testCardSpecs(b, sorted.named, {
    repo, check: g.name, target, source: `${gateText(g)} ran on ${target} at ${short(tip)} (R${run.no})`, from: `R${run.no}`, common: testCommon,
  }).map((x) => ({ part: named[0], card: x.card ?? null, spec: x.spec ?? null, test: x.test, common: testCommon }));
  if (!checkCardNeeded(sorted)) return tests;
  return [{
    part: named[0],
    spec: {
      ...common, title: `Check ${g.name} is red on ${target}${since_}`, why: [head, `${how}${found ? `: green at the commit before it${found.green ? ` (R${found.green.no})` : ''}, red at ${short(found.landing.commit)} (R${run.no})` : ''}`, ...(sorted.unnamed.length ? [unnamedLine(sorted.unnamed, sorted.measured)] : []), tail].join('; '),
      criteria: [`[run:${g.name}] ${g.name} is green on ${target}`], probe: null, from: [`R${run.no}`, ...backingCards(sorted.measured).map((c) => String(c.no))],
    },
  }, ...tests];
}

// a check known red at a landing is known to the gate too, so it is not filed twice
function knownKeys(b, repo, g) {
  return new Map(b.knownRed(repo ?? null).filter((k) => k.check === g.name).map((k) => [k.check, k.card]));
}

// one sweep at a time per repository, none waited for; the landing lock is taken only to make and to end the sweep's folder (see sweepAt)
export function runGate(ctx, repo, g) {
  const repoDir = ctx.repoDir(repo, { quiet: true });
  if (!repoDir) return [];
  let release;
  try {
    release = dirLock(path.join(commonDir(repoDir), 'minions-sweep.lock'), { waitMs: 0, staleMs: null, pidCheck: true });
  } catch (e) {
    if (e instanceof LockHeld) return [];
    throw e;
  }
  try {
    return gateAt(ctx, repo, repoDir, g);
  } finally {
    release();
  }
}

// the probes a checking card waits on run in the target's own checkout, which a landing changes: they run under the landing lock, and wait for the next pass when a landing holds it
function underLandLock(ctx, repoDir, fn) {
  let release;
  try {
    release = landLock(ctx, repoDir, { waitMs: 0 });
  } catch (e) {
    if (e instanceof LockHeld) return [];
    throw e;
  }
  try {
    return fn();
  } finally {
    release();
  }
}

// a landing that holds the target holds every gate back to the next pass; the sweep itself then holds no landing
function landingHolds(ctx, repoDir) {
  let release;
  try {
    release = landLock(ctx, repoDir, { waitMs: 0 });
  } catch (e) {
    if (e instanceof LockHeld) return true;
    throw e;
  }
  release();
  return false;
}

// what a gate needs of the board, read in a call of its own: the sweep holds no board while its check runs
function gatePlan(ctx, repo, repoDir, g) {
  const b = ctx.board();
  const tip = revParse(repoDir, targetOf(b, repo).ref);
  if (!tip) return null;
  return { tip, loop: b.loop, target: b.branchOf(repo), since: g.since?.length ?? landings(b, repo, b.lastGate(repo, g.name)?.n ?? 0).length, parts: b.config.check(g.name) ? [g.name] : [] };
}

function gateAt(ctx, repo, repoDir, g) {
  if (landingHolds(ctx, repoDir)) return [];
  const plan = gatePlan(ctx, repo, repoDir, g);
  if (!plan) return [];
  const { tip, since, parts, target } = plan;
  const ev = { do: 'gate', gate: g.name, repo: repo ?? undefined, commit: tip, landings: since };
  if (!parts.length) {
    ctx.append([{ ...ev, state: 'green', runs: [] }]);
    return [];
  }
  const res = sweepAt(ctx, repoDir, `${plan.loop}-gate-${g.name}`, tip, (dir) => whileChecking(ctx, () => {
    const at = runParts(ctx, g, parts, dir, repo);
    if (at.cut) return { at, cut: true };
    const known = knownKeys(ctx.board(), repo, g);
    const fresh = at.red.filter((x) => !known.has(x.part));
    const hunted = fresh.length ? hunt(ctx, g, fresh, tip, dir, repo, repoDir) : [];
    if (hunted === CUT) return { at, cut: true };
    if (!hunted.length || !checkoutAt(dir, tip)) return { at, known, filed: [] };
    return { at, known, filed: hunted.flatMap((h) => fileDefects(ctx, g, repo, { tip, found: h.found, red: h.red, since })) };
  }));
  if (res.busy) return [];
  const lines = [...res.lines];
  if (!res.made) return [`${gateText(g)} did not run at ${short(tip)}: ${lines.join('; ')}`];
  const { at, known, filed, cut: halted } = res.value;
  const head = `${gateText(g)} at ${short(tip)} after ${plural(since, 'landing')}`;
  // nothing is recorded, so the gate is due again at the engine's next start
  if (halted) return [`${head}: stopped with the engine after ${at.runs.length} of ${plural(parts.length, 'check')}; it runs again once the engine starts`, ...lines];
  const stopped = at.notRun.map((x) => `${x.part} (R${x.run.no})`).join(' ');
  if (!at.red.length && !at.notRun.length) {
    ctx.append([{ ...ev, state: 'green', runs: at.runs.map((r) => r.id) }]);
    return [`${head}: green (R${at.runs[0].no})`, ...lines];
  }
  // a part its time limit stopped twice is neither green nor red: nothing is recorded, so the gate is due again at its next pass
  if (!at.red.length) return [`${head}: not run, ${whyNotRun(at.notRun.map((x) => x.run))}: ${stopped}`, ...lines];
  const stillKnown = at.red.filter((x) => known.has(x.part));
  const brokeBy = (f) => f.found?.landing.batches.map((x) => x.id) ?? [];
  ctx.append([{
    ...ev, state: 'red', runs: at.runs.map((r) => r.id), red: at.red.map((x) => x.part), known: stillKnown.map((x) => x.part), broke: [...new Set(filed.flatMap(brokeBy))],
    filed: filed.map((f) => ({ part: f.part.part, card: f.card.id, broke: brokeBy(f) })),
  }]);
  const out = [`${head}: RED ${at.red.map((x) => `${x.part} (R${x.run.no})`).join(' ')}`];
  if (at.notRun.length) out.push(`not run, ${whyNotRun(at.notRun.map((x) => x.run))}: ${stopped}`);
  if (stillKnown.length) out.push(`known and being fixed: ${stillKnown.map((x) => `${x.part} by card ${known.get(x.part).no}`).join(', ')}`);
  for (const f of filed) out.push(`${f.found ? `${brokeText(f.found.landing, target)} and broke ${f.part.part}` : `no green run of ${f.part.part} is known`}: ${f.held ? `card ${f.card.no} holds ${f.card.redTest ? `its test "${cut(f.card.redTest.test, 80)}"` : 'it'} already` : `filed card ${f.card.no}${f.card.redTest ? ` for its test "${cut(f.card.redTest.test, 80)}"` : ''} at the top of Ready`}; landings go on`);
  return [...out, ...lines];
}

export function runDueGates(ctx, repo) {
  const out = [];
  for (const g of dueGates(ctx.board(), repo)) out.push(...runGate(ctx, repo, g));
  return out;
}

// the variable that tells a check run after a CI result the branch that CI ran for
const CI_BRANCH = 'MINIONS_CI_BRANCH';

// the checks that checks.<name>.ci marks as reading the CI result of the push branch: each runs once after every green or red result of it, whatever its when says
export function ciChecks(b) {
  return b.config.checks().filter((c) => c.ci).map((c) => c.name);
}

// the newest green or red CI result of the branch, when no run of the check that reads it came after that result; a re-run of the same commit that ends again is a new result
export function ciCheckOwed(b, repo, check) {
  if (!b.config.check(check)?.ci) return null;
  const branch = pushBranch(b, repo);
  if (!branch) return null;
  const last = b.events.findLast((e) => e.do === 'ci' && (e.state === 'green' || e.state === 'red') && (e.repo ?? null) === (repo ?? null) && e.branch === branch);
  if (!last) return null;
  const read = b.runsOfCheck(check).some((r) => r.commit === last.commit && (r.repo ?? null) === (repo ?? null) && r.n > last.n);
  return read ? null : last;
}

export function ciChecksOwed(b, repo) {
  return ciChecks(b).filter((check) => ciCheckOwed(b, repo, check));
}

// a check that reads a CI result runs in a folder at the commit the CI ran on, told the branch that CI ran for, since the same commit can have a run of its own on another branch; a red CI files its defects in the CI reading itself, so this run files none
export function runCiCheck(ctx, repo) {
  const b = ctx.board();
  if (ctx.halt?.stopped()) return [];
  return ciChecksOwed(b, repo).flatMap((check) => runOwedCiCheck(ctx, b, repo, check));
}

function runOwedCiCheck(ctx, b, repo, check) {
  const owed = ciCheckOwed(b, repo, check);
  if (!owed) return [];
  const repoDir = ctx.repoDir(repo, { quiet: true });
  if (!repoDir || landingHolds(ctx, repoDir)) return [];
  const made = sweepAt(ctx, repoDir, `${b.loop}-ci-${check}`, owed.commit, (dir) => whileChecking(ctx, () => runCheck(ctx, check, dir, repo, owed.branch)));
  if (made.busy) return [];
  const head = `check ${check} at ${short(owed.commit)}, after its CI run ended ${owed.state}`;
  if (!made.made) return [`${head} did not run: ${made.lines.join('; ')}`];
  return [`${head}: ${made.value.exit === 0 ? 'green' : 'red'} (R${made.value.no})`, ...made.lines];
}

const CHECKING_LOOK = 'checking-probes.json';
// one mark per repository: the events mark at the last pass that looked at its checking probes
const lookKey = (repo) => repo ?? '';
const checkingLooks = (ctx) => readJson(ctx.local(CHECKING_LOOK), null)?.marks ?? {};
const checkingLook = (ctx, repo) => checkingLooks(ctx)[lookKey(repo)] ?? null;

export function checkingProbesDue(ctx, b, repos) {
  const mark = eventsMark(ctx.root);
  return repos.some((repo) => checkingPending(b, repo).length && mark !== checkingLook(ctx, repo));
}

// a pass marks every repository it looked at with the mark taken after its runs, so the events the runs write do not count as a change that calls for another pass
export function checkingProbesRun(ctx, repos) {
  const before = eventsMark(ctx.root);
  const due = repos.filter((repo) => checkingPending(ctx.board(), repo).length && checkingLook(ctx, repo) !== before);
  if (!due.length) return [];
  const lines = [];
  const looked = new Set(repos.filter((repo) => !due.includes(repo)));
  for (const repo of due) {
    const repoDir = ctx.repoDir(repo, { quiet: true });
    if (!repoDir) continue;
    let got = null;
    underLandLock(ctx, repoDir, () => {
      got = runCheckingProbes(ctx, repo);
    });
    if (got === null) continue;
    lines.push(...got);
    looked.add(repo);
  }
  const after = eventsMark(ctx.root);
  const marks = checkingLooks(ctx);
  for (const repo of looked) marks[lookKey(repo)] = after;
  writeJson(ctx.local(CHECKING_LOOK), { marks, at: nowIso() });
  return lines;
}

// a landing made by a command: the engine, when it lands here, runs the due gates and the probes of checking cards itself
export function gatesAfter(ctx, repo) {
  if (engineLands(ctx, repo ?? null)) return [];
  const out = runDueGates(ctx, repo);
  const repoDir = leftToLand(ctx.board(), repo) ? null : ctx.repoDir(repo, { quiet: true });
  if (repoDir) out.push(...underLandLock(ctx, repoDir, () => runWaitingProbes(ctx, (c) => (c.repo ?? null) === (repo ?? null))));
  return out;
}

// a check red on the target by itself, found by a gate or at a landing, for every agent that does not carry its card; without a repository, every repository's
export function knownRedLines(b, cards, repo) {
  const own = new Set(cards.map((c) => c.id));
  const out = [];
  for (const k of b.knownRed(repo === undefined ? undefined : repo ?? null)) {
    if (own.has(k.card.id)) continue;
    const p = k.probe ? b.probes.get(k.probe) : null;
    const name = k.probe ? (p ? `probe P${p.no}` : 'a probe') : `check ${k.check}`;
    const since = k.broke.length ? ` since ${k.broke.map((id) => `B${b.batches.get(id)?.no}`).join(' ')} landed` : k.gate || !k.commit ? '' : ` since ${short(k.commit)}`;
    out.push(`${name} is red on ${b.branchOf(k.repo)}${since}: card ${k.card.no} fixes it. What it fails on ${b.branchOf(k.repo)} is not yours: it is not charged to you and not filed again; a test in it that fails with your work and not on ${b.branchOf(k.repo)} is yours.`);
  }
  return out;
}
