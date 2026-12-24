import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cloneRepo, commitFile, git, withEnv } from '../board.mjs';
import { PAGE, endBy, entryOf, pageOn, passkey, shownFor, vouchedBy } from '../Keys kit.mjs';
import { ON_TRIAL, sharedBoard } from '../Shared present kit.mjs';

const LIST = '.minions/people.json';
const refused = (r, code) => assert.deepEqual([r.exit, r.code], [1, code], r.why);
const good = (r) => assert.equal(r.exit, 0, r.why);

// a local board at the top of its repository, with the page of one computer
function local(e) {
  e.board();
  const page = pageOn((args) => e.run(args), e.base);
  const listed = () => JSON.parse(git(e.dir, 'show', `HEAD:${LIST}`));
  const unchanged = (act) => {
    const before = git(e.dir, 'rev-parse', 'HEAD');
    act();
    assert.equal(git(e.dir, 'rev-parse', 'HEAD'), before, 'nothing is written');
  };
  return { ...page, listed, unchanged };
}

// Alice's first key, compared on this computer
function counted(page, person = 'Alice') {
  const key = passkey();
  good(page.add(person, entryOf(key)));
  good(page.compare(person, entryOf(key)));
  return key;
}

test('a first key counts on a computer once its twenty digits were compared there, and wrong digits change nothing', withEnv({}, (e) => {
  const page = local(e);
  assert.deepEqual(page.list(), { exit: 0, form: 1, commit: null, people: [], fetched: true, why: null, fetched_at: null });
  const key = passkey();
  const entry = entryOf(key);
  const added = page.add('Alice', entry);
  assert.deepEqual([added.exit, added.person, added.key, added.counts, added.why, added.way, added.waits_for], [0, 'Alice', key.id, false, 'waits-for-digits', 'direct', null]);
  assert.equal(added.commit, git(e.dir, 'rev-parse', 'HEAD'));
  assert.deepEqual(page.listed(), { form: 1, people: [{ name: 'Alice', keys: [entry] }] });

  const digits = shownFor('Alice', entry);
  const other = digits.replace(/.$/, (last) => String((Number(last) + 1) % 10));
  refused(page.digits('Alice', other), 'digits-differ');
  refused(page.digits('Bob', digits), 'digits-differ');
  assert.equal(page.why()[key.id], 'waits-for-digits');

  page.unchanged(() => {
    assert.deepEqual(page.digits('Alice', digits), { exit: 0, person: 'Alice', key: key.id, counts: true, why: null });
    good(page.digits('Alice', digits.replaceAll(' ', '')));
  });
  const { commit, people } = page.list();
  assert.deepEqual(people, [{ name: 'Alice', keys: [{ entry, counts: true, why: null, ended: null, undone: null }] }]);
  assert.equal(commit, added.commit);

  const elsewhere = pageOn((args) => e.run(args, { env: { MINIONS_HOME: path.join(e.base, 'another computer') } }), e.base);
  assert.equal(elsewhere.why()[key.id], 'waits-for-digits');
}));

test('a key that a counting key vouches for counts on every computer that trusts that one, and a waiting, unknown or wrong voucher writes nothing', withEnv({}, (e) => {
  const page = local(e);
  const [first, second, third, waiting] = [passkey(), passkey(), passkey(), passkey()];
  good(page.add('Alice', entryOf(first)));
  page.unchanged(() => refused(page.add('Alice', vouchedBy(first, 'Alice', second)), 'unknown-key'));
  good(page.compare('Alice', entryOf(first)));
  const entry = vouchedBy(first, 'Alice', second);
  const added = page.add('Alice', entry);
  assert.deepEqual([added.exit, added.counts, added.why], [0, true, null]);
  good(page.add('Alice', vouchedBy(second, 'Alice', third)));
  good(page.add('Bob', entryOf(waiting)));
  assert.deepEqual(page.why(), { [first.id]: null, [second.id]: null, [third.id]: null, [waiting.id]: 'waits-for-digits' });

  page.unchanged(() => {
    const more = passkey();
    const sound = vouchedBy(first, 'Alice', more);
    refused(page.add('Bob', sound), 'mismatch');
    refused(page.add('Alice', { ...sound, pages: [PAGE, 'https://other.example.com'] }), 'mismatch');
    refused(page.add('Alice', { ...sound, vouched: { ...sound.vouched, signed: vouchedBy(first, 'Alice', passkey()).vouched.signed } }), 'other-text');
    refused(page.add('Alice', { ...sound, vouched: { ...sound.vouched, form: 'minions key 2' } }), 'unknown-form');
    refused(page.add('Bob', entryOf(first)), 'id-taken');
    refused(page.add('Alice', { ...entryOf(more), more: 1 }), 'unreadable');
    refused(page.told(['add', '--file', page.handed({ person: 'Alice' })]), 'unreadable');
    refused(page.told(['add', '--file', page.handed('no JSON')]), 'unreadable');
    assert.deepEqual([page.add('Alice', entry).exit, page.listed().people[0].keys.length], [0, 3]);
  });
}));

