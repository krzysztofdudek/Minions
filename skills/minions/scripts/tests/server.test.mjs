import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, commitFile, SCRIPT, stopServer, PATIENCE, parts, track, oneLocalDay, boardOf, until } from './helpers.mjs';

function startServer(e) {
  const child = track(spawn(process.execPath, [SCRIPT, 'serve', '--port', '0'], { cwd: e.dir, env: e.env() }));
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n/m);
      if (m) resolve({ child, url: m[1] });
    });
    child.on('close', (code) => reject(new Error(`serve ended with ${code}: ${out}`)));
  });
}

function events(url) {
  const seen = [];
  const waiters = [];
  const req = http.get(new URL('events', url), (res) => {
    let buf = '';
    res.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const ev = block.match(/^event: (\S+)$/m)?.[1];
        const data = block.match(/^data: (.*)$/m)?.[1];
        if (!ev) continue;
        seen.push({ ev, data: JSON.parse(data) });
        for (const w of [...waiters]) w();
      }
    });
  });
  return {
    seen,
    close: () => req.destroy(),
    wait: (pred, ms = PATIENCE) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no matching event in ${JSON.stringify(seen)}`)), ms);
      const check = () => {
        const hit = seen.find(pred);
        if (hit) {
          clearTimeout(t);
          resolve(hit);
          return true;
        }
        return false;
      };
      if (!check()) waiters.push(check);
    }),
  };
}

const tokenOf = async (url) => (await (await fetch(url)).text()).match(/<meta name="minions-token" content="([a-z0-9]+)">/)[1];
const post = async (url, body) => (await fetch(new URL('act', url), {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-minions-token': await tokenOf(url) }, body: JSON.stringify(body),
})).json();

function strip(state) {
  const s = JSON.parse(JSON.stringify(state));
  delete s.at;
  for (const b of s.columns.doing) delete b.secs;
  for (const a of s.agents) delete a.secs;
  return s;
}

test('server: /state matches board --json; /events emits a change after an append; logs, exhibits and the page are served; a second serve finds the first', oneLocalDay(withEnv({}, async (e) => {
  const fail = script(e, 'fail.mjs', "console.log('line one');\nconsole.log('line two');\nprocess.exit(1);\n");
  e.ok(['init', 'serve it', '--words', 'go']);
  e.ok(['add', 'a card', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.run(['run', 'smoke', '--cmd', fail]);
  const shot = path.join(e.base, 'shot.txt');
  fs.writeFileSync(shot, 'the picture');
  e.ok(['exhibit', '1', shot, '--caption', 'look']);
  e.ok(['tag', 'rel', '--title', 'Release', '--words', 'track it']);
  e.ok(['edit', '1', '--tag', 'rel', '--words', 'put it in the release']);
  const { child, url } = await startServer(e);
  try {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const again = e.run(['serve']);
    assert.equal(again.code, 0);
    assert.match(again.out, new RegExp(`a server runs already for this record: ${url}`));
    assert.equal(e.ok(['serve', '--status']).trim(), url);
    // a board that is still being built is answered with a notice at once: the state is asked again until the board is there
    const state = await boardOf(async () => (await fetch(new URL('state', url))).json());
    assert.deepEqual(strip(state), strip(e.json(['board'])));
    for (const k of ['next', 'finished', 'landings', 'rules']) assert.ok(Array.isArray(state[k]), k);
    assert.deepEqual(Object.keys(state.board.engine), ['on', 'idle', 'why', 'waitsOnOwner']);
    assert.equal(state.board.engine.why, 'the engine is off');
    const series = await (await fetch(new URL('state?tag=rel', url))).json();
    assert.equal(series.tag.title, 'Release');
    assert.deepEqual(series.rows.map((r) => r.no), [1]);
    const card = await (await fetch(new URL('state?card=1', url))).json();
    assert.equal(card.card.title, 'a card');
    assert.match(card.card.exhibits[0].url, /^exhibit\/1\/shot\.txt\?v=[0-9a-f]{64}$/);
    assert.ok(card.card.history.length >= 3);
    assert.equal((await fetch(new URL('state?card=99', url))).status, 404);
    const page = await (await fetch(url)).text();
    assert.match(page, /<!doctype html>/i);
    assert.match(page, /EventSource\('events'\)/);
    assert.equal(await (await fetch(new URL('log/R1?tail=1', url))).text(), 'line two\n');
    assert.equal(await (await fetch(new URL(card.card.exhibits[0].url, url))).text(), 'the picture');
    assert.equal((await fetch(new URL('exhibit/1/..%2F..%2Fwriter', url))).status, 404);
    const sse = events(url);
    try {
      const hello = await sse.wait((x) => x.ev === 'hello');
      e.ok(['add', 'another', '--words', 'w']);
      const change = await sse.wait((x) => x.ev === 'change');
      assert.ok(change.data.n > hello.data.n);
    } finally {
      sse.close();
    }
    const closed = new Promise((r) => child.on('close', r));
    assert.match(e.ok(['serve', '--stop']), new RegExp(`stopped the server at ${url}`));
    await closed;
  } finally {
    if (child.exitCode == null && child.signalCode == null) await stopServer(e, child);
  }
  assert.equal(e.ok(['serve', '--status']).trim(), 'not running');
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions', 'local', 'server.json')));
})));

test('server: on a small board a card\'s details show a change once the server\'s watchers have seen it, and a card added since the server started is found', withEnv({}, async (e) => {
  e.ok(['init', 'details', '--words', 'go']);
  e.ok(['add', 'a card', '--c', '[see] ok', '--words', 'w']);
  const { child, url } = await startServer(e);
  try {
    const detail = async (no) => {
      const r = await fetch(new URL(`state?card=${no}`, url));
      return { status: r.status, rebuilding: r.headers.get('x-minions-rebuilding'), body: r.status === 200 ? await r.json() : null };
    };
    assert.equal((await detail(1)).body.card.title, 'a card');
    e.ok(['edit', '1', '--title', 'a card renamed', '--words', 'rename it']);
    // the watchers see a change, not the request: until they have, the card is answered as being rebuilt
    const renamed = await until('the renamed card shows, settled', async () => {
      const d = await detail(1);
      return d.body?.card?.title === 'a card renamed' && d.rebuilding === null ? d : null;
    }, 10000);
    assert.equal(renamed.body.card.title, 'a card renamed');
    e.ok(['add', 'a later card', '--c', '[see] ok', '--words', 'w']);
    const later = await until('the card added since the server started is found, settled', async () => {
      const d = await detail(2);
      return d.status === 200 && d.rebuilding === null ? d : null;
    }, 10000);
    assert.equal(later.body.card.title, 'a later card');
    assert.equal((await detail(99)).status, 404);
  } finally {
    await stopServer(e, child);
  }
}));

test('server: the engine switch is the one act the page makes, and every other act answers 404 without a record', withEnv({}, async (e) => {
  e.ok(['init', 'act on it', '--words', 'go']);
  e.ok(['set', 'wip', '0']);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'a runner']);
  e.ok(['add', 'shipped', '--c', '[owner] I like it', '--words', 'w']);
  e.ok(['done', '1', '--note', 'made']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'idea one', '--kind', 'idea']);
  e.ok(['add', 'ready a', '--c', '[see] ok', '--words', 'w']);
  e.ok(['ask', 'which colour?', ...parts({ options: ['gold', 'bone'] })]);
  const { child, url } = await startServer(e);
  const token = await tokenOf(url);
  const send = (body) => fetch(new URL('act', url), { method: 'POST', headers: { 'content-type': 'application/json', 'x-minions-token': token }, body: JSON.stringify(body) });
  const gone = [
    { do: 'answer', q: 'Q1', text: 'gold' }, { do: 'keep', q: 'Q1' }, { do: 'tick', card: 1, index: 0 },
    { do: 'return', card: 1, text: 'not like this' }, { do: 'accept', cards: [2] }, { do: 'consider', cards: [2] },
    { do: 'drop', cards: '2', text: 'no need' }, { do: 'park', cards: [3] }, { do: 'unpark', cards: [3] },
    { do: 'park', tag: 'later' }, { do: 'move', card: 3, top: true }, { do: 'add', title: 'from the board' },
    { do: 'decide', text: 'keep it small', scope: 'worker' }, { do: 'overturn', rule: 'D1' }, { do: 'fine', ref: 'x' },
    { do: 'seen' }, { do: 'fly' }, {},
  ];
  try {
    const before = e.events().length;
    for (const body of gone) {
      const r = await send(body);
      assert.equal(r.status, 404, JSON.stringify(body));
    }
    assert.equal(e.events().length, before);
    for (const [on, words] of [[false, 'Pause'], [true, 'Resume']]) {
      const r = await post(url, { do: 'engine', on });
      assert.equal(r.ok, true, r.said);
      const ev = e.events().at(-1);
      assert.equal(ev.do, 'engine');
      assert.equal(ev.on, on);
      assert.equal(ev.by, 'owner');
      assert.equal(ev.via, 'board');
      assert.equal(ev.words, words);
    }
    assert.equal(e.json(['show', '2']).column, 'ideas');
    assert.match(e.ok(['answer', 'Q1', 'gold', '--words', 'gold']), /Q1/);
    e.ok(['accept', '2', '--words', 'take it']);
    assert.equal(e.json(['show', '2']).column, 'ready');
    e.ok(['drop', '3', '--why', 'no need', '--words', 'drop it']);
    assert.equal(e.json(['show', '3']).column, 'dropped');
  } finally {
    await stopServer(e, child);
  }
}));

test('runner: preset is the owner\'s and writes the template; runner test starts it and reads the usage; an empty model drops its option', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.equal(e.run(['runner', 'preset', 'claude']).code, 1);
  const out = e.ok(['runner', 'preset', 'copilot', '--role', 'lead', '--words', 'use copilot']);
  assert.match(out, /runner copilot set for lead: copilot -p \{prompt\} .*--add-dir \{root\}.* · usage copilot-file · output copilot-jsonl · not yet verified/);
  assert.equal(e.json(['config'])['runner.lead.usage'], 'copilot-file');
  e.ok(['runner', 'preset', 'codex', '--words', 'codex for all']);
  assert.equal(e.json(['config'])['runner.reviewer.usage'], 'codex-jsonl');
  const fake = script(e, 'fake.mjs', "console.log(JSON.stringify({ result: process.argv.slice(2).join('|'), usage: { input_tokens: 10, output_tokens: 3 }, total_cost_usd: 0.01 }));\n");
  e.ok(['set', 'runner.worker.cmd', `${fake} {prompt} --model {model} --dir {dir}`, '--words', 'fake']);
  e.ok(['set', 'runner.worker.usage', 'claude-json', '--words', 'fake']);
  const t = e.ok(['runner', 'test', 'worker']);
  assert.match(t, /Reply with the single word: ready\|--dir\|/);
  assert.doesNotMatch(t, /--model/);
  assert.match(t, /usage \(claude-json\): 10 in, 3 out, \$0\.01/);
  const { buildArgv, launchSpec, readUsage } = await import('../lib/runners.mjs');
  assert.deepEqual(buildArgv('x -p {prompt} -m {model} --cwd "{dir}"', { prompt: 'a b', model: '', dir: '/d e' }), ['x', '-p', 'a b', '--cwd', '/d e']);
  assert.deepEqual(buildArgv('x --model={model} -p {prompt}', { prompt: 'p', model: 'm' }), ['x', '--model=m', '-p', 'p']);
  const bin = path.join(e.base, 'winbin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'agent.cmd'), '@echo off\n');
  const w = launchSpec(['agent', '-p', 'hello there'], { PATH: bin, PATHEXT: '.EXE;.cmd', ComSpec: 'cmd.exe' }, 'win32');
  assert.equal(w.verbatim, true);
  assert.deepEqual(w.argv.slice(0, 4), ['cmd.exe', '/d', '/s', '/c']);
  assert.match(w.argv[4], /^""[^"]*agent\.cmd" "-p" "hello there""$/);
  fs.writeFileSync(path.join(bin, 'agent'), '#!/bin/sh\n');
  const shim = launchSpec(['agent', '-p', 'x'], { Path: path.join(e.base, 'elsewhere'), PATH: bin, PATHEXT: '.EXE;.cmd', ComSpec: 'cmd.exe' }, 'win32');
  assert.match(shim.argv[4] ?? '', /agent\.cmd"/, 'the .cmd beside an npm shell shim is run, from the PATH a child gets');
  const log = path.join(e.base, 'codex.log');
  fs.writeFileSync(log, '{"type":"turn.started"}\n{"type":"turn.completed","usage":{"input_tokens":5,"output_tokens":2}}\n{"type":"turn.completed","usage":{"input_tokens":1,"output_tokens":1}}\n');
  assert.deepEqual(readUsage('codex-jsonl', { log }), { input: 6, output: 3, cost: null });
  const uf = path.join(e.base, 'usage.json');
  fs.writeFileSync(uf, JSON.stringify({ inputTokens: 7, outputTokens: 4 }));
  assert.deepEqual(readUsage('copilot-file', { usage: uf }), { input: 7, output: 4, cost: null });
}));

test('gate --tag counts the review debt of that series only', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'other series card', '--c', '[see] ok', '--area', 'o', '--tag', 'other', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'o.txt', 'o\n', '1: o');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.run(['gate']).out, /not ready: .*debt 1 card\b/);
  assert.equal(e.run(['gate', '--tag', 'rel']).code, 0);
  assert.match(e.run(['gate', '--tag', 'other']).out, /not ready: .*debt 1 card\b/);
}));

function raw(url, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, method, path: p, headers: { host: u.host, ...headers } }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

test('server checks: Host, token, JSON and Origin on /act; a sandboxed exhibit; /ping answers the id of server.json; add takes no probe', withEnv({}, async (e) => {
  e.ok(['init', 'guard the board', '--words', 'go']);
  e.ok(['add', 'pricing page', '--c', '[owner] looks right', '--words', 'make it']);
  const page = path.join(e.base, 'pricing.html');
  fs.writeFileSync(page, '<p>prices</p>\n');
  e.ok(['exhibit', '1', page, '--by', 'w1']);
  const { child, url } = await startServer(e);
  try {
    const port = new URL(url).port;
    const foreignHost = await raw(url, { path: '/state', headers: { host: `pages.example:${port}` } });
    assert.equal(foreignHost.status, 403);
    assert.equal((await raw(url, { path: '/', headers: { host: `localhost:${port}` } })).status, 200);
    const home = await raw(url);
    assert.equal(home.headers['access-control-allow-origin'], undefined);
    const token = home.body.match(/<meta name="minions-token" content="([a-z0-9]+)">/)[1];
    assert.ok(token.length >= 16);
    const seen = JSON.stringify({ do: 'engine', on: false });
    const json = { 'content-type': 'application/json' };
    const count = () => e.events().filter((x) => x.do === 'engine').length;
    assert.equal((await raw(url, { method: 'POST', path: '/act', headers: json, body: seen })).status, 403);
    assert.equal((await raw(url, { method: 'POST', path: '/act', headers: { ...json, 'x-minions-token': 'guessed' }, body: seen })).status, 403);
    assert.equal((await raw(url, { method: 'POST', path: '/act', headers: { 'content-type': 'text/plain', 'x-minions-token': token }, body: seen })).status, 403);
    assert.equal((await raw(url, { method: 'POST', path: '/act', headers: { ...json, 'x-minions-token': token, origin: 'http://pages.example' }, body: seen })).status, 403);
    assert.equal((await raw(url, { method: 'POST', path: '/act', headers: { ...json, 'x-minions-token': token, host: `pages.example:${port}` }, body: seen })).status, 403);
    assert.equal(count(), 0);
    const own = await raw(url, { method: 'POST', path: '/act', headers: { ...json, 'x-minions-token': token, origin: `http://127.0.0.1:${port}` }, body: seen });
    assert.equal(own.status, 200, own.body);
    assert.equal(JSON.parse(own.body).ok, true);
    assert.equal(count(), 1);
    const probe = await raw(url, { method: 'POST', path: '/act', headers: { ...json, 'x-minions-token': token }, body: JSON.stringify({ do: 'add', title: 'nice', probe: 'node -e "process.exit(1)"' }) });
    assert.equal(probe.status, 404);
    assert.ok(!e.events().some((x) => x.do === 'card.add' && x.title === 'nice'));
    const ex = await raw(url, { path: '/exhibit/1/pricing.html' });
    assert.equal(ex.status, 200);
    assert.equal(ex.headers['content-security-policy'], "sandbox allow-scripts; frame-ancestors 'self'");
    assert.equal(ex.headers['x-content-type-options'], 'nosniff');
    const rec = JSON.parse(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'server.json'), 'utf8'));
    assert.match(rec.id, /^[a-z0-9]{16}$/);
    assert.deepEqual(JSON.parse((await raw(url, { path: '/ping' })).body), { id: rec.id });
    assert.equal(e.ok(['serve', '--status']).trim(), url);
  } finally {
    await stopServer(e, child);
  }
}));

