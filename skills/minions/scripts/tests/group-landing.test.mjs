import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { withEnv, script, git, commitFile, codeOf, SCRIPT, wtOf, PATIENCE } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { landTogether, checkApart } from '../lib/batches.mjs';
import { proposals } from '../lib/moves.mjs';
import { markLanding } from '../lib/store.mjs';
import { setup, tick, of, settle } from './engine-kit.mjs';
import { logPath } from '../lib/logs.mjs';

// a live process holds the engine's lock, as a hub or a server driving the engine here does
function drive(e) {
  const dir = path.join(e.dir, '.minions', 'local', 'engine.lock');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'owner'), `${process.pid}\n${new Date().toISOString()}\nengine\n`);
  fs.writeFileSync(path.join(dir, 'holder.json'), JSON.stringify({ pid: process.pid, via: 'serve', url: null, parent: null }));
}

function holdLanding(e) {
  const lock = path.join(path.resolve(e.dir, git(e.dir, 'rev-parse', '--git-common-dir')), 'minions-land.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), `${process.pid}\n${new Date().toISOString()}\nanother landing\n`);
  return () => fs.rmSync(lock, { recursive: true, force: true });
}

function board(e, check = 'process.exit(0)\n') {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', check)}`]);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'an idle worker']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  drive(e);
}

function handBatch(e, no, file, text = `${file}\n`, area = `a${no}`) {
  e.ok(['add', '--tag', 'feature:work', `card ${no}`, '--c', '[run] green', '--area', area, '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, file, text, `${no}: ${file}`);
  return wt;
}

const at = (text) => new RegExp(`^\\d\\d:\\d\\d:\\d\\d ${text}$`, 'm');
const landingChecks = (e) => of(e, 'run').filter((r) => r.check === 'fast' && r.where === 'landing');
const firstParents = (e, n, format = '%s') => git(e.dir, 'log', '--first-parent', `--format=${format}`, `-${n}`, 'main').split('\n');
const landOf = (e, no) => of(e, 'batch.land').find((x) => x.batch === of(e, 'batch.open')[no - 1].id);

test('group landing: with the engine on, workers report while another landing holds the lock, and their three batches land together after one landing check', withEnv({}, async (e) => {
  setup(e);
  drive(e);
  for (const a of ['a', 'b', 'c']) e.ok(['add', '--tag', 'feature:work', `make ${a}`, '--c', '[run] green', '--area', a, '--words', 'w']);
  const release = holdLanding(e);
  let out;
  try {
    out = tick(e);
    await settle(e);
  } finally {
    release();
  }
  assert.match(out, /B1 dispatched[\s\S]*B2 dispatched[\s\S]*B3 dispatched/);
  for (const no of [1, 2, 3]) {
    assert.equal(e.json(['show', `B${no}`]).state, 'reported');
    assert.match(fs.readFileSync(logPath(e.dir, `A${no}.log`), 'utf8'), new RegExp(`B${no} reported: the engine lands it with the other batches that are ready\\. Your part is done\\.`));
  }
  assert.equal(of(e, 'batch.land').length, 0);
  const landed = tick(e);
  assert.match(landed, at('B\\d B\\d B\\d landed together at [0-9a-f]{7} · fast green in .* \\(R\\d+\\).*'));
  const lands = of(e, 'batch.land');
  assert.deepEqual(['B1', 'B2', 'B3'].map((x) => e.json(['show', x]).state), ['landed', 'landed', 'landed']);
  assert.equal(landingChecks(e).length, 1);
  const run = landingChecks(e)[0];
  assert.deepEqual(new Set(lands.map((x) => x.run)), new Set([run.id]));
  assert.equal(run.batch, undefined);
  assert.equal(run.group.length, 3);
  const runNo = /together at .*\(R(\d+)\)/.exec(landed)[1];
  assert.match(e.ok(['show', 'B1']), new RegExp(`^log here, goes .*: .*\\bR${runNo}\\b`, 'm'));
  assert.equal(git(e.dir, 'rev-parse', 'main'), run.commit);
  assert.deepEqual(firstParents(e, 3, '%H').sort(), [1, 2, 3].map((no) => landOf(e, no).commit).sort());
  for (const s of firstParents(e, 3)) assert.match(s, /^Merge branch '[a-z0-9-]+'$/);
  assert.deepEqual(new Set(lands.map((x) => x.commit)).size, 3);
  for (const x of lands) assert.equal(x.checked ?? x.commit, run.commit);
  for (const no of [1, 2, 3]) assert.equal(e.json(['show', String(no)]).column, 'done');
  for (const a of ['B1', 'B2', 'B3']) assert.ok(fs.existsSync(path.join(e.dir, `work-${a}.txt`)));
}));

test('group landing: a red group lands the good batches one at a time and sends back only the one that breaks it, with its red run named', withEnv({}, (e) => {
  board(e, "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  const wts = [handBatch(e, 1, 'one.txt'), handBatch(e, 2, 'broken.txt'), handBatch(e, 3, 'three.txt')];
  wts.forEach((wt, i) => assert.match(e.ok(['report', `B${i + 1}`, '--done', 'all'], { cwd: wt }), new RegExp(`^B${i + 1} reported: the engine lands it`, 'm')));
  assert.equal(landingChecks(e).length, 0);
  const out = tick(e);
  const [group] = landingChecks(e);
  assert.deepEqual(group.group.length, 3);
  assert.notEqual(group.exit, 0);
  assert.match(out, at(`B1 B2 B3 together: landing check fast RED \\(R${group.no}\\); main was not touched; they land one at a time`));
  assert.match(out, at('B1 landed at [0-9a-f]{7} · fast green .*'));
  const back = of(e, 'batch.fail').filter((f) => f.kind === 'red');
  assert.equal(back.length, 1);
  assert.equal(back[0].batch, of(e, 'batch.open')[1].id);
  const red = of(e, 'run').find((r) => r.id === back[0].run);
  assert.notEqual(red.exit, 0);
  assert.equal(red.batch, back[0].batch);
  assert.match(out, at(`B2 back to you: landing check fast RED \\(R${red.no}\\); main was not touched`));
  assert.match(out, at('B3 landed at [0-9a-f]{7} · fast green .*'));
  assert.deepEqual(['B1', 'B2', 'B3'].map((x) => e.json(['show', x]).state), ['landed', 'back', 'landed']);
  assert.ok(!fs.existsSync(path.join(e.dir, 'broken.txt')));
  assert.deepEqual(firstParents(e, 2, '%H'), [landOf(e, 3).commit, landOf(e, 1).commit]);
}));

test('group landing: a batch that conflicts with one before it stays out of the group; the others land together and it goes back with the conflict', withEnv({}, (e) => {
  board(e);
  const wts = [handBatch(e, 1, 'shared.txt', 'one\n'), handBatch(e, 2, 'shared.txt', 'two\n'), handBatch(e, 3, 'three.txt')];
  wts.forEach((wt, i) => e.ok(['report', `B${i + 1}`, '--done', 'all'], { cwd: wt }));
  const out = tick(e);
  assert.match(out, at('B1 B3 landed together at [0-9a-f]{7} · fast green .*'));
  assert.match(out, at('B2 back to you: conflict with main in shared\\.txt: merge main into your branch, resolve, commit, report again'));
  assert.deepEqual(['B1', 'B2', 'B3'].map((x) => e.json(['show', x]).state), ['landed', 'back', 'landed']);
  assert.equal(landingChecks(e).length, 1);
  const [l1, l3] = of(e, 'batch.land');
  assert.equal(l1.run, l3.run);
  assert.equal(l1.checked, l3.commit);
  assert.equal(of(e, 'batch.fail').pop().kind, 'conflict');
  assert.equal(fs.readFileSync(path.join(e.dir, 'shared.txt'), 'utf8'), 'one\n');
}));

test('group landing: a batch reported while the group is checked is not in the group and lands on the next round', withEnv({}, (e) => {
  const wt3 = path.join(e.base, 'wt3.txt');
  const done = path.join(e.base, 'reported-during-the-check');
  board(e, `import fs from 'node:fs';\nimport { spawnSync } from 'node:child_process';\nif (fs.existsSync(${JSON.stringify(wt3)}) && !fs.existsSync(${JSON.stringify(done)})) {\n  fs.writeFileSync(${JSON.stringify(done)}, '');\n  const r = spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'report', 'B3', '--done', 'all'], { cwd: fs.readFileSync(${JSON.stringify(wt3)}, 'utf8'), encoding: 'utf8' });\n  fs.writeFileSync(${JSON.stringify(done)}, r.stdout + r.stderr);\n}\nprocess.exit(0);\n`);
  const wts = [handBatch(e, 1, 'one.txt'), handBatch(e, 2, 'two.txt'), handBatch(e, 3, 'three.txt')];
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wts[0] });
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wts[1] });
  fs.writeFileSync(wt3, wts[2]);
  const out = tick(e);
  assert.match(fs.readFileSync(done, 'utf8'), /^B3 reported: the engine lands it/m);
  assert.match(out, at('B1 B2 landed together at .*'));
  assert.doesNotMatch(out, /B3 landed/);
  assert.equal(e.json(['show', 'B3']).state, 'reported');
  assert.equal(landingChecks(e).length, 1);
  assert.match(tick(e), at('B3 landed at [0-9a-f]{7} · fast green .*'));
  assert.equal(e.json(['show', 'B3']).state, 'landed');
  assert.equal(landingChecks(e).length, 2);
}));

