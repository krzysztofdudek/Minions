#!/usr/bin/env node
// The gate of this repository: a batch lands only when the whole Linux suite is green on GitHub on a merge of its reported tip with the target.
//   node scripts/candidate.mjs start <batch> <tip>   makes that merge, pushes it to candidate/<batch> of origin and says its commit
//   node scripts/candidate.mjs gate                  run in the folder of the merge that would land: green, red, or waits for the runs that still go
//   node scripts/candidate.mjs tidy                  takes away the candidate branches of batches that landed or were closed
// The target is the local branch main, which landings move; the branch next is only where origin gets main.
// CANDIDATE_POLL_MS and CANDIDATE_WAIT_MS set how often and how long gate asks.
// Exit codes: 0 green or done, 1 red or the tip does not merge, 2 on a wrong call, 126 when git or GitHub cannot be asked (nothing is said of the work).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseJunit } from '../skills/minions/scripts/lib/outcomes.mjs';

const TARGET = 'main';
const PREFIX = 'candidate/';
const WORKFLOW = 'ci';
const WAIT_MS = 25 * 60 * 1000;
const POLL_MS = 20 * 1000;
// GitHub lists a run within seconds of its push; one not listed after this long is taken as lost
const LOST_MS = 5 * 60 * 1000;
const NO_WORD = ['cancelled', 'startup_failure', 'stale'];
const RED = ['failure', 'timed_out'];
const USAGE = 'usage: node scripts/candidate.mjs start <batch> <tip> | gate | tidy';
const FETCH_JUNIT = fileURLToPath(new URL('./fetch-junit.mjs', import.meta.url));

export class CannotAsk extends Error {}

export function run(program, args, env) {
  const r = spawnSync(program, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 10 * 60 * 1000, windowsHide: true, env: env ? { ...process.env, ...env } : process.env });
  const out = String(r.stdout ?? '');
  const said = String(r.stderr ?? '').trim().split('\n').pop() || (r.error ? r.error.message : `${program} exited ${r.status}`);
  return { status: r.error ? null : r.status, out, said };
}

export function must(program, args) {
  const r = run(program, args);
  if (r.status !== 0) throw new CannotAsk(`${program} ${args.slice(0, 2).join(' ')}: ${r.said}`);
  return r.out.trim();
}

export const short = (sha) => sha.slice(0, 7);
export const parents = (sha) => must('git', ['rev-list', '--parents', '-n', '1', sha]).split(' ').slice(1);
export const known = (sha) => run('git', ['cat-file', '-e', `${sha}^{commit}`]).status === 0;

export function branches(prefix = PREFIX) {
  return must('git', ['ls-remote', 'origin', `refs/heads/${prefix}*`]).split('\n').filter(Boolean)
    .map((line) => line.split('\t'))
    .map(([sha, ref]) => ({ sha, branch: ref.slice('refs/heads/'.length) }));
}

export function push(sha, branch) {
  must('git', ['push', '--quiet', '--force', 'origin', `${sha}:refs/heads/${branch}`]);
}

function drop(branch) {
  return run('git', ['push', '--quiet', 'origin', '--delete', `refs/heads/${branch}`]);
}

function runs() {
  const out = must('gh', ['run', 'list', '--workflow', WORKFLOW, '--event', 'push', '--limit', '100', '--json', 'databaseId,status,conclusion,headBranch,headSha,attempt']);
  try {
    return JSON.parse(out || '[]').filter((r) => r.headBranch.startsWith(PREFIX));
  } catch {
    throw new CannotAsk('cannot read the CI runs from GitHub');
  }
}

export function start(batch, tip) {
  const reported = run('git', ['rev-parse', '--verify', '--quiet', `${tip}^{commit}`]);
  if (reported.status !== 0) return { code: 2, lines: [`no commit ${tip} here`] };
  const at = reported.out.trim();
  const target = must('git', ['rev-parse', '--verify', `refs/heads/${TARGET}^{commit}`]);
  const branch = `${PREFIX}${batch}`;
  const standing = branches().find((b) => b.branch === branch);
  if (standing && known(standing.sha) && parents(standing.sha).join() === [target, at].join()) {
    return { code: 0, lines: [`candidate of ${batch}: ${standing.sha} is on ${branch} already`] };
  }
  const merged = run('git', ['merge-tree', '--write-tree', '--name-only', '--no-messages', target, at]);
  if (merged.status === 1) {
    const files = merged.out.trim().split('\n').slice(1);
    return { code: 1, lines: [`no candidate of ${batch}: ${short(at)} conflicts with ${TARGET} in ${files.join(', ')}; nothing was pushed`] };
  }
  if (merged.status !== 0) throw new CannotAsk(`git merge-tree: ${merged.said}`);
  const commit = must('git', ['commit-tree', merged.out.trim().split('\n')[0], '-p', target, '-p', at, '-m', `candidate of ${batch}: ${short(at)} on ${TARGET} at ${short(target)}`]);
  push(commit, branch);
  return { code: 0, lines: [`candidate of ${batch}: ${commit} pushed to ${branch}`] };
}

