import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, tmpDir, SCRIPT, PATIENCE } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';
import { OUTPUTS, readMessages, printMessage, lastLine } from '../lib/agentlog.mjs';
import { PRESETS } from '../lib/presets.mjs';

const jsonl = (...lines) => lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';
const brief = (items) => items.map((m) => [m.line, m.kind, m.title, m.text]);

const T3 = jsonl(
  { threadId: 'th1', runId: 'r1', status: 'running' },
  { threadId: 'th1', runId: 'r1', status: 'completed', reply: 'The check is green.' },
);

test('t3-json: a run still going is other, its end is ends with the status, the thread and the reply; each message keeps its raw line', () => {
  const { items, next, more } = readMessages('t3-json', T3);
  assert.deepEqual([next, more], [2, false]);
  assert.deepEqual(brief(items), [
    [1, 'other', 'run r1 · running', ''],
    [2, 'ends', 'completed · thread th1', 'The check is green.'],
  ]);
  const raw = T3.split('\n');
  for (const m of items) assert.equal(m.raw, raw[m.line - 1]);
});

test('t3-json: an end that failed shows its error as its text', () => {
  const log = jsonl({ status: 'failed', error: "the agent's turn was cut short: failed" });
  assert.deepEqual(brief(readMessages('t3-json', log).items), [[1, 'ends', 'failed', "the agent's turn was cut short: failed"]]);
});

test('service rows: no reader that is left marks one, so every message has service false', () => {
  const log = jsonl({ type: 'system', subtype: 'init' }, { threadId: 't', status: 'running' }, 'not json {');
  for (const reader of OUTPUTS) assert.ok(readMessages(reader, log).items.every((m) => m.service === false), reader);
});

test('text: each line as it is, a line of JSON too', () => {
  assert.deepEqual(brief(readMessages('text', '$ ls\n\n{"type":"result"}\n').items), [
    [1, 'other', '', '$ ls'],
    [2, 'other', '', ''],
    [3, 'other', '', '{"type":"result"}'],
  ]);
});

test('readers: a broken line is other with the line as text, an empty log has no messages, no shape makes a reader throw', () => {
  const odd = ['not json {', '{"type":"assistant","message":{"content":[null,7,{"type":"text"}]}}', '{"type":"user","message":{"content":[null]}}', '{"type":"item.completed","item":null}', '{"type":"item.completed","item":{"type":"file_change","changes":[null]}}', 'null', '[1]', '"s"', '{}', '{"type":"result"}'];
  for (const reader of [...OUTPUTS, 'unknown']) {
    assert.deepEqual(readMessages(reader, ''), { next: 0, items: [], more: false });
    assert.doesNotThrow(() => readMessages(reader, odd.join('\n')));
    const first = readMessages(reader, 'not json {\n').items;
    assert.deepEqual(brief(first), [[1, 'other', '', 'not json {']]);
  }
});

test('readers: after reads from the next line, an answer holds at most its limit and splits no line, a half-written line waits for its end', () => {
  const log = 'one\ntwo\nthree\n';
  assert.deepEqual(brief(readMessages('text', log, { after: 2 }).items), [[3, 'other', '', 'three']]);
  assert.deepEqual(readMessages('text', log, { after: 3 }), { next: 3, items: [], more: false });
  assert.deepEqual(readMessages('text', log, { after: 99 }), { next: 99, items: [], more: false });
  const cutOff = readMessages('text', log, { limit: 1 });
  assert.deepEqual([cutOff.next, cutOff.items.length, cutOff.more], [1, 1, true]);
  const rest = readMessages('text', log, { after: cutOff.next, limit: 2 });
  assert.deepEqual([rest.next, rest.items.length, rest.more], [3, 2, false]);
  const half = log + 'fou';
  assert.equal(readMessages('text', half, { open: true }).next, 3);
  const ended = readMessages('text', half, { after: 3 });
  assert.equal(ended.next, 4);
  assert.equal(ended.items[0].kind, 'other');
});

test('a printed message is one or two lines', () => {
  const of = (kind, title, text) => printMessage({ kind, title, text });
  assert.deepEqual(of('says', '', 'a\n\nb'), ['says: a', '  b']);
  assert.deepEqual(of('does', 'Bash', 'minions run fast'), ['does: Bash · minions run fast']);
  assert.deepEqual(of('does', 'Bash', 'a\nb\nc'), ['does: Bash · a', '  b …']);
  assert.deepEqual(of('gets', '', ''), ['gets']);
  assert.deepEqual(of('ends', '41 s', 'ready'), ['ends: 41 s · ready']);
  assert.deepEqual(of('other', '', 'x'.repeat(300)), ['x'.repeat(300)]);
});

