import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, git, commitFile } from './helpers.mjs';
import { ENV, at, clone, world, onMachine } from './sync-kit.mjs';

test('a reported batch whose checkout is on another machine is not offered to land here, and land says where it lands instead of calling its work gone', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  const code = makeRepo(path.join(e.base, 'code'));
  const apiMac = clone(code, path.join(e.base, 'one', 'api'));
  const apiGaia = clone(code, path.join(e.base, 'two', 'api'));
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['set', 'worktrees', '{repo}.trees/{name}', '--words', 'there']);
  mac.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  mac.ok(['repo', 'add', 'api', apiMac]);
  gaia.ok(['repo', 'add', 'api', apiGaia]);
  mac.ok(['add', '--tag', 'feature:work', 'api page', '--c', '[run] the page is there', '--area', 'a', '--repo', 'api', '--words', 'w']);
  const wt = mac.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt, env: { ...ENV, MINIONS_HOME: path.join(e.base, 'home of Mac') } });
  mac.ok(['sync']);
  gaia.ok(['sync']);
  const trees = path.join(e.base, 'one', 'api.trees');
  fs.renameSync(trees, `${trees}.on the mac`);
  try {
    assert.doesNotMatch(gaia.ok(['next']), /land B1|cancel B1/);
    const land = gaia.run(['land', 'B1']);
    assert.notEqual(land.code, 0);
    assert.match(land.all, /B1 not landed here: its checkout .* is on Mac, the clone that opened it, and it lands there/);
    assert.doesNotMatch(land.all, /cancel|gone/);
    assert.equal(gaia.json(['show', 'B1']).state, 'reported');
  } finally {
    fs.renameSync(`${trees}.on the mac`, trees);
  }
  assert.match(mac.ok(['next']), /land B1/);
  assert.match(mac.ok(['land', 'B1']), /^B1 landed/m);
}));

test('a batch whose checkout the platform made on another machine names that machine when it is not landed here', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  const code = makeRepo(path.join(e.base, 'code'));
  const apiMac = clone(code, path.join(e.base, 'one', 'api'));
  const apiGaia = clone(code, path.join(e.base, 'two', 'api'));
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  mac.ok(['repo', 'add', 'api', apiMac]);
  mac.ok(['add', '--tag', 'feature:work', 'api page', '--c', '[run] the page is there', '--area', 'a', '--repo', 'api', '--words', 'w']);
  mac.ok(['dispatch', '1', '--bring']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  gaia.ok(['repo', 'add', 'api', apiGaia]);
  const wt = path.join(e.base, 'two', 'platform checkout');
  git(apiGaia, 'worktree', 'add', '-q', '-b', 'platform', wt);
  const there = { cwd: wt, env: { ...ENV, MINIONS_HOME: path.join(e.base, 'home of Gaia') } };
  e.ok(['brief', 'B1', '--root', gaia.dir], there);
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all', '--root', gaia.dir], there);
  gaia.ok(['sync']);
  mac.ok(['sync']);
  const land = mac.run(['land', 'B1']);
  assert.notEqual(land.code, 0);
  assert.match(land.all, /B1 not landed here: its checkout .* is on Gaia, and it lands there/);
  assert.doesNotMatch(land.all, /cancel|gone/);
}));

