import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, script, until, withEnv } from '../board.mjs';
import { makeLeadSender, LEAD_SEND } from '../../lib/leadthread.mjs';
import { home, startHub, stopHub } from '../hub-drive-kit.mjs';
import { codeCopy, hubPid } from '../hub-restart-kit.mjs';

const POSIX = { skip: process.platform === 'win32' && 'the stand-ins for t3 and git are shell scripts' };
const LEAD = { env: { T3CODE_THREAD_ID: 'thread-lead' } };

// a program on a PATH of the test's own, in front of the real one
function onPath(e, name, body) {
  const dir = path.join(e.base, `path-${name}`);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return [dir, e.env().PATH].join(path.delimiter);
}

// a T3 that has a message only once the test lets it go, and shows what it has
function slowT3(e) {
  const at = (name) => path.join(e.base, name);
  const read = (name) => (fs.existsSync(at(name)) ? fs.readFileSync(at(name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const file = script(e, 't3.mjs', `import fs from 'node:fs';
const [, verb] = process.argv.slice(2);
const has = () => (fs.existsSync(${JSON.stringify(at('has'))}) ? fs.readFileSync(${JSON.stringify(at('has'))}, 'utf8').split('\\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
if (verb === 'show') console.log(JSON.stringify({ messages: has().map((text) => ({ role: 'user', text })) }));
else {
  const text = fs.readFileSync(0, 'utf8');
  fs.appendFileSync(${JSON.stringify(at('begun'))}, JSON.stringify(text) + '\\n');
  while (!fs.existsSync(${JSON.stringify(at('go'))})) await new Promise((r) => setTimeout(r, 50));
  fs.appendFileSync(${JSON.stringify(at('has'))}, JSON.stringify(text) + '\\n');
}`);
  return { PATH: onPath(e, 't3', `exec ${file} "$@"`), begun: () => read('begun'), has: () => read('has'), go: () => fs.writeFileSync(at('go'), '') };
}

function ask(e, text) {
  e.ok(['ask', '--scope', 'once', text, '--context', 'It is not said.', '--option', 'a => the one', '--option', 'b => the other', '--recommend', '1', '--because', 'it is shorter', '--nothing-waits'], LEAD);
}

const stateOf = (e) => JSON.parse(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'lead-thread-sent.json'), 'utf8'));

// the hub that runs once the message is on its way is let go or replaced, and then the message arrives: the lead has it once, and the next one too
async function sentOnce(e, t3, next) {
  await until('the message is on its way', () => t3.begun().length === 1);
  const said = await next();
  assert.deepEqual(t3.has(), [], 'it has not arrived yet');
  t3.go();
  await until(() => `the next hub learns that it arrived\n${said()}`, () => !stateOf(e).onWay && Object.keys(stateOf(e).sent).length === 1);
  ask(e, 'The second question?');
  await until(() => `the next message goes\n${said()}`, () => t3.has().length === 2);
  assert.deepEqual(t3.begun().map((m) => [m.includes('The first question?'), m.includes('The second question?')]), [[true, false], [false, true]], 'each question went once');
}

test('a message on its way to a lead while hub --stop ends the hub arrives, and the next hub does not send it again', POSIX, withEnv({}, async (e) => {
  e.board('the goal', [], LEAD);
  const t3 = slowT3(e);
  const h = home(e, 'machine', { hub: { find: [e.dir] } });
  const env = { PATH: t3.PATH };
  ask(e, 'The first question?');
  let hub = await startHub(e, h, [], { env });
  try {
    await sentOnce(e, t3, async () => {
      await stopHub(e, h, hub.child);
      hub = await startHub(e, h, [], { env });
      return hub.out;
    });
  } finally {
    t3.go();
    await stopHub(e, h, hub.child);
  }
}));

test('a message on its way to a lead while the hub starts again on new code arrives, and is not sent again', POSIX, withEnv({}, async (e) => {
  e.board('the goal', [], LEAD);
  const t3 = slowT3(e);
  const h = home(e, 'machine', { hub: { find: [e.dir] } });
  const code = codeCopy(e);
  ask(e, 'The first question?');
  const hub = await startHub(e, h, [], { env: { PATH: t3.PATH }, script: path.join(code, 'minions.mjs') });
  try {
    await sentOnce(e, t3, async () => {
      fs.appendFileSync(path.join(code, 'lib', 'engine.mjs'), '\n');
      await until(() => `the hub starts again\n${hub.out()}`, () => hubPid(h) && hubPid(h) !== hub.child.pid);
      return hub.out;
    });
  } finally {
    t3.go();
    await stopHub(e, h, hub.child);
  }
}));

test('a message whose sending ended without a word is looked for in the thread: one that arrived is not sent again, one that did not is sent', POSIX, withEnv({}, async (e) => {
  e.board('the goal', [], LEAD);
  const t3 = slowT3(e);
  t3.go();
  ask(e, 'The first question?');
  let at = 0;
  const cut = (text, keys) => fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'lead-thread-sent.json'), JSON.stringify({ thread: 'thread-lead', sent: {}, last: null, onWay: { id: 'cut', thread: 'thread-lead', message: text, keys, look: null, begun: Date.now() - 60 * 60 * 1000 } }));
  const sender = () => makeLeadSender({ env: e.env({ PATH: t3.PATH }), now: () => at });

  cut('a message that never arrived', ['owner:question:gone']);
  const one = sender();
  await one.pass([e.dir]);
  assert.deepEqual([stateOf(e).onWay, t3.begun().length], [undefined, 0]);
  at += LEAD_SEND.retryMs;
  await one.pass([e.dir]);
  assert.deepEqual(t3.has().map((m) => m.includes('The first question?')), [true], 'what waited goes');

  const keys = Object.keys(stateOf(e).sent);
  cut(t3.has()[0], keys);
  await sender().pass([e.dir]);
  assert.deepEqual([stateOf(e).onWay, Object.keys(stateOf(e).sent), t3.begun().length], [undefined, keys, 1], 'T3 has it: it counts as sent and goes no second time');
}));

test('a look of the hub that does not come back in time is told in its output and by hub --status, with since when and that no lead hears of anything, until it comes back', POSIX, withEnv({}, async (e) => {
  e.board();
  const h = home(e, 'machine', { hub: { find: [e.dir] } });
  const go = path.join(e.base, 'go-git');
  // the git on the PATH may be a wrapper that looks for the next git there, which would be the stand-in again
  const real = path.join(git(e.dir, '--exec-path').trim(), 'git');
  const PATH = onPath(e, 'git', `case "$PWD" in "${fs.realpathSync(e.dir)}"*) while [ ! -f "${go}" ]; do sleep 0.05; done ;; esac\nexec "${real}" "$@"`);
  const status = () => e.ok(['hub', '--status'], { cwd: e.base, env: { MINIONS_HOME: h } });
  const LATE = /look at the boards that began at (\S+Z) has not come back: until it does, no event of a watch is sent to a lead/;
  const hub = await startHub(e, h, [], { env: { PATH, SUITE_LATE_LOOK: '1000' } });
  try {
    await until(() => `the hub tells it\n${hub.out()}`, () => LATE.test(hub.out()));
    assert.equal(status().match(LATE)?.[1], hub.out().match(LATE)[1], 'the status names the same moment');
    fs.writeFileSync(go, '');
    await until(() => `the look comes back\n${hub.out()}`, () => /the look at the boards came back after \d+ s: events go to the leads again/.test(hub.out()));
    assert.doesNotMatch(status(), LATE);
  } finally {
    fs.writeFileSync(go, '');
    await stopHub(e, h, hub.child);
  }
}));
