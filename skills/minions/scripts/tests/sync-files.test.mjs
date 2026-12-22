import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { withEnv, git, SCRIPT } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';
import { tamperedFile } from '../lib/probes.mjs';
import { readBoard } from '../lib/boards.mjs';
import { TOPIC, at, clone, write, commit, world, lineFiles, served } from './sync-kit.mjs';

test('pictures travel with sync and a run log stays on the machine that made it: the other clone shows the picture and no log, also when both clones attached a picture of one name to one card', withEnv({ git: false }, async (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'the card', '--c', '[see] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['run', 'hello', '--cmd', 'node -e "console.log(42 * 1000 + 17)"']);
  write(e.base, 'from one/shot.txt', 'the picture of one');
  write(e.base, 'from two/shot.txt', 'the picture of two');
  one.m.ok(['exhibit', '1', path.join(e.base, 'from one', 'shot.txt'), '--caption', 'one']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.match(two.m.run(['log', 'R1']).err, /no log for R1 on this machine: it is on .+ until \d{4}-\d\d-\d\d/);
  assert.match(one.m.ok(['log', 'R1']), /^42017$/m);
  two.m.ok(['exhibit', '1', path.join(e.base, 'from two', 'shot.txt'), '--caption', 'two']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  for (const m of [one.m, two.m]) {
    await served(m.dir, async (get) => {
      const card = JSON.parse((await get('state?card=1')).text).card;
      const shown = {};
      for (const x of card.exhibits) shown[x.caption] = (await get(x.url)).text;
      assert.deepEqual(shown, { one: 'the picture of one', two: 'the picture of two' });
      if (m === one.m) assert.match((await get('log/R1')).text, /^42017$/m);
      else assert.equal((await get('log/R1')).status, 404);
    });
  }
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all', '--', TOPIC.join('/')).split('\n').filter((l) => !/\.minions\/events\//.test(l) && l).length, 0);
}));

test('probe files travel with sync: a probe registered on one clone runs on the other from what sync brought, without a commit of its file', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'make a', '--c', '[run] works', '--area', 'a', '--words', 'w']);
  write(one.m.dir, '.minions/probes/x/has-a.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('a.txt') ? 0 : 1);\n");
  assert.match(one.m.ok(['probe', '1', 'node {probes}/x/has-a.mjs']), /P1 guards card 1: red now/);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.ok(!fs.existsSync(path.join(two.m.dir, '.minions', 'probes', 'x', 'has-a.mjs')));
  const opened = two.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  commit(two.dir, 'b.txt', 'b\n', '1: wrong file');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} back to you: P1 still fails`));
  commit(two.dir, 'a.txt', 'a\n', '1: a');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} finished by its report in .* · probes 1/1`));
  assert.ok(!fs.existsSync(path.join(two.m.dir, '.minions', 'probes', 'x', 'has-a.mjs')), 'sync wrote nothing into the working copy');
}));

test('a probe file written by hand on the clone that got the probe by sync is a change to the probe, not hidden behind the copy sync brought', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'make a', '--c', '[run] works', '--area', 'a', '--words', 'w']);
  write(one.m.dir, '.minions/probes/x/has-a.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('a.txt') ? 0 : 1);\n");
  one.m.ok(['probe', '1', 'node {probes}/x/has-a.mjs']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  write(two.m.dir, '.minions/probes/x/has-a.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('b.txt') ? 0 : 1);\n");
  const p = [...readBoard(two.m.dir).probes.values()].find((x) => x.no === 1);
  assert.equal(tamperedFile(two.m.dir, p), 'x/has-a.mjs');
  const opened = two.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  commit(two.dir, 'b.txt', 'b\n', '1: b');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), /x\/has-a\.mjs changed since the probe was registered/);
}));

