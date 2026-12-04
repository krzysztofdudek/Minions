import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script } from './helpers.mjs';

const TOKEN = 'tok-8d2b6f4a1c';

test('the file a check is run from holds only what the tool sets, the check inherits the rest, and only the owner can read them', withEnv({}, async (e) => {
  const seenDir = path.join(e.base, 'seen');
  fs.mkdirSync(seenDir);
  const look = script(e, 'look.mjs', `import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'runs');
const mode = (p) => fs.statSync(p).mode & 0o777;
const name = fs.readdirSync(dir).find((f) => /^(R\\d+|\\.x-[a-z0-9]+)\\.json$/.test(f));
const file = path.join(dir, name);
fs.writeFileSync(path.join(${JSON.stringify(seenDir)}, process.argv[2] + '.json'), JSON.stringify({
  spec: fs.readFileSync(file, 'utf8'), token: process.env.MINIONS_TEST_TOKEN ?? null,
  dir: process.env.MINIONS_DIR, fileMode: mode(file), dirMode: mode(dir),
}));
`);
  e.ok(['init', 'the goal', '--words', 'go']);
  const env = { MINIONS_TEST_TOKEN: TOKEN };
  e.ok(['run', 'here', '--cmd', `${look} here`], { env });
  e.ok(['run', 'away', '--cmd', `${look} away`, '--detach'], { env });
  const away = path.join(seenDir, 'away.json');
  const end = Date.now() + 20000;
  while (!fs.existsSync(away)) {
    if (Date.now() > end) throw new Error('the detached run did not start');
    await new Promise((r) => setTimeout(r, 100));
  }
  for (const kind of ['here', 'away']) {
    const got = JSON.parse(fs.readFileSync(path.join(seenDir, `${kind}.json`), 'utf8'));
    assert.equal(got.token, TOKEN, `${kind}: the check inherits the environment`);
    assert.equal(got.dir, e.dir, `${kind}: the tool's own variables reach the check`);
    assert.ok(!got.spec.includes(TOKEN), `${kind}: the file does not hold the inherited environment`);
    const spec = JSON.parse(got.spec);
    assert.deepEqual(Object.keys(spec.set).sort(), ['MINIONS_DIR', 'MINIONS_PROBES', 'MINIONS_ROOT']);
    assert.equal(spec.env, undefined);
    if (process.platform !== 'win32') {
      assert.equal(got.fileMode, 0o600, `${kind}: file mode`);
      assert.equal(got.dirMode, 0o700, `${kind}: folder mode`);
    }
  }
}));

test('a run file an older version left with the whole environment is removed by the next command', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const runs = path.join(e.dir, '.minions', 'local', 'runs');
  fs.mkdirSync(runs, { recursive: true });
  const old = ['.x-0ldversion1.json', 'R7.json'];
  for (const f of old) fs.writeFileSync(path.join(runs, f), JSON.stringify({ cmd: 'true', env: { MINIONS_TEST_TOKEN: TOKEN } }));
  fs.writeFileSync(path.join(runs, 'R8.json'), JSON.stringify({ cmd: 'true', set: {} }));
  e.ok(['runs']);
  assert.deepEqual(fs.readdirSync(runs).filter((f) => f.endsWith('.json')), ['R8.json']);
}));
