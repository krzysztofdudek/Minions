import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { dirLock } from '../../lib/util.mjs';
import { KEY_HEADER, makeDoor } from '../../lib/peers.mjs';

test('a hub that keeps a resource for other machines answers wait, not an error, while the lock of its line is busy, and a holder keeps its place', withEnv({ git: false }, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', 'loading a model']);
  e.ok(['hub', 'key', '-'], { input: 'a-key-of-the-test\n' });
  const { server } = makeDoor({ env: e.env() });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const ask = (body) => new Promise((done, failed) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: '/peer/v1/resources/gpu/take', method: 'POST', headers: { [KEY_HEADER]: 'a-key-of-the-test' } }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => done(JSON.parse(text)));
    });
    req.on('error', failed);
    req.end(JSON.stringify({ machine: 'studio', cmd: 'python trials.py', ...body }));
  });
  try {
    assert.equal((await ask({ id: 'one' })).state, 'granted');
    const held = dirLock(path.join(e.base, 'home', 'resources.lock'));
    const waits = await ask({ id: 'two' });
    assert.deepEqual([waits.ok, waits.state, waits.using.length], [true, 'waiting', 1]);
    assert.equal((await ask({ id: 'one', holds: true })).state, 'granted');
    held();
    assert.equal((await ask({ id: 'two' })).state, 'waiting');
  } finally {
    await new Promise((done) => server.close(done));
  }
}));
