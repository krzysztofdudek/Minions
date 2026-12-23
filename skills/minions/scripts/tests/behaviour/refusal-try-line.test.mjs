import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { withEnv } from '../board.mjs';

test('a refused option gives its cause first and the corrected command on one try line, never the usage, and records nothing', withEnv({}, (e) => {
  e.board('goal');
  const page = e.card('page', '[see] it reads well', ['--words', 'make the page']);
  assert.equal(e.wrote(() => {
    const edit = e.run(['edit', String(page), '--tags', 'one', '--words', 'w']);
    assert.equal(edit.code, 2);
    assert.deepEqual(edit.err.split('\n'), [
      'minions: edit has no option --tags: did you mean --tag?; nothing is recorded',
      `try: minions edit ${page} --tag one --words w`,
      '',
    ]);
    const decide = e.run(['decide', 'keep it short', '--scoe', 'worker']);
    assert.equal(decide.code, 2);
    assert.deepEqual(decide.err.split('\n'), [
      'minions: decide has no option --scoe; nothing is recorded',
      'try: minions decide "keep it short" --<option> worker',
      '',
    ]);
  }), false);
}));

test('a refused command whose --words hold a line break prints its cause and one try line, two lines in all', withEnv({}, (e) => {
  e.board('goal');
  const said = 'make it\'s "page"\r\nand $HOME `now`\\n\there';
  assert.equal(e.wrote(() => {
    const refused = e.run(['decide', 'keep it short', '--scoe', 'worker', '--words', said]);
    assert.equal(refused.code, 2);
    assert.deepEqual(refused.err.split('\n'), [
      'minions: decide has no option --scoe; nothing is recorded',
      'try: minions decide "keep it short" --<option> worker --words $\'make it\\\'s "page"\\r\\nand $HOME `now`\\\\n\\there\'',
      '',
    ]);
    const line = refused.err.split('\n')[1];
    const read = execFileSync('bash', ['-c', `printf '%s\\0' ${line.slice(line.indexOf('--words ') + 8)}`], { encoding: 'utf8' });
    assert.equal(read, `${said}\0`);
  }), false);
}));

test('a refused option keeps the value it was given under a placeholder, and a flag after it is never taken as its value', withEnv({}, (e) => {
  e.board('goal');
  const tried = (args) => {
    const refused = e.run(args);
    assert.equal(refused.code, 2, refused.all);
    return refused.err.split('\n')[1];
  };
  assert.equal(e.wrote(() => {
    assert.equal(tried(['add', 'page', '--criterias', '[see] it reads well', '--words', 'make the page']), 'try: minions add page --<option> "[see] it reads well" --words "make the page"');
    assert.equal(tried(['add', 'page', '--criterias=[see] it reads well', '--words', 'make the page']), 'try: minions add page "--<option>=[see] it reads well" --words "make the page"');
    assert.equal(tried(['add', 'page', '--loudly', '--c', '[see] it reads well', '--words', 'make the page']), 'try: minions add page --c "[see] it reads well" --words "make the page"');
  }), false);
}));
