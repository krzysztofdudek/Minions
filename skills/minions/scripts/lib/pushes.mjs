import path from 'node:path';
import { spawnSync } from './spawns.mjs';
import { git, remoteGit, revParse, isAncestor, commitInfo } from './git.mjs';
import { launchSpec } from './runners.mjs';
import { fileCards } from './cmd-board.mjs';
import { realMs, clockMs } from './clock.mjs';
import { cut, short, plural, processCache } from './util.mjs';
import { compareNos } from './ids.mjs';

const triedAt = processCache();
const polledAt = processCache();
const heldAt = processCache();
const saidHeld = processCache();
const POLL_MS = 60 * 1000;
// GitHub lists the run of a push some seconds after the push
const LISTED_MS = 2 * 60 * 1000;
const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);
const PASSED = new Set(['success', 'neutral', 'skipped']);
const MOST_TESTS = 20;
const ENDED_AS = new Map([['action_required', 'waiting for approval']]);
const MOST_FOLLOWED = 5;
// GitHub cancels a job it never gave a machine before any of its steps ran: no code of the repository failed in it
const unstartedJob = (j) => j.conclusion === 'cancelled' && !(j.steps ?? []).length;

const keyOf = (repo) => repo ?? '';
const firstLine = (r) => cut(String(r.err || r.out || r.error?.message || '').trim().split('\n')[0] ?? '', 200);

export function pushBranch(b, repo = null) {
  return b.config.deliverOf(repo) === 'pr' ? null : b.config.pushBranchOf(repo);
}

// a tip of the target the record does not show pushed to the branch, or whose last push failed: pushTarget has work for it
export function unpushed(b, repo, tip) {
  const branch = pushBranch(b, repo);
  if (!branch || !tip) return false;
  const last = b.pushes.get(keyOf(repo));
  return !(last && last.commit === tip && last.branch === branch && last.remote === b.config.get('deliver.remote') && last.state !== 'failed');
}

function remoteSha(b, dir, remote, branch) {
  const r = remoteGit(b, dir, ['ls-remote', remote, `refs/heads/${branch}`]);
  return r.ok ? r.out.split(/\s/)[0] || null : null;
}

// a non-fast-forward is refused by the remote itself: the push is never forced
function refusedPush(r) {
  return /^!\s.*\[(?:rejected|remote rejected)\].*\((?:non-fast-forward|fetch first|stale info)\)/m.test(r.out) || /\[rejected\]/.test(r.err);
}

export function pushTarget(ctx, repo, { pause }) {
  const b = ctx.board();
  const branch = pushBranch(b, repo);
  const target = b.branchOf(repo);
  const dir = ctx.repoDir(repo, { quiet: true });
  if (!branch || !target || !dir) return null;
  const tip = revParse(dir, `refs/heads/${target}`);
  if (!tip) return null;
  const remote = b.config.get('deliver.remote');
  const last = b.pushes.get(keyOf(repo));
  const same = last && last.commit === tip && last.branch === branch && last.remote === remote;
  if (same && last.state !== 'failed') return null;
  const tryKey = `${ctx.root}\0${keyOf(repo)}\0${tip}\0${branch}`;
  if (triedAt.has(tryKey) && realMs() - triedAt.get(tryKey) < pause * 60 * 1000) return null;
  triedAt.set(tryKey, realMs());
  const record = (state, extra = {}) => {
    if (same && last.state === state && last.said === (extra.said ?? null)) return null;
    ctx.append([{ do: 'push', repo: repo ?? undefined, remote, branch, target, commit: tip, state, ...extra }]);
    return state;
  };
  if (!git(dir, ['remote', 'get-url', remote], { allowFail: true }).ok) {
    return record('failed', { said: `there is no remote ${remote} in ${dir}` }) && { state: 'failed', line: `${target} not pushed: there is no remote ${remote} in ${dir}` };
  }
  const run = heldBy(ctx, repo, dir, branch);
  if (run) {
    triedAt.delete(tryKey);
    noteHold(ctx, repo, tip, run.unanswered ?? null);
    const sayKey = `${ctx.root}\0${keyOf(repo)}\0${tip}\0${run.commit ?? ''}`;
    if (saidHeld.has(sayKey)) return null;
    saidHeld.set(sayKey, realMs());
    if (run.unanswered) return { state: 'held', line: `${target} at ${short(tip)} held back from ${remote}/${branch}: GitHub cannot say whether the CI run of ${run.commit ? short(run.commit) : 'an earlier push'} ended (${run.unanswered}); the push comes once it answers` };
    return { state: 'held', line: `${target} at ${short(tip)} waits for the CI run of ${run.commit ? short(run.commit) : 'an earlier push'} on ${remote}/${branch} to end: the push after it carries every landing made meanwhile` };
  }
  const r = remoteGit(b, dir, ['push', '--porcelain', remote, `${tip}:refs/heads/${branch}`]);
  if (r.ok) {
    record('pushed');
    return { state: 'pushed', line: `${target} at ${short(tip)} pushed to ${remote}/${branch}` };
  }
  if (refusedPush(r)) {
    const theirs = remoteSha(b, dir, remote, branch);
    record('refused', { theirs: theirs ?? undefined });
    return { state: 'refused', theirs, remote, branch, target, tip, line: `${target} at ${short(tip)} not pushed: ${remote}/${branch}${theirs ? ` at ${short(theirs)}` : ''} holds commits ${target} lacks, and the engine never forces a push` };
  }
  const said = firstLine(r);
  return record('failed', { said }) && { state: 'failed', line: `${target} not pushed to ${remote}/${branch}: ${said}` };
}

