#!/usr/bin/env node
// The gate of this repository: a batch lands only when the whole Linux suite is green on GitHub on a merge of its reported tip with the target.
//   node scripts/candidate.mjs start <batch> <tip>   makes that merge, pushes it to candidate/<batch> of origin and says its commit
//   node scripts/candidate.mjs gate                  run in the folder of the merge that would land: green, red, or waits for the runs that still go;
//                                                    when no run judged the very tree of that merge, the looks of LOOKS run on the merge itself
//   node scripts/candidate.mjs tidy                  takes away the candidate branches of batches that landed or were closed, and the branches
//                                                    of ended long runs whose tip landed or stands on no other branch
// The target is the local branch main, which landings move; the branch next is only where origin gets main.
// CANDIDATE_POLL_MS and CANDIDATE_WAIT_MS set how often and how long gate asks.
// No push brings a file of a board, nor a private name (~/.config/private-names, ~/.config/git-rules), a home folder of a person, an address of a computer
// or a key: in a line of a file, the name of a file or of the branch, or the message, author or committer of a commit (publicOnly).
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
const LONG_PREFIX = 'long/';
const LONG_WORKFLOW = 'long';
const WAIT_MS = 25 * 60 * 1000;
const POLL_MS = 20 * 1000;
// GitHub lists a run within seconds of its push; one not listed after this long is taken as lost
const LOST_MS = 5 * 60 * 1000;
const NO_WORD = ['cancelled', 'startup_failure', 'stale'];
const RED = ['failure', 'timed_out'];
const USAGE = 'usage: node scripts/candidate.mjs start <batch> <tip> | gate | tidy';
const FETCH_JUNIT = fileURLToPath(new URL('./fetch-junit.mjs', import.meta.url));

const BOARD_WRITES = `try {
  const { Board } = await import('./skills/minions/scripts/lib/state.mjs');
  const { writeBoard } = await import('./skills/minions/scripts/lib/record/domain/board.mjs');
  writeBoard(new Board());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}`;

// The looks that read the whole tree and take no time: batches that are green each alone can be red together in one of these. A look is left out
// where the file it needs is not in the checkout.
export const LOOKS = [
  { name: 'every part of a board has its line in the list of kinds', needs: 'skills/minions/scripts/lib/record/domain/kinds.mjs', program: process.execPath, args: ['--input-type=module', '-e', BOARD_WRITES] },
  { name: 'lawcheck check --full', needs: '.lawcheck/law.yaml', program: 'lawcheck', args: ['check', '--full'] },
];

export class CannotAsk extends Error {}

export function run(program, args, env, cwd) {
  const r = spawnSync(program, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 10 * 60 * 1000, windowsHide: true, env: env ? { ...process.env, ...env } : process.env });
  const out = String(r.stdout ?? '');
  const err = String(r.stderr ?? '');
  const said = err.trim().split('\n').pop() || (r.error ? r.error.message : `${program} exited ${r.status}`);
  return { status: r.error ? null : r.status, out, err, said };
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

// the repository is public: no push may bring a commit that holds a file of a board, one that a later commit took away included. The commits
// origin has not got are read in one pass of git; the named ones are read whole, since one of them may hold a file it did not change.
export function publicOnly(commits, branch) {
  // both looks count paths from the root, not from the folder the command was started in
  const BOARD = [':(top).minions', ':(top,glob)**/.minions/**'];
  const held = (commit, file) => `${short(commit)} holds ${file}: the repository is public, so nothing under .minions is pushed`;
  for (const commit of commits) {
    const [file] = must('git', ['ls-tree', '-r', '-z', '--full-tree', '--name-only', commit]).split('\0').filter((f) => f.split('/').includes('.minions'));
    if (file) return held(commit, file);
  }
  const brought = must('git', ['log', '-m', '--root', '--no-renames', '--no-relative', '--diff-filter=d', '--format=%x01%H', '--name-only', ...commits, '--not', '--remotes=origin', '--', ...BOARD]);
  const first = brought.split('\x01').find((part) => part.trim());
  if (!first) return privateWord(commits, branch);
  const [commit, ...files] = first.split('\n').filter(Boolean);
  return held(commit, files[0]);
}