test('the files a probe file imports beside it travel with it, and a change to one of them is a change to the probe', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'make a', '--c', '[run] works', '--area', 'a', '--words', 'w']);
  write(one.m.dir, '.minions/probes/lib/files.mjs', "import fs from 'node:fs';\nexport const has = (f) => fs.existsSync(f);\n");
  write(one.m.dir, '.minions/probes/x/shared.mjs', "export { has } from '../lib/files.mjs';\n");
  write(one.m.dir, '.minions/probes/x/has-a.mjs', "import { has } from './shared.mjs';\nconst { name } = await import(\"./name.mjs\");\nprocess.exit(has(name) ? 0 : 1);\n");
  write(one.m.dir, '.minions/probes/x/name.mjs', "export const name = 'a.txt';\n");
  write(one.m.dir, '.minions/probes/x/unused.mjs', 'export {};\n');
  assert.match(one.m.ok(['probe', '1', 'node {probes}/x/has-a.mjs']), /P1 guards card 1: red now/);
  const evDir = path.join(one.m.dir, '.minions', 'events');
  const events = () => fs.readdirSync(evDir).flatMap((f) => fs.readFileSync(path.join(evDir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  const p = events().find((x) => x.do === 'probe.add');
  assert.deepEqual(p.files.map((f) => f.path).sort(), ['lib/files.mjs', 'x/has-a.mjs', 'x/name.mjs', 'x/shared.mjs']);
  const helper = path.join(one.m.dir, '.minions', 'probes', 'lib', 'files.mjs');
  const kept = fs.readFileSync(helper, 'utf8');
  fs.writeFileSync(helper, 'export const has = () => true;\n');
  assert.equal(tamperedFile(one.m.dir, p), 'lib/files.mjs');
  fs.writeFileSync(helper, kept);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  const opened = two.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  commit(two.dir, 'a.txt', 'a\n', '1: a');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} finished by its report in .* · probes 1/1`));
}));

test('a probe registered before the files it imports were recorded gets them at the next sync of the clone that registered it, and then runs on the other', withEnv({ git: false }, (e) => {
  const { one, two } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'make a', '--c', '[run] works', '--area', 'a', '--words', 'w']);
  write(one.m.dir, '.minions/probes/x/helper.mjs', "import fs from 'node:fs';\nexport const has = (f) => fs.existsSync(f);\n");
  write(one.m.dir, '.minions/probes/x/has-a.mjs', "import { has } from './helper.mjs';\nprocess.exit(has('a.txt') ? 0 : 1);\n");
  one.m.ok(['probe', '1', 'node {probes}/x/has-a.mjs']);
  const evDir = path.join(one.m.dir, '.minions', 'events');
  for (const f of fs.readdirSync(evDir)) {
    const file = path.join(evDir, f);
    const lines = fs.readFileSync(file, 'utf8').split('\n').map((l) => {
      if (!l.includes('"probe.add"')) return l;
      const ev = JSON.parse(l);
      return JSON.stringify({ ...ev, files: ev.files.filter((x) => x.path === 'x/has-a.mjs') });
    });
    fs.writeFileSync(file, lines.join('\n'));
  }
  assert.match(one.m.ok(['sync']), /^P1 now travels with the files it imports: x\/helper\.mjs$/m);
  assert.doesNotMatch(one.m.ok(['sync']), /now travels/);
  assert.doesNotMatch(two.m.ok(['sync']), /now travels/);
  const opened = two.m.ok(['dispatch', '1', '--here']).match(/^(B[\w-]+) open/m)[1];
  commit(two.dir, 'a.txt', 'a\n', '1: a');
  assert.match(two.m.ok(['report', opened, '--done', 'all']), new RegExp(`${opened} finished by its report in .* · probes 1/1`));
}));

test('a card added on a clone that does not drive answers with its label, and the page opens its sheet by the label', withEnv({ git: false }, async (e) => {
  const { two } = world(e);
  two.m.ok(['sync']);
  const html = fs.readFileSync(path.join(path.dirname(SCRIPT), 'page', 'index.html'), 'utf8');
  const lineOf = (start) => html.split('\n').find((l) => l.trim().startsWith(start));
  const page = new Function(`${lineOf('const CARD_LABEL = ')}\n${lineOf('const cno = ')}\n${lineOf('const OPEN_RE = ')}\nreturn { cno, OPEN_RE };`)();
  const { server, token } = makeServer(two.m.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  try {
    const said = two.m.ok(['add', 'added on the clone', '--c', '[see] it shows', '--area', 'a', '--words', 'w']);
    const label = said.match(/^([a-z][a-z0-9]*(?:-[a-z0-9]+)*-\d+)\b/im)?.[1];
    assert.match(String(label), /^[a-z][a-z0-9-]*-1$/, said);
    const open = new URLSearchParams(`#/wall?open=card:${encodeURIComponent(label)}`.split('?')[1]).get('open');
    assert.ok(page.OPEN_RE.test(open), open);
    assert.equal(page.cno(open.slice(5)), label);
    const card = JSON.parse(await (await fetch(new URL(`state?card=${encodeURIComponent(label)}`, base))).text()).card;
    assert.equal(card.title, 'added on the clone');
  } finally {
    server.closeAllConnections?.();
    await new Promise((res) => server.close(res));
  }
}));

