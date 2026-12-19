import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './helpers.mjs';
import { settle, of } from './engine-kit.mjs';

const FAKE_GH = `import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\\/([A-Za-z]:)/, '$1'));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(here, 'calls.txt'), args.join(' ') + '\\n');
const at = args.indexOf('--commit');
const own = at >= 0 && fs.existsSync(path.join(here, 'state-' + args[at + 1] + '.txt')) ? path.join(here, 'state-' + args[at + 1] + '.txt') : path.join(here, 'state.txt');
const state = fs.existsSync(own) ? fs.readFileSync(own, 'utf8').trim() : 'none';
// the runs of the whole branch, which hold the next push while one goes: none listed here; push-groups.test.mjs fakes them
if (args[0] === 'run' && args[1] === 'list' && args.includes('--branch')) process.stdout.write('[]');
else if (args[0] === 'run' && args[1] === 'list') {
  const runs = state === 'none' ? [] : [{ databaseId: 7, name: 'ci', workflowName: 'CI', status: state === 'pending' ? 'in_progress' : 'completed', conclusion: state === 'pending' ? '' : state, url: 'https://github.com/o/r/actions/runs/7' }];
  process.stdout.write(JSON.stringify(runs));
} else if (args[0] === 'run' && args[1] === 'view' && args.includes('--json')) {
  process.stdout.write(JSON.stringify({ jobs: [{ name: 'test (windows-latest)', conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] }, { name: 'test (ubuntu-latest)', conclusion: 'success', steps: [{ name: 'Run tests', conclusion: 'success' }] }] }));
} else if (args[0] === 'run' && args[1] === 'view' && args.includes('--log-failed')) {
  process.stdout.write('test (windows-latest)\\tRun tests\\t2026-12-06T10:00:00.1234567Z ✖ landing keeps the tip (12.3ms)\\n');
  process.stdout.write('test (windows-latest)\\tRun tests\\t2026-12-06T10:00:01.1234567Z not ok 3 - hub restarts on a new plugin\\n');
  process.stdout.write('test (windows-latest)\\tRun tests\\t2026-12-06T10:00:02.1234567Z ✖ failing tests:\\n');
} else process.exit(1);
`;

