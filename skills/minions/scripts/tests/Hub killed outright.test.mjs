import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { engineDriver } from '../lib/engine.mjs';
import { SCRIPT, withEnv } from './helpers.mjs';
import { board, home, startHub, state, stopHub, until } from './hub-drive-kit.mjs';

test('a hub killed outright and started again from the same settings drives the same boards', withEnv({ git: false }, async (e) => {
  const h = home(e, 'home', { hub: { find: [path.join(e.base, 'boards', '*')] } });
  const alpha = board(e, 'alpha');
  const beta = board(e, 'beta');
  const first = await startHub(e, h);
  let second = null;
  try {
    await until('the first hub drives alpha and beta', () => engineDriver(alpha)?.parent === first.child.pid && engineDriver(beta)?.parent === first.child.pid);
    const before = (await state(first.url)).boards.map((x) => x.name);
    first.child.kill('SIGKILL');
    await new Promise((resolve) => first.child.once('exit', resolve));
    assert.equal(first.child.signalCode, 'SIGKILL');
    second = await startHub(e, h);
    await until('the second hub drives alpha and beta', () => engineDriver(alpha)?.parent === second.child.pid && engineDriver(beta)?.parent === second.child.pid);
    const after = (await state(second.url)).boards;
    assert.deepEqual(after.map((x) => x.name), before);
    for (const name of ['alpha', 'beta']) assert.equal(after.find((x) => x.name === name).engine.driver.pid, second.child.pid);
  } finally {
    if (second) await stopHub(e, h, second.child);
  }
  assert.ok(!fs.existsSync(path.join(h, 'hub.json')));
}));

const SERVICE_MANAGER = /systemctl|launchctl|schtasks|LaunchAgents|systemd|crontab|\.plist\b/;
test('no command of the tool writes a service file', () => {
  const scripts = path.dirname(SCRIPT);
  const files = [path.join(scripts, 'minions.mjs'), ...['lib', 'templates'].flatMap((d) => fs.readdirSync(path.join(scripts, d)).map((f) => path.join(scripts, d, f)))]
    .filter((f) => fs.statSync(f).isFile());
  for (const f of files) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), SERVICE_MANAGER, path.relative(scripts, f));
});