test('the line drops the pictures and probe files of finished and retired things once they are older than sync.keep, and keeps what is still live', withEnv({ git: false }, async (e) => {
  const { one, two, line } = world(e);
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'finished card', '--c', '[see] there', '--area', 'a', '--words', 'w']);
  one.m.ok(['add', 'open card', '--c', '[see] there', '--area', 'b', '--words', 'w']);
  write(e.base, 'old.txt', 'picture of the finished card');
  write(e.base, 'new.txt', 'picture of the open card');
  one.m.ok(['exhibit', '1', path.join(e.base, 'old.txt')]);
  one.m.ok(['exhibit', '2', path.join(e.base, 'new.txt')]);
  one.m.ok(['run', 'hello', '--cmd', 'node -e "console.log(1)"']);
  write(one.m.dir, '.minions/probes/x/p.mjs', 'process.exit(1);\n');
  one.m.ok(['probe', '2', 'node {probes}/x/p.mjs']);
  one.m.ok(['sync']);
  const files = () => lineFiles(one.dir, `refs/${line}`).filter((f) => f.startsWith('files/'));
  const sha = (text) => `files/${crypto.createHash('sha256').update(text).digest('hex')}`;
  const finished = sha('picture of the finished card');
  const open = sha('picture of the open card');
  const probe = sha('process.exit(1);\n');
  const before = files();
  assert.ok([finished, open, probe].every((f) => before.includes(f)));
  assert.equal(before.length, 3, 'no run log travels');

  one.m.ok(['done', '1', '--note', 'built', '--words', 'w']);
  one.m.ok(['see', '1', '--note', 'looked', '--by', 'someone']);
  one.m.ok(['sync']);
  assert.deepEqual(files(), before, 'younger than sync.keep, everything stays');

  one.m.ok(['set', 'sync.keep', '0', '--words', 'nothing old']);
  one.m.ok(['sync']);
  assert.deepEqual(files().sort(), [open, probe].sort());
  const tip = git(one.dir, 'rev-parse', `refs/${line}`);
  one.m.ok(['sync']);
  assert.equal(git(one.dir, 'rev-parse', `refs/${line}`), tip, 'a dropped file is not carried again');

  two.m.ok(['sync']);
  two.m.ok(['sync']);
  one.m.ok(['sync']);
  assert.deepEqual(files().sort(), [open, probe].sort());
  assert.deepEqual(lineFiles(two.dir, `refs/${line}`).filter((f) => f.startsWith('files/')).sort(), [open, probe].sort());

  one.m.ok(['probe', 'retire', 'P1', '--why', 'gone', '--words', 'w']);
  one.m.ok(['drop', '2', '--why', 'not needed', '--words', 'w']);
  one.m.ok(['sync']);
  assert.deepEqual(files(), []);
  await served(one.m.dir, async (get) => {
    const card = JSON.parse((await get('state?card=1')).text).card;
    assert.equal((await get(card.exhibits[0].url)).text, 'picture of the finished card', 'the clone that made it keeps its own copy');
  });
}));