// recorded when a hold for gh that cannot answer begins, changes or ends, so that health shows it from the record
function noteHold(ctx, repo, tip, said) {
  const b = ctx.board();
  const h = b.pushHolds.get(keyOf(repo));
  const open = h?.said && h.n > (b.pushes.get(keyOf(repo))?.n ?? 0) ? h : null;
  if (said ? open?.said === said : !open) return;
  ctx.append([{ do: 'push.held', repo: repo ?? undefined, commit: tip, said: said ?? undefined }]);
}

function lastPushed(b, repo, branch) {
  return b.events.findLast((e) => e.do === 'push' && e.state === 'pushed' && (e.repo ?? null) === (repo ?? null) && e.branch === branch) ?? null;
}

// The branch has one CI run going at a time: while a run of it has not ended, the next push waits, and then carries every landing made meanwhile.
// A push cancels the older run of the branch (ci.yml), so while gh is there but cannot answer, the push waits until the CI of the last push has a green or red result. Without gh, nothing waits, and the engine does not follow the CI.
function heldBy(ctx, repo, dir, branch) {
  const b = ctx.board();
  const last = lastPushed(b, repo, branch);
  const key = `${ctx.root}\0${keyOf(repo)}\0${branch}`;
  const mark = `${b.cis.get(keyOf(repo))?.n ?? 0}\0${last?.n ?? 0}`;
  const kept = heldAt.get(key);
  if (kept && kept.mark === mark && realMs() - kept.at < POLL_MS) return kept.run;
  const ifUnanswered = last && !endedCommits(b, repo, branch).has(last.commit) ? { commit: kept?.run?.commit ?? last.commit } : null;
  const run = unfinishedRun(ctx, dir, branch, last, ifUnanswered);
  heldAt.set(key, { mark, at: realMs(), run });
  return run;
}

function unfinishedRun(ctx, dir, branch, last, ifUnanswered) {
  const list = gh(ctx, dir, ['run', 'list', '--branch', branch, '--json', 'databaseId,headSha,status', '--limit', '20']);
  if (list.missing) return null;
  const runs = list.ok ? parseJson(list.out) : null;
  if (!Array.isArray(runs)) return ifUnanswered && { ...ifUnanswered, unanswered: list.ok ? 'gh run list answered something the tool does not read' : `gh run list ended with an error: ${cut(list.err.split('\n')[0] ?? '', 160)}` };
  const going = runs.find((r) => r.status !== 'completed');
  if (going) return { commit: going.headSha ?? null };
  // a branch whose pushes start runs: the run of the last push is not listed yet
  const fresh = last && clockMs() - Date.parse(last.at) < LISTED_MS;
  if (fresh && runs.length && !runs.some((r) => r.headSha === last.commit)) return { commit: last.commit };
  return null;
}

