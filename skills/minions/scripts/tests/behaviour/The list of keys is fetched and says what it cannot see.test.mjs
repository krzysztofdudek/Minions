import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, withEnv } from '../board.mjs';
import { endBy, entryOf, pageOn, passkey, vouchedBy } from '../Keys kit.mjs';
import { ON_TRIAL, sharedBoard } from '../Shared present kit.mjs';

const good = (r) => assert.equal(r.exit, 0, r.why);

// Alice's first key, compared on this computer, and the second, which the first vouched for
function twoKeys(page) {
  const [first, second] = [passkey(), passkey()];
  good(page.add('Alice', entryOf(first)));
  good(page.compare('Alice', entryOf(first)));
  good(page.add('Alice', vouchedBy(first, 'Alice', second)));
  return [first, second];
}

test('people brings the newest list before it shows it, and shows the last one it knows when it cannot', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e);
  const run = (m, args) => e.run(args, { cwd: m.dir, env: { MINIONS_WORKTREES: undefined, MINIONS_HOME: path.join(e.base, `home of ${m.name}`) } });
  const [here, away] = [one, two].map((m) => pageOn((args) => run(m, args), e.base));
  const [first, second] = twoKeys(here);
  good(away.compare('Alice', entryOf(first)));

  good(here.end(first, endBy(second, 'Alice', first)));
  // what was brought a moment ago is not brought again
  e.clock.shift(11_000);
  const listed = away.list();
  assert.deepEqual([listed.exit, listed.fetched, listed.why, listed.people[0].keys.map(({ why }) => why)], [0, true, null, ['ended', null]]);

  two.goesAway();
  e.clock.shift(11_000);
  const offline = away.list();
  assert.deepEqual([offline.exit, offline.fetched, offline.why, offline.commit, offline.people], [0, false, 'no-network', listed.commit, listed.people]);
  const text = run(two, ['people']);
  assert.equal(text.code, 0, text.all);
  assert.equal(text.out.split('\n').filter((line) => line.includes('as this computer last fetched it: no-network: ')).length, 1, text.out);
}));

test('people says that it could not look where the history of the list is not all there, and names the way out', withEnv({}, (e) => {
  e.board();
  const page = pageOn((args) => e.run(args), e.base);
  const [first, second] = twoKeys(page);
  good(page.end(first, endBy(second, 'Alice', first)));
  const whole = e.ok(['people']);
  assert.doesNotMatch(whole, /could not look|cannot tell/);

  const shallow = path.join(e.dir, '.git', 'shallow');
  fs.writeFileSync(shallow, `${git(e.dir, 'rev-parse', 'HEAD')}\n`);
  assert.equal(page.why()[second.id], 'unknown-key');
  assert.match(e.ok(['people']), /could not look whether it was vouched for before that key ended, for this clone holds only a part of the history: git -C ".*" fetch --unshallow, or add a new key/);
  fs.rmSync(shallow);

  // the list copied into another folder has no history from before the end
  const copy = path.join(e.dir, 'Topics', 'Shop');
  fs.mkdirSync(copy, { recursive: true });
  e.board('sell boots', ['--local'], { cwd: copy });
  const file = path.join('Topics', 'Shop', '.minions', 'people.json');
  commitFile(e.dir, file, fs.readFileSync(path.join(e.dir, '.minions', 'people.json'), 'utf8'), 'copy the list');
  assert.match(e.ok(['people'], { cwd: copy }), /could not look whether it was vouched for before that key ended, for the history from before that end is not here, as after a move to another repository or folder: add a new key and compare its new digits/);
}));

test('people says in a clone cut short that it cannot tell whether a key that counts was once ended', withEnv({}, (e) => {
  e.board();
  const page = pageOn((args) => e.run(args), e.base);
  twoKeys(page);
  const said = /cannot tell whether a key that counts here was once ended/;
  assert.doesNotMatch(e.ok(['people']), said);
  fs.writeFileSync(path.join(e.dir, '.git', 'shallow'), `${git(e.dir, 'rev-parse', 'HEAD')}\n`);
  assert.match(e.ok(['people']), said);
}));