test('a new address takes new digits for a first key and a new finger for any other, and two keys never hold each other up', withEnv({}, (e) => {
  const page = local(e);
  const first = counted(page);
  const second = passkey();
  good(page.add('Alice', vouchedBy(first, 'Alice', second)));
  const pages = [PAGE, 'https://new.example.com'];

  const apart = counted(page);
  page.unchanged(() => {
    refused(page.add('Alice', vouchedBy(second, 'Alice', first, { pages })), 'unknown-key');
    refused(page.add('Alice', vouchedBy(apart, 'Alice', first, { pages })), 'mismatch');
    refused(page.add('Alice', { ...vouchedBy(first, 'Alice', second), pages }), 'mismatch');
  });
  const third = passkey();
  good(page.add('Alice', vouchedBy(second, 'Alice', third)));
  page.unchanged(() => refused(page.add('Alice', vouchedBy(third, 'Alice', second, { pages })), 'unknown-key'));
  good(page.add('Alice', vouchedBy(first, 'Alice', second, { pages })));
  const allCount = { [first.id]: null, [second.id]: null, [apart.id]: null, [third.id]: null };
  assert.deepEqual(page.why(), allCount);

  const moved = page.add('Alice', entryOf(first, { pages }));
  assert.equal(moved.why, 'waits-for-digits');
  assert.deepEqual(page.why(), { [first.id]: 'waits-for-digits', [second.id]: 'unknown-key', [apart.id]: null, [third.id]: 'unknown-key' });
  assert.deepEqual(page.listed().people[0].keys.map(({ id }) => id), [first.id, second.id, apart.id, third.id], 'each stands in its place');
  refused(page.compare('Alice', entryOf(first)), 'digits-differ');
  good(page.compare('Alice', entryOf(first, { pages })));
  assert.deepEqual(page.why(), allCount);
}));

test('a key ends by the finger of a counting key or on the words of its person, never comes back, and what it vouched for before stays', withEnv({}, (e) => {
  const page = local(e);
  const first = counted(page);
  const second = passkey();
  page.unchanged(() => refused(page.end(first, endBy(first, 'Alice', first)), 'last-key'));
  good(page.add('Alice', vouchedBy(first, 'Alice', second)));

  const end = endBy(second, 'Alice', first);
  page.unchanged(() => {
    refused(page.end(second, end), 'mismatch');
    refused(page.end(first, endBy(second, 'Bob', first)), 'mismatch');
    refused(page.end(first, endBy(passkey(), 'Alice', first)), 'unknown-key');
    refused(page.end(first, { ...end, signed: { ...end.signed, session: { public: '', from: '', until: '', signature: '' } } }), 'unreadable');
    refused(page.end(first, { ...end, at: '2026-01-02T10:31:08Z' }), 'other-text');
    refused(page.end(first, { ...end, form: 'minions end 2' }), 'unknown-form');
    refused(page.endOn(passkey(), 'the phone is gone'), 'unknown-key');
  });
  const ended = page.end(first, end);
  assert.deepEqual([ended.exit, ended.counts, ended.why, ended.way], [0, false, 'ended', 'direct']);
  const [was, stays] = page.list().people[0].keys;
  assert.deepEqual([was.why, was.ended, was.entry.ended], ['ended', 'good', end]);
  assert.equal(typeof was.entry.until, 'string');
  assert.equal(stays.why, null, 'it was in the list before the key that vouched for it ended');

  page.unchanged(() => {
    refused(page.end(first, end), 'already-ended');
    refused(page.endOn(first, 'once more'), 'already-ended');
    refused(page.add('Alice', entryOf(first)), 'id-taken');
    refused(page.add('Alice', entryOf(first, { until: was.entry.until })), 'already-ended');
    refused(page.compare('Alice', entryOf(first)), 'digits-differ');
    refused(page.end(second, endBy(second, 'Alice', second)), 'last-key');
  });
  const words = 'My phone was stolen, take it away.';
  good(page.endOn(second, words));
  const last = page.list().people[0].keys[1];
  assert.deepEqual([last.why, last.ended, last.entry.ended.words, Object.keys(last.entry.ended).sort()], ['ended', 'not-signed', words, ['at', 'on', 'words']]);
  assert.match(e.ok(['people']), /ended by the finger of the key [\s\S]*ended on their words "My phone was stolen, take it away\."/);
}));