// the accounts and the addresses that the tests and the examples of this repository make up
const INVENTED = new Set(['a', 'me', 'node', 'runner']);
const INVENTED_ADDRESS = new RegExp(`^(?:100\\.64\\.0\\.7|(?:[\\w-]+\\.)?example\\.ts\\.net)$`);
const KEY = [
  '-----BEGIN [A-Z ]*PRIVATE KEY-----',
  '\\bgh[pousr]_[A-Za-z0-9]{36}', '\\bgithub_pat_[A-Za-z0-9_]{50}', '\\bsk-(?:[a-z]+-)*[A-Za-z0-9_-]{32}', '\\bAKIA[0-9A-Z]{16}\\b',
  '\\bxox[abprs]-[0-9A-Za-z-]{20}', '\\bAIza[0-9A-Za-z_-]{35}', '\\bnpm_[A-Za-z0-9]{36}', '\\beyJ[\\w-]{10,}\\.eyJ[\\w-]{10,}\\.[\\w-]{10,}',
].join('|');
const RULES = [
  ['a home folder of a person', /(?<![\w.~-])(?:\/|\\{1,2})(?:home|Users)(?:\/|\\{1,2})([\p{L}\p{N}_][\p{L}\p{N}._-]*)/gu, (found) => !INVENTED.has(found[1])],
  ['an address of a computer', /\b[\w-]+(?:\.[\w-]+)*\.ts\.net\b|\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/gu, (found) => !INVENTED_ADDRESS.test(found[0])],
  ['what looks like a key or a token', new RegExp(KEY, 'g'), () => true],
];

function listed(file, required) {
  try {
    return fs.readFileSync(path.join(os.homedir(), '.config', file), 'utf8').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  } catch (error) {
    if (error.code === 'ENOENT' && !required) return [];
    throw new CannotAsk(`cannot read the list of private names ${file}: ${error.code}`);
  }
}

// only a machine of GitHub has no list and goes without one. A name of two words is found also with a hyphen, an underscore, a dot, nothing or a
// line break between them, and with what starts the next line of a comment
function nameRules() {
  const allowed = new Set(listed('git-rules/private-words-allowed.txt').map((word) => word.toLowerCase()));
  const names = [...listed('private-names', !process.env.GITHUB_ACTIONS), ...listed('git-rules/private-words.txt')]
    .filter((word) => !allowed.has(word.toLowerCase()));
  if (!names.length) return [];
  const between = '[\\s_.\\-]*(?:(?://|#|\\*|>)[ \\t]*)?';
  const words = names.map((name) => name.split(/[\s_-]+/).map(escaped).join(between));
  return [['a name of the list of private names', new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'giu'), () => true]];
}

function* findings(rules, text) {
  for (const [what, pattern, counts] of rules) {
    for (const found of text.matchAll(pattern)) if (counts(found)) yield { what, at: found.index, word: found[0] };
  }
}

const lineOf = (text, at) => text.slice(0, at).split('\n').length;
const escaped = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const unnamed = (rules, text) => rules.reduce((left, [, pattern]) => left.replace(pattern, '…'), text);
const outgoing = (commits) => [...commits, '--not', '--remotes=origin'];

// every file that a commit origin has not got brings, the oldest commit first; of a merge, what differs from any of its parents
function brought(commits) {
  const log = must('git', ['-c', 'core.quotepath=off', 'log', '-m', '--root', '--reverse', '--raw', '--no-abbrev', '--no-renames', '--no-relative',
    '--diff-filter=d', '--format=%x01%H', ...outgoing(commits)]);
  const files = new Map();
  let commit;
  for (const line of log.split('\n')) {
    if (line.startsWith('\x01')) commit = line.slice(1);
    else if (line.startsWith(':')) {
      const [meta, file] = line.split('\t');
      const [, mode, , blob] = meta.split(' ');
      if (mode !== '160000' && !files.has(`${blob} ${file}`)) files.set(`${blob} ${file}`, { commit, file, blob });
    }
  }
  return [...files.values()];
}