test('server icon: /icon.svg answers the bytes of yggdrasil.svg under the Host and frame rules of the page, and the page links it', withEnv({}, async (e) => {
  e.ok(['init', 'show the icon', '--words', 'go']);
  const { child, url } = await startServer(e);
  try {
    const port = new URL(url).port;
    const icon = await fetch(new URL('/icon.svg', url));
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get('content-type'), 'image/svg+xml');
    const file = fs.readFileSync(new URL('../../../../yggdrasil.svg', import.meta.url));
    assert.ok(Buffer.from(await icon.arrayBuffer()).equals(file), 'the bytes differ from yggdrasil.svg');
    const home = await raw(url);
    for (const name of ['x-frame-options', 'content-security-policy', 'x-content-type-options', 'cache-control']) {
      assert.ok(home.headers[name], name);
      assert.equal(icon.headers.get(name), home.headers[name], name);
    }
    assert.equal((await raw(url, { path: '/icon.svg', headers: { host: `pages.example:${port}` } })).status, 403);
    assert.equal((await raw(url, { path: '/icon.svg', headers: { host: `localhost:${port}` } })).status, 200);
    const head = home.body.slice(0, home.body.indexOf('</head>'));
    assert.match(head, /<link rel="icon" type="image\/svg\+xml" href="icon\.svg">/);
  } finally {
    await stopServer(e, child);
  }
}));