test('a key that an ended key vouched for only after its end does not count, and a bad word about an end brings no key back', withEnv({}, (e) => {
  const page = local(e);
  const first = counted(page);
  const [second, late] = [passkey(), passkey()];
  good(page.add('Alice', vouchedBy(first, 'Alice', second)));
  good(page.end(first, endBy(second, 'Alice', first)));
  const byHand = (change) => {
    const list = page.listed();
    change(list.people[0].keys);
    commitFile(e.dir, LIST, JSON.stringify(list), 'by hand');
  };
  byHand((keys) => keys.push(vouchedBy(first, 'Alice', late)));
  assert.deepEqual(page.why(), { [first.id]: 'ended', [second.id]: null, [late.id]: 'unknown-key' });

  byHand((keys) => { keys[0].ended = { ...keys[0].ended, at: '2026-01-02T10:31:08Z' }; });
  const [one] = page.list().people[0].keys;
  assert.deepEqual([one.why, one.ended], ['ended', 'other-text']);
  assert.match(e.ok(['people']), /what stands about who ended it does not hold: other-text/);
}));

test('the list is read as it is committed, and one that is no list of people is told and never written over', withEnv({}, (e) => {
  const page = local(e);
  const key = counted(page);
  const file = path.join(e.dir, LIST);
  const sound = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, JSON.stringify({ form: 1, people: [] }));
  assert.equal(page.why()[key.id], null, 'what nobody committed counts for nothing');
  page.unchanged(() => refused(page.add('Bob', entryOf(passkey())), 'stopped'));
  fs.writeFileSync(file, sound);

  for (const broken of ['{', '[]', '{"form":2,"people":[]}', '{"form":1,"people":[{"name":"Alice"}]}']) {
    commitFile(e.dir, LIST, broken, 'by hand');
    page.unchanged(() => {
      refused(page.list(), 'unreadable');
      refused(page.add('Bob', entryOf(passkey())), 'unreadable');
      refused(page.compare('Alice', entryOf(key)), 'unreadable');
      refused(page.endOn(key, 'take it away'), 'unreadable');
    });
  }
}));

test('a wrong call of people is told as one and writes nothing', withEnv({}, (e) => {
  const page = local(e);
  const key = counted(page);
  page.unchanged(() => {
    for (const args of [['add'], ['add', '--file', 'nowhere.json'], ['digits', 'Alice', '123'], ['digits'], ['end', key.id], ['end', '--words', 'go'], ['end', key.id, '--words', 'go', '--signed', 'nowhere.json'], ['take', key.id], ['--words', 'go'], ['add', '--file', 'nowhere.json', '--words', 'go']]) {
      const r = page.told(args);
      assert.deepEqual([r.exit, r.code], [2, 'bad-call'], args.join(' '));
    }
    assert.notEqual(page.endOn(key, ' … ').exit, 0);
  });
}));

test('where a repository takes changes as pull requests, a key counts and goes on counting until the change is taken in', withEnv({}, (e) => {
  const page = local(e);
  const first = counted(page);
  const second = passkey();
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  e.ok(['set', 'deliver', 'pr', '--words', 'through pull requests']);
  const taken = (branch) => git(origin, 'update-ref', 'refs/heads/main', `refs/heads/${branch}`);
  const target = () => git(origin, 'rev-parse', 'refs/heads/main');

  const before = target();
  const entry = vouchedBy(first, 'Alice', second);
  const asked = page.add('Alice', entry);
  assert.deepEqual([asked.exit, asked.way, asked.counts, asked.why, asked.waits_for, asked.branch, asked.remote], [0, 'pull-request', false, 'unknown-key', 'merge', 'main', 'origin']);
  assert.equal(target(), before);
  assert.equal(git(origin, 'rev-parse', `refs/heads/${asked.proposed}`), asked.commit);
  const again = page.add('Alice', entry);
  assert.deepEqual([again.proposed, again.commit], [asked.proposed, asked.commit], 'the same change is one branch');
  taken(asked.proposed);
  const there = page.add('Alice', entry);
  assert.deepEqual([there.proposed, there.waits_for, there.counts], [null, null, true]);

  const end = page.end(first, endBy(second, 'Alice', first));
  assert.deepEqual([end.way, end.counts, end.waits_for], ['pull-request', true, 'merge']);
  assert.equal(page.why()[first.id], null);
  assert.match(e.ok(['people', 'end', first.id, '--words', 'take it away']), /goes on counting until it is taken in/);
}));

test('where work lands straight onto the branch of the remote, a key counts at once and goes onto that branch', withEnv({}, (e) => {
  const page = local(e);
  const first = counted(page);
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  e.ok(['set', 'deliver', 'push', '--words', 'straight onto main']);
  const added = page.add('Alice', vouchedBy(first, 'Alice', passkey()));
  assert.deepEqual([added.exit, added.way, added.counts], [0, 'direct', true]);
  assert.equal(git(origin, 'rev-parse', 'refs/heads/main'), added.commit);
}));