export function pushRefusedQuestion({ remote, branch, target }) {
  return {
    text: `The copy of the main line of work on GitHub (${remote}/${branch}) holds changes this one lacks, so pushing after landings stopped: set it straight by hand, or stop pushing?`,
    context: `After landings, once the tests of the push before have ended, the tool pushes ${target} there, so that the tests on the other systems run on it. Someone added something there that is not here, and the tool never overwrites anything there.`,
    options: [
      { choice: 'set it straight by hand', leads: 'you or a helper make it hold only what is here, and the next landing is pushed again' },
      { choice: 'stop pushing', leads: 'nothing goes to GitHub after a landing until you name a place again' },
    ],
    recommend: 1,
    because: 'until then the tests on the other systems do not see new work',
  };
}

function gh(ctx, dir, args) {
  const env = { ...process.env, ...ctx.env };
  const launch = launchSpec(['gh', ...args], env);
  const r = spawnSync(launch.argv[0], launch.argv.slice(1), { cwd: dir, env, encoding: 'utf8', timeout: 60000, windowsHide: true, windowsVerbatimArguments: launch.verbatim, maxBuffer: 64 * 1024 * 1024 });
  return { ok: !r.error && r.status === 0, out: r.stdout ?? '', err: String(r.stderr || r.error?.message || '').trim(), missing: r.error?.code === 'ENOENT' };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const LOG_PREFIX = /^[^\t]*\t[^\t]*\t(?:﻿)?\d{4}-\d\d-\d\dT[\d:.]+Z ?/;
const TEST_LINES = [
  /^\s*not ok \d+ - (.+?)\s*(?:#.*)?$/,
  /^\s*✖ (.+?)(?: \(\d+(?:\.\d+)?m?s\))?\s*$/,
  /^\s*(?:FAIL|FAILED)[:\s]+(.+?)\s*$/,
];

export function failedTests(log) {
  const out = [];
  for (const raw of String(log).split(/\r?\n/)) {
    const line = raw.replace(LOG_PREFIX, '');
    for (const re of TEST_LINES) {
      const m = re.exec(line);
      if (!m) continue;
      const name = m[1].trim();
      if (name && !/^failing tests:?$/i.test(name) && !out.includes(name)) out.push(name);
      break;
    }
    if (out.length >= MOST_TESTS) break;
  }
  return out;
}

const FILE_LINES = [/^\s*test at (.+?):\d+:\d+\s*$/, /^\s*location: '(.+?):\d+:\d+'\s*$/];

// the test files of the failing tests: node's spec reporter names each as "test at <file>:<line>:<column>", its tap reporter as "location: '<file>:…'"
export function failedTestFiles(log) {
  const out = [];
  for (const raw of String(log).split(/\r?\n/)) {
    const line = raw.replace(LOG_PREFIX, '');
    for (const re of FILE_LINES) {
      const m = re.exec(line);
      if (!m) continue;
      const file = m[1].trim().replace(/^file:\/\//, '').replaceAll('\\', '/');
      if (file && !out.includes(file)) out.push(file);
      break;
    }
  }
  return out;
}

// the landings a push carried: those after the push before it, up to its commit
function groupOf(b, dir, repo, push) {
  const before = b.events.findLast((e) => e.do === 'push' && e.state === 'pushed' && (e.repo ?? null) === (repo ?? null) && e.branch === push.branch && e.n < push.n && e.commit !== push.commit);
  return [...b.batches.values()]
    .filter((x) => x.landed?.commit && (x.repo ?? null) === (repo ?? null) && x.landed.n < push.n && x.landed.n > (before?.n ?? 0) && isAncestor(dir, x.landed.commit, push.commit))
    .sort((x, y) => x.landed.n - y.landed.n);
}

// a landing's merge against the target's tip before it, or the batch's own commits from where they left the target
function changedBy(dir, x) {
  const info = commitInfo(dir, x.landed.commit);
  if (!info?.parents.length) return [];
  const range = x.landed.from ? [x.landed.from, x.landed.commit] : info.parents.length > 1 || !x.base ? [info.parents[0], x.landed.commit] : [`${x.base}...${x.landed.commit}`];
  const r = git(dir, ['diff', '--name-only', ...range], { allowFail: true });
  return r.ok ? r.out.split('\n').filter(Boolean) : [];
}

const IMPORTS = [/\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/g, /\bimport\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g, /\brequire\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]/g];
const MODULE_EXTS = ['', '.mjs', '.js', '.cjs', '.ts', '.mts'];

// how far each file of the commit is from a test file through its relative imports: the test file itself 0, what it imports 1, and so on
function reachOf(read, tracked, test) {
  const depth = new Map([[test, 0]]);
  let wave = [test];
  for (let d = 1; wave.length; d++) {
    const next = [];
    for (const f of wave) {
      const text = read(f);
      for (const re of IMPORTS) {
        for (const m of text.matchAll(re)) {
          const base = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1]));
          const hit = MODULE_EXTS.map((x) => base + x).find((c) => tracked.has(c));
          if (hit && !depth.has(hit)) {
            depth.set(hit, d);
            next.push(hit);
          }
        }
      }
    }
    wave = next;
  }
  return depth;
}

