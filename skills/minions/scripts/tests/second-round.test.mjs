import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { withEnv, script, commitFile, git, codeOf, SCRIPT, stopServer, wtOf, PATIENCE, track, explainFailure } from './helpers.mjs';
import { append } from '../lib/store.mjs';
import { keepRef } from '../lib/git.mjs';
import { pidAlive } from '../lib/util.mjs';


function okCheck(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

function inbox(e, lbl, data) {
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${lbl}.json`), JSON.stringify(data));
}

function loopOf(e) {
  return e.events().find((x) => x.do === 'init').loop;
}

test('the name owner is refused for a worker and a reviewer', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'login', '--c', '[run] green', '--class', 'critical', '--words', 'make login']);
  const named = e.run(['dispatch', '1', '--worker', 'owner']);
  assert.equal(named.code, 1, named.all);
  assert.match(named.err, /owner is the owner's name/);
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.equal(e.run(['takeover', 'B1', '--worker', 'owner', '--why', 'fresh eyes']).code, 1);
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.run(['review', 'B1', '--reviewer', 'owner']).code, 1);
  assert.ok(!e.events().some((x) => x.worker === 'owner' || x.reviewer === 'owner'));
  assert.match(e.ok(['next']), /B1/);
}));

test('every hint to accept a card carries the owner\'s words, under any intake', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--intake', 'open']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(e.ok(['add', 'a dark mode', '--kind', 'idea', '--c', '[see] dark', '--plain', 'Nights would be easier on the eyes.']), /^1 ideas \(waits for the owner: minions accept 1 --words "…"\)$/m);
  const r = e.run(['dispatch', '1', '--here']);
  assert.equal(r.code, 1);
  assert.match(r.err, /^try: minions accept 1 --words "/m);
}));

test('the lead brief of an escalated batch offers smaller cards for the owner to swap in, not a drop', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'search', '--c', '[run] green', '--words', 'add search']);
  e.ok(['dispatch', '1']);
  const batch = e.events().find((x) => x.do === 'batch.open').id;
  append(e.dir, { by: 'engine' }, [{ do: 'lead.open', no: '+', situation: 'escalated', ref: batch }]);
  const brief = e.ok(['brief', 'L1']);
  assert.match(brief, /propose smaller cards and ask the owner to swap them in: minions add … --plain "…" --kind idea --from 1, then minions ask "<the swap you propose, in plain words>\?" --context "…" --option "<choice> => <what it leads to>" --option "<choice> => <what it leads to>" --recommend <n> --because "…" --blocks 1/);
  assert.doesNotMatch(brief, /minions drop/);
}));

test('a busy landing keeps the merge under a ref, puts the worktree back on its branch and exits 1', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'readme', '--c', '[run] green', '--words', 'fix the readme']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const branch = git(wt, 'rev-parse', '--abbrev-ref', 'HEAD');
  commitFile(wt, 'README.md', 'from the batch\n', '1: readme');
  fs.writeFileSync(path.join(e.dir, 'README.md'), 'the owner types here\n');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 green, not landed/);
  const busy = e.events().filter((x) => x.do === 'batch.fail').pop();
  assert.equal(git(wt, 'rev-parse', '--abbrev-ref', 'HEAD'), branch);
  assert.equal(git(e.dir, 'rev-parse', keepRef(loopOf(e), 'B1')), busy.commit);
  const again = e.run(['land', 'B1']);
  assert.equal(again.code, 1, again.all);
  assert.match(again.out, /B1 green, not landed/);
  git(e.dir, 'checkout', '--', 'README.md');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), busy.commit);
  assert.equal(git(e.dir, 'for-each-ref', 'refs/keep/'), '');
}));

test('after a red landing the files the check made are gone, and the next report lands', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nfs.writeFileSync('check-output.txt', 'ran\\n');\nprocess.exit(!fs.existsSync('work.txt') || fs.existsSync('ok.txt') ? 0 : 1);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  assert.match(e.run(['report', 'B1', '--done', 'all'], { cwd: wt }).all, /B1 back to you: landing check fast RED/);
  assert.ok(!fs.existsSync(path.join(wt, 'check-output.txt')));
  commitFile(wt, 'ok.txt', 'ok\n', '1: ok');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at/);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('a batch whose worktree folder was deleted lands from its branch', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'land by hand']);
  e.ok(['add', '--tag', 'feature:work', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  fs.rmSync(wt, { recursive: true, force: true });
  const out = e.ok(['land', 'B1']);
  assert.match(out, /the worktree of B1 was gone: made it again/);
  assert.match(out, /B1 landed at/);
  assert.ok(fs.existsSync(path.join(e.dir, 'work.txt')));
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('revert makes a folder of its own where a folder of the old name stands, and leaves that folder alone', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const there = path.join(e.wt, `${loopOf(e)}-B1-revert`);
  git(e.dir, 'worktree', 'add', '-q', '--detach', there, 'main');
  fs.writeFileSync(path.join(there, 'mine.txt'), 'mine\n');
  const r = e.run(['revert', 'B1', '--why', 'wrong']);
  assert.equal(r.code, 0, r.all);
  assert.match(r.all, /B1 reverted at/);
  assert.ok(fs.existsSync(path.join(there, 'mine.txt')));
}));

test('revert checkouts: a revert that crashed leaves its folder behind; the next revert of the same batch finds it, removes it and runs its check', withEnv({}, explainFailure((e) => {
  const check = path.join(e.base, 'scripts', 'check.mjs');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const log = path.join(e.base, 'checked-in');
  const pidFile = path.join(e.base, 'reverter-pid');
  const folders = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
  const logged = `fs.appendFileSync(${JSON.stringify(log)}, process.cwd() + '\\n');`;
  // the check of the revert kills the process that reverts, as a crash of that process would
  fs.writeFileSync(check, `import fs from 'node:fs';\n${logged}\nprocess.kill(Number(fs.readFileSync(${JSON.stringify(pidFile)}, 'utf8')), 'SIGKILL');\nprocess.exit(0);\n`);
  const lib = path.join(path.dirname(SCRIPT), 'lib');
  const reverter = path.join(e.base, 'reverter.mjs');
  fs.writeFileSync(reverter, `import fs from 'node:fs';\nimport { engineCtx } from ${JSON.stringify(pathToFileURL(path.join(lib, 'engine.mjs')).href)};\nimport { revert } from ${JSON.stringify(pathToFileURL(path.join(lib, 'batches.mjs')).href)};\nfs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nconst ctx = engineCtx(${JSON.stringify(e.dir)}, process.env);\nconst batch = [...ctx.board().batches.values()].find((x) => x.no === 1);\nrevert(ctx, batch, 'wrong');\n`);
  const crash = spawnSync(process.execPath, [reverter], { encoding: 'utf8', env: e.env(), timeout: PATIENCE });
  if (process.platform === 'win32') assert.ok(crash.status !== 0 && folders().length > 0, `${crash.stdout}${crash.stderr}`);
  else assert.equal(crash.signal, 'SIGKILL', `${crash.stdout}${crash.stderr}`);
  const [left] = folders();
  assert.ok(left && fs.existsSync(left), 'the crashed revert left its folder behind');
  fs.writeFileSync(check, `import fs from 'node:fs';\n${logged}\nprocess.exit(0);\n`);
  const r = e.run(['revert', 'B1', '--why', 'wrong']);
  assert.equal(r.code, 0, r.all);
  assert.match(r.all, /B1 reverted at/);
  assert.equal(fs.existsSync(left), false, 'the next revert removed the folder the crashed one left');
  assert.notEqual(folders().at(-1), left, 'the next revert checked in a folder of its own');
})));

test('a red landing check on a revert is not a red run on the target, so a defect from it waits for the owner', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('work.txt') ? 0 : 1);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'work', '--c', '[run] green', '--words', 'do the work']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'work\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.run(['revert', 'B1', '--why', 'wrong']).code, 1);
  const red = e.events().filter((x) => x.do === 'run' && x.check === 'fast' && x.exit !== 0).pop();
  assert.equal(red.where, 'landing');
  e.ok(['add', '--plain', 'The owner would lose time.', 'the revert breaks the check', '--kind', 'defect', '--from', `R${red.no}`]);
  assert.equal(e.json(['show', '2']).column, 'ideas');
}));

test('a green landing check on a merge that never reached the target proves nothing for a card landed before', withEnv({}, (e) => {
  const ok = script(e, 'ok.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${ok}`, '--check', `full=${ok}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run:full] the full suite', '--area', 'a', '--words', 'one']);
  e.ok(['add', '--tag', 'feature:work', 'readme', '--c', '[run] green', '--area', 'b', '--words', 'two']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt1, 'one.txt', 'one\n', '1: one');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /B1 landed at/);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.ok(['set', 'land.check', 'full', '--words', 'land on the full suite']);
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'README.md', 'from the batch\n', '2: readme');
  fs.writeFileSync(path.join(e.dir, 'README.md'), 'the owner types here\n');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /B2 green, not landed/);
  assert.equal(e.json(['show', '1']).column, 'checking');
  git(e.dir, 'checkout', '--', 'README.md');
  e.ok(['land', 'B2']);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('on a declared card, a run with no commit proves nothing', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'docs', '--c', '[run] green', '--words', 'write the docs']);
  e.ok(['done', '1', '--note', 'written']);
  const outside = path.join(e.base, 'outside');
  fs.mkdirSync(outside);
  e.ok(['run', 'fast', '--root', e.dir], { cwd: outside });
  assert.equal(e.events().filter((x) => x.do === 'run').pop().commit, null);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.ok(['run', 'fast']);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('whoever declared a card done cannot see it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'copy', '--c', '[see] it reads well', '--words', 'write the copy']);
  e.ok(['done', '1', '--note', 'written', '--by', 'w7']);
  const r = e.run(['see', '1', '--note', 'fine', '--by', 'w7']);
  assert.equal(r.code, 1);
  assert.match(r.err, /w7 declared card 1 done/);
  assert.equal(e.json(['show', '1']).column, 'checking');
  e.ok(['see', '1', '--note', 'fine', '--by', 'r2']);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('an agent cannot make an accepted card wait after a card in ideas', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'checkout', '--c', '[see] it pays', '--words', 'build the checkout']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'a wish', '--c', '[see] it is there']);
  assert.equal(e.json(['show', '2']).column, 'ideas');
  assert.equal(e.run(['edit', '1', '--after', '2']).code, 1);
  assert.equal(e.json(['show', '1']).column, 'ready');
  e.ok(['edit', '1', '--after', '2', '--words', 'wait for the wish']);
}));

test('a review that has no code refuses a verdict until it is opened again', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'login', '--c', '[run] green', '--class', 'critical', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n').filter((l) => !l.includes('"review.code"')).join('\n'));
  }
  inbox(e, 'V1', { findings: [], covered: 'everything' });
  const none = e.run(['verdict', 'V1']);
  assert.equal(none.code, 1);
  assert.match(none.err, /V1 has no code/);
  assert.match(none.err, /open the review again \(minions review B1\)/);
  const again = e.ok(['review', 'B1']);
  assert.match(again, /^V1 open: batch B1/m);
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(again)]), /^V1 approve: B1/m);
}));

test('the engine starts no reviewer on a review opened by hand and keeps its code', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'login', '--c', '[run] green', '--class', 'critical', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = codeOf(e.ok(['review', 'B1']));
  const idle = `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`;
  e.ok(['set', 'runner.worker.cmd', idle, '--words', 'use it']);
  e.ok(['set', 'runner.reviewer.cmd', idle, '--words', 'use it']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['_engine', '--once']);
  assert.equal(e.events().filter((x) => x.do === 'review.code').length, 1);
  assert.ok(!e.events().some((x) => x.do === 'agent.start' && x.role === 'reviewer'));
  inbox(e, 'V1', { findings: [], covered: 'everything' });
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^V1 approve: B1/m);
}));

test('with the engine on and no reviewer runner, a review the policy needs stays among the console\'s moves', withEnv({}, (e) => {
  okCheck(e);
  e.ok(['add', '--tag', 'feature:work', 'login', '--c', '[run] green', '--class', 'critical', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'workers only']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['_engine', '--once']);
  assert.ok(!e.events().some((x) => x.do === 'review.open'));
  assert.match(e.ok(['next']), /B1 is reported and needs a review before it lands +→ minions review B1/);
}));

test('the first debt review starts at the commit of init', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--mode', 'balanced', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'side.txt', 'side\n', 'side work');
  e.ok(['add', '--tag', 'feature:work', 'settings', '--c', '[run] green', '--c', '[see] reads well', '--words', 'settings page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'settings.txt', 'settings\n', '1: settings');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', '--debt']);
  assert.equal(e.events().find((x) => x.do === 'review.open').from, start);
}));

function startServer(e, extra = []) {
  const child = track(spawn(process.execPath, [SCRIPT, 'serve', '--port', '0', ...extra], { cwd: e.dir, env: e.env() }));
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n/m);
      if (m) resolve({ child, url: m[1] });
    });
    child.on('close', (code) => reject(new Error(`serve ended with ${code}: ${out}`)));
  });
}

test('serve --stop returns when the server and its engine are both gone', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const { child } = await startServer(e);
  const rec = JSON.parse(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'server.json'), 'utf8'));
  assert.ok(rec.engine && pidAlive(rec.engine));
  const closed = new Promise((r) => child.once('close', r));
  assert.match(e.ok(['serve', '--stop']), /stopped the server/);
  assert.ok(!pidAlive(rec.engine), 'the engine still runs');
  await closed;
  fs.rmSync(e.dir, { recursive: true });
}));

test('serve --host with an address of this machine answers on the URL it prints', withEnv({ git: false }, async (e, t) => {
  const address = Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
  if (!address) return t.skip('this machine has no address outside the loopback');
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const { child, url } = await startServer(e, ['--host', address]);
  try {
    assert.equal(new URL(url).hostname, address);
    const res = await fetch(new URL('state', url));
    assert.equal(res.status, 200);
    assert.equal(e.ok(['serve', '--status']).trim(), url);
  } finally {
    await stopServer(e, child);
  }
}));

test('serve --stop and --status keep the record of a server that does not answer while its process lives', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const mute = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const gone = new Promise((r) => mute.once('exit', r));
  const closedPort = await new Promise((r) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });
  const url = `http://127.0.0.1:${closedPort}/`;
  const file = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.writeFileSync(file, JSON.stringify({ pid: mute.pid, engine: null, port: closedPort, url, started: new Date().toISOString(), id: 'mute-server' }));
  try {
    assert.equal(e.ok(['serve', '--status']).trim(), `no answer from ${url}; its process ${mute.pid} still runs`);
    const stop = e.run(['serve', '--stop']);
    assert.notEqual(stop.code, 0);
    assert.match(stop.all, /was not stopped: it does not answer/);
    assert.ok(fs.existsSync(file), 'the record is gone');
    assert.ok(pidAlive(mute.pid), 'the process was killed');
  } finally {
    mute.kill('SIGKILL');
  }
  await gone;
  assert.equal(e.ok(['serve', '--stop']).trim(), 'not running');
  assert.ok(!fs.existsSync(file));
}));