test('the list of a shared board goes to the other computers at once, and two keys that end each other never both go', withEnv(ON_TRIAL, (e) => {
  const { origin, machines: [one, two], there } = sharedBoard(e);
  const pageOf = (m) => pageOn((args) => m.runAs(args), e.base);
  for (const m of [one, two]) m.runAs = (args) => e.run(args, { cwd: m.dir, env: { MINIONS_WORKTREES: undefined, MINIONS_HOME: path.join(e.base, `home of ${m.name}`) } });
  const [here, away] = [one, two].map(pageOf);
  const record = there();
  const [first, second] = [counted(here), passkey()];
  assert.equal(here.add('Alice', vouchedBy(first, 'Alice', second)).way, 'direct');
  good(away.compare('Alice', entryOf(first)));
  assert.deepEqual(away.why(), { [first.id]: null, [second.id]: null });
  assert.equal(there(), record, 'the list is no part of the record');

  const ended = here.end(first, endBy(second, 'Alice', first));
  good(ended);
  assert.equal(ended.commit, git(origin, 'rev-parse', 'refs/heads/main'));
  refused(away.end(second, endBy(first, 'Alice', second)), 'unknown-key');
  assert.deepEqual(away.why(), { [first.id]: 'ended', [second.id]: null });
  assert.equal(away.list().people[0].keys[0].entry.until, record, 'the last commit of the record at that moment');
  assert.equal(away.list().commit, ended.commit);

  two.goesAway();
  refused(away.add('Bob', entryOf(passkey())), 'no-network');
  two.comesBack();
  good(away.add('Bob', entryOf(passkey())));
  assert.deepEqual(git(origin, 'show', '--format=', '--name-only', 'refs/heads/main').split('\n'), ['Topics/Shop/.minions/people.json']);
}));

test('a list of keys is no record: the repository that holds it still counts as code, and closing a local board leaves it', withEnv({}, (e) => {
  const page = local(e);
  fs.writeFileSync(path.join(e.dir, '.minions', '.gitignore'), '*\n');
  const key = counted(page);
  assert.equal(git(e.dir, 'status', '--porcelain'), '');
  assert.equal(git(e.dir, 'check-ignore', LIST, '.minions/local').trim(), '.minions/local');
  assert.deepEqual(git(e.dir, 'ls-files', '.minions').split('\n'), [LIST]);
  const clone = cloneRepo(e.dir, path.join(e.base, 'clone'));
  assert.match(e.run(['next'], { cwd: clone }).err, /no record/);
  e.ok(['close', '--words', 'we are done']);
  assert.deepEqual(fs.readdirSync(path.join(e.dir, '.minions')), ['people.json']);
  e.board();
  assert.equal(page.why()[key.id], null);
}));

test('a board in no repository has no place for keys and says so', withEnv({ git: false }, (e) => {
  e.board();
  const page = pageOn((args) => e.run(args), e.base);
  refused(page.add('Alice', entryOf(passkey())), 'stopped');
}));

test('a shared board kept as entries sends its list only where pushing is allowed, and a key ends there with the newest entry', withEnv({ git: false }, (e) => {
  const { origin, machines: [one] } = sharedBoard(e, ['one']);
  const page = pageOn((args) => one.run(...args), e.base);
  const key = passkey();
  refused(page.add('Alice', entryOf(key)), 'stopped');
  one.ok('set', 'sync.push', 'true', '--words', 'push it');
  const added = page.add('Alice', entryOf(key));
  assert.deepEqual([added.way, added.commit], ['direct', git(origin, 'rev-parse', 'refs/heads/main')]);
  good(page.endOn(key, 'take it away'));
  assert.equal(typeof page.list().people[0].keys[0].entry.until, 'string');
}));

test('an agent of the board looks at the keys and changes none', withEnv({}, (e) => {
  const page = local(e);
  const key = passkey();
  good(page.add('Alice', entryOf(key)));
  e.ok(['dispatch', String(e.card('one')), '--worker', 'w1']);
  const agent = pageOn((args) => e.run([...args, '--by', 'w1']), e.base);
  assert.equal(agent.why()[key.id], 'waits-for-digits');
  page.unchanged(() => {
    for (const r of [agent.add('Alice', entryOf(passkey())), agent.compare('Alice', entryOf(key)), agent.endOn(key, 'take it away')]) {
      refused(r, 'stopped');
      assert.match(r.why, /an agent of this board/);
    }
  });
  assert.equal(page.why()[key.id], 'waits-for-digits');
}));
