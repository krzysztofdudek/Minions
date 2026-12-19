import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, explainFailure, boardOf, until } from './helpers.mjs';
import { makeServer, stateSignature } from '../lib/server.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a board keeps every run's agent log for good, so a board of many runs has many of them
function agentLogs(dir, count) {
  const agents = path.join(dir, '.minions', 'local', 'agents');
  fs.mkdirSync(agents, { recursive: true });
  for (let i = 1; i <= count; i += 1) fs.writeFileSync(path.join(agents, `A${i}.log`), `run ${i}\n`);
  return agents;
}

// the reads of the agent logs made by this thread, where the server answers its requests and a state gets its change part
function countReads(agents) {
  const realStat = fs.statSync;
  const realReaddir = fs.readdirSync;
  const reads = { entries: 0, listings: 0 };
  fs.statSync = function statSync(p, ...rest) {
    if (String(p).startsWith(agents + path.sep)) reads.entries += 1;
    return realStat.call(fs, p, ...rest);
  };
  fs.readdirSync = function readdirSync(p, ...rest) {
    if (String(p) === agents) reads.listings += 1;
    return realReaddir.call(fs, p, ...rest);
  };
  return {
    reads,
    stop() {
      fs.statSync = realStat;
      fs.readdirSync = realReaddir;
    },
  };
}

test('state: a state request on a board of 3000 agent logs reads none of them, and a change the watchers see still reaches the state', withEnv({}, explainFailure(async (e) => {
  e.ok(['init', 'a board of many runs', '--words', 'go']);
  e.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
  const agents = agentLogs(e.dir, 3000);
  const made = makeServer(e.dir, { allowHosts: [] });
  try {
    await new Promise((r) => made.server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${made.server.address().port}/`;
    const get = async (p) => {
      const r = await fetch(new URL(p, url));
      return { status: r.status, text: await r.text() };
    };
    const ready = async () => (await boardOf(async () => JSON.parse((await get('state')).text))).columns.ready.length;
    assert.equal(await ready(), 1);
    // the poll reads the logs on its own schedule, so it is stopped here: the count below holds only what the requests read
    clearInterval(made.changes.poll);
    // the watchers have seen the logs written above before the count starts
    await sleep(400);
    const counted = countReads(agents);
    try {
      for (let i = 0; i < 5; i += 1) assert.equal((await get('state')).status, 200);
      assert.equal((await get('state?card=1')).status, 200);
    } finally {
      counted.stop();
    }
    assert.deepEqual(counted.reads, { entries: 0, listings: 0 }, 'the state requests read no agent log');
    e.ok(['add', 'a later card', '--c', '[see] ok', '--words', 'w']);
    await until('the card written since the requests shows on the board', async () => (await ready()) === 2, 10000);
  } finally {
    made.server.closeAllConnections?.();
    made.state.close();
    made.changes.close();
    made.server.close();
  }
})));

test('state: the change part of a state signature is the one given, and reading it reads no agent log', withEnv({}, async (e) => {
  const agents = agentLogs(e.dir, 3000);
  const counted = countReads(agents);
  let given;
  try {
    given = stateSignature(e.dir, process.env, 'the change the poll holds');
  } finally {
    counted.stop();
  }
  assert.ok(given.startsWith('the change the poll holds|'));
  assert.notEqual(stateSignature(e.dir, process.env, 'the change the watchers hold'), given);
  assert.deepEqual(counted.reads, { entries: 0, listings: 0 }, 'the signature reads no agent log');
}));

test('state: a read right after a write shows the write, though no watcher has reported it', withEnv({}, explainFailure(async (e, t) => {
  e.ok(['init', 'a board of two cards', '--words', 'go']);
  e.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
  // the watchers never report here, as a watcher that reports late has not yet: the reads must find the write in the record itself
  t.mock.method(fs, 'watch', () => ({ close() {} }));
  const made = makeServer(e.dir, { allowHosts: [] });
  clearInterval(made.changes.poll);
  try {
    await new Promise((r) => made.server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${made.server.address().port}/`;
    // a read answered while the server is building behind the write is marked as rebuilding, and it is asked again
    const read = (p) => boardOf(async () => {
      const r = await fetch(new URL(p, url));
      const body = await r.json();
      return r.headers.get('x-minions-rebuilding') || body.building ? null : { status: r.status, body };
    });
    assert.equal((await read('state')).body.columns.ready.length, 1);
    e.ok(['add', 'a later card', '--c', '[see] ok', '--words', 'w']);
    assert.equal((await read('state')).body.columns.ready.length, 2);
    const later = await read('state?card=2');
    assert.equal(later.status, 200);
    assert.equal(later.body.card.title, 'a later card');
  } finally {
    made.server.closeAllConnections?.();
    made.state.close();
    made.changes.close();
    made.server.close();
  }
})));
