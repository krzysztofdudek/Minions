import path from 'node:path';
import { spawnSync } from './spawns.mjs';
import { git, remoteGit, revParse, isAncestor, commitInfo } from './git.mjs';
import { fileCards } from './cmd-board.mjs';
import { sortRedTests, fileTestCards, fileResults, checkCardNeeded, checkBackers, backingCards, unnamedLine, openTestCard, openResultCard, resultText, sameTest, testBackers, unfiledText, waitsAsFinding, redTags, gainTags } from './backing.mjs';
import { clockMs, realMs } from './clock.mjs';
import { writerId } from './store.mjs';
import { markOf } from './record/door.mjs';
import { cut, short, plural, processCache, dirLock, readJson, writeJson, LockHeld } from './util.mjs';
import { compareNos } from './ids.mjs';
import { expandTemplates, readySettings } from './ready.mjs';
import { delivery, concludedCi } from './lasts.mjs';

const triedAt = processCache();
const polledAt = processCache();
const heldAt = processCache();
const saidHeld = processCache();
const POLL_MS = 60 * 1000;
const MOST_FOLLOWED = 5;
const MOST_ASKS = 3;
// GitHub may take this long to list the run of a new push: a commit with no CI answer yet is not said to have no run before this has passed
const NONE_AFTER_MS = 2 * 60 * 1000;

const keyOf = (repo) => repo ?? '';

export function pushBranch(b, repo = null) {
  return b.config.deliverOf(repo) === 'local' && !b.sharesCode() ? b.config.pushBranchOf(repo) : null;
}

// the branch whose CI is read after a landing: the one the target is pushed to, or the target itself where a landing goes straight onto it at the remote
export function ciBranch(b, repo = null) {
  return b.config.deliverOf(repo) === 'push' ? b.branchOf(repo) : pushBranch(b, repo);
}

// a landing that went straight onto the target at the remote is the push whose CI is followed
export function notePushed(ctx, repo, commit) {
  const b = ctx.board();
  const branch = b.branchOf(repo);
  ctx.append([{ do: 'push', repo: repo ?? undefined, remote: b.config.get('deliver.remote'), branch, target: branch, commit, state: 'pushed' }]);
}

// the command of push.ci answers the CI result of a pushed commit: the board's own, else on a GitHub remote the ready one that ships with Minions; null when neither, and then nothing waits for it and nothing is followed
function ciCommand(b, dir) {
  const own = b.config.get('push.ci');
  if (own) return own;
  const url = dir ? git(dir, ['remote', 'get-url', b.config.get('deliver.remote')], { allowFail: true }) : null;
  return (url?.ok && readySettings(url.out)?.['push.ci']) || null;
}