// A landing's merge commits are on no branch yet; each has what it was merged onto as its first parent and a batch's tip as its second, so a group
// of batches is a chain of them down to the target.
function merges() {
  const chain = [];
  let at = must('git', ['rev-parse', 'HEAD']);
  for (;;) {
    const [onto, tip, ...more] = parents(at);
    if (!tip || more.length) return chain;
    const on = must('git', ['for-each-ref', '--contains', at, '--format=%(refname)', 'refs/heads', 'refs/remotes']).split('\n')
      .filter((ref) => ref && !/^refs\/remotes\/[^/]+\/candidate\//.test(ref));
    if (on.length) return chain;
    chain.unshift({ commit: at, tip });
    at = onto;
  }
}

function newest(tip, standing, listed) {
  const shas = [...new Set([...standing.map((b) => b.sha), ...listed.map((r) => r.headSha)])];
  if (shas.some((sha) => !known(sha)) && standing.length) {
    run('git', ['fetch', '--quiet', 'origin', `+refs/heads/${PREFIX}*:refs/remotes/origin/${PREFIX}*`]);
  }
  const holding = shas.filter((sha) => known(sha) && parents(sha)[1] === tip)
    .map((sha) => ({ sha, at: Number(must('git', ['show', '-s', '--format=%ct', sha])), branch: standing.find((b) => b.sha === sha)?.branch }))
    .sort((a, b) => b.at - a.at || (b.branch ? 1 : 0) - (a.branch ? 1 : 0));
  return holding[0] ?? null;
}

function failures(found, seen) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'candidate-'));
  try {
    const report = path.join(dir, 'junit.xml');
    const fetched = run(process.execPath, [FETCH_JUNIT, found.sha, report], { MINIONS_CI_BRANCH: seen.headBranch });
    const failed = fs.existsSync(report) ? parseJunit(fs.readFileSync(report, 'utf8')).filter((t) => t.outcome === 'failed').map((t) => t.name) : [];
    if (failed.length) return failed.map((name) => `  failed: ${name}`);
    const viewed = run('gh', ['run', 'view', String(seen.databaseId), '--json', 'jobs']);
    let jobs = [];
    try {
      jobs = JSON.parse(viewed.out).jobs.filter((j) => RED.includes(j.conclusion)).map((j) => `  failed job: ${j.name}`);
    } catch { /* the line of fetch-junit below says what is known */ }
    return jobs.length ? [...jobs, '  no test is reported failed'] : [`  ${fetched.said}`];
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function gate({ say = console.log, waitMs = WAIT_MS, pollMs = POLL_MS, lostMs = LOST_MS } = {}) {
  const chain = merges();
  if (!chain.length) {
    say('gate: green, no batch is merged here');
    return 0;
  }
  const began = Date.now();
  const pending = new Map(chain.map((m) => [m.tip, m]));
  const green = [];
  const again = new Set();
  let silent = 0;
  let told = false;
  for (;;) {
    try {
      let standing = branches();
      const listed = runs();
      for (const [tip, merge] of pending) {
        let found = newest(tip, standing, listed);
        if (!found) {
          const branch = `${PREFIX}tip-${tip.slice(0, 12)}`;
          push(merge.commit, branch);
          standing = [...standing, { sha: merge.commit, branch }];
          found = { sha: merge.commit, branch };
          say(`gate: ${short(tip)} had no candidate; ${short(merge.commit)} pushed to ${branch}`);
        }
        const seen = listed.filter((r) => r.headSha === found.sha).sort((a, b) => b.databaseId - a.databaseId)[0];
        if (!seen) {
          if (found.branch && !again.has(found.sha) && Date.now() - began >= lostMs) {
            again.add(found.sha);
            drop(found.branch);
            push(found.sha, found.branch);
            say(`gate: GitHub shows no run of ${short(found.sha)}; pushed it again`);
          }
          continue;
        }
        if (seen.status !== 'completed') continue;
        if (seen.conclusion === 'success') {
          green.push({ tip, sha: found.sha, base: parents(found.sha)[0], run: seen.databaseId });
          pending.delete(tip);
        } else if (RED.includes(seen.conclusion)) {
          say(`gate: red, CI run ${seen.databaseId} of the candidate ${short(found.sha)} with ${short(tip)}`);
          for (const line of failures(found, seen)) say(line);
          return 1;
        } else if (NO_WORD.includes(seen.conclusion) && (seen.attempt ?? 1) < 2) {
          if (!again.has(seen.databaseId)) {
            again.add(seen.databaseId);
            must('gh', ['run', 'rerun', String(seen.databaseId)]);
            say(`gate: CI run ${seen.databaseId} ended ${seen.conclusion}; started it again`);
          }
        } else {
          say(`gate: cannot say: CI run ${seen.databaseId} ended ${seen.conclusion}`);
          return 126;
        }
      }
      silent = 0;
    } catch (error) {
      if (!(error instanceof CannotAsk) || ++silent >= 3) throw error;
    }
    if (!pending.size && !silent) break;
    if (Date.now() - began >= waitMs) {
      say(`gate: cannot say yet: the run of ${[...pending.keys()].map(short).join(', ')} is still going after ${Math.round(waitMs / 60000)} minutes`);
      return 126;
    }
    if (!told) say(`gate: waiting for the run of ${[...pending.keys()].map(short).join(', ')}`);
    told = true;
    await sleep(pollMs);
  }
  const target = run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${TARGET}`]).out.trim();
  const moved = green.some((g) => g.base !== target);
  say(`gate: green, ${green.map((g) => `${short(g.tip)} in CI run ${g.run}`).join(', ')}`);
  if (moved) say(`gate: ${TARGET} has moved since a candidate was made; the whole suite is not run again for that, the named tests of the cards run on the merge itself`);
  const let_in = new Set(green.map((g) => g.tip));
  for (const { sha, branch } of branches()) {
    if (known(sha) && let_in.has(parents(sha)[1])) drop(branch);
  }
  return 0;
}

// landed: the target holds the tip; closed: no branch holds it any more
export function tidy() {
  const standing = branches();
  if (standing.some((b) => !known(b.sha))) must('git', ['fetch', '--quiet', 'origin', `+refs/heads/${PREFIX}*:refs/remotes/origin/${PREFIX}*`]);
  const lines = [];
  for (const { sha, branch } of standing) {
    const tip = parents(sha)[1];
    if (!tip) continue;
    const landed = run('git', ['merge-base', '--is-ancestor', tip, `refs/heads/${TARGET}`]).status === 0;
    const held = must('git', ['for-each-ref', '--contains', tip, '--format=%(refname)', 'refs/heads', 'refs/remotes']).split('\n')
      .some((ref) => ref && !/^refs\/remotes\/[^/]+\/candidate\//.test(ref));
    if (!landed && held) continue;
    const gone = drop(branch);
    lines.push(gone.status === 0 ? `took away ${branch}` : `cannot take away ${branch}: ${gone.said}`);
  }
  return { code: 0, lines: lines.length ? lines : ['no candidate branch to take away'] };
}

async function main([command, ...rest]) {
  try {
    if (command === 'gate' && !rest.length) {
      const { CANDIDATE_WAIT_MS: wait, CANDIDATE_POLL_MS: poll } = process.env;
      return await gate({ waitMs: wait ? Number(wait) : undefined, pollMs: poll ? Number(poll) : undefined });
    }
    let answer = null;
    if (command === 'start' && rest.length === 2 && /^[\w-]+$/.test(rest[0])) answer = start(...rest);
    else if (command === 'tidy' && !rest.length) answer = tidy();
    if (!answer) {
      console.error(USAGE);
      return 2;
    }
    for (const line of answer.lines) console.log(line);
    return answer.code;
  } catch (error) {
    console.log(`candidate: cannot ask: ${error.message}`);
    return 126;
  }
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = await main(process.argv.slice(2));