// the landing whose changed files the failing tests reach closest, by their imports, when one stands out
function culpritOf(dir, commit, group, files) {
  if (!files.length || !group.length) return { named: null, reached: [] };
  const ls = git(dir, ['ls-tree', '-r', '--name-only', commit], { allowFail: true });
  if (!ls.ok) return { named: null, reached: [] };
  const tracked = new Set(ls.out.split('\n').filter(Boolean));
  const tests = [...new Set(files.map((f) => [...tracked].filter((t) => f === t || f.endsWith(`/${t}`)).sort((x, y) => y.length - x.length)[0]).filter(Boolean))].slice(0, MOST_TESTS);
  const texts = new Map();
  const read = (f) => {
    if (!texts.has(f)) texts.set(f, git(dir, ['show', `${commit}:${f}`], { allowFail: true }).out ?? '');
    return texts.get(f);
  };
  const reaches = tests.map((t) => reachOf(read, tracked, t));
  const scored = group.map((x) => {
    const changed = changedBy(dir, x);
    let level = Infinity;
    let count = 0;
    for (const reach of reaches) {
      const d = Math.min(...changed.map((f) => reach.get(f) ?? Infinity));
      if (d < level) [level, count] = [d, 1];
      else if (d === level && d < Infinity) count++;
    }
    return { x, changed: changed.filter((f) => reaches.some((r) => r.get(f) === level)), level, count };
  }).filter((s) => s.level < Infinity).sort((p, q) => p.level - q.level || q.count - p.count);
  const [first, second] = scored;
  const named = first && (!second || first.level < second.level || first.count > second.count) ? first : null;
  return { named, reached: scored };
}

function cardsLandedBy(b, x) {
  return [...b.cards.values()].filter((c) => c.landed?.batch === x.id).sort(compareNos);
}

function landingName(b, x) {
  const nos = cardsLandedBy(b, x).map((c) => c.no);
  return `B${x.no}${nos.length ? ` (${nos.length === 1 ? 'card' : 'cards'} ${nos.join(', ')})` : ''}`;
}

function landedSinceGreen(b, repo, push) {
  const green = b.events.findLast((e) => e.do === 'ci' && e.state === 'green' && (e.repo ?? null) === (repo ?? null) && e.branch === push.branch)?.n ?? 0;
  return [...b.cards.values()].filter((c) => c.landed && c.landed.n > green && c.landed.n < push.n && (b.batches.get(c.landed.batch)?.repo ?? null) === (repo ?? null)).sort((x, y) => x.no - y.no);
}

function testsNamed(b, repo) {
  const named = new Map();
  for (const e of b.events) {
    if (e.do !== 'ci' || e.state !== 'red' || !e.card || (e.repo ?? null) !== (repo ?? null)) continue;
    named.set(e.card, new Set([...(named.get(e.card) ?? []), ...(e.tests ?? [])]));
  }
  return named;
}

// A red run of a commit that lacks the landed repair of a card belongs to that card; card 687 files a new one only for a commit that has the repair.
function repairMissing(card, dir, commit) {
  return !!dir && !!card.landed?.commit && !isAncestor(dir, card.landed.commit, commit);
}

// the shard is the last part of a job's name: another shard of the same job is the same job for a defect
const jobKey = (job) => String(job).replace(/,\s*\d+\/\d+\s*\)$/, ')');

// The jobs each open defect was filed for, read from the red runs it holds.
function jobsNamed(b, repo) {
  const named = new Map();
  for (const e of b.events) {
    if (e.do !== 'ci' || e.state !== 'red' || !e.card || (e.repo ?? null) !== (repo ?? null)) continue;
    named.set(e.card, new Set([...(named.get(e.card) ?? []), ...(e.jobs ?? []).map(jobKey)]));
  }
  return named;
}

