import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, makeRepo, withEnv, wtOf } from '../board.mjs';

const recordOf = (dir) => path.join(dir, '.minions', 'record');

test('a board keeps what stands in its own store, and no file of its past', withEnv({}, (e) => {
  e.board('ship it');
  const no = e.card('the list is sorted', 'the names stand in order [see]');
  assert.match(e.ok(['show', String(no)]), /the list is sorted/);
  assert.match(e.ok(['next']), /ship it/);
  assert.ok(fs.statSync(recordOf(e.dir)).isDirectory());
  assert.deepEqual(fs.readdirSync(path.join(e.dir, '.minions')).sort(), ['.gitattributes', '.gitignore', 'local', 'record']);
}));

test('each act is one write of the record with who, when and what, an act that ends a card a second one that takes its file away, and a command that is refused writes none', withEnv({}, (e) => {
  e.board('ship it');
  const count = () => Number(git(recordOf(e.dir), 'rev-list', '--count', '--all'));
  const before = count();
  const no = String(e.matter('paint the door'));
  assert.ok(count() > before);
  const after = count();
  assert.notEqual(e.run(['drop', no]).code, 0);
  assert.equal(count(), after);
  assert.ok(e.wrote(() => e.ok(['drop', no, '--why', 'the door is gone', '--words', 'drop it'])));
  assert.equal(count(), after + 2);
  const written = (which) => git(recordOf(e.dir), 'log', '--all', '-1', `--skip=${which}`, '--name-status', '--format=%B');
  assert.match(written(1), /drop it/);
  assert.match(written(0), new RegExp(`^D\\tcards/0/${no}\\.json$`, 'm'));
}));

test('a board that nobody shared is not synced, with a sentence that says how it is shared', withEnv({}, (e) => {
  e.board('ship it');
  const r = e.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /the record is local: only a shared record travels through git/);
  assert.match(r.all, /share --words "<the owner's exact words>"/);
}));

test('a release of the repository a card works in ends the words over its gaps', withEnv({}, (e) => {
  e.board('ship it', ['--check', 'fast=node -e 0']);
  const api = makeRepo(path.join(e.base, 'code', 'api'));
  e.ok(['repo', 'add', 'api', api]);
  const req = String(e.leaf('invoices add up', ['[see] A', '[see] B'], ['--repo', 'api']));
  const no = e.ok(['add', '--under', `${req}.1`, '--under', `${req}.2`, '--repo', 'api', '--words', 'go']).match(/^(\d+) /m)[1];
  const since = git(api, 'rev-parse', 'HEAD');
  commitFile(api, 'work.txt', 'work\n', 'the work');
  e.ok(['land', '--here', no, '--since', since]);
  const over = () => new RegExp(`released over by .* requirement ${req} `).test(e.run(['gate']).all);
  e.run(['gate', '--over', '--words', 'as it is']);
  assert.ok(over());
  fs.writeFileSync(path.join(api, 'CHANGELOG.md'), '# Changelog\n');
  e.ok(['release', '1.0.0', '--repo', 'api', '--write', '--words', 'out']);
  assert.ok(!over());
}));

test('a command that takes away the checkout it was called from still writes the record', withEnv({}, (e) => {
  e.board('ship it');
  const no = String(e.card('the list is sorted', 'the names stand in order [see]'));
  const wt = wtOf(e.ok(['dispatch', no]));
  commitFile(wt, 'lists/names.txt', 'a\nb\n', 'the list');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: path.join(wt, 'lists') }), /B1 landed/);
  assert.ok(!fs.existsSync(wt));
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('doctor names what the record does not know of a board that every machine gets, and nothing on a board the tool made', withEnv({ git: false }, (e) => {
  e.board('ship it');
  const no = String(e.matter('paint the door'));
  assert.doesNotMatch(e.ok(['doctor']), /what every machine of the board gets/);
  const record = recordOf(e.dir);
  const file = path.join(e.base, 'card.json');
  const inRecord = (...args) => git(record, ...args);
  const tip = inRecord('rev-parse', 'board');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(inRecord('show', `board:cards/0/${no}.json`)), pid: 4711 }));
  inRecord('read-tree', tip);
  inRecord('update-index', '--cacheinfo', `100644,${inRecord('hash-object', '-w', file)},cards/0/${no}.json`);
  const next = inRecord('commit-tree', inRecord('write-tree'), '-p', tip, '-m', 'a write of another program');
  const own = (commit) => path.join(e.dir, '.minions', 'local', 'own', `${commit}.json`);
  fs.renameSync(own(tip), own(next));
  inRecord('update-ref', 'refs/heads/board', next);
  assert.match(e.ok(['doctor']), new RegExp(`^what every machine of the board gets may say too much, for the record does not know this: .*pid`, 'm'));
}));
