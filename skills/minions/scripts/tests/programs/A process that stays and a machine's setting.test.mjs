import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { SCRIPT, withEnv } from '../board.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';
import { Ctx } from '../../lib/context.mjs';

const PRESENT = new URL('../present.mjs', import.meta.url).href;

test('a key of the machine set by a command is read by a process that was running already and holds after its next act', withEnv(ON_TRIAL, (e) => {
  const { machines: [one] } = sharedBoard(e);
  const env = e.env({ MINIONS_TEST_PRESENT: '1', MINIONS_WORKTREES: undefined });
  const beside = (...args) => {
    const ran = spawnSync(process.execPath, ['--import', PRESENT, SCRIPT, ...args], { cwd: one.dir, env, encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    return ran.stdout;
  };
  // the engine holds its board between its looks as this does, and reads it again only when the mark of the record changes
  const stays = new Ctx({ args: { bool: () => false, get: () => null, has: () => false }, cwd: one.dir, env, command: 'next' });
  stays.keepsBoard = true;
  const wip = () => {
    stays.invalidate();
    return stays.board().config.get('wip');
  };
  assert.equal(wip(), 3);
  beside('set', 'wip', '7', ...WORDS);
  assert.equal(wip(), 7);
  stays.append([{ do: 'goal', goal: 'sell more shoes' }], { by: 'lead' });
  assert.equal(wip(), 7);
  assert.equal(JSON.parse(beside('config', '--json')).wip, 7);
}));
