import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, git, PATIENCE, SCRIPT, track, until } from './helpers.mjs';
import { setup, of, settle } from './engine-kit.mjs';
import { readMessages } from '../lib/agentlog.mjs';
import { fakeT3, drive, agentLog, waits, presetTests } from './t3-workflow-kit.mjs';

test('t3-workflow: an engine killed with SIGKILL while a worker\'s thread still works leaves the worker to the next engine, which takes it up and lands its work with no second worker', { skip: process.platform === 'win32' }, withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('linger');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const first = track(spawn(process.execPath, [SCRIPT, '_engine'], { cwd: e.dir, env: e.env(), stdio: 'ignore' }));
  await until('the engine looks at the worker\'s waiting thread', () => shows() >= 1);
  const exited = new Promise((resolve) => first.once('exit', resolve));
  first.kill('SIGKILL');
  await exited;
  assert.deepEqual(of(e, 'agent.end'), [], 'the worker did not end with the engine');
  assert.ok(!t.calls().some((c) => c[1] === 'cancel'), 'the worker\'s run is not cancelled');
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => e.json(['show', '1']).column === 'done' && of(e, 'agent.end').length === 1, 'the landing');
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1], 'no second worker');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  assert.equal(t.starts().filter((x) => /brief B1\b/.test(x.payload.prompt)).length, 1, 'B1\'s worker is started in T3 once');
}));

test('t3-workflow: stopping a worker whose run has ended while its thread still works is refused, and the worker ends with its thread', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('linger');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2) {
    if (Date.now() > deadline) throw new Error('the thread never waited');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 50));
  }
  const r = e.run(['stop', 'A1', '--words', 'stop it']);
  assert.equal(r.code, 1, 'the stop is refused, not reported as done');
  assert.match(r.err, /^minions: A1 is not stopped: its run in T3 has ended, but its thread still works/m);
  assert.ok(!t.calls().some((c) => c[1] === 'cancel'), 'a run that has ended is not cancelled');
  assert.deepEqual(of(e, 'agent.end'), [], 'the worker goes on');
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => e.json(['show', '1']).column === 'done' && of(e, 'agent.end').length === 1, 'the landing');
  assert.deepEqual(of(e, 'agent.start').filter((a) => a.role === 'worker').map((a) => a.attempt), [1], 'no second worker');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  const end = readMessages('t3-json', agentLog(e, 1)).items.filter((m) => m.kind === 'ends');
  assert.equal(end.length, 1);
  assert.equal(end[0].text, 'reported B1');
}));

test('t3-workflow: cancelling a batch whose worker\'s run has ended while its thread still works says so, and keeps the worker running and its checkout until the thread ends', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('linger');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2) {
    if (Date.now() > deadline) throw new Error('the thread never waited');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 50));
  }
  e.ok(['engine', 'off', '--words', 'by hand']);
  const [ad] = of(e, 'batch.adopt');
  const stays = () => {
    assert.ok(fs.existsSync(ad.worktree), 'the checkout the thread works in stays');
    assert.notEqual(git(e.dir, 'branch', '--list', ad.branch), '', 'its branch stays');
  };
  const out = e.ok(['cancel', 'B1', '--why', 'not now']);
  assert.match(out, /^B1 cancelled: cards 1 back in Ready$/m);
  assert.doesNotMatch(out, /^A1 stopped/m);
  assert.match(out, /^A1 is not stopped: .* its thread still works, .* stop its thread in T3; A1 ends when the thread does$/m);
  assert.match(out, /^the worktree .* and the branch make-it stay: B1 still has A1 at work; /m);
  assert.equal(of(e, 'batch.cancel').length, 1);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.ok(!t.calls().some((c) => c[1] === 'cancel'), 'a run that has ended is not cancelled');
  stays();
  assert.match(e.ok(['tidy']), /^B1 cancelled: kept the worktree and the branch .*: A1 is still at work$/m);
  stays();
  e.ok(['next']);
  assert.deepEqual(of(e, 'agent.end'), []);
  assert.equal(e.json(['show', 'A1']).state, 'running');
  fs.writeFileSync(path.join(t.state, 'release'), '');
  const ended = Date.now() + PATIENCE;
  while (!of(e, 'agent.end').length) {
    if (Date.now() > ended) throw new Error('the worker never ended after its thread');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  assert.match(e.ok(['tidy']), /^B1 cancelled: removed the worktree and the branch /m);
  assert.ok(!fs.existsSync(ad.worktree));
}));

test('t3-workflow: cancelling a batch whose worker\'s run has not ended stops the worker and cancels its run', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('hang');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once']);
  const deadline = Date.now() + PATIENCE;
  while (!/"runId"/.test(fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log')) ? agentLog(e, 1) : '')) {
    if (Date.now() > deadline) throw new Error('the run never started');
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.match(e.ok(['cancel', 'B1', '--why', 'not now']), /^A1 stopped: it worked on B1, which is cancelled$/m);
  assert.deepEqual(t.calls().filter((c) => c[1] === 'cancel').map((c) => c[2]), [`run-${t.starts()[0].key}`]);
  assert.equal(of(e, 'agent.end')[0].state, 'lost');
  await settle(e);
}));