function fileDefect(ctx, repo, push, failed) {
  const b = ctx.board();
  const dir = ctx.repoDir(repo, { quiet: true });
  const jobs = [...new Set(failed.flatMap((f) => f.jobs))];
  const tests = [...new Set(failed.flatMap((f) => f.tests))];
  const runs = failed.map((f) => `${f.name}${f.url ? ` (${f.url})` : ''}`).join('; ');
  const open = [...b.cards.values()].filter((c) => !['done', 'dropped', 'parked', 'checking'].includes(b.column(c)) && (c.repo ?? null) === (repo ?? null));
  const named = testsNamed(b, repo);
  const holds = (c) => tests.filter((t) => named.get(c.id)?.has(t));
  const repaired = [...b.cards.values()].filter((c) => (c.repo ?? null) === (repo ?? null) && ['done', 'checking', 'parked'].includes(b.column(c)) && holds(c).length && repairMissing(c, dir, push.commit));
  const holders = [...open, ...repaired].filter((c) => holds(c).length).sort((x, y) => holds(y).length - holds(x).length || compareNos(x, y));
  const fresh = tests.filter((t) => !holders.some((c) => holds(c).includes(t)));
  if (tests.length && !fresh.length) {
    const [card] = holders;
    const line = `the CI run of ${push.target} at ${short(push.commit)}, pushed to ${push.remote}/${push.branch}, failed on tests this defect already names: ${runs}`;
    ctx.append([{ do: 'card.edit', card: card.id, set: { why: [card.why, line].filter(Boolean).join('. ') } }]);
    return { card, again: true };
  }
  const jobNamed = jobsNamed(b, repo);
  const holdsJobs = (c) => jobs.filter((j) => jobNamed.get(c.id)?.has(jobKey(j)));
  const jobOpen = [...b.cards.values()].filter((c) => !['done', 'dropped', 'parked'].includes(b.column(c)) && (c.repo ?? null) === (repo ?? null));
  const jobHolders = jobOpen.filter((c) => holdsJobs(c).length).sort((x, y) => holdsJobs(y).length - holdsJobs(x).length || compareNos(x, y));
  if (jobs.length && jobs.every((j) => jobHolders.some((c) => holdsJobs(c).includes(j)))) {
    const [card] = jobHolders;
    const line = `the CI run of ${push.target} at ${short(push.commit)}, pushed to ${push.remote}/${push.branch}, failed on jobs this defect already names: ${runs}`;
    ctx.append([{ do: 'card.edit', card: card.id, set: { why: [card.why, line].filter(Boolean).join('. ') } }]);
    return { card, again: true };
  }
  const what = cut(jobs.length ? jobs.join(', ') : failed.map((f) => f.name).join(', '), 120);
  const same = open.find((c) => c.title === `CI fails on ${push.branch}: ${what}`);
  if (same && !tests.length) return { card: same, again: true };
  const title = same ? `CI fails on ${push.branch}: ${cut(fresh.join(', '), 120)}` : `CI fails on ${push.branch}: ${what}`;
  const why = [
    `the CI run of ${push.target} at ${short(push.commit)}, pushed to ${push.remote}/${push.branch}, failed: ${runs}`,
    jobs.length ? `failing jobs: ${jobs.join(', ')}` : null,
    tests.length ? `failing tests: ${tests.join('; ')}` : 'no failing test was named in the log: read the failed steps of the jobs',
  ].filter(Boolean).join('. ');
  const group = dir ? groupOf(b, dir, repo, push) : [];
  const { named: culprit, reached } = dir ? culpritOf(dir, push.commit, group, [...new Set(failed.flatMap((f) => f.files ?? []))]) : { named: null, reached: [] };
  const groupLines = [
    group.length ? `the landings this push carried: ${cut(group.map((x) => landingName(b, x)).join(', '), 400)}` : null,
    culprit ? `the failing tests reach what ${landingName(b, culprit.x)} changed: ${cut(culprit.changed.join(', '), 200)}` : reached.length > 1 ? `the failing tests reach what more than one landing changed: ${reached.map((s) => `B${s.x.no}`).join(', ')}` : null,
  ].filter(Boolean);
  const landed = landedSinceGreen(b, repo, push);
  const blamed = culprit ? cardsLandedBy(b, culprit.x) : [];
  const [res] = fileCards(ctx, [{
    title, why: [why, ...groupLines].join('. '), criteria: [], fallback: true, probe: null, class: null, kind: 'defect', area: null, tags: b.releaseTagsOf(landed), after: [], caused_by: (blamed.length ? blamed : landed).map((c) => String(c.no)), repo: repo ?? undefined,
  }], { silent: true, plainByLead: true });
  return { card: res.card, again: false };
}