// a tip of the target the record does not show pushed to the branch, or whose last push failed: pushTarget has work for it
export function unpushed(b, repo, tip) {
  const branch = pushBranch(b, repo);
  if (!branch || !tip) return false;
  const last = b.pushes.get(b.repoKey(repo));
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

const triesFile = (ctx) => ctx.local('push-tries.json');
const KEPT_MS = 24 * 60 * 60 * 1000;

// a pass of a board whose engine is off is a process of its own: what it must remember between two passes, when a push was last tried and what was said to wait, is kept beside the record
export function recallTries(ctx) {
  const kept = readJson(triesFile(ctx), {});
  for (const [name, m] of [['tried', triedAt], ['said', saidHeld]]) for (const [k, at] of Object.entries(kept[name] ?? {})) if (!m.has(k)) m.set(k, at);
}

export function keepTries(ctx) {
  const of = (m) => Object.fromEntries([...m].filter(([k, at]) => k.startsWith(`${ctx.root}\0`) && realMs() - at < KEPT_MS));
  const now = { tried: of(triedAt), said: of(saidHeld) };
  if (JSON.stringify(now) !== JSON.stringify(readJson(triesFile(ctx), { tried: {}, said: {} }))) writeJson(triesFile(ctx), now);
}

// a clone that has not seen the newest landing holds an older tip, so on a shared board the machine that recorded the newest landing or push of the repository carries it.
export function pushesHere(ctx, repo) {
  const b = ctx.board();
  if (b.mode !== 'shared') return true;
  const last = b.lasts.carriers.get(b.repoKey(repo));
  return !!last && String(last).startsWith(`${writerId(ctx.root)}.`);
}

// work that a later pass may find without a new event in the record: a tip not pushed yet, or a pushed commit whose CI can still answer
export function pushesWait(ctx, repo) {
  const b = ctx.board();
  const branch = ciBranch(b, repo);
  const dir = branch ? ctx.repoDir(repo, { quiet: true }) : null;
  if (!dir) return false;
  if (unpushed(b, repo, revParse(dir, `refs/heads/${b.branchOf(repo)}`))) return true;
  const last = lastPushed(b, repo, branch);
  if (!last || !ciCommand(b, dir)) return false;
  return !endedCommits(b, repo, branch).has(last.commit) || fullRunWaitsOn(b, repo, last.commit);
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
  const last = b.pushes.get(b.repoKey(repo));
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
    if (run.unanswered) return { state: 'held', line: `${target} at ${short(tip)} held back from ${remote}/${branch}: the CI cannot say whether the run of ${run.commit ? short(run.commit) : 'an earlier push'} ended (${run.unanswered}); the push comes once it answers` };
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
  const said = cut(String(r.err || r.out || r.error?.message || '').trim().split('\n')[0] ?? '', 200);
  return record('failed', { said }) && { state: 'failed', line: `${target} not pushed to ${remote}/${branch}: ${said}` };
}

// recorded when a hold for a CI that cannot answer begins, changes or ends, so that health shows it from the record
function noteHold(ctx, repo, tip, said) {
  const b = ctx.board();
  const h = b.pushHolds.get(b.repoKey(repo));
  const open = h?.said && h.n > (b.pushes.get(b.repoKey(repo))?.n ?? 0) ? h : null;
  if (said ? open?.said === said : !open) return;
  ctx.append([{ do: 'push.held', repo: repo ?? undefined, commit: tip, said: said ?? undefined }]);
}

// only a run the answer shows for the commit itself counts: a run of the branch that keeps the tip waiting may be another commit's
const showsRun = (ans) => ans.state === 'passed' || ans.state === 'red' || [ans.runs, ans.asked, ans.refused, ans.notRun, ans.stopped].some((x) => !!x?.length);

function lastPushed(b, repo, branch) {
  return delivery(b, repo, branch).pushes[0] ?? null;
}

// The branch has one CI run going at a time: while the CI of the last push is not answered as ended, the next push waits, and then carries every landing made meanwhile.
// A push cancels a run of the branch that has not started yet, so while the CI command cannot answer, the push waits until the CI of the last push has a green or red result.
function heldBy(ctx, repo, dir, branch) {
  const b = ctx.board();
  if (!ciCommand(b, dir)) return null;
  const last = lastPushed(b, repo, branch);
  if (!last) return null;
  const key = `${ctx.root}\0${keyOf(repo)}\0${branch}`;
  const mark = `${b.cis.get(b.repoKey(repo))?.n ?? 0}\0${last.n ?? 0}`;
  const kept = heldAt.get(key);
  if (kept && kept.mark === mark && realMs() - kept.at < POLL_MS) return kept.run;
  const ans = askCi(ctx, b, dir, last);
  const sealed = endedCommits(b, repo, branch).has(last.commit);
  const run = ans.state === 'blind'
    ? (sealed ? null : { commit: last.commit, unanswered: ans.said })
    : ans.state === 'not answering' && !ans.ended ? { commit: last.commit } : null;
  heldAt.set(key, { mark, at: realMs(), run });
  return run;
}

// The documented form of the answer (docs/Specification/11 The engine.md, step 2b): the command prints one JSON object
// and exits 0. Exit 127 means the check cannot run on this machine: nothing waits. Any other exit, or output this reads
// as nothing, means the CI is not followed and the push waits, and the command's first line says why.
function askCi(ctx, b, dir, push, rerun = false) {
  const env = { ...process.env, ...ctx.env, MINIONS_PUSH_COMMIT: push.commit, MINIONS_PUSH_BRANCH: push.branch, MINIONS_PUSH_REMOTE: push.remote, MINIONS_PUSH_AT: push.at ?? '' };
  if (rerun) env.MINIONS_PUSH_RERUN = '1';
  else delete env.MINIONS_PUSH_RERUN;
  const r = spawnSync(expandTemplates(ciCommand(b, dir)), { cwd: dir, env, shell: b.config.get('shell') || true, encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) {
    const said = cut(String(r.stderr || '').trim().split('\n')[0] ?? '', 200) || r.error?.message || `ended with ${r.status ?? 'no exit code'}`;
    return { state: r.status === 127 ? 'absent' : 'blind', said };
  }
  return parseCi(r.stdout) ?? { state: 'blind', said: 'answered something the tool does not read: it prints one JSON object {"state": "passed"}, {"state": "red", "failed": […]} or {"state": "not answering", "ended": true|false, "said": "…"}' };
}

const strings = (x) => (Array.isArray(x) ? x.map(String) : []);

function parseCi(text) {
  const o = parseJson(text);
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const runs = Array.isArray(o.runs) ? o.runs : undefined;
  if (o.state === 'passed') return { state: 'passed', runs };
  if (o.state === 'red') {
    const failed = (Array.isArray(o.failed) ? o.failed : []).filter((f) => f && typeof f === 'object').map((f) => ({ name: String(f.name ?? ''), url: f.url ? String(f.url) : null, jobs: strings(f.jobs), tests: strings(f.tests), files: strings(f.files) }));
    return failed.length ? { state: 'red', failed, runs } : null;
  }
  if (o.state === 'not answering') return { state: 'not answering', ended: o.ended === true, said: o.said ? cut(String(o.said), 200) : null, runs, notRun: strings(o.notRun), stopped: strings(o.stopped), asked: strings(o.asked), refused: strings(o.refused) };
  return null;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// the landings a push carried: those after the push before it, up to its commit
function groupOf(b, dir, repo, push) {
  return [...b.batches.values()]
    .filter((x) => x.landed?.commit && b.sameRepo(x.repo, repo) && x.landed.n < push.n && x.landed.n > push.prev && isAncestor(dir, x.landed.commit, push.commit))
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
  const tests = [...new Set(files.map((f) => [...tracked].filter((t) => f === t || f.endsWith(`/${t}`)).sort((x, y) => y.length - x.length)[0]).filter(Boolean))].slice(0, 20);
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

// a defect tells it to every machine, so a landing is named by its commit
function landingName(b, x) {
  const nos = cardsLandedBy(b, x).map((c) => c.no);
  return `${short(x.landed.commit)}${nos.length ? ` (${nos.length === 1 ? 'card' : 'cards'} ${nos.join(', ')})` : ''}`;
}

function landedSinceGreen(b, repo, push) {
  const { green } = delivery(b, repo, push.branch);
  return [...b.cards.values()].filter((c) => c.landed && c.landed.n > green && c.landed.n < push.n && b.sameRepo(b.batches.get(c.landed.batch)?.repo, repo)).sort((x, y) => x.no - y.no);
}

const redOfCards = (b, repo, names) => new Map([...(b.lasts.redCi.get(b.repoKey(repo)) ?? [])].map(([card, red]) => [card, names(red)]));

function testsNamed(b, repo) {
  return redOfCards(b, repo, (red) => red.tests);
}

// A red run of a commit that lacks the landed repair of a card belongs to that card; card 687 files a new one only for a commit that has the repair.
function repairMissing(card, dir, commit) {
  return !!dir && !!card.landed?.commit && !isAncestor(dir, card.landed.commit, commit);
}

// the shard is the last part of a job's name: another shard of the same job is the same job for a defect
const jobKey = (job) => String(job).replace(/,\s*\d+\/\d+\s*\)$/, ')');

// The jobs each open defect was filed for, read from the red runs it holds.
function jobsNamed(b, repo) {
  return redOfCards(b, repo, (red) => new Set([...red.jobs].map(jobKey)));
}

// a single red result of a test is taken as a flake: it files a card only when the concluded run before it on the branch was red for that test too
// the failing entries that may file or attach a card: a test no open card holds that was not red in the concluded run before it waits for its next red run; a job that failed with no test named always may
function dueFailures(b, repo, branch, failed, reopened) {
  const before = delivery(b, repo, branch).concluded;
  const redBefore = new Set(before?.state === 'red' ? before.tests ?? [] : []);
  const named = testsNamed(b, repo);
  const jobNamed = jobsNamed(b, repo);
  const cards = [...b.cards.values()].filter((c) => b.sameRepo(c.repo, repo));
  // a test a criterion names is held by the card that holds it, as fileTestCards attaches it; any other test by a defect that runDefect would take: open, or done, checking or parked with its fix missing
  // a defect that waits on the list of findings does not hold a test yet: one red result of it may be a flake, as for a test with no card
  const holding = (c) => !!c && !waitsAsFinding(b, c);
  const held = (t) => (testBackers(b, t, { repo }).length
    ? holding(openTestCard(b, t, repo))
    : cards.some((c) => named.get(c.id)?.has(t) && (!['done', 'dropped', 'parked', 'checking'].includes(b.column(c)) || (['done', 'checking', 'parked'].includes(b.column(c)) && reopened(c)))));
  const jobHeld = (j) => cards.some((c) => !['done', 'dropped', 'parked'].includes(b.column(c)) && jobNamed.get(c.id)?.has(jobKey(j)));
  const due = [];
  const waiting = new Set();
  const why = [];
  for (const f of failed) {
    if (!f.tests.length) {
      due.push(f);
      continue;
    }
    const known = f.tests.filter((t) => redBefore.has(t) || held(t));
    for (const t of f.tests) {
      if (known.includes(t) || waiting.has(t)) continue;
      waiting.add(t);
      why.push({ result: t, text: 'waits for the next concluded run: a card comes if it fails there again', unnamed: !testBackers(b, t, { repo }).length });
    }
    if (known.length) due.push({ ...f, tests: known });
    else if (f.jobs.length && f.jobs.every(jobHeld)) due.push({ ...f, tests: [] });
  }
  return { due, waiting: [...waiting], why };
}

// the configured check that reads the CI of the pushed branch: the one a criterion names, when several do
function readerOf(b, repo) {
  const readers = b.config.checks().filter((c) => c.ci).map((c) => c.name);
  return readers.find((check) => checkBackers(b, check, { repo }).length) ?? readers[0] ?? null;
}

// the defect that holds a result of the check that reads the CI: open, or landed with its repair missing from the commit the CI ran on
function readerHolder(b, repo, check, name, dir, commit) {
  const open = openResultCard(b, name, check, repo);
  if (open) return waitsAsFinding(b, open) ? null : open;
  const own = name === check;
  return [...b.cards.values()].find((c) => c.redTest && b.sameRepo(c.repo, repo) && ['done', 'checking', 'parked'].includes(b.column(c)) && repairMissing(c, dir, commit)
    && (own ? c.redTest.test === check && c.redTest.check === check : sameTest(c.redTest.test, name))) ?? null;
}

// What a red CI that a configured check reads files: a defect for each result red in two concluded runs in a row, under the criteria that name it, else under
// the one that names the check. When the CI named no failed test, the check says which results failed: its own run files them. No card has words of the tool.
function fileReadRed(ctx, repo, push, failed, check) {
  const b = ctx.board();
  const dir = ctx.repoDir(repo, { quiet: true });
  const before = delivery(b, repo, push.branch).concluded;
  const listed = [...new Set(failed.flatMap((f) => f.tests))];
  const stands = checkBackers(b, check, { repo });
  const out = { about: [], aboutJobs: [], card: null, again: false, tested: [], waiting: [], why: [], reader: check };
  const due = [];
  if (!listed.length) {
    const holder = readerHolder(b, repo, check, check, dir, push.commit);
    if (holder) out.tested.push({ test: { name: check }, card: holder, filed: false, backers: stands });
    else out.why.push({ result: check, own: true, text: `says what failed, as the CI run named no failed test: what its run at ${short(push.commit)} lists gets a card once two of its runs in a row failed it` });
  }
  for (const name of listed) {
    const backers = testBackers(b, name, { repo });
    const holder = readerHolder(b, repo, check, name, dir, push.commit);
    const again = before?.state === 'red' && (before.tests ?? []).includes(name);
    if (holder) out.tested.push({ test: { name }, card: holder, filed: false, backers: backers.length ? backers : stands });
    else if (again) due.push({ name, outcome: 'failed', backers: backers.length ? backers : stands });
    else {
      out.waiting.push(name);
      out.why.push({ result: name, text: 'waits for the next concluded run: a card comes if it fails there again', unnamed: !backers.length && !stands.length });
    }
  }
  const landed = landedSinceGreen(b, repo, push);
  const common = (tests) => ({ redFiled: true, fallback: true, class: null, kind: 'defect', area: null, tags: redTags(ctx.board(), { repo, check, tests: tests.map((t) => t.name), brought: landed, backers: tests.flatMap((t) => backingCards(t.backers)) }), after: [], caused_by: landed.map((c) => String(c.no)), repo: repo ?? undefined });
  // a defect open already is not filed again, and still gains the tags of what has come to wait for it
  for (const x of out.tested) if (!['done', 'checking'].includes(ctx.board().column(x.card))) gainTags(ctx, x.card, common([{ ...x.test, backers: x.backers }]).tags);
  const named = due.filter((t) => t.backers.length && t.backers !== stands);
  out.tested.push(...fileTestCards(ctx, named, {
    repo, target: push.branch, source: `the CI run of ${push.target} at ${short(push.commit)}, pushed to ${push.remote}/${push.branch}, failed: ${failed.map((f) => `${f.name}${f.url ? ` (${f.url})` : ''}`).join('; ')}`, common: common(named),
  }));
  out.tested.push(...fileResults(ctx, stands.length ? due.filter((t) => t.backers === stands) : [], { check, common: (t) => common([t]) }));
  for (const { name } of due.filter((t) => !t.backers.length)) out.why.push({ result: name, text: `failed again and ${unfiledText([name], check)}`, names: check });
  const first = out.tested.find((x) => x.filed) ?? out.tested[0];
  if (!first) return out;
  const again = !first.filed;
  return { ...out, card: first.card, again, why: again ? [...out.why, ...out.tested.map((x) => holds(x.test.name, x.card))] : out.why.filter((x) => x.names) };
}

// each failing test a criterion names gets a card of its own, standing under every criterion that names it; the run's own card holds the rest
function fileDefect(ctx, repo, push, failed) {
  const reader = readerOf(ctx.board(), repo);
  if (reader) return fileReadRed(ctx, repo, push, failed, reader);
  const b = ctx.board();
  const { due, waiting, why } = dueFailures(b, repo, push.branch, failed, (c) => repairMissing(c, ctx.repoDir(repo, { quiet: true }), push.commit));
  const nothing = { about: [], aboutJobs: [] };
  if (!due.length) return { ...nothing, card: null, again: false, tested: [], waiting, why };
  const all = [...new Set(due.flatMap((f) => f.tests))];
  const sorted = sortRedTests(b, all.map((name) => ({ name, outcome: 'failed' })), { repo });
  const runs = due.map((f) => `${f.name}${f.url ? ` (${f.url})` : ''}`).join('; ');
  const landed = landedSinceGreen(b, repo, push);
  const tested = fileTestCards(ctx, sorted.named, {
    repo, target: push.branch, source: `the CI run of ${push.target} at ${short(push.commit)}, pushed to ${push.remote}/${push.branch}, failed: ${runs}`,
    common: { redFiled: true, fallback: true, class: null, kind: 'defect', area: null, tags: redTags(b, { repo, tests: sorted.named.map((t) => t.name), brought: landed, backers: sorted.named.flatMap((t) => backingCards(t.backers)) }), after: [], caused_by: landed.map((c) => String(c.no)), repo: repo ?? undefined },
  });
  const heldByTest = tested.filter((x) => !x.filed).map((x) => holds(x.test.name, x.card));
  const noneFiled = !tested.some((x) => x.filed);
  const heldWhy = noneFiled ? [...why, ...heldByTest] : [];
  if (!checkCardNeeded(sorted)) return { ...nothing, card: tested[0].card, again: noneFiled, tested, waiting, why: heldWhy };
  const named = new Set(sorted.named.map((t) => t.name));
  const res = runDefect(ctx, repo, push, due, all.filter((t) => !named.has(t)));
  return { ...res, tested, waiting, why: noneFiled && res.again ? [...heldWhy, ...res.why] : [] };
}

const holds = (result, card) => ({ result, text: `card ${card.no} holds it already` });

function runDefect(ctx, repo, push, failed, tests) {
  const b = ctx.board();
  const dir = ctx.repoDir(repo, { quiet: true });
  const jobs = [...new Set(failed.flatMap((f) => f.jobs))];
  const landed = landedSinceGreen(b, repo, push);
  const tags = redTags(b, { repo, tests, brought: landed });
  const runs = failed.map((f) => `${f.name}${f.url ? ` (${f.url})` : ''}`).join('; ');
  const open = [...b.cards.values()].filter((c) => !['done', 'dropped', 'parked', 'checking'].includes(b.column(c)) && b.sameRepo(c.repo, repo));
  const named = testsNamed(b, repo);
  const testsOf = (c) => tests.filter((t) => named.get(c.id)?.has(t));
  const repaired = [...b.cards.values()].filter((c) => b.sameRepo(c.repo, repo) && ['done', 'checking', 'parked'].includes(b.column(c)) && testsOf(c).length && repairMissing(c, dir, push.commit));
  const holders = [...open, ...repaired].filter((c) => testsOf(c).length).sort((x, y) => testsOf(y).length - testsOf(x).length || compareNos(x, y));
  const fresh = tests.filter((t) => !holders.some((c) => testsOf(c).includes(t)));
  if (tests.length && !fresh.length) {
    const [card] = holders;
    const line = `the CI run of ${push.target} at ${short(push.commit)}, pushed to ${push.remote}/${push.branch}, failed on tests this defect already names: ${runs}`;
    ctx.append([{ do: 'card.edit', card: card.id, set: { why: [card.why, line].filter(Boolean).join('. ') } }]);
    gainTags(ctx, card, tags);
    return { card, again: true, about: [], aboutJobs: [], why: tests.map((t) => holds(t, holders.find((c) => testsOf(c).includes(t)))) };
  }
  const jobNamed = jobsNamed(b, repo);
  const holdsJobs = (c) => jobs.filter((j) => jobNamed.get(c.id)?.has(jobKey(j)));
  const jobOpen = [...b.cards.values()].filter((c) => !['done', 'dropped', 'parked'].includes(b.column(c)) && b.sameRepo(c.repo, repo));
  const jobHolders = jobOpen.filter((c) => holdsJobs(c).length).sort((x, y) => holdsJobs(y).length - holdsJobs(x).length || compareNos(x, y));
  // a test is a result of its own: the defect of its job takes it only when that defect is about the test
  if (jobs.length && tests.every((t) => jobHolders.some((c) => testsOf(c).includes(t))) && jobs.every((j) => jobHolders.some((c) => holdsJobs(c).includes(j)))) {
    const [card] = jobHolders;
    const line = `the CI run of ${push.target} at ${short(push.commit)}, pushed to ${push.remote}/${push.branch}, failed on jobs this defect already names: ${runs}`;
    ctx.append([{ do: 'card.edit', card: card.id, set: { why: [card.why, line].filter(Boolean).join('. ') } }]);
    gainTags(ctx, card, tags);
    return { card, again: true, about: [], aboutJobs: [], why: tests.length ? tests.map((t) => holds(t, jobHolders.find((c) => testsOf(c).includes(t)))) : jobs.map((j) => holds(j, jobHolders.find((c) => holdsJobs(c).includes(j)))) };
  }
  const what = cut(jobs.length ? jobs.join(', ') : failed.map((f) => f.name).join(', '), 120);
  const same = open.find((c) => c.title === `CI fails on ${push.branch}: ${what}`);
  if (same && !tests.length) gainTags(ctx, same, tags);
  if (same && !tests.length) return { card: same, again: true, about: [], aboutJobs: [], why: failed.map((x) => holds(x.name, same)) };
  const title = same ? `CI fails on ${push.branch}: ${cut(fresh.join(', '), 120)}` : `CI fails on ${push.branch}: ${what}`;
  const why = [
    `the CI run of ${push.target} at ${short(push.commit)}, pushed to ${push.remote}/${push.branch}, failed: ${runs}`,
    jobs.length ? `failing jobs: ${jobs.join(', ')}` : null,
    tests.length ? unnamedLine(tests) : 'no failing test was named in the log: read the failed steps of the jobs',
  ].filter(Boolean).join('. ');
  const group = dir ? groupOf(b, dir, repo, push) : [];
  const { named: culprit, reached } = dir ? culpritOf(dir, push.commit, group, [...new Set(failed.flatMap((f) => f.files ?? []))]) : { named: null, reached: [] };
  const groupLines = [
    group.length ? `the landings this push carried: ${cut(group.map((x) => landingName(b, x)).join(', '), 400)}` : null,
    culprit ? `the failing tests reach what ${landingName(b, culprit.x)} changed: ${cut(culprit.changed.join(', '), 200)}` : reached.length > 1 ? `the failing tests reach what more than one landing changed: ${reached.map((s) => landingName(b, s.x)).join(', ')}` : null,
  ].filter(Boolean);
  const blamed = culprit ? cardsLandedBy(b, culprit.x) : [];
  const [res] = fileCards(ctx, [{
    title, why: [why, ...groupLines].join('. '), criteria: [], redFiled: true, fallback: true, probe: null, class: null, kind: 'defect', area: null, tags, after: [], caused_by: (blamed.length ? blamed : landed).map((c) => String(c.no)), repo: repo ?? undefined,
  }], { silent: true, titleLine: true });
  return { card: res.card, again: false, about: fresh, aboutJobs: jobs, why: [] };
}

// a commit is sealed by its last result: a run started again for it is recorded as 'going' (followCi), which unseals it, and it can still pass or fail
function endedCommits(b, repo, branch) {
  return new Set([...delivery(b, repo, branch).commits].filter(([, ci]) => concludedCi(ci.state)).map(([commit]) => commit));
}

const ciOf = (b, repo, branch, commit) => delivery(b, repo, branch).commits.get(commit);

// Read from the record alone: followCi writes the CI's answers, and a read of the board never asks GitHub. A run that ended without a result, or a check that cannot run on this machine, holds nothing, as in heldBy; a run whose reads failed still holds, as the push waits for it.
export function ciHoldOf(ctx, repo, landing) {
  const b = ctx.board();
  const branch = ciBranch(b, repo);
  const dir = branch && landing ? ctx.repoDir(repo, { quiet: true }) : null;
  if (!dir || !ciCommand(b, dir)) return null;
  const last = b.pushes.get(b.repoKey(repo));
  if (!last || last.state !== 'pushed' || last.branch !== branch || endedCommits(b, repo, branch).has(last.commit)) return null;
  const seen = ciOf(b, repo, branch, last.commit);
  if (seen && (seen.state === 'ended' || (seen.state === 'blind' && seen.absent))) return null;
  const where = `${b.config.get('deliver.remote')}/${branch}`;
  if (b.contains(repo, landing, last.commit)) return `the CI run of ${short(last.commit)} on ${where}, which carries its landing`;
  const tip = revParse(dir, `refs/heads/${b.branchOf(repo)}`);
  if (!tip || tip === last.commit || !b.contains(repo, landing, tip)) return null;
  return `the push of ${b.branchOf(repo)} at ${short(tip)} to ${where}, which carries its landing, waits for the CI run of ${short(last.commit)}`;
}

// while a card waits for the full run that a commit carries, a run started again for that commit is seen; a concluded run is not asked about otherwise
function fullRunWaitsOn(b, repo, commit) {
  return [...b.cards.values()].some((c) => b.sameRepo(c.repo, repo) && c.mark !== 'dropped' && !!c.landed?.commit && (c.criteria ?? []).some((x) => x.by === 'run' && x.check === 'full') && !b.isDone(c) && b.contains(repo, c.landed.commit, commit));
}

// the command's limit is per account, so the rounds of one engine share one allowance of questions a minute for each repository
function askedWithin(root, repo) {
  const prefix = `${root}\0${keyOf(repo)}\0`;
  const now = realMs();
  let asked = 0;
  for (const [key, at] of polledAt) if (key.startsWith(prefix) && now - at < POLL_MS) asked++;
  return asked;
}

// Two processes that read one red run at the same time would file its defect twice: the engine, the hub's pass with the engine off, and next each
// read under one lock, and on a board folded after the last of them wrote. A lock another holds is not waited for: that one reads the CI now.
export function followCi(ctx, repo) {
  const branch = ciBranch(ctx.board(), repo);
  const dir = branch ? ctx.repoDir(repo, { quiet: true }) : null;
  if (!dir || !ciCommand(ctx.board(), dir)) return null;
  let release;
  try {
    release = dirLock(ctx.local('ci.lock'), { waitMs: 0, staleMs: null, pidCheck: true });
  } catch (e) {
    if (e instanceof LockHeld) return null;
    throw e;
  }
  try {
    if (ctx.boardMark !== markOf(ctx.root)) ctx.invalidate();
    return readCi(ctx, repo, branch, dir);
  } finally {
    release();
  }
}

function readCi(ctx, repo, branch, dir) {
  const b = ctx.board();
  const ended = endedCommits(b, repo, branch);
  const record = (push, ev) => {
    const [e] = ctx.append([{ do: 'ci', repo: repo ?? undefined, commit: push.commit, branch: push.branch, ...ev }]);
    return e;
  };
  // kept as a fact of its own: that a run was seen changes nothing a reader is told until a later answer asks about it
  const sighted = (push, ans) => {
    const was = delivery(b, repo, branch).seen.has(push.commit);
    const saw = showsRun(ans);
    if (saw && !was) ctx.append([{ do: 'ci.seen', repo: repo ?? undefined, commit: push.commit, branch: push.branch }]);
    return { was, saw, seen: was || saw };
  };
  const blind = (push, said, absent) => {
    const seen = ciOf(b, repo, branch, push.commit);
    if (seen?.state === 'blind' && seen.said === said && !seen.absent === !absent) return null;
    record(push, { state: 'blind', said, ...(absent ? { absent: true } : {}) });
    return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} not followed: ${said}`;
  };
  // a run started again for the last push is seen while a card waits for the full run that its commit brings: the commit is asked again once a minute, and a run that goes is recorded as going
  const newest = b.pushes.get(b.repoKey(repo));
  if (newest?.state === 'pushed' && newest.branch === branch && ended.has(newest.commit) && fullRunWaitsOn(b, repo, newest.commit)) {
    const key = `${ctx.root}\0${keyOf(repo)}\0${newest.commit}`;
    if ((!polledAt.has(key) || realMs() - polledAt.get(key) >= POLL_MS) && askedWithin(ctx.root, repo) < MOST_FOLLOWED) {
      polledAt.set(key, realMs());
      const ans = askCi(ctx, b, dir, newest);
      if (ans.state === 'not answering' && !ans.ended && sighted(newest, ans).saw) {
        record(newest, { state: 'going', said: ans.said ?? undefined });
        return `CI of ${short(newest.commit)} on ${newest.remote}/${newest.branch} runs again${ans.said ? `: ${ans.said}` : ''}`;
      }
    }
  }
  const unread = [];
  for (const push of delivery(b, repo, branch).pushes) {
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
    // the count lives in the record, so a restart does not ask GitHub again past the limit
    const asks = ciOf(b, repo, branch, push.commit)?.asks ?? 0;
    const ans = askCi(ctx, b, dir, push, asks < MOST_ASKS);
    if (ans.state === 'blind' || ans.state === 'absent') return blind(push, ans.said, ans.state === 'absent');
    if (ans.state === 'not answering') {
      const { was, saw, seen } = sighted(push, ans);
      if (ans.asked.length) {
        const n = asks + 1;
        const said = `${cut(ans.asked.join(', '), 160)} did not run: GitHub asked to run again (${n} of ${MOST_ASKS})`;
        record(push, { state: 'going', said, asks: n });
        return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} runs again: ${said}`;
      }
      if (ans.refused.length) {
        const n = asks + 1;
        const said = `${cut(ans.refused.join(', '), 160)} did not run: GitHub refused to run again (${n} of ${MOST_ASKS})`;
        record(push, { state: 'ended', runs: ans.runs, said, asks: n });
        return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} ended without a result: ${said}`;
      }
      const last = ciOf(b, repo, branch, push.commit);
      const where = `CI of ${short(push.commit)} on ${push.remote}/${push.branch}`;
      const unblinds = last?.state === 'blind' && !last.absent;
      if (!ans.ended) {
        if (!unblinds && !(saw && last?.state === 'ended')) continue;
        const first = unblinds || !was;
        record(push, { state: 'going', said: ans.said ?? undefined, ...(first ? { first: true } : {}), ...(seen ? {} : { unseen: true }) });
        return `${where} ${!seen ? 'not concluded yet' : first ? 'runs' : 'runs again'}${ans.said ? `: ${ans.said}` : ''}`;
      }
      if (!seen) {
        if (last?.none && (!ans.said || last.said === ans.said)) continue;
        if (!ans.said && !last && clockMs() - Date.parse(push.at) < NONE_AFTER_MS) continue;
        record(push, { state: 'ended', none: true, said: ans.said ?? undefined });
        return `${where}: no CI run came${ans.said ? `: ${ans.said}` : ''}`;
      }
      // a run listed with no reason on a commit with no record yet has no result to show: it comes on a later answer
      if (!ans.said && (last ? last.state === 'ended' && !last.none : !!ans.runs?.length)) continue;
      const waits = ans.notRun.length && asks >= MOST_ASKS;
      const stopped = ans.stopped.length ? `; not run in a cancelled run: ${cut(ans.stopped.join(', '), 160)}` : '';
      const said = waits ? `waiting for a runner: ${cut(ans.notRun.join(', '), 160)} (asked ${MOST_ASKS} times)${stopped}` : ans.said;
      if (last?.state === 'ended' && !last.none && last.said === said) continue;
      record(push, { state: 'ended', runs: ans.runs, said });
      return `${where} ended without a result${said ? `: ${said}` : ''}`;
    }
    if (ans.state === 'passed') {
      record(push, { state: 'green', runs: ans.runs });
      return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} is green${ans.runs?.length ? `: ${plural(ans.runs.length, 'run')}` : ''}`;
    }
    const { card, again, tested, waiting, why, about, aboutJobs, reader } = fileDefect(ctx, repo, push, ans.failed);
    record(push, { state: 'red', runs: ans.runs, jobs: [...new Set(ans.failed.flatMap((f) => f.jobs))], tests: [...new Set(ans.failed.flatMap((f) => f.tests))], ...(card ? { card: card.id, about, about_jobs: aboutJobs } : {}), ...(why.length ? { why } : {}) });
    if (!card && why.some((x) => x.names || x.own)) return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} is red: no new card: ${cut(noCardText(why, ctx.m).join('; '), 600)}`;
    if (!card) return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} is red: no new card, as ${plural(waiting.length, 'test')} failed here for the first time (${cut(waiting.join('; '), 200)}); a card comes when one of them fails again in the next concluded run`;
    const others = tested.filter((x) => x.card.id !== card.id);
    const more = others.length ? `; ${others.map((x) => `${x.filed ? 'filed' : 'held by'} card ${x.card.no} for ${x.test.name === reader ? resultText(reader, reader) : `the test "${cut(x.test.name, 80)}"`}`).join('; ')}` : '';
    return `CI of ${short(push.commit)} on ${push.remote}/${push.branch} is red: ${again ? `card ${card.no} holds it already` : `filed card ${card.no}: ${card.title}`}${more}`;
  }
  return null;
}

