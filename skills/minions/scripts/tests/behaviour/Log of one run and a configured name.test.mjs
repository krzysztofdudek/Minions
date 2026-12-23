import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script } from '../board.mjs';

// the tool's own note about test outcomes, marked with its name, is not the run's output
const output = (printed) => printed.split('\n').filter((l) => l && !l.startsWith('minions: '));

test('log --tail prints the last lines of a run and log --grep only the matching ones', withEnv({}, (e) => {
  e.board('the goal');
  const said = script(e, 'said.mjs', "for (const l of ['alpha', 'BROKEN one', 'beta', 'BROKEN two', 'gamma']) console.log(l);\n");
  const { run } = e.json(['run', 'said', '--cmd', said]);

  assert.deepEqual(output(e.ok(['log', run, '--tail', '2'])), ['BROKEN two', 'gamma']);
  assert.deepEqual(output(e.ok(['log', run, '--grep', 'BROKEN'])), ['BROKEN one', 'BROKEN two']);
}));

test('a board is told the version too, and a configured check takes no command of another under its name', withEnv({}, (e) => {
  e.board('the goal', ['--check', `fast=${script(e, 'fast.mjs', 'process.exit(0)\n')}`]);
  assert.match(e.ok(['--version']), /^minions \d+\.\d+\.\d+/);

  const said = script(e, 'said.mjs', 'process.exit(0)\n');
  const refused = e.run(['run', 'fast', '--cmd', said]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /fast is a configured check: a run under its name runs its own command/);
  assert.deepEqual(e.json(['list', 'runs']).runs, [], 'a refused run records nothing');
}));