test('the helper that stops a server fails when it had to kill it', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const stays = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  try {
    await assert.rejects(stopServer(e, stays, 200), /had to kill it/);
  } finally {
    stays.kill('SIGKILL');
  }
}));

test('serve --stop keeps the record of a living server while another server answers at its address', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const mine = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const http = await import('node:http');
  const stranger = http.createServer((req, res) => res.end(JSON.stringify({ id: 'another-server' })));
  const port = await new Promise((r) => stranger.listen(0, '127.0.0.1', () => r(stranger.address().port)));
  const url = `http://127.0.0.1:${port}/`;
  const file = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.writeFileSync(file, JSON.stringify({ pid: mine.pid, engine: null, port, url, started: new Date().toISOString(), id: 'recorded-server' }));
  // the tool asks the stranger above for its id, so the tool must run while this process keeps answering: never with spawnSync
  const tool = (args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { cwd: e.dir, env: e.env() });
    let out = '';
    let all = '';
    child.stdout.on('data', (d) => { out += d; all += d; });
    child.stderr.on('data', (d) => { all += d; });
    const late = setTimeout(() => child.kill('SIGKILL'), PATIENCE);
    child.once('error', (err) => { clearTimeout(late); reject(err); });
    child.once('close', (code) => { clearTimeout(late); resolve({ code, out, all }); });
  });
  try {
    const status = await tool(['serve', '--status']);
    assert.equal(status.code, 0, status.all);
    assert.equal(status.out.trim(), `no answer from ${url}; its process ${mine.pid} still runs`);
    const stop = await tool(['serve', '--stop']);
    assert.notEqual(stop.code, 0);
    assert.match(stop.all, /was not stopped/);
    assert.ok(fs.existsSync(file), 'the record is gone');
    assert.ok(pidAlive(mine.pid), 'the process was killed');
  } finally {
    mine.kill('SIGKILL');
    stranger.closeAllConnections?.();
    await new Promise((r) => stranger.close(r));
  }
}));