test('group landing: a group whose target moved but whose landings were not recorded is recorded whole at the next round', withEnv({}, (e) => {
  board(e);
  const wts = [handBatch(e, 1, 'one.txt'), handBatch(e, 2, 'two.txt')];
  wts.forEach((wt, i) => e.ok(['report', `B${i + 1}`, '--done', 'all'], { cwd: wt }));
  const ctx = engineCtx(e.dir, e.env());
  const append = ctx.append.bind(ctx);
  ctx.append = (evs, ...rest) => {
    if (evs.some((x) => x?.do === 'batch.land')) throw new Error('stopped before the landings were recorded');
    return append(evs, ...rest);
  };
  assert.throws(() => landTogether(ctx, [...ctx.board().batches.values()]), /stopped before the landings were recorded/);
  const top = git(e.dir, 'rev-parse', 'main');
  assert.equal(landingChecks(e)[0].commit, top);
  assert.equal(of(e, 'batch.land').length, 0);
  const out = tick(e);
  assert.match(out, at('found a landing of B1 that was not recorded: recorded it'));
  assert.match(out, at('found a landing of B2 that was not recorded: recorded it'));
  const [l1, l2] = of(e, 'batch.land');
  assert.equal(l2.commit, top);
  assert.equal(l1.checked, top);
  assert.equal(l1.commit, git(e.dir, 'rev-parse', 'main^1'));
  assert.deepEqual(['1', '2'].map((x) => e.json(['show', x]).column), ['done', 'done']);
}));