test('a batch worked in place on another machine stays that machine\'s to land, though this machine keeps its own checkout at the same path', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  const codeOrigin = path.join(e.base, 'code.git');
  git(e.base, 'clone', '-q', '--bare', makeRepo(path.join(e.base, 'code')), codeOrigin);
  const same = clone(codeOrigin, path.join(e.base, 'repos', 'api'));
  const apiMac = clone(codeOrigin, path.join(e.base, 'mac api'));
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  mac.ok(['repo', 'add', 'api', apiMac]);
  mac.ok(['add', '--tag', 'feature:work', 'api page', '--c', '[see] the page is there', '--area', 'a', '--repo', 'api', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  gaia.ok(['repo', 'add', 'api', same]);
  const opened = gaia.ok(['dispatch', '1', '--here', '--worker', 'w-gaia']).match(/^(B[\w-]+) open/m)[1];
  commitFile(same, 'page.txt', 'page\n', '1: page');
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { 1: { state: 'done', proof: 'look at page.txt' } }, not_covered: 'nothing' }));
  e.ok(['report', opened, '--file', file, '--root', gaia.dir], { cwd: same, env: { ...ENV, MINIONS_HOME: path.join(e.base, 'home of Gaia') } });
  gaia.ok(['sync']);
  mac.ok(['sync']);
  fs.renameSync(same, `${same} on gaia`);
  fs.renameSync(apiMac, same);
  mac.ok(['repo', 'add', 'api', same]);
  assert.doesNotMatch(mac.ok(['next']), /land B1|cancel B1/);
  const land = mac.run(['land', 'B1']);
  assert.notEqual(land.code, 0);
  assert.match(land.all, /B1 not landed here: its checkout .* is on Gaia, the clone that opened it, and it lands there/);
  assert.equal(mac.json(['show', 'B1']).state, 'reported');
  assert.ok(!fs.existsSync(path.join(same, 'page.txt')));
}));

test('two batches on one card that never saw each other stay a conflict after one of them landed: the other is held, not landed again', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  // a board that names a code repository lands what it works, so one of the two batches lands
  const code = makeRepo(path.join(e.base, 'code'));
  for (const m of [mac, gaia]) m.ok(['repo', 'add', 'code', code]);
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['add', '--tag', 'feature:work', 'the card', '--c', '[see] it shows', '--area', 'a', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
  gaia.ok(['dispatch', '1', '--here', '--worker', 'w-gaia']);
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { 1: { state: 'done', proof: 'look at it' } }, not_covered: 'nothing' }));
  assert.match(mac.ok(['report', 'B1', '--file', file]), /^B1 landed/m);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  const twin = /card 1 is in (B[\w-]+) and (B[\w-]+) at once, opened in two places: (B[\w-]+) brought it to the target already, so (B[\w-]+) cannot land: cancel it\s+→ .*cancel (B[\w-]+) --why/;
  const seen = gaia.ok(['next']).match(twin);
  assert.ok(seen, 'gaia shows the two batches on card 1');
  assert.deepEqual(mac.ok(['next']).match(twin)?.slice(1), seen.slice(1));
  const [landed, held] = [seen[3], seen[4]];
  assert.notEqual(landed, held);
  assert.equal(seen[5], held);
  assert.deepEqual([seen[1], seen[2]].sort(), [landed, held].sort());
  for (const m of [mac, gaia]) assert.equal(m.json(['show', '1']).column, 'checking');
  const out = gaia.ok(['report', held, '--file', file]);
  assert.match(out, new RegExp(`^${held} reported, held: card 1 is in`, 'm'));
  assert.doesNotMatch(out, new RegExp(`^${held} landed`, 'm'));
  assert.match(gaia.run(['land', held]).all, new RegExp(`${held} cannot land`));
  gaia.ok(['cancel', held, '--why', 'the mac carried it']);
  gaia.ok(['sync']);
  mac.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.doesNotMatch(m.ok(['next']), /opened in two places/);
    const card = m.json(['show', '1']);
    assert.equal(card.batch, landed);
    assert.equal(card.column, 'checking');
  }
}));