test('server: serve --drive beside a server that runs turns its engine on, says so, and refuses without the owner\'s words', withEnv({}, async (e) => {
  e.ok(['init', 'serve it', '--words', 'go']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', '')} {prompt}`, '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'a card', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const { child, url } = await startServer(e);
  try {
    const noWords = e.run(['serve', '--drive']);
    assert.equal(noWords.code, 1);
    assert.match(noWords.err, /turning the engine on is the owner's/);
    assert.equal(e.events().filter((x) => x.do === 'engine').length, 0);
    assert.equal(e.ok(['serve', '--drive', '--words', 'drive it']).trim(), `a server runs already for this record: ${url}; the engine is on now`);
    assert.deepEqual(e.events().filter((x) => x.do === 'engine').map((x) => [x.on, x.words]), [[true, 'drive it']]);
    assert.equal(e.json(['board']).board.engine.on, true);
    const end = Date.now() + PATIENCE;
    while (!e.events().some((x) => x.do === 'agent.start')) {
      assert.ok(Date.now() < end, 'the running server drove nothing');
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(e.ok(['serve', '--drive', '--words', 'again']).trim(), `a server runs already for this record: ${url}; the engine was on already`);
  } finally {
    await stopServer(e, child);
  }
}));

test('serve --stop stops a server too busy to answer its first ping in time', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const busy = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const gone = new Promise((r) => busy.once('exit', r));
  let pings = 0;
  const id = 'busy-server';
  const fake = http.createServer((req, res) => {
    pings++;
    if (pings === 1) return;
    res.end(JSON.stringify({ id }));
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const port = fake.address().port;
  const url = `http://127.0.0.1:${port}/`;
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'server.json'), JSON.stringify({ pid: busy.pid, engine: null, port, url, started: new Date().toISOString(), id }));
  try {
    const stop = spawn(process.execPath, [SCRIPT, 'serve', '--stop'], { cwd: e.dir, env: e.env() });
    let out = '';
    stop.stdout.on('data', (d) => (out += d));
    stop.stderr.on('data', (d) => (out += d));
    await new Promise((r) => stop.once('close', r));
    assert.match(out, new RegExp(`^stopped the server at ${url}`, 'm'));
    assert.equal(pings, 2);
    await gone;
  } finally {
    busy.kill('SIGKILL');
    fake.closeAllConnections();
    fake.close();
  }
}));
