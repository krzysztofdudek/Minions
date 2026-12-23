import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, git, track, withEnv } from '../board.mjs';
import { entryOf, pageOn, passkey, shownFor } from '../Keys kit.mjs';
import { ON_TRIAL, beaten, sharedBoard } from '../Shared present kit.mjs';
import { POSIX, hook } from '../Say kit.mjs';

// a host of git repositories: each as a folder of files, with a password asked for the private one
async function host(t, base) {
  const asked = [];
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://host');
    asked.push({ pathname, key: req.headers.authorization ?? null });
    const file = path.join(base, decodeURIComponent(pathname));
    if (pathname.startsWith('/private')) return res.writeHead(401, { 'www-authenticate': 'Basic realm="host"' }).end();
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return res.writeHead(404).end();
    return res.writeHead(200).end(fs.readFileSync(file));
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => server.close());
  return { asked, port: server.address().port };
}

// the server answers in this process, so the command runs in one of its own
const runApart = (e, args) => new Promise((done) => {
  const child = track(spawn(process.execPath, [SCRIPT, ...args], { cwd: e.dir, env: e.env({}) }));
  let out = '';
  child.stdout.on('data', (part) => { out += part; });
  child.on('close', (code) => done({ exit: code, ...JSON.parse(out) }));
});

test('no key is written, compared or ended where anybody can read the repository, and a host that asks for a password is not taken for public', withEnv({}, async (e, t) => {
  const { asked, port } = await host(t, path.join(e.base, 'host'));
  e.board();
  const page = pageOn((args) => e.run(args), e.base);
  const key = passkey();
  const entry = entryOf(key);
  assert.equal(page.add('Alice', entry).exit, 0);
  for (const name of ['public.git', 'private.git']) git(e.base, 'clone', '-q', '--bare', e.dir, path.join(e.base, 'host', name));
  git(path.join(e.base, 'host', 'public.git'), 'update-server-info');

  const file = page.handed({ person: 'Alice', entry: entryOf(passkey()) });
  const digits = ['people', 'digits', 'Alice', shownFor('Alice', entry), '--json'];
  git(e.dir, 'remote', 'add', 'origin', `http://alice:her-key@127.0.0.1:${port}/public.git`);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  for (const args of [['people', 'add', '--file', file, '--json'], digits, ['people', 'end', key.id, '--words', 'take it away', '--json']]) {
    const r = await runApart(e, args);
    assert.deepEqual([r.exit, r.code], [1, 'stopped'], r.why);
    assert.match(r.why, /anybody can read/);
    assert.doesNotMatch(r.why, /her-key/);
  }
  assert.equal(git(e.dir, 'rev-parse', 'HEAD'), before);
  assert.equal(page.why()[key.id], 'waits-for-digits');
  assert.ok(asked.length > 0 && asked.every((one) => one.key === null), 'the host is asked as a stranger asks it');

  git(e.dir, 'remote', 'set-url', 'origin', `http://alice:her-key@127.0.0.1:${port}/private.git`);
  assert.equal((await runApart(e, digits)).exit, 0);
}));

test('a key that another computer adds at the same moment stays, and the later one is written beside it', { ...POSIX }, withEnv(ON_TRIAL, (e) => {
  const { origin, machines: [one, two] } = sharedBoard(e);
  const page = pageOn((args) => one.run(...args), e.base);
  const [mine, theirs] = [passkey(), passkey()];
  const said = beaten(e, origin, two, ['people', 'add', '--file', page.handed({ person: 'Bob', entry: entryOf(theirs) })]);
  assert.equal(page.add('Alice', entryOf(mine)).exit, 0);
  assert.match(said(), /the key of Bob is in the list/);
  assert.deepEqual(page.list().people.map(({ name, keys }) => [name, keys.map(({ entry }) => entry.id)]), [['Bob', [theirs.id]], ['Alice', [mine.id]]]);
}));

test('a host that lets nobody push to the branch gets the change as a branch for a pull request', { ...POSIX }, withEnv(ON_TRIAL, (e) => {
  const { origin, machines: [one] } = sharedBoard(e, ['one']);
  const page = pageOn((args) => one.run(...args), e.base);
  hook(origin, 'pre-receive', 'while read -r old new ref; do [ "$ref" = refs/heads/main ] && { echo "main takes pull requests only" >&2; exit 1; }; done\nexit 0');
  const before = git(origin, 'rev-parse', 'refs/heads/main');
  const key = passkey();
  const asked = page.add('Alice', entryOf(key));
  assert.deepEqual([asked.exit, asked.way, asked.waits_for, asked.counts], [0, 'pull-request', 'merge', false], asked.why);
  assert.equal(git(origin, 'rev-parse', 'refs/heads/main'), before);
  assert.equal(git(origin, 'rev-parse', `refs/heads/${asked.proposed}`), asked.commit);
  assert.deepEqual(page.list().people, []);
}));