function endedAs(runs, failed) {
  const named = (r) => {
    const f = failed.find((x) => x.id === r.databaseId);
    if (f?.onlyUnstarted) return `GitHub could not start ${plural(f.unstarted.length, 'job')}: ${cut(f.unstarted.join(', '), 160)}`;
    return ENDED_AS.get(r.conclusion) ?? r.conclusion;
  };
  return [...new Set(runs.filter((r) => !PASSED.has(r.conclusion)).map(named).filter(Boolean))].join(', ') || null;
}

function pushesToFollow(b, repo, branch) {
  const pushed = b.events.filter((e) => e.do === 'push' && e.state === 'pushed' && (e.repo ?? null) === (repo ?? null) && e.branch === branch).sort((x, y) => y.n - x.n);
  return pushed.filter((p, i) => pushed.findIndex((q) => q.commit === p.commit) === i);
}

// 'ended' is not sealed: a run started again for the same commit can still pass or fail
function endedCommits(b, repo, branch) {
  return new Set(b.events.filter((e) => e.do === 'ci' && (e.state === 'green' || e.state === 'red') && (e.repo ?? null) === (repo ?? null) && e.branch === branch).map((e) => e.commit));
}

// GitHub's limit is per account, so the rounds of one engine share one allowance of questions a minute for each repository
function askedWithin(root, repo) {
  const prefix = `${root}\0${keyOf(repo)}\0`;
  const now = realMs();
  let asked = 0;
  for (const [key, at] of polledAt) if (key.startsWith(prefix) && now - at < POLL_MS) asked++;
  return asked;
}

export function followCi(ctx, repo) {
  const b = ctx.board();
  const branch = pushBranch(b, repo);
  const dir = branch ? ctx.repoDir(repo, { quiet: true }) : null;
  if (!dir) return null;
  const ended = endedCommits(b, repo, branch);
  const seen = b.cis.get(keyOf(repo));
  const record = (push, ev) => {
    const [e] = ctx.append([{ do: 'ci', repo: repo ?? undefined, commit: push.commit, branch: push.branch, ...ev }]);
    return e;
  };
  const blind = (push, said) => {
    if (seen?.state === 'blind' && seen.said === said) return null;
    record(push, { state: 'blind', said });
    return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} not followed: ${said}`;
  };
  const unread = [];
  for (const push of pushesToFollow(b, repo, branch)) {
    if (ended.has(push.commit)) break;
    unread.push(push);
  }
  // the oldest push without a result is never passed over for a newer one, or a run that ends last is never read; the others take the rest, least recently asked first, the older first among those never asked
  const oldest = unread.at(-1);
  const pollKeyOf = (push) => `${ctx.root}\0${keyOf(repo)}\0${push.commit}`;
  const gated = (push) => polledAt.has(pollKeyOf(push)) && realMs() - polledAt.get(pollKeyOf(push)) < POLL_MS;
  const turns = unread.slice(0, -1).reverse().sort((x, y) => (polledAt.get(pollKeyOf(x)) ?? 0) - (polledAt.get(pollKeyOf(y)) ?? 0));
  const room = MOST_FOLLOWED - askedWithin(ctx.root, repo);
  const chosen = new Set();
  if (oldest && !gated(oldest) && room > 0) chosen.add(oldest);
  for (const push of turns) {
    if (chosen.size >= room) break;
    if (!gated(push)) chosen.add(push);
  }
  for (const push of unread) {
    if (!chosen.has(push)) continue;
    polledAt.set(pollKeyOf(push), realMs());
    const list = gh(ctx, dir, ['run', 'list', '--commit', push.commit, '--json', 'databaseId,name,workflowName,status,conclusion,url', '--limit', '50']);
    if (list.missing) return blind(push, 'gh is not installed on this machine');
    if (!list.ok) return blind(push, `gh run list ended with an error: ${cut(list.err.split('\n')[0] ?? '', 160)}`);
    const runs = parseJson(list.out);
    if (!Array.isArray(runs)) return blind(push, 'gh run list answered something the tool does not read');
    if (runs.some((r) => r.status !== 'completed')) continue;
    if (!runs.length) continue;
    const failed = runs.filter((r) => FAILED.has(r.conclusion)).map((r) => {
      const view = gh(ctx, dir, ['run', 'view', String(r.databaseId), '--json', 'jobs']);
      const all = parseJson(view.out)?.jobs ?? [];
      const jobs = all.filter((j) => FAILED.has(j.conclusion)).map((j) => String(j.name));
      const unstarted = all.filter(unstartedJob).map((j) => String(j.name));
      const log = gh(ctx, dir, ['run', 'view', String(r.databaseId), '--log-failed']);
      const tests = failedTests(log.out);
      return { id: r.databaseId, name: String(r.workflowName || r.name || r.databaseId), url: r.url ?? null, jobs, tests, files: failedTestFiles(log.out), unstarted, onlyUnstarted: !jobs.length && !tests.length && unstarted.length > 0 };
    });
    const shown = runs.map((r) => ({ id: r.databaseId, name: String(r.workflowName || r.name || r.databaseId), conclusion: r.conclusion, url: r.url ?? undefined }));
    const red = failed.filter((f) => !f.onlyUnstarted);
    if (!red.length) {
      if (runs.every((r) => PASSED.has(r.conclusion))) {
        record(push, { state: 'green', runs: shown });
        return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} is green: ${plural(runs.length, 'run')}`;
      }
      const how = endedAs(runs, failed);
      const last = b.events.findLast((e) => e.do === 'ci' && e.commit === push.commit && (e.repo ?? null) === (repo ?? null) && e.branch === branch);
      if (last?.state === 'ended' && last.said === how) continue;
      record(push, { state: 'ended', runs: shown, said: how });
      return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} ended without a result${how ? `: ${how}` : ''}`;
    }
    const { card, again } = fileDefect(ctx, repo, push, red);
    record(push, { state: 'red', runs: shown, jobs: [...new Set(red.flatMap((f) => f.jobs))], tests: [...new Set(red.flatMap((f) => f.tests))], card: card.id });
    return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} is red: ${again ? `card ${card.no} holds it already` : `filed card ${card.no}: ${card.title}`}`;
  }
  return null;
}