// read whole, so that what .gitattributes calls binary or not to be compared is looked at as well
function contents(blobs) {
  if (!blobs.length) return new Map();
  const r = spawnSync('git', ['cat-file', '--batch'], { input: `${blobs.join('\n')}\n`, maxBuffer: 1024 * 1024 * 1024, windowsHide: true });
  if (r.status !== 0) throw new CannotAsk(`git cat-file --batch: ${r.error?.message ?? String(r.stderr).trim()}`);
  const read = new Map();
  for (let at = 0; at < r.stdout.length;) {
    const end = r.stdout.indexOf('\n', at);
    const [blob, , size] = r.stdout.toString('utf8', at, end).split(' ');
    read.set(blob, r.stdout.toString('utf8', end + 1, end + 1 + Number(size)).replace(/\0/g, '\n'));
    at = end + Number(size) + 2;
  }
  return read;
}

// a line that origin holds word for word is public, so a file may be moved with it
function onOrigin(line) {
  const refs = must('git', ['for-each-ref', '--format=%(objectname)', 'refs/remotes/origin']).split('\n').filter(Boolean);
  return refs.length > 0 && run('git', ['grep', '-h', '-a', '-F', '-e', line, ...refs]).out.split(/[\n\0]/).includes(line);
}

function inFiles(rules, commits) {
  const files = brought(commits);
  const read = contents([...new Set(files.map((f) => f.blob))]);
  const known = new Map();
  const isPublic = (line) => known.get(line) ?? known.set(line, onOrigin(line)).get(line);
  for (const { commit, file, blob } of files) {
    const [named] = findings(rules, file);
    if (named && !must('git', ['log', '-1', '--format=%H', '--remotes=origin', '--', `:(top,literal)${file}`])) {
      return `${short(commit)} adds ${named.what} in the name of the file ${unnamed(rules, file)}`;
    }
    const text = read.get(blob);
    const lines = text.split('\n');
    for (const { what, at, word } of findings(rules, text)) {
      const first = lineOf(text, at);
      if (lines.slice(first - 1, first - 1 + word.split('\n').length).every(isPublic)) continue;
      return `${short(commit)} adds ${what} in ${unnamed(rules, file)}, line ${first}`;
    }
  }
  return null;
}