test('a shared record leaves the working copy clean after sync, and a clone made from it reads the board after its first sync', withEnv({ git: false }, (e) => {
  const w = world(e, ['one']);
  const { one, origin } = w;
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['add', 'a card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const synced = one.m.ok(['sync']);
  assert.doesNotMatch(synced, /still tracks/);
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all'), '');
  assert.equal(git(one.dir, 'ls-files', '--', [...TOPIC, '.minions', 'events'].join('/')), '');

  const dir = clone(origin, path.join(e.base, 'late', 'Workspace'));
  const late = at(e, path.join(dir, ...TOPIC));
  for (const args of [['next'], ['add', 'too early', '--c', '[run] there', '--area', 'b', '--words', 'w']]) {
    const r = late.run(args);
    assert.notEqual(r.code, 0);
    assert.match(r.all, /this clone has not synced the record yet[\s\S]*do: minions sync/);
  }
  late.ok(['sync']);
  assert.deepEqual(late.json(['list', 'cards']).cards.map((c) => c.title), ['a card']);
  late.ok(['add', 'filed on the new clone', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  late.ok(['sync']);
  assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all'), '');
  one.m.ok(['sync']);
  assert.equal(one.m.json(['list', 'cards']).cards.length, 2);
  assert.equal(git(one.dir, 'status', '--porcelain', '--untracked-files=all'), '');
}));

test('a first sync before anyone pushed the record says what is missing and records nothing', withEnv({ git: false }, (e) => {
  const { one, two } = world(e, ['one', 'two'], { join: false });
  const r = two.m.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /origin holds no minions-record\/\w+ yet: the clone that started the board has to push it/);
  assert.ok(!fs.existsSync(path.join(two.m.dir, '.minions', 'events')));
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  two.m.ok(['sync']);
  assert.equal(two.m.json(['board']).board.goal, 'shared topic');
}));

test('a shared record whose events git still tracks is told how to stop tracking them', withEnv({ git: false }, (e) => {
  const { one, line } = world(e, ['one'], { tracked: true });
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  assert.match(one.m.ok(['sync']), new RegExp(`^the repository still tracks this record's events, .*write ${line.split('/')[1]} to `, 'm'));
}));

test('a board whose events git tracked keeps every clone\'s events when they stop being tracked: a new clone reads them all after its first sync', withEnv({ git: false }, (e) => {
  const w = world(e, ['one', 'two'], { tracked: true });
  const { one, two, origin, line } = w;
  two.m.ok(['add', 'filed on two, never synced there', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  git(two.dir, 'add', '--', TOPIC.join('/'));
  git(two.dir, 'commit', '-q', '-m', 'two writes the board');
  git(two.dir, 'push', '-q');
  git(one.dir, 'pull', '-q', '--no-rebase');
  one.m.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.m.ok(['sync']);
  const rec = path.join(one.m.dir, '.minions');
  fs.writeFileSync(path.join(rec, 'loop'), `${line.split('/')[1]}\n`);
  fs.writeFileSync(path.join(rec, '.gitignore'), 'local/\n/events/\n');
  git(rec, 'rm', '-r', '-q', '--cached', 'events');
  git(one.dir, 'add', '--', TOPIC.join('/'));
  git(one.dir, 'commit', '-q', '-m', 'events leave git');
  git(one.dir, 'push', '-q');
  const dir = clone(origin, path.join(e.base, 'late', 'Workspace'));
  const late = at(e, path.join(dir, ...TOPIC));
  late.ok(['sync']);
  assert.deepEqual(late.json(['list', 'cards']).cards.map((c) => c.title), ['filed on two, never synced there']);
  assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all'), '');
}));