export function fakeGh(e, state) {
  const dir = path.join(e.base, 'fake-bin');
  fs.mkdirSync(dir, { recursive: true });
  const js = path.join(dir, 'gh.mjs');
  fs.writeFileSync(js, FAKE_GH);
  if (process.platform === 'win32') fs.writeFileSync(path.join(dir, 'gh.cmd'), `@node "${js}" %*\r\n`);
  else fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\nexec node "${js}" "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'state.txt'), state);
  return {
    env: { PATH: [dir, e.env().PATH].join(path.delimiter) },
    set: (s) => fs.writeFileSync(path.join(dir, 'state.txt'), s),
    setFor: (commit, s) => fs.writeFileSync(path.join(dir, 'state-' + commit + '.txt'), s),
    lists: () => (fs.existsSync(path.join(dir, 'calls.txt')) ? fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').split('\n').filter((l) => l.startsWith('run list')).length : 0),
  };
}

const FAKE_CI = `import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\\/([A-Za-z]:)/, '$1'));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(here, 'calls.txt'), args.join(' ') + '\\n');
const ci = JSON.parse(fs.readFileSync(path.join(here, 'ci.json'), 'utf8'));
if (args[0] === 'run' && args[1] === 'list') process.stdout.write(JSON.stringify(args.includes('--commit') ? ci.runs[args[args.indexOf('--commit') + 1]] ?? [] : Object.values(ci.runs).flat().filter((r) => r.status !== 'completed')));
else if (args[0] === 'run' && args[1] === 'view' && args.includes('--json')) process.stdout.write(JSON.stringify({ jobs: ci.jobs[args[2]] ?? [] }));
else if (args[0] === 'run' && args[1] === 'view' && args.includes('--log-failed')) process.stdout.write(ci.logs[args[2]] ?? '');
else if (args[0] === 'run' && args[1] === 'rerun') {
  const mine = Object.values(ci.runs).flat().filter((r) => String(r.databaseId) === args[2]);
  if (fs.existsSync(path.join(here, 'refuse-reruns')) || mine.some((r) => r.status !== 'completed')) {
    process.stderr.write('HTTP 403: This workflow is already running\\n');
    process.exit(1);
  }
  for (const r of mine) { r.status = 'in_progress'; r.conclusion = ''; }
  fs.writeFileSync(path.join(here, 'ci.json'), JSON.stringify(ci));
} else process.exit(1);
`;

export function fakeCi(e) {
  const dir = path.join(e.base, 'fake-bin');
  fs.mkdirSync(dir, { recursive: true });
  const js = path.join(dir, 'gh.mjs');
  fs.writeFileSync(js, FAKE_CI);
  if (process.platform === 'win32') fs.writeFileSync(path.join(dir, 'gh.cmd'), `@node "${js}" %*\r\n`);
  else fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\nexec node "${js}" "$@"\n`, { mode: 0o755 });
  const answers = { runs: {}, jobs: {}, logs: {} };
  const write = () => fs.writeFileSync(path.join(dir, 'ci.json'), JSON.stringify(answers));
  write();
  const run = (commit, id, conclusion, jobs, tests = []) => {
    answers.runs[commit] = [{ databaseId: id, name: 'ci', workflowName: 'CI', status: 'completed', conclusion, url: `https://github.com/o/r/actions/runs/${id}` }];
    answers.jobs[id] = jobs.map((j, i) => ({ databaseId: id * 100 + i, ...j }));
    answers.logs[id] = tests.map((t) => `not ok 1 - ${t}\n`).join('');
    write();
  };
  return {
    env: { PATH: [dir, e.env().PATH].join(path.delimiter) },
    run,
    going(commit, id) {
      answers.runs[commit] = [{ databaseId: id, name: 'ci', workflowName: 'CI', status: 'in_progress', conclusion: '', url: `https://github.com/o/r/actions/runs/${id}` }];
      write();
    },
    calls: () => {
      try {
        return fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').split('\n').filter(Boolean).length;
      } catch {
        return 0;
      }
    },
    refuseReruns(on) {
      if (on) fs.writeFileSync(path.join(dir, 'refuse-reruns'), '');
      else fs.rmSync(path.join(dir, 'refuse-reruns'), { force: true });
    },
    reruns: () => {
      try {
        return fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').split('\n').filter((l) => l.startsWith('run rerun')).length;
      } catch {
        return 0;
      }
    },
    red(commit, id, jobs, tests) {
      run(commit, id, 'failure', jobs.map((name) => ({ name, conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] })), tests);
    },
  };
}

export function bareRemote(e) {
  const bare = path.join(e.base, 'remote.git');
  git(e.base, 'init', '-q', '--bare', bare);
  git(e.dir, 'remote', 'add', 'origin', bare);
  return { at: (branch) => { try { return git(bare, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`); } catch { return null; } } };
}

// an empty commit on the target, answered red and read before the test's own commits: a red result of a test files no card on its first run,
// so the red run the test means after it is the second one in a row, and a card is filed as before; no card and no batch is made for it
export function firstRed(e, env, answer) {
  git(e.dir, 'commit', '--allow-empty', '-q', '-m', 'an empty commit for the first red run');
  const commit = git(e.dir, 'rev-parse', 'HEAD');
  answer(commit);
  const read = () => of(e, 'ci').some((c) => c.commit === commit && c.state === 'red');
  for (let i = 0; i < 3 && !read(); i++) e.ok(['_engine', '--once'], { env });
  assert.ok(read(), 'the first red run is read');
  return commit;
}

export async function landCard(e, title, env) {
  e.ok(['add', '--tag', 'feature:work', title, '--c', 'it works', '--area', 'a', '--words', 'w']);
  const out = e.ok(['_engine', '--once'], { env });
  assert.match(out, /dispatched/);
  await settle(e);
  return e.ok(['_engine', '--once'], { env });
}
