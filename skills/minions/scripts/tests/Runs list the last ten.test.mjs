import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, until, git } from './helpers.mjs';

const after = (text, header) => {
  const lines = text.split('\n');
  return lines.slice(lines.indexOf(header) + 1).filter((l) => l !== '');
};
const numberOf = (line) => Number(line.match(/^ {2}R(\d+) /)[1]);

test('runs lists the runs going now and the last ten that ended, each with its check, result and commit', withEnv({ processes: true }, async (e) => {
  const quick = script(e, 'quick.mjs', 'process.exit(0)\n');
  const red = script(e, 'red.mjs', 'process.exit(3)\n');
  const slow = script(e, 'slow.mjs', 'setTimeout(() => {}, 4000)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${quick}`, '--check', `bad=${red}`, '--check', `slow=${slow}`]);
  for (let i = 0; i < 10; i++) e.ok(['run', 'fast']);
  e.run(['run', 'bad']);
  const head = git(e.dir, 'rev-parse', 'HEAD');
  e.ok(['run', 'slow', '--detach']);
  const going = e.ok(['runs']);
  assert.match(going, /^running:\n {2}R12 slow running \(pid \d+\) · [0-9a-f]{7}\nlast:\n/);
  assert.deepEqual(after(going, 'last:').map(numberOf), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  await until('the detached run has ended', () => !e.ok(['runs']).includes('running:'));
  const ended = e.ok(['runs']);
  const lines = after(ended, 'last:');
  assert.equal(lines.length, 10);
  assert.deepEqual(lines.map(numberOf), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const shape = /^ {2}R\d+ (fast green|bad RED \(exit 3\)|slow green) · [\d.]+ s · ([0-9a-f]{7})$/;
  for (const line of lines) {
    const m = line.match(shape);
    assert.ok(m, line);
    assert.ok(head.startsWith(m[2]), `${line} carries the commit of the run`);
  }
  assert.match(lines.at(-2), /^ {2}R11 bad RED \(exit 3\) · [\d.]+ s · [0-9a-f]{7}$/);
  assert.match(lines.at(-1), /^ {2}R12 slow green · [\d.]+ s · [0-9a-f]{7}$/);
}));