test('group landing: a reported batch green at its tip frees its slot, and its area once no landing of it runs; one not proven green keeps them', withEnv({}, (e) => {
  board(e);
  e.ok(['add', '--tag', 'feature:work', 'more in x', '--c', '[run] green', '--area', 'x', '--words', 'w']);
  const wt1 = handBatch(e, 2, 'one.txt', 'one\n', 'x');
  const wt2 = handBatch(e, 3, 'two.txt', 'two\n', 'y');
  e.ok(['add', '--tag', 'feature:work', 'more in y', '--c', '[run] green', '--area', 'y', '--words', 'w']);
  e.ok(['run', 'fast'], { cwd: wt1 });
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const b = engineCtx(e.dir, e.env()).board();
  const [b1, b2] = [...b.batches.values()];
  assert.deepEqual([b1.state, b2.state], ['reported', 'reported']);
  assert.deepEqual([b.landsByEngine(b1), b.landsByEngine(b2)], [true, false]);
  assert.deepEqual(b.slotBatches().map((x) => x.id), [b2.id]);
  assert.deepEqual([b.holdsArea(b1), b.holdsArea(b2)], [false, true]);
  assert.equal(b.stackFor([b.cardOf('1')]).held, undefined);
  assert.equal(b.stackFor([b.cardOf('4')]).held.id, b2.id);
}));