test('with deliver pr the driving clone lands a merged pull request of a batch another clone opened, also one it has to check again; that clone removes the checkout and branch of each at its next sync unless they hold work', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  const origin = path.join(e.base, 'code.git');
  git(e.base, 'clone', '-q', '--bare', makeRepo(path.join(e.base, 'code')), origin);
  const apiMac = clone(origin, path.join(e.base, 'mac api'));
  const apiGaia = clone(origin, path.join(e.base, 'gaia api'));
  const forge = clone(origin, path.join(e.base, 'forge'));
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['set', 'deliver', 'pr', '--words', 'through pull requests']);
  mac.ok(['set', 'worktrees', '{repo}.trees/{name}', '--words', 'there']);
  mac.ok(['repo', 'add', 'api', apiMac]);
  gaia.ok(['repo', 'add', 'api', apiGaia]);
  for (const name of ['page', 'style', 'menu']) mac.ok(['add', name, '--c', '[run] green', '--area', name, '--repo', 'api', '--words', 'w']);
  const opened = [];
  for (const [i, name] of ['page', 'style', 'menu'].entries()) {
    const wt = mac.ok(['dispatch', String(i + 1)]).match(/^B\d+ open: .* · (.+)$/m)[1];
    commitFile(wt, `${name}.txt`, `${name}\n`, `${i + 1}: ${name}`);
    e.ok(['report', `B${i + 1}`, '--done', 'all'], { cwd: wt, env: { ...ENV, MINIONS_HOME: path.join(e.base, 'home of Mac') } });
    mac.ok(['pr', `B${i + 1}`, `https://forge.example/pull/${i + 1}`]);
    const branch = git(wt, 'branch', '--show-current');
    git(apiMac, 'push', '-q', 'origin', branch);
    opened.push({ wt, branch });
  }
  const merged = (branch) => {
    git(forge, 'fetch', '-q', 'origin');
    git(forge, 'merge', '--no-ff', '-q', '-m', `Merge ${branch}`, `origin/${branch}`);
    git(forge, 'push', '-q', 'origin', 'main');
  };
  mac.ok(['sync']);
  gaia.ok(['sync']);
  assert.doesNotMatch(gaia.ok(['next']), /another clone/);

  merged(opened[0].branch);
  assert.match(gaia.ok(['next']), /land B1/);
  const first = gaia.ok(['land', 'B1']);
  assert.match(first, /^B1 landed at /m);
  assert.doesNotMatch(first, /checked again|checked on/);
  assert.match(first, /its checkout .* and its branch stay on Mac/);
  assert.ok(fs.existsSync(opened[0].wt) && git(apiMac, 'branch', '--list', opened[0].branch));

  merged(opened[1].branch);
  const second = gaia.ok(['land', 'B2']);
  assert.match(second, /moved since the check: checked again/);
  assert.match(second, /^B2 landed at /m);
  assert.equal(git(apiGaia, 'worktree', 'list').split('\n').length, 1);

  git(apiGaia, 'fetch', '-q', 'origin');
  const early = gaia.run(['land', 'B3']);
  assert.match(early.all, /B3 not landed: origin\/main at [0-9a-f]+ does not hold its work yet/);
  merged(opened[2].branch);
  gaia.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'a runner']);
  gaia.ok(['engine', 'on', '--words', 'drive it from gaia']);
  assert.match(gaia.ok(['_engine', '--once']), /B3 landed at /);
  assert.equal(gaia.json(['show', 'B3']).state, 'landed');

  fs.writeFileSync(path.join(opened[1].wt, 'scratch.txt'), 'kept\n');
  gaia.ok(['sync']);
  const back = mac.ok(['sync']);
  assert.match(back, /^B1 landed from another clone: its checkout .* and branch .* removed here$/m);
  assert.match(back, /^B3 landed from another clone: its checkout .* and branch .* removed here$/m);
  assert.match(back, /^B2 landed from another clone; its checkout .* stay here, holding uncommitted changes \(scratch\.txt\): take what you need, then git -C /m);
  for (const i of [0, 2]) assert.ok(!fs.existsSync(opened[i].wt) && !git(apiMac, 'branch', '--list', opened[i].branch));
  assert.ok(fs.existsSync(opened[1].wt) && git(apiMac, 'branch', '--list', opened[1].branch));
  assert.doesNotMatch(mac.ok(['sync']), /B[13] landed from another clone/);
}));
