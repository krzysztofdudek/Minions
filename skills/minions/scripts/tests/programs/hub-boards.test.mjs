import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { until, withEnv } from '../board.mjs';
import { engineDriver } from '../../lib/engine.mjs';
import { home, startHub, stopHub } from '../hub-drive-kit.mjs';
import { driven } from '../hub-programs-kit.mjs';

test('hub --status gives the address and one line for each board found, an unreadable one with its reason; a second hub names the running one; a record made later is found and driven', withEnv({ git: false }, async (e) => {
  const alpha = driven(e, 'alpha');
  e.ok(['ask', 'Which colour?', '--scope', 'once', '--default', 'gold', '--words', 'w'], alpha.at);
  const events = path.join(e.base, 'boards', 'broken', '.minions', ['ev', 'ents'].join(''));
  fs.mkdirSync(path.join(events, 'x.jsonl'), { recursive: true });
  const h = home(e, 'machine', { machine: 'box', hub: { find: [path.join(e.base, 'boards', '*')] } });
  const at = { cwd: e.base, env: { MINIONS_HOME: h } };
  const hub = await startHub(e, h);
  try {
    await until('the hub drives alpha', () => engineDriver(alpha.dir)?.parent === hub.child.pid);
    const [address, ...lines] = e.ok(['hub', '--status'], at).trim().split('\n');
    assert.equal(address, hub.url);
    assert.match(lines[0], /^holds 2 boards, drives 1 · patterns in .*settings\.json$/);
    assert.match(lines[1], /^box stands on the owner: 1 thing/);
    assert.match(lines[2], /^- alpha: driven by this hub · stands on the owner: 1 thing$/);
    assert.match(lines[3], /^- broken: cannot be read: .+/);
    assert.equal(e.ok(['hub'], at).trim(), `the hub runs already: ${hub.url}`);
    const { machine, stands } = e.json(['hub', '--status'], at);
    assert.deepEqual([machine.name, machine.driven, machine.counts.owner], ['box', 1, 1]);
    assert.deepEqual(stands.map((b) => [b.name, b.engine?.driver?.here ?? null, b.stands?.on ?? null]), [['alpha', true, 'owner'], ['broken', null, null]]);
    const later = driven(e, 'later');
    await until('the board made later is driven too', () => engineDriver(later.dir)?.parent === hub.child.pid);
    assert.match(e.ok(['hub', '--status'], at), /^- later: driven by this hub · /m);
  } finally {
    await stopHub(e, h, hub.child);
  }
  assert.equal(e.ok(['hub', '--status'], at).trim(), 'not running');
}));