export function pushHealth(b, m) {
  const branch = pushBranch(b);
  if (!branch) return null;
  const remote = b.config.get('deliver.remote');
  const p = b.pushes.get('');
  const c = b.cis.get('');
  const where = `${remote}/${branch}`;
  let level = 'ok';
  let text;
  let held = null;
  if (!p) text = `nothing pushed to ${where} yet`;
  else if (p.state === 'refused') {
    level = 'bad';
    text = `not pushed: ${where}${p.theirs ? ` at ${short(p.theirs)}` : ''} holds commits ${p.target} lacks`;
  } else if (p.state === 'failed') {
    level = 'warn';
    text = `not pushed to ${where}: ${p.said}`;
  } else {
    text = `${short(p.commit)} pushed to ${where}`;
    const ci = b.events.findLast((e) => e.do === 'ci' && e.commit === p.commit && (e.repo ?? null) === null && e.branch === p.branch) ?? null;
    if (c?.state === 'blind') {
      level = 'warn';
      text += ` · CI not followed: ${c.said}`;
    } else if (!ci) text += ' · CI not concluded yet';
    else if (ci.state === 'green') text += ' · CI green';
    else if (ci.state === 'ended') {
      level = 'warn';
      text += ` · CI ended without a result${ci.said ? `: ${ci.said}` : ''}`;
    } else {
      level = 'warn';
      const card = b.cards.get(ci.card);
      text += ` · CI red${card ? `, card ${card.no}` : ''}`;
    }
    const h = b.pushHolds.get('');
    if (h?.said && h.n > p.n) {
      const waiting = [...b.batches.values()].filter((x) => x.landed && (x.repo ?? null) === null && x.landed.n > p.n).length;
      held = { since: h.since, landings: waiting, said: h.said };
      level = 'warn';
      text += ` · the tip is held back from ${where} since ${h.since}, ${plural(waiting, 'landing')} ${waiting === 1 ? 'waits' : 'wait'}: GitHub does not answer whether the CI of ${short(p.commit)} ended (${h.said})`;
    }
  }
  return { value: p?.state ?? 'none', level, label: 'push after landing', text, detail: '', ...(held ? { held } : {}), cmd: `${m} health` };
}
