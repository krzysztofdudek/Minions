import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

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