// the author and the committer that origin holds already are public, in a message too
function inCommits(rules, commits) {
  const log = must('git', ['log', '--reverse', '--format=%x01%H%x02%an <%ae>%x02%cn <%ce>%x02%B', ...outgoing(commits)]);
  const held = new Set(must('git', ['log', '--remotes=origin', '--format=%an%n%ae%n%cn%n%ce']).split('\n').filter(Boolean));
  const theirs = [...held].sort((a, b) => b.length - a.length).map(escaped).join('|');
  const news = (text) => (theirs ? text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${theirs})(?![\\p{L}\\p{N}])`, 'gu'), '') : text);
  for (const entry of log.split('\x01').filter(Boolean)) {
    const [commit, author, committer, message] = entry.split('\x02');
    for (const [where, text] of [['its author', author], ['its committer', committer], ['its message', message]]) {
      const said = news(text);
      const [found] = findings(rules, said);
      if (found) return `${short(commit)} adds ${found.what} in ${where}${where === 'its message' ? `, line ${lineOf(said, found.at)}` : ''}`;
    }
  }
  return null;
}

// what is said of a refusal never holds the word itself: the output of a run on GitHub is public too
function privateWord(commits, branch) {
  const count = (args) => Number(must('git', ['rev-list', '--count', ...args]));
  const going = count(outgoing(commits));
  if (going && going === count(commits)) return 'origin holds none of the commits that would go out, so what is public already cannot be told';
  const rules = [...nameRules(), ...RULES];
  const [named] = findings(rules, branch);
  const found = named ? `the name of the branch holds ${named.what}` : inFiles(rules, commits) ?? inCommits(rules, commits);
  return found && `${found}: the repository is public, so it is not pushed`;
}

export const dropAt = (sha, branch) => run('git', ['push', '--quiet', `--force-with-lease=refs/heads/${branch}:${sha}`, 'origin', `:refs/heads/${branch}`]);

export function runsOf(workflow, args) {
  const out = must('gh', ['run', 'list', ...args, '--event', 'push', '--limit', '100', '--json', 'databaseId,status,conclusion,headBranch,headSha,workflowName,attempt']);
  try {
    return JSON.parse(out || '[]').filter((r) => r.workflowName === workflow);
  } catch {
    throw new CannotAsk('cannot read the runs from GitHub');
  }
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
  const refused = publicOnly([commit], branch);
  if (refused) return { code: 2, lines: [`no candidate of ${batch}: ${refused}; nothing was pushed`] };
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

const treeOf = (commit) => must('git', ['rev-parse', `${commit}^{tree}`]);

function looks(say) {
  const root = must('git', ['rev-parse', '--show-toplevel']);
  for (const { name, needs, program, args } of LOOKS) {
    if (!fs.existsSync(path.join(root, needs))) continue;
    const r = run(program, args, undefined, root);
    if (r.status === 0) continue;
    if (r.status === null) throw new CannotAsk(`${name}: ${r.said}`);
    say(`gate: red, the merge itself fails the look "${name}":`);
    for (const line of `${r.out}\n${r.err}`.split('\n').filter((l) => l.trim()).slice(0, 30)) say(`  ${line}`);
    return 1;
  }
  return 0;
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
          const refused = publicOnly([merge.commit], branch);
          if (refused) {
            say(`gate: red, no candidate of ${short(tip)}: ${refused}`);
            return 1;
          }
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
  const merged = treeOf('HEAD');
  if (!green.some((g) => treeOf(g.sha) === merged) && looks(say)) return 1;
  const let_in = new Set(green.map((g) => g.tip));
  for (const { sha, branch } of branches()) {
    if (known(sha) && let_in.has(parents(sha)[1])) drop(branch);
  }
  return 0;
}

// landed: the target holds the tip; closed: no branch holds it any more
// a branch of a candidate or of a long run holds no tip: neither is work that somebody still has
const holds = (tip) => must('git', ['for-each-ref', '--contains', tip, '--format=%(refname)', 'refs/heads', 'refs/remotes']).split('\n')
  .some((ref) => ref && !/^refs\/remotes\/[^/]+\/(candidate|long)\//.test(ref));
const over = (tip) => run('git', ['merge-base', '--is-ancestor', tip, `refs/heads/${TARGET}`]).status === 0 || !holds(tip);

function tidyLong(lines) {
  const standing = branches(LONG_PREFIX);
  if (standing.some((b) => !known(b.sha))) must('git', ['fetch', '--quiet', 'origin', `+refs/heads/${LONG_PREFIX}*:refs/remotes/origin/${LONG_PREFIX}*`]);
  for (const { sha, branch } of standing) {
    const tip = parents(sha)[0];
    if (!tip || !over(tip)) continue;
    const seen = runsOf(LONG_WORKFLOW, ['--branch', branch]).filter((r) => r.headSha === sha);
    if (!seen.length || seen.some((r) => r.status !== 'completed')) continue;
    const gone = dropAt(sha, branch);
    lines.push(gone.status === 0 ? `took away ${branch}` : `cannot take away ${branch}: ${gone.said}`);
  }
}

export function tidy() {
  const standing = branches();
  if (standing.some((b) => !known(b.sha))) must('git', ['fetch', '--quiet', 'origin', `+refs/heads/${PREFIX}*:refs/remotes/origin/${PREFIX}*`]);
  const lines = [];
  for (const { sha, branch } of standing) {
    const tip = parents(sha)[1];
    if (!tip || !over(tip)) continue;
    const gone = drop(branch);
    lines.push(gone.status === 0 ? `took away ${branch}` : `cannot take away ${branch}: ${gone.said}`);
  }
  let code = 0;
  try {
    tidyLong(lines);
  } catch (error) {
    if (!(error instanceof CannotAsk)) throw error;
    lines.push(`candidate: cannot ask about the long runs: ${error.message}`);
    code = 126;
  }
  return { code, lines: lines.length ? lines : ['no candidate branch to take away'] };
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
