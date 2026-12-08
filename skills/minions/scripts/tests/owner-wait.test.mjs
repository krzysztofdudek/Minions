import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, track, until, withEnv } from './helpers.mjs';

const PLAIN = 'You would find things sooner.';
const count = (text, part) => text.split(part).length - 1;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFile = (e) => path.join(e.dir, '.minions', 'local', 'owner-wait.json');

function ask(e, text, context = 'The invoice page is plain grey today.') {
  e.ok(['ask', text, '--context', context,
    '--option', 'gold => the page matches the logo', '--option', 'bone => the page is easy to print',
    '--recommend', '1', '--because', 'customers know the colour from the logo', '--nothing-waits']);
}

// The wait runs as a process of its own: it ends by itself once it has printed, and until then it keeps running.
function wait(e) {
  const child = track(spawn(process.execPath, [SCRIPT, 'owner', '--wait'], { cwd: e.dir, env: e.env(), stdio: ['ignore', 'pipe', 'pipe'] }));
  const got = { code: null, out: '', err: '' };
  child.stdout.on('data', (chunk) => (got.out += chunk));
  child.stderr.on('data', (chunk) => (got.err += chunk));
  got.ended = new Promise((resolve) => child.once('close', (code) => {
    got.code = code;
    resolve(got);
  }));
  return got;
}

test('owner --wait prints what waits on him once and ends, keeps waiting while nothing is new, then prints only what came since', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  ask(e, 'Which colour should the invoice use?');
  ask(e, 'Which colour should the receipt use?', 'The receipt page is plain grey too.');
  e.ok(['add', 'search box', '--kind', 'idea', '--plain', PLAIN]);

  const first = await wait(e).ended;
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /^new, waiting on you: 3$/m);
  assert.equal(count(first.out, 'Which colour should the invoice use?'), 1);
  assert.equal(count(first.out, 'Which colour should the receipt use?'), 1);
  assert.equal(count(first.out, 'search box'), 1);

  // nothing is new now: the next wait prints nothing and keeps going
  const second = wait(e);
  await pause(3000);
  assert.equal(second.code, null, second.err);
  assert.equal(second.out, '');

  ask(e, 'Which colour should the table use?', 'The table is plain grey too.');
  const next = await second.ended;
  assert.equal(next.code, 0, next.err);
  assert.match(next.out, /^new, waiting on you: 1$/m);
  assert.equal(count(next.out, 'Which colour should the table use?'), 1);
  assert.doesNotMatch(next.out, /invoice|receipt|search box/);
}));

test('owner --wait prints the things that come within a short while of each other together, and a newer wait on the machine replaces an older one', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const older = wait(e);
  await until('the older wait took the record over', () => fs.existsSync(waitFile(e)));
  const newer = wait(e);
  const replaced = await older.ended;
  assert.equal(replaced.code, 0, replaced.err);
  assert.match(replaced.out, /^replaced by a newer wait on this machine/m);
  ask(e, 'Which colour should the invoice use?');
  ask(e, 'Which colour should the receipt use?', 'The receipt page is plain grey too.');
  const got = await newer.ended;
  assert.equal(got.code, 0, got.err);
  assert.match(got.out, /^new, waiting on you: 2$/m);
  assert.equal(count(got.out, 'Which colour should the invoice use?'), 1);
  assert.equal(count(got.out, 'Which colour should the receipt use?'), 1);
}));