// each call reads what followCi answers until it has nothing more
export function followCiThrough(ctx, repo) {
  const lines = [];
  for (let i = 0; i < MOST_FOLLOWED; i++) {
    const line = followCi(ctx, repo);
    if (!line) break;
    lines.push(line);
  }
  return lines;
}

// with the engine off, next reads the CI too, so the session that leads the board sees a new answer at once, also where no hub runs
export function followCiByHand(ctx) {
  const b = ctx.board();
  if (b.engine.on) return [];
  return [...b.reposOf([...b.batches.values()].map((x) => x.repo ?? null))].filter((repo) => ciBranch(b, repo) && !ctx.noCheckout(repo)).flatMap((repo) => followCiThrough(ctx, repo));
}

// why a red run filed no card, one sentence for each failing result
export function noCardText(why, m) {
  return why.map((x) => `${x.own ? `check ${x.result}` : `"${x.result}"`} ${x.text}${x.unnamed ? `; no agreed criterion names it, name one with ${m} probe <requirement> --test "${x.result}" --criterion <n>` : ''}${x.names ? `; name the check with ${m} probe <requirement> --test "${x.names}" --criterion <n>` : ''}`);
}

export function pushHealth(b, m, dir) {
  const branch = ciBranch(b);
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
    if (ciCommand(b, dir)) {
      const ci = ciOf(b, null, p.branch, p.commit);
      if (c?.state === 'blind') {
        level = 'warn';
        text += ` · CI not followed: ${c.said}`;
      } else if (!ci) text += ' · CI not concluded yet';
      else if (ci.state === 'green') text += ' · CI green';
      else if (ci.state === 'going') text += ci.first ? ' · CI not concluded yet' : ' · CI running again';
      else if (ci.state === 'ended' && ci.none) text += ` · no CI run came for that commit${ci.said ? `: ${ci.said}` : ''}`;
      else if (ci.state === 'ended') {
        level = 'warn';
        text += ` · CI ended without a result${ci.said ? `: ${ci.said}` : ''}`;
      } else {
        level = 'warn';
        const card = b.cards.get(ci.card);
        text += ` · CI red${card ? `, card ${card.no}` : ''}`;
        if (ci.why?.length) text += ` · no new card: ${noCardText(ci.why, m).join('; ')}`;
      }
    }
    const h = b.pushHolds.get('');
    if (h?.said && h.n > p.n) {
      const waiting = [...b.batches.values()].filter((x) => x.landed && b.sameRepo(x.repo, null) && x.landed.n > p.n).length;
      held = { since: h.since, landings: waiting, said: h.said };
      level = 'warn';
      text += ` · the tip is held back from ${where} since ${h.since}, ${plural(waiting, 'landing')} ${waiting === 1 ? 'waits' : 'wait'}: the CI does not answer whether the run of ${short(p.commit)} ended (${h.said})`;
    }
  }
  return { value: p?.state ?? 'none', level, label: 'push after landing', text, detail: '', ...(held ? { held } : {}), cmd: `${m} health` };
}