test('the last line of an agent is its last line of text, also behind a very long one; a log with no text has none', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'A1.log');
    fs.writeFileSync(file, `reading\n${'y'.repeat(200000)}\n`);
    assert.equal(lastLine(file, 'text'), `${'y'.repeat(159)}…`);
    fs.writeFileSync(file, 'one\ntwo\n\n');
    assert.equal(lastLine(file), 'two');
    assert.equal(lastLine(file, 'text'), 'two');
    fs.writeFileSync(file, '\n\n');
    assert.equal(lastLine(file), null);
    assert.equal(lastLine(path.join(dir, 'none.log')), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('presets: only the T3 ones are left, each names its reader, and runner preset writes it', withEnv({}, (e) => {
  assert.deepEqual(Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [k, p.output])), { t3: 't3-json', 't3-workflow': 't3-json' });
  assert.ok(Object.values(PRESETS).every((p) => OUTPUTS.includes(p.output)));
  assert.deepEqual(Object.keys(PRESETS).filter((k) => PRESETS[k].verified), ['t3']);
  e.ok(['init', 'g', '--words', 'go']);
  assert.match(e.ok(['runner']), /worker: none/);
  const out = e.ok(['runner', 'preset', 't3', '--words', 'use t3']);
  assert.match(out, /--title \{title\} · usage none · output t3-json · session remote/m);
  for (const role of ['worker', 'reviewer', 'lead']) assert.equal(e.json(['config'])[`runner.${role}.output`], 't3-json');
  assert.match(e.ok(['runner']), /lead: minions _t3-thread .* · usage none · output t3-json · timeout/);
  assert.equal(e.run(['set', 'runner.worker.output', 'xml', '--words', 'w']).code, 1);
}));

test('presets: runner preset refuses claude, codex, copilot and cursor and names the command that switches the board to T3', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (const name of ['claude', 'codex', 'copilot', 'cursor']) {
    const r = e.run(['runner', 'preset', name, '--words', 'w']);
    assert.equal(r.code, 1, name);
    assert.match(r.err, new RegExp(`runner preset ${name} is gone: Minions runs agents only through T3 Code, and runner preset takes t3 or t3-workflow`));
    assert.match(r.err, /runner preset t3-workflow --words "<the owner's exact words>"/);
  }
  assert.equal(e.json(['config'])['runner.worker.cmd'], undefined);
  assert.ok(!e.events().some((x) => x.do === 'config' && String(x.key).startsWith('runner.')));
}));

test('the readers of the platforms that were removed are gone: an output or a usage of one is refused, and no file of its library names one', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (const v of ['claude-stream', 'codex-jsonl', 'copilot-jsonl']) assert.equal(e.run(['set', 'runner.worker.output', v, '--words', 'w']).code, 1, v);
  for (const v of ['claude-json', 'codex-jsonl', 'copilot-file']) assert.equal(e.run(['set', 'runner.worker.usage', v, '--words', 'w']).code, 1, v);
  const lib = path.join(path.dirname(SCRIPT), 'lib');
  for (const file of fs.readdirSync(lib).filter((f) => f.endsWith('.mjs'))) assert.doesNotMatch(fs.readFileSync(path.join(lib, file), 'utf8'), /claude-stream|codex-jsonl|copilot-jsonl|claude-json|copilot-file/, file);
}));

test('runner test prints the messages it read', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const fake = script(e, 'thread.mjs', `process.stdout.write(${JSON.stringify(T3)});\n`);
  e.ok(['set', 'runner.worker.cmd', `${fake} {prompt}`, '--words', 'fake']);
  e.ok(['set', 'runner.worker.output', 't3-json', '--words', 'fake']);
  const out = e.ok(['runner', 'test', 'worker']);
  assert.match(out, /^other: run r1 · running$/m);
  assert.match(out, /^ends: completed · thread th1 · The check is green\.$/m);
  assert.doesNotMatch(out, /"status"/);
}));

