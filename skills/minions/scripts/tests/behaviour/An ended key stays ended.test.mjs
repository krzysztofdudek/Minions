import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, withEnv } from '../board.mjs';
import { endBy, entryOf, pageOn, passkey, vouchedBy } from '../Keys kit.mjs';

const refused = (r, code) => assert.deepEqual([r.exit, r.code], [1, code], r.why);
const good = (r) => assert.equal(r.exit, 0, r.why);

// a local board in a folder of a repository, the first key of Alice, compared here, and the second, which the first vouched for
function twoKeys(e) {
  const at = { dir: path.join(e.dir, 'Topics', 'Shop') };
  fs.mkdirSync(at.dir, { recursive: true });
  e.board('sell shoes', ['--local'], { cwd: at.dir });
  const page = pageOn((args) => e.run(args, { cwd: at.dir }), e.base);
  const [first, second] = [passkey(), passkey()];
  good(page.add('Alice', entryOf(first)));
  good(page.compare('Alice', entryOf(first)));
  good(page.add('Alice', vouchedBy(first, 'Alice', second)));
  const rename = (name) => {
    const to = path.join(e.dir, 'Topics', name);
    git(e.dir, 'mv', at.dir, to);
    at.dir = to;
  };
  const byHand = (change) => {
    const file = path.relative(e.dir, path.join(at.dir, '.minions', 'people.json'));
    const list = JSON.parse(fs.readFileSync(path.join(e.dir, file), 'utf8'));
    change(list.people[0].keys, list);
    commitFile(e.dir, file, JSON.stringify(list), 'by hand');
  };
  const undone = () => Object.fromEntries(page.list().people.flatMap(({ keys }) => keys.map((one) => [one.entry.id, one.undone])));
  return { page, first, second, rename, byHand, undone, people: () => e.ok(['people'], { cwd: at.dir }) };
}

test('a key that once ended never counts again: not after a revert, not when its end is taken out by hand, and not when its entry is taken out and added anew', withEnv({}, (e) => {
  const { page, first, second, byHand, undone, people } = twoKeys(e);
  good(page.end(first, endBy(second, 'Alice', first)));
  const ended = page.list().people[0].keys[0].entry;
  const stays = (how) => {
    assert.deepEqual(page.why(), { [first.id]: 'ended', [second.id]: null });
    assert.deepEqual(undone(), { [first.id]: how, [second.id]: null });
    const mine = page.list().people[0].keys.find(({ entry }) => entry.id === first.id);
    assert.deepEqual([mine.entry, mine.ended], [ended, 'good'], 'who ended it is still told');
    refused(page.add('Alice', entryOf(first)), 'id-taken');
    refused(page.compare('Alice', entryOf(first)), 'digits-differ');
    refused(page.end(first, endBy(second, 'Alice', first)), 'already-ended');
  };
  stays(null);

  git(e.dir, 'revert', '--no-edit', 'HEAD');
  stays('put-back');
  assert.match(people(), /somebody put it back into the list as if it had not ended, and it stays ended/);

  const late = passkey();
  byHand((keys) => keys.push(vouchedBy(first, 'Alice', late)));
  assert.equal(page.why()[late.id], 'unknown-key', 'nor does it vouch for anything');
  byHand((keys) => keys.splice(0, 3, keys[1]));
  stays('taken-out');
  assert.match(people(), /somebody took it out of the list, and it stays ended/);

  good(page.add('Bob', entryOf(passkey())));
  assert.equal(undone()[first.id], null, 'the next change of the list writes the end into it again');
  assert.equal(page.why()[first.id], 'ended');
}));

test('a key whose end was lost in a merge settled for the older side stays ended', withEnv({}, (e) => {
  const { page, first, second, undone } = twoKeys(e);
  git(e.dir, 'branch', 'older');
  good(page.end(first, endBy(second, 'Alice', first)));
  git(e.dir, 'checkout', '-q', '-B', 'newer');
  git(e.dir, 'checkout', '-q', '-B', 'main', 'older');
  git(e.dir, 'commit', '-q', '--allow-empty', '-m', 'other work');
  git(e.dir, 'merge', '-q', '--no-edit', '-s', 'ours', 'newer');
  assert.deepEqual([page.why()[first.id], undone()[first.id]], ['ended', 'put-back']);
}));

test('a key that was vouched for goes on counting when the folder of its board gets another name, and an ended key stays ended there', withEnv({}, (e) => {
  const { page, first, second, rename } = twoKeys(e);
  good(page.end(first, endBy(second, 'Alice', first)));
  rename('Shoes');
  git(e.dir, 'commit', '-qm', 'another name');
  assert.deepEqual(page.why(), { [first.id]: 'ended', [second.id]: null });
  const third = passkey();
  good(page.add('Alice', vouchedBy(second, 'Alice', third)));
  good(page.endOn(third, 'not this one'));

  rename('Boots');
  git(e.dir, 'commit', '-qm', 'one more name');
  assert.deepEqual(page.why(), { [first.id]: 'ended', [second.id]: null, [third.id]: 'ended' });
}));

test('a key goes on counting when the one that vouched for it ended on one side of a merge and the folder of the board got another name on the other', withEnv({}, (e) => {
  const { page, first, second, rename } = twoKeys(e);
  git(e.dir, 'branch', 'side');
  good(page.end(first, endBy(second, 'Alice', first)));
  git(e.dir, 'checkout', '-q', '-B', 'ended');
  git(e.dir, 'checkout', '-q', '-B', 'main', 'side');
  rename('Shoes');
  git(e.dir, 'commit', '-qm', 'another name');
  assert.deepEqual(page.why(), { [first.id]: null, [second.id]: null });
  git(e.dir, 'merge', '-q', '--no-edit', 'ended');
  assert.deepEqual(page.why(), { [first.id]: 'ended', [second.id]: null });
}));

test('the end of a key on one board says nothing of the same key on another board of the repository', withEnv({}, (e) => {
  const { page, first, second } = twoKeys(e);
  const other = path.join(e.dir, 'Topics', 'Books');
  fs.mkdirSync(other);
  e.board('sell books', ['--local'], { cwd: other });
  const there = pageOn((args) => e.run(args, { cwd: other }), e.base);
  good(there.add('Alice', entryOf(first)));
  good(page.end(first, endBy(second, 'Alice', first)));
  assert.equal(page.why()[first.id], 'ended');
  assert.deepEqual(there.why(), { [first.id]: null });
}));
