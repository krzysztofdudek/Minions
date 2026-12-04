import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, script, commitFile, SCRIPT } from './helpers.mjs';

function startServer(e) {
  const child = spawn(process.execPath, [SCRIPT, 'serve', '--port', '0'], { cwd: e.dir, env: e.env() });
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

async function stop(child) {
  const closed = new Promise((r) => child.on('close', r));
  child.kill();
  const t = setTimeout(() => child.kill('SIGKILL'), 5000);
  await closed;
  clearTimeout(t);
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
    wait: (pred, ms = 10000) => new Promise((resolve, reject) => {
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

const post = async (url, body) => (await fetch(new URL('act', url), { method: 'POST', body: JSON.stringify(body) })).json();

function strip(state) {
  const s = JSON.parse(JSON.stringify(state));
  delete s.at;
  for (const b of s.columns.doing) delete b.secs;
  for (const a of s.agents) delete a.secs;
  return s;
}

test('server: /state matches board --json; /events emits a change after an append; logs, exhibits and the page are served; a second serve finds the first', withEnv({}, async (e) => {
  const fail = script(e, 'fail.mjs', "console.log('line one');\nconsole.log('line two');\nprocess.exit(1);\n");
  e.ok(['init', 'serve it', '--words', 'go']);
  e.ok(['add', 'a card', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.run(['run', 'smoke', '--cmd', fail]);
  const shot = path.join(e.base, 'shot.txt');
  fs.writeFileSync(shot, 'the picture');
  e.ok(['exhibit', '1', shot, '--caption', 'look']);
  e.ok(['series', 'rel', '--title', 'Release', '--words', 'track it']);
  e.ok(['edit', '1', '--tag', 'rel']);
  const { child, url } = await startServer(e);
  try {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const again = e.run(['serve']);
    assert.equal(again.code, 0);
    assert.match(again.out, new RegExp(`a server runs already for this record: ${url}`));
    assert.equal(e.ok(['serve', '--status']).trim(), url);
    const state = await (await fetch(new URL('state', url))).json();
    assert.deepEqual(strip(state), strip(e.json(['board'])));
    for (const k of ['next', 'finished', 'landings', 'rules']) assert.ok(Array.isArray(state[k]), k);
    assert.deepEqual(Object.keys(state.board.engine), ['on', 'idle', 'why']);
    assert.equal(state.board.engine.why, 'the engine is off');
    const series = await (await fetch(new URL('state?series=rel', url))).json();
    assert.equal(series.series.title, 'Release');
    assert.deepEqual(series.rows.map((r) => r.no), [1]);
    const card = await (await fetch(new URL('state?card=1', url))).json();
    assert.equal(card.card.title, 'a card');
    assert.equal(card.card.exhibits[0].url, '/exhibit/1/shot.txt');
    assert.ok(card.card.history.length >= 3);
    assert.equal((await fetch(new URL('state?card=99', url))).status, 404);
    const page = await (await fetch(url)).text();
    assert.match(page, /<!doctype html>/i);
    assert.match(page, /EventSource\('\/events'\)/);
    assert.equal(await (await fetch(new URL('log/R1?tail=1', url))).text(), 'line two\n');
    assert.equal(await (await fetch(new URL(card.card.exhibits[0].url.slice(1), url))).text(), 'the picture');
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
    if (child.exitCode == null && child.signalCode == null) await stop(child);
  }
  assert.equal(e.ok(['serve', '--status']).trim(), 'not running');
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions', 'local', 'server.json')));
}));

test('server: each action records the owner\'s act with via board and his words', withEnv({}, async (e) => {
  e.ok(['init', 'act on it', '--words', 'go']);
  e.ok(['set', 'wip', '0']);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'a runner']);
  e.ok(['add', 'shipped', '--c', '[owner] I like it', '--words', 'w']);
  e.ok(['done', '1', '--note', 'made']);
  e.ok(['add', 'idea one', '--kind', 'idea']);
  e.ok(['add', 'idea two', '--kind', 'idea']);
  e.ok(['add', 'ready a', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'ready b', '--c', '[see] ok', '--tag', 'later', '--words', 'w']);
  e.ok(['add', 'returned', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '6', '--note', 'made']);
  e.ok(['ask', 'which colour?', '--option', 'gold', '--option', 'bone']);
  e.ok(['ask', 'which font?', '--default', 'Inter']);
  const { child, url } = await startServer(e);
  const cases = [
    [{ do: 'answer', q: 'Q1', text: 'gold' }, 'answer', 'gold'],
    [{ do: 'keep', q: 'Q2' }, 'answer', 'Keep the default'],
    [{ do: 'tick', card: 1, index: 0 }, 'tick', 'This is it'],
    [{ do: 'return', card: 6, text: 'not like this' }, 'card.return', 'not like this'],
    [{ do: 'accept', cards: [2] }, 'card.accept', 'Accept selected'],
    [{ do: 'drop', cards: '3', text: 'no need' }, 'card.mark', 'no need'],
    [{ do: 'park', cards: [4] }, 'card.mark', 'Put away'],
    [{ do: 'unpark', cards: [4] }, 'card.mark', 'Bring back'],
    [{ do: 'park', tag: 'later' }, 'series', 'Put away'],
    [{ do: 'unpark', tag: 'later' }, 'series', 'Bring back'],
    [{ do: 'move', card: 5, top: true }, 'card.rank', 'Move'],
    [{ do: 'move', card: 4, before: 5 }, 'card.rank', 'Move'],
    [{ do: 'add', title: 'from the board', why: 'I want it', c: ['[see] it shows'], area: 'ui' }, 'card.add', 'from the board'],
    [{ do: 'decide', text: 'keep it small', scope: 'worker' }, 'decision', 'keep it small'],
    [{ do: 'engine', on: true }, 'engine', 'Resume'],
    [{ do: 'engine', on: false }, 'engine', 'Pause'],
    [{ do: 'seen' }, 'seen', 'I have seen these'],
  ];
  try {
    for (const [body, kind, words] of cases) {
      const before = e.events().length;
      const r = await post(url, body);
      assert.equal(r.ok, true, `${JSON.stringify(body)}: ${r.said}`);
      assert.ok(r.said, JSON.stringify(body));
      const added = e.events().slice(before);
      const ev = added.find((x) => x.do === kind);
      assert.ok(ev, `${body.do} wrote no ${kind}: ${JSON.stringify(added)}`);
      assert.equal(ev.by, 'owner', body.do);
      assert.equal(ev.via, 'board', body.do);
      if (kind !== 'seen') assert.equal(ev.words, words, body.do);
    }
    const refused = await post(url, { do: 'answer', q: 'Q1', text: 'again' });
    assert.equal(refused.ok, false);
    assert.match(refused.said, /Q1 is answered already/);
    assert.equal((await post(url, { do: 'fly' })).ok, false);
    assert.equal(e.json(['show', '1']).column, 'done');
    assert.equal(e.json(['show', '2']).column, 'ready');
    assert.equal(e.json(['show', '3']).column, 'dropped');
    assert.equal(e.json(['show', '6']).column, 'ready');
    assert.deepEqual(e.json(['list', 'cards', '--column', 'ready']).cards.slice(0, 3).map((c) => c.no), [4, 5, 6]);
    assert.equal(e.json(['show', '7']).column, 'ready');
    const rules = (await (await fetch(new URL('state', url))).json()).rules;
    assert.ok(rules.some((d) => d.text === 'keep it small' && d.words === 'keep it small' && d.via === 'board'));
  } finally {
    await stop(child);
  }
}));

test('runner: preset is the owner\'s and writes the template; runner test starts it and reads the usage; an empty model drops its option', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.equal(e.run(['runner', 'preset', 'claude']).code, 1);
  const out = e.ok(['runner', 'preset', 'copilot', '--role', 'lead', '--words', 'use copilot']);
  assert.match(out, /runner copilot set for lead: copilot -p \{prompt\} .*--add-dir \{root\}.* · usage copilot-file · not yet verified/);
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
  assert.match(w.argv[4], /^"[^"]*agent\.cmd -p "hello there""$/);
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