test('group landing: with the engine on, a reviewer\'s approval leaves the landing to the engine, as a report does', withEnv({}, (e) => {
  board(e);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'auth.txt', 'open\n', '1: auth');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 reported: waits for a review\. Your part is done\.$/m);
  const code = codeOf(e.ok(['review', 'B1']));
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
  const v = e.ok(['verdict', 'V1', '--code', code]);
  assert.match(v, /^V1 approve: B1$/m);
  assert.match(v, /^B1 approved: the engine lands it with the other batches that are ready$/m);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('group landing: a card in the area of a batch being landed waits until the landing ends', withEnv({}, (e) => {
  board(e);
  const wt = handBatch(e, 1, 'one.txt', 'one\n', 'x');
  e.ok(['add', '--tag', 'feature:work', 'card 2', '--c', '[run] green', '--area', 'x', '--words', 'w']);
  e.ok(['run', 'fast'], { cwd: wt });
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const seen = path.join(e.base, 'dispatched-during-the-check');
  script(e, 'check.mjs', `import fs from 'node:fs';\nimport { spawnSync } from 'node:child_process';\nconst r = spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'dispatch', '2'], { cwd: ${JSON.stringify(e.dir)}, encoding: 'utf8' });\nfs.writeFileSync(${JSON.stringify(seen)}, r.stdout + r.stderr);\nprocess.exit(0);\n`);
  tick(e);
  assert.match(fs.readFileSync(seen, 'utf8'), /area x is held by B1/);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('group landing: while a landing of a batch runs, every board holds its area and proposes no card of it', withEnv({}, (e) => {
  board(e);
  const wt = handBatch(e, 1, 'one.txt', 'one\n', 'x');
  e.ok(['add', '--tag', 'feature:work', 'card 2', '--c', '[run] green', '--area', 'x', '--words', 'w']);
  e.ok(['run', 'fast'], { cwd: wt });
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const view = () => {
    const b = engineCtx(e.dir, e.env()).board();
    return { b, b1: [...b.batches.values()][0], proposed: proposals(b, { every: true }).flatMap((p) => p.cards.map((c) => c.no)) };
  };
  assert.deepEqual(view().proposed, [2]);
  const unmark = markLanding(e.dir, [view().b1.id]);
  try {
    const v = view();
    assert.equal(v.b.holdsArea(v.b1), true);
    assert.deepEqual(v.proposed, []);
  } finally {
    unmark();
  }
  const after = view();
  assert.equal(after.b.holdsArea(after.b1), false);
  assert.deepEqual(after.proposed, [2]);
}));

test('landing checkouts: two group landings one after the other, and two checks of one batch alone, each run in a folder whose path no earlier landing check had', withEnv({}, (e) => {
  const log = path.join(e.base, 'checked-in');
  board(e, `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(log)}, process.cwd() + '\\n');\nprocess.exit(0);\n`);
  const folders = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
  const checkedIn = (run) => {
    const before = folders().length;
    run();
    return folders().slice(before);
  };
  const reportAll = (wts, first) => wts.forEach((wt, i) => e.ok(['report', `B${first + i}`, '--done', 'all'], { cwd: wt }));
  reportAll([1, 2].map((no) => handBatch(e, no, `${no}.txt`)), 1);
  const groupOne = checkedIn(() => tick(e));
  reportAll([3, 4].map((no) => handBatch(e, no, `${no}.txt`)), 3);
  const groupTwo = checkedIn(() => tick(e));
  assert.deepEqual([groupOne.length, groupTwo.length], [1, 1]);
  assert.deepEqual([1, 2, 3, 4].map((no) => e.json(['show', `B${no}`]).state), ['landed', 'landed', 'landed', 'landed']);
  reportAll([handBatch(e, 5, '5.txt')], 5);
  const batch5 = [...engineCtx(e.dir, e.env()).board().batches.values()].find((x) => x.no === 5);
  const aloneOne = checkedIn(() => checkApart(engineCtx(e.dir, e.env()), batch5, e.dir, batch5.tip));
  const aloneTwo = checkedIn(() => checkApart(engineCtx(e.dir, e.env()), batch5, e.dir, batch5.tip));
  assert.deepEqual([aloneOne.length, aloneTwo.length], [1, 1]);
  const used = [...groupOne, ...groupTwo, ...aloneOne, ...aloneTwo];
  assert.equal(new Set(used).size, used.length, `a folder served two landing checks: ${used.join(', ')}`);
  for (const dir of used) assert.equal(fs.existsSync(dir), false, `${dir} stays after its check`);
}));

test('landing checkouts: a landing that crashed leaves its folder behind; the next landing finds it and removes it, whatever its path', withEnv({}, (e) => {
  const log = path.join(e.base, 'checked-in');
  const pidFile = path.join(e.base, 'lander-pid');
  const check = path.join(e.base, 'scripts', 'check.mjs');
  const folders = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
  const logged = `fs.appendFileSync(${JSON.stringify(log)}, process.cwd() + '\\n');`;
  board(e, `import fs from 'node:fs';\n${logged}\nprocess.exit(0);\n`);
  [1, 2].map((no) => handBatch(e, no, `${no}.txt`)).forEach((wt, i) => e.ok(['report', `B${i + 1}`, '--done', 'all'], { cwd: wt }));
  // the check of the landing kills the process that lands, as a crash of that process would
  fs.writeFileSync(check, `import fs from 'node:fs';\n${logged}\nprocess.kill(Number(fs.readFileSync(${JSON.stringify(pidFile)}, 'utf8')), 'SIGKILL');\nprocess.exit(0);\n`);
  const lib = path.join(path.dirname(SCRIPT), 'lib');
  const lander = path.join(e.base, 'lander.mjs');
  fs.writeFileSync(lander, `import fs from 'node:fs';\nimport { engineCtx } from ${JSON.stringify(pathToFileURL(path.join(lib, 'engine.mjs')).href)};\nimport { landTogether } from ${JSON.stringify(pathToFileURL(path.join(lib, 'batches.mjs')).href)};\nfs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nconst ctx = engineCtx(${JSON.stringify(e.dir)}, process.env);\nlandTogether(ctx, [...ctx.board().batches.values()]);\n`);
  const crash = spawnSync(process.execPath, [lander], { encoding: 'utf8', env: e.env(), timeout: PATIENCE });
  if (process.platform === 'win32') {
    // Windows reports no signal for a killed process; without a logged folder, a lander that never starts a landing would pass.
    assert.ok(crash.status !== 0 && folders().length > 0, `${crash.stdout}${crash.stderr}`);
  } else {
    assert.equal(crash.signal, 'SIGKILL', `${crash.stdout}${crash.stderr}`);
  }
  const [left] = folders();
  assert.ok(left && fs.existsSync(left), 'the crashed landing left its folder behind');
  fs.writeFileSync(check, `import fs from 'node:fs';\n${logged}\nprocess.exit(0);\n`);
  tick(e);
  assert.deepEqual(['B1', 'B2'].map((x) => e.json(['show', x]).state), ['landed', 'landed']);
  assert.equal(fs.existsSync(left), false, 'the next landing removed the folder the crashed one left');
  assert.notEqual(folders().at(-1), left, 'the next landing checked in the folder the crashed one used');
}));
