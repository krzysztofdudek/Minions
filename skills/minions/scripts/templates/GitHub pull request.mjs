import { spawnSync } from 'node:child_process';
import { launchSpec } from '../lib/runners.mjs';
import { neverStarted } from '../lib/github.mjs';

// The state of a pull request (MINIONS_PR_URL), read from GitHub with gh. It prints one JSON object
// {"gates":"green|red|pending","remarks":["<address>", …],"mergeable":true|false}: the remarks are the review threads not resolved.
// A check whose job never started says nothing about the change: it is not red, and the gates stay pending.
// It exits 1 with one line on stderr when it cannot answer.

const RED_CONCLUSIONS = new Set(['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);
const RED_STATES = new Set(['FAILURE', 'ERROR']);
const PENDING_STATES = new Set(['PENDING', 'EXPECTED']);
const MERGEABLE = new Set(['CLEAN', 'HAS_HOOKS', 'UNSTABLE']);
const QUERY = 'query($owner: String!, $name: String!, $number: Int!, $after: String) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { isResolved comments(first: 1) { nodes { url } } } } } } }';

class Stop extends Error {}

const cut = (s, n) => {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

function gh(args) {
  const launch = launchSpec(['gh', ...args], process.env);
  const r = spawnSync(launch.argv[0], launch.argv.slice(1), { encoding: 'utf8', timeout: 60000, windowsHide: true, windowsVerbatimArguments: launch.verbatim, maxBuffer: 64 * 1024 * 1024 });
  return { ok: !r.error && r.status === 0, out: r.stdout ?? '', err: String(r.stderr || r.error?.message || '').trim(), missing: r.error?.code === 'ENOENT' };
}

function ghJson(args, what) {
  const r = gh(args);
  if (r.missing) throw new Stop('gh is not installed on this machine');
  if (!r.ok) throw new Stop(`${what} ended with an error: ${cut(r.err.split('\n')[0] ?? '', 160)}`);
  let o = null;
  try {
    o = JSON.parse(r.out);
  } catch {
    o = null;
  }
  if (o === null || typeof o !== 'object') throw new Stop(`${what} answered something the tool does not read`);
  return o;
}

const JOB_ADDRESS = /\/actions\/runs\/(\d+)\/jobs?\/(\d+)/;

function jobReader(repo) {
  const runs = new Map();
  return (check) => {
    const m = JOB_ADDRESS.exec(check.detailsUrl ?? '');
    if (!m) return null;
    const [, run, job] = m;
    if (!runs.has(run)) runs.set(run, ghJson(['run', 'view', run, '--repo', repo, '--json', 'jobs'], 'gh run view').jobs ?? []);
    return runs.get(run).find((j) => String(j.databaseId) === job) ?? null;
  };
}

function gatesOf(rollup, jobOf) {
  let red = false;
  let pending = false;
  for (const c of rollup) {
    if (c.__typename === 'StatusContext' || (c.state !== undefined && c.status === undefined)) {
      if (RED_STATES.has(c.state)) red = true;
      else if (PENDING_STATES.has(c.state)) pending = true;
    } else if (c.status !== 'COMPLETED') pending = true;
    else if (RED_CONCLUSIONS.has(c.conclusion)) {
      const job = jobOf(c);
      if (job && neverStarted(job)) pending = true;
      else red = true;
    }
  }
  return red ? 'red' : pending ? 'pending' : 'green';
}

function unresolved(owner, name, number) {
  const out = [];
  let after = null;
  for (;;) {
    const args = ['api', 'graphql', '-f', `query=${QUERY}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `number=${number}`];
    if (after) args.push('-f', `after=${after}`);
    const threads = ghJson(args, 'gh api graphql').data?.repository?.pullRequest?.reviewThreads;
    if (!threads || !Array.isArray(threads.nodes)) throw new Stop('gh api graphql answered something the tool does not read');
    for (const t of threads.nodes) {
      const address = t.comments?.nodes?.[0]?.url;
      if (!t.isResolved && address) out.push(String(address));
    }
    if (!threads.pageInfo?.hasNextPage) return out;
    after = threads.pageInfo.endCursor;
  }
}

function main() {
  const url = process.env.MINIONS_PR_URL ?? '';
  const m = /^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(url);
  if (!m) throw new Stop(`the address of the pull request is not one this reads: ${url || 'none'}`);
  const [, host, owner, name, number] = m;
  const view = ghJson(['pr', 'view', url, '--json', 'state,mergeStateStatus,statusCheckRollup'], 'gh pr view');
  const remarks = unresolved(owner, name, number);
  const gates = gatesOf(Array.isArray(view.statusCheckRollup) ? view.statusCheckRollup : [], jobReader(`${host}/${owner}/${name}`));
  process.stdout.write(JSON.stringify({ gates, remarks, mergeable: view.state === 'OPEN' && MERGEABLE.has(view.mergeStateStatus) }) + '\n');
}

try {
  main();
} catch (e) {
  if (!(e instanceof Stop)) throw e;
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
}