test('t3-workflow: a failed or cancelled run is a failed attempt with T3\'s reason; a paused one is cancelled so T3 does not run it again', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  t.mode('fail cancelled');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  await drive(e, () => of(e, 'agent.end').length >= 2, 'the second end');
  assert.deepEqual(of(e, 'agent.end').slice(0, 2).map((x) => x.state), ['failed', 'failed']);
  const [first, second] = [1, 2].map((no) => readMessages('t3-json', agentLog(e, no)).items.filter((m) => m.kind === 'ends').pop());
  assert.equal(first.text, 'work: the provider refused the model');
  assert.match(first.title, /^paused/);
  assert.equal(second.text, 'the owner cancelled it');
  const cancels = t.calls().filter((c) => c[1] === 'cancel');
  assert.equal(cancels.length, 1, 'only the paused run is cancelled');
  assert.equal(cancels[0][2], `run-${t.starts()[0].key}`);
  assert.equal(new Set(t.starts().slice(0, 2).map((s) => s.key)).size, 2, 'each attempt is a run of its own');
  assert.deepEqual(of(e, 'agent.start').slice(0, 2).map((a) => a.attempt), [1, 2]);
}));

test('t3-workflow: a usage limit in T3\'s reason is no attempt', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('limit');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  await drive(e, () => of(e, 'agent.end').length >= 1, 'the end');
  const [end] = of(e, 'agent.end');
  assert.equal(end.state, 'limit');
  assert.match(end.limit, /^Claude API rate limit reached/);
}));

test('t3-workflow: stopping an agent cancels its run in T3', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('hang cancelled');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['_engine', '--once']);
  const deadline = Date.now() + PATIENCE;
  while (!/"runId"/.test(fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log')) ? agentLog(e, 1) : '')) {
    if (Date.now() > deadline) throw new Error('the run never started');
    await new Promise((r) => setTimeout(r, 50));
  }
  e.ok(['stop', 'A1', '--words', 'stop it']);
  const cancels = t.calls().filter((c) => c[1] === 'cancel');
  assert.deepEqual(cancels.map((c) => c.slice(0, 5)), [['workflow', 'cancel', `run-${t.starts()[0].key}`, '--reason', 'stopped by Minions']]);
  assert.equal(of(e, 'agent.end')[0].state, 'lost');
  const end = readMessages('t3-json', agentLog(e, 1)).items.filter((m) => m.kind === 'ends').pop();
  assert.match(end.title, /^cancelled/);
  e.ok(['_engine', '--once']);
  assert.equal(t.calls().filter((c) => c[1] === 'cancel').length, 1, 'a run is cancelled once');
  await settle(e);
}));

test('t3-workflow: a worker whose thread changed in the last ten minutes is never reported silent, however small agent.silent is; a thread quiet for longer is', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('hold');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2) {
    if (Date.now() > deadline) throw new Error('the thread never waited');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 50));
  }
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  const stamp = path.join(t.state, 'at-run-' + t.starts()[0].key);
  fs.writeFileSync(stamp, new Date(Date.now() - 5 * 60000).toISOString());
  assert.deepEqual(waits(e), [], 'a thread that changed five minutes ago is not silent');
  fs.writeFileSync(stamp, new Date(Date.now() - 30 * 60000).toISOString());
  // health waits runs inside this test's own process, which keeps T3's answer about a thread for one watch interval; the runner sets that interval to half a second
  await new Promise((r) => setTimeout(r, 600));
  const [w] = waits(e);
  assert.equal(w.kind, 'silent');
  assert.match(w.text, /^A1 \(worker on B1\) silent for /);
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => of(e, 'agent.end').length === 1, 'the thread ended');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
}));

test('t3-workflow: a lead\'s answer that continues a worker\'s thread in a new run is followed: the log shows that run, the thread\'s last change is the agent\'s silence, and a stop is refused while it works', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('hold');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const shows = () => t.calls().filter((c) => c[0] === 'thread' && c[1] === 'show').length;
  const deadline = Date.now() + PATIENCE;
  while (shows() < 2) {
    if (Date.now() > deadline) throw new Error('the thread never waited');
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 50));
  }
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  const key = t.starts()[0].key;
  fs.writeFileSync(path.join(t.state, 'at-run-' + key), new Date(Date.now() - 30 * 60000).toISOString());
  const continued = path.join(t.state, 'continue-run-' + key + '.json');
  fs.writeFileSync(continued, JSON.stringify({ at: new Date().toISOString(), active: true, text: 'Two checks still fail' }));
  const last = e.json(['log', 'A1']).items.at(-1);
  assert.deepEqual([last.kind, last.title, last.text], ['says', 'run 2 · running', 'Two checks still fail']);
  assert.deepEqual(waits(e), [], 'the second run changed the thread just now, so the agent is not silent');
  const r = e.run(['stop', 'A1', '--words', 'stop it']);
  assert.equal(r.code, 1, 'the stop is refused while the second run works');
  assert.match(r.err, /^minions: A1 is not stopped: its run in T3 has ended, but its thread still works/m);
  assert.ok(!t.calls().some((c) => c[1] === 'cancel'), 'the run that ended is not cancelled');
  fs.writeFileSync(continued, JSON.stringify({ at: new Date().toISOString(), active: false, text: 'Both pass now' }));
  fs.writeFileSync(path.join(t.state, 'release'), '');
  await drive(e, () => of(e, 'agent.end').length === 1, 'the thread ended');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  const end = readMessages('t3-json', agentLog(e, 1)).items.filter((m) => m.kind === 'ends').pop();
  assert.equal(end.text, 'Both pass now', 'the attempt ends with the last words of the second run');
}));
