import fs from 'node:fs';
import path from 'node:path';

const [dir, ...args] = process.argv.slice(2);
const file = path.join(dir, 'world.json');
const world = JSON.parse(fs.readFileSync(file, 'utf8'));
const scene = world.scenes?.[process.env.GH_MODE] ?? world;
fs.appendFileSync(path.join(dir, 'calls.txt'), args.join(' ') + '\n');

const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const field = (name) => args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
const only = (record) => Object.fromEntries(flag('--json').split(',').map((k) => [k, record[k]]));
const print = (value) => process.stdout.write(JSON.stringify(value) + '\n');
const fail = (said) => {
  process.stderr.write(said + '\n');
  process.exit(1);
};

function runList() {
  const sha = flag('--commit');
  const branch = flag('--branch');
  const all = scene.runs ?? [];
  let list = all;
  if (sha !== undefined) list = scene.ofCommit?.[sha] ?? scene.ofCommit?.['*'] ?? all.filter((r) => r.headSha === sha);
  else if (scene.ofBranch === 'going') list = all.filter((r) => r.status !== 'completed');
  else if (branch !== undefined) list = scene.ofBranch ?? all.filter((r) => (r.headBranch ?? branch) === branch);
  print(list.slice(0, Number(flag('--limit') ?? 20)).map(only));
}

function rerun(id) {
  fs.appendFileSync(path.join(dir, 'reruns.txt'), args.join(' ') + '\n');
  const mine = (scene.runs ?? []).filter((r) => String(r.databaseId) === id);
  if (scene.refuseRerun || mine.some((r) => r.status !== 'completed')) fail('HTTP 403: This workflow is already running');
  if (!mine.length) return;
  for (const r of mine) Object.assign(r, { status: 'in_progress', conclusion: '' });
  fs.writeFileSync(file, JSON.stringify(world));
}

function pullRequest(matches) {
  const found = Object.entries(scene.pullRequests ?? {}).find(([url]) => matches(url));
  if (!found) fail('no pull requests found');
  return found[1];
}

function reviewThreads() {
  const address = `/${field('owner')}/${field('name')}/pull/${field('number')}`;
  const { threads = [] } = pullRequest((url) => url.endsWith(address));
  const nodes = threads.map((t) => ({ isResolved: t.isResolved, comments: { nodes: [{ url: t.url }] } }));
  print({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } } });
}

const [noun, verb, subject] = args;
if (scene.down) fail(scene.down);
if (noun === 'run' && verb === 'list') runList();
else if (noun === 'run' && verb === 'view' && args.includes('--json')) print({ jobs: scene.jobs?.[subject] ?? [] });
else if (noun === 'run' && verb === 'view' && args.includes('--log-failed')) process.stdout.write(scene.logs?.[subject] ?? '');
else if (noun === 'run' && verb === 'rerun') rerun(subject);
else if (noun === 'pr' && verb === 'view') print(only(pullRequest((url) => url === subject)));
else if (noun === 'api' && verb === 'graphql') reviewThreads();
else fail('unknown command ' + args.join(' '));
