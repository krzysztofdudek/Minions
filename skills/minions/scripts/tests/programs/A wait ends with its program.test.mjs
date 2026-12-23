import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { track, until } from '../helpers.mjs';

test('a wait for a program that has ended stops at once and tells what the program printed', async () => {
  const child = track(spawn(process.execPath, ['-e', "console.log('no board here'); process.exitCode = 3"], { stdio: ['ignore', 'pipe', 'pipe'] }));
  await assert.rejects(until('the board starts', () => false, undefined, child), /^Error: the board starts: the program it waits for ended with code 3, after it printed:\nno board here\n$/);
});