test('runner test shows the last twenty messages it read', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const lines = Array.from({ length: 25 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
  const fake = script(e, 'lines.mjs', `process.stdout.write(${JSON.stringify(lines)});\n`);
  e.ok(['set', 'runner.worker.cmd', `${fake} {prompt}`, '--words', 'fake']);
  const out = e.ok(['runner', 'test', 'worker']);
  assert.match(out, /^line 6$/m);
  assert.match(out, /^line 25$/m);
  assert.doesNotMatch(out, /^line 5$/m);
}));

async function serve(e, fn) {
  const { server } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const get = async (p) => {
    const r = await fetch(`http://127.0.0.1:${port}/${p}`);
    return { status: r.status, text: await r.text() };
  };
  try {
    await fn(get);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

test('an agent\'s output: the route answers messages after a line, log prints them, --raw the lines, the state shows what it said last; a run stays as it was', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const lines = 'I will run the check.\nminions run fast\ngreen\n';
  const many = Array.from({ length: 600 }, (_, i) => `line ${i}`).join('\n') + '\n';
  const worker = script(e, 'worker.mjs', `process.stdout.write(${JSON.stringify(lines)});\nsetInterval(() => {}, 1000);\n`);
  e.ok(['set', 'runner.worker.cmd', `${worker} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.worker.output', 'text', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'work', '--c', '[see] ok', '--words', 'w']);
  e.run(['run', 'smoke', '--cmd', 'node -e "console.log(1)"']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['_engine', '--once']);
  const log = path.join(e.dir, '.minions', 'local', 'agents', 'A1.log');
  try {
    const end = Date.now() + PATIENCE;
    while (!(fs.existsSync(log) && fs.readFileSync(log, 'utf8').split('\n').length > 3)) {
      assert.ok(Date.now() < end, 'the agent printed nothing');
      await new Promise((r) => setTimeout(r, 100));
    }
    const state = e.json(['board']);
    assert.equal(state.agents[0].line, 'green');
    assert.equal(state.columns.doing[0].line, 'green');
    await serve(e, async (get) => {
      fs.appendFileSync(log, 'half a');
      let d = JSON.parse((await get('log/A1?as=messages')).text);
      assert.equal(d.next, 3);
      assert.equal(d.reader, 'text');
      assert.deepEqual(brief(d.items), [[1, 'other', '', 'I will run the check.'], [2, 'other', '', 'minions run fast'], [3, 'other', '', 'green']]);
      assert.equal(d.items[1].raw, 'minions run fast');
      d = JSON.parse((await get('log/A1?as=messages&after=2')).text);
      assert.deepEqual([d.next, d.items.map((m) => m.line)], [3, [3]]);
      d = JSON.parse((await get('log/A1?as=messages&after=3')).text);
      assert.deepEqual([d.next, d.items, d.more], [3, [], false]);
      fs.writeFileSync(log, many);
      d = JSON.parse((await get('log/A1?as=messages&after=nonsense')).text);
      assert.deepEqual([d.next, d.items.length, d.more], [500, 500, true]);
      d = JSON.parse((await get(`log/A1?as=messages&after=${d.next}`)).text);
      assert.deepEqual([d.next, d.items.length, d.more], [600, 100, false]);
      fs.writeFileSync(log, Array.from({ length: 700 }, (_, i) => `w${i}`).join('\n') + '\n');
      d = JSON.parse((await get('log/A1?as=messages')).text);
      assert.deepEqual([d.next, d.items.length, d.more], [500, 500, true]);
      assert.equal((await get('log/A9?as=messages')).status, 404);
      assert.equal((await get('log/R1?as=messages')).text, '1\n');
      fs.writeFileSync(log, lines);
      assert.equal((await get('log/A1?tail=1')).text, 'green\n');
    });
    assert.equal(e.ok(['log', 'A1']), lines);
    assert.equal(e.ok(['log', 'A1', '--raw']), lines);
    assert.equal(e.ok(['log', 'A1', '--grep', 'minions run']), 'minions run fast\n');
    assert.equal(e.ok(['log', 'A1', '--tail', '1']), 'green\n');
    assert.equal(e.ok(['log', 'A1', '--raw', '--tail', '1']), 'green\n');
    assert.deepEqual(e.json(['log', 'A1']).items.map((m) => m.kind), ['other', 'other', 'other']);
    assert.equal(e.ok(['log', 'A1', '--all']), lines);
    assert.equal(e.ok(['log', 'R1']), '1\nminions: no test outcomes: smoke is not run as a configured check, so nothing names how to read them\n');
  } finally {
    e.run(['stop', 'A1', '--words', 'enough']);
  }
}));
