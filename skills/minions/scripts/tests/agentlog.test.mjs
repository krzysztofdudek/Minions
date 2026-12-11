import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, tmpDir, PATIENCE } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';
import { OUTPUTS, readMessages, printMessage, lastLine } from '../lib/agentlog.mjs';
import { readUsage } from '../lib/runners.mjs';
import { PRESETS } from '../lib/presets.mjs';

const jsonl = (...lines) => lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';
const brief = (items) => items.map((m) => [m.line, m.kind, m.title, m.text]);
const assistant = (...content) => ({ type: 'assistant', message: { content, usage: { input_tokens: 999, output_tokens: 999 } } });
const got = (content) => ({ type: 'user', message: { content: [{ type: 'tool_result', content }] } });
const bash = (command) => ({ type: 'tool_use', name: 'Bash', input: { command } });
const words = (text) => ({ type: 'text', text });

const CLAUDE = jsonl(
  { type: 'system', subtype: 'init', session_id: 's' },
  assistant({ type: 'thinking', thinking: 'hm' }),
  assistant(words('I will run the check.'), bash('minions run fast')),
  got('minions · R7 fast green · 1 s\nsecond line'),
  assistant({ type: 'tool_use', name: 'Read', input: { file_path: '/w/a.js' } }, { type: 'tool_use', name: 'Grep', input: { pattern: 'total', path: 'src' } }),
  got([{ type: 'text', text: 'x'.repeat(300) }]),
  { type: 'rate_limit_event' },
  { type: 'result', subtype: 'success', result: 'ready', duration_ms: 41200, usage: { input_tokens: 10, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 4 }, total_cost_usd: 0.0123456 },
);

test('claude-stream: says, does, gets, ends and other, each with its line and raw line; thinking is left out', () => {
  const { items, next, more } = readMessages('claude-stream', CLAUDE);
  assert.equal(next, 8);
  assert.equal(more, false);
  assert.deepEqual(brief(items), [
    [1, 'other', 'system', 'init'],
    [3, 'says', '', 'I will run the check.'],
    [3, 'does', 'Bash', 'minions run fast'],
    [4, 'gets', '', 'minions · R7 fast green · 1 s'],
    [5, 'does', 'Read', '/w/a.js'],
    [5, 'does', 'Grep', 'total'],
    [6, 'gets', '', 'x'.repeat(199) + '…'],
    [7, 'other', 'rate_limit_event', ''],
    [8, 'ends', '41 s · 15 in, 4 out · $0.0123', 'ready'],
  ]);
  const raw = CLAUDE.split('\n');
  for (const m of items) assert.equal(m.raw, raw[m.line - 1]);
  assert.deepEqual(items.filter((m) => m.service).map((m) => m.line), [1, 7]);
  assert.ok(items.every((m) => typeof m.service === 'boolean'));
});

test('service rows: a line of the stream that is no message and no tool call is marked, whatever its type; other rows are not', () => {
  const log = jsonl({ type: 'system', subtype: 'status' }, { type: 'stream_event', event: { type: 'message_delta', usage: { output_tokens: 12 } } }, { type: 'something_new' }, { type: 'user', message: { content: [{ type: 'text', text: 'go on' }] } }, assistant({ type: 'server_tool_use' }), 'not json {');
  assert.deepEqual(readMessages('claude-stream', log).items.map((m) => [m.line, m.kind, m.service]), [[1, 'other', true], [2, 'other', true], [3, 'other', true], [4, 'other', false], [5, 'other', false], [6, 'other', false]]);
  const codex = jsonl({ type: 'thread.started' }, { type: 'turn.started' }, { type: 'item.started', item: { type: 'command_execution', command: 'ls' } }, { type: 'error', message: 'stream lost' }, { type: 'item.completed', item: { type: 'todo_list' } });
  assert.deepEqual(readMessages('codex-jsonl', codex).items.map((m) => [m.line, m.service]), [[1, true], [2, true], [3, true], [4, false], [5, false]]);
  for (const reader of ['copilot-jsonl', 'text']) assert.ok(readMessages(reader, jsonl({ type: 'system' }, 'plain')).items.every((m) => m.service === false));
});

test('codex-jsonl: agent messages, commands with their output, file changes, the turn; reasoning is left out', () => {
  const log = jsonl(
    { type: 'thread.started', thread_id: 't' },
    { type: 'turn.started' },
    { type: 'item.completed', item: { type: 'reasoning', text: 'hm' } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'Running the tests.' } },
    { type: 'item.completed', item: { type: 'command_execution', command: 'node --test', aggregated_output: 'ok 1\nok 2\n' } },
    { type: 'item.completed', item: { type: 'command_execution', command: 'true' } },
    { type: 'item.completed', item: { type: 'file_change', changes: [{ path: 'src/a.js' }, { path: 'src/b.js' }] } },
    { type: 'error', message: 'stream lost' },
    { type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 2 } },
  );
  assert.deepEqual(brief(readMessages('codex-jsonl', log).items), [
    [1, 'other', 'thread.started', ''],
    [2, 'other', 'turn.started', ''],
    [4, 'says', '', 'Running the tests.'],
    [5, 'does', 'command', 'node --test'],
    [5, 'gets', '', 'ok 1'],
    [6, 'does', 'command', 'true'],
    [7, 'does', 'file_change', 'src/a.js, src/b.js'],
    [8, 'other', 'error', 'stream lost'],
    [9, 'ends', '5 in, 2 out', ''],
  ]);
});

test('copilot-jsonl: every line is other, named by type or event, with the text it carries; text: each line as it is', () => {
  const log = jsonl({ type: 'message', content: 'hello\nthere' }, { event: 'tool', text: 'ls' }, { type: 'x', message: 'm' }, { type: 'done', content: { deep: 1 } }, { n: 1 });
  assert.deepEqual(brief(readMessages('copilot-jsonl', log).items), [
    [1, 'other', 'message', 'hello'],
    [2, 'other', 'tool', 'ls'],
    [3, 'other', 'x', 'm'],
    [4, 'other', 'done', ''],
    [5, 'other', '', '{"n":1}'],
  ]);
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
  const log = jsonl(assistant(words('one')), assistant(words('two'), bash('b')), assistant(words('three')));
  assert.deepEqual(brief(readMessages('claude-stream', log, { after: 2 }).items), [[3, 'says', '', 'three']]);
  assert.deepEqual(readMessages('claude-stream', log, { after: 3 }), { next: 3, items: [], more: false });
  assert.deepEqual(readMessages('claude-stream', log, { after: 99 }), { next: 99, items: [], more: false });
  const cutOff = readMessages('claude-stream', log, { limit: 2 });
  assert.deepEqual([cutOff.next, cutOff.items.length, cutOff.more], [1, 1, true]);
  const rest = readMessages('claude-stream', log, { after: cutOff.next, limit: 3 });
  assert.deepEqual([rest.next, rest.items.length, rest.more], [3, 3, false]);
  const half = log + JSON.stringify(assistant(words('four'))).slice(0, 20);
  assert.equal(readMessages('claude-stream', half, { open: true }).next, 3);
  const ended = readMessages('claude-stream', half, { after: 3 });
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

test('the last line of an agent is what it last said or did, also behind a very long line; plain text keeps its last line', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'A1.log');
    fs.writeFileSync(file, jsonl(assistant(words('reading')), assistant(bash('cat big')), got('y'.repeat(200000))));
    assert.equal(lastLine(file, 'claude-stream'), 'cat big');
    fs.appendFileSync(file, jsonl(assistant(words('done\nmore'))) + '{"type":"assist');
    assert.equal(lastLine(file, 'claude-stream'), 'done');
    fs.writeFileSync(file, jsonl({ type: 'system', subtype: 'init' }));
    assert.equal(lastLine(file, 'claude-stream'), null);
    fs.writeFileSync(file, 'one\ntwo\n\n');
    assert.equal(lastLine(file), 'two');
    assert.equal(lastLine(file, 'text'), 'two');
    assert.equal(lastLine(path.join(dir, 'none.log')), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('usage is read from a stream log: the result line, not the counts on the messages before it', () => {
  const dir = tmpDir();
  try {
    const log = path.join(dir, 'A1.log');
    fs.writeFileSync(log, CLAUDE);
    assert.deepEqual(readUsage('claude-json', { log }), { input: 15, output: 4, cost: 0.0123456 });
    fs.writeFileSync(log, jsonl(assistant(words('stopped before the end'))));
    assert.equal(readUsage('claude-json', { log }), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('presets: each names its reader, claude asks for the stream, only claude and t3 are verified; runner preset writes the reader', withEnv({}, (e) => {
  assert.deepEqual(Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [k, p.output])), { claude: 'claude-stream', codex: 'codex-jsonl', copilot: 'copilot-jsonl', cursor: 'text', t3: 't3-json', 't3-workflow': 't3-json' });
  assert.ok(Object.values(PRESETS).every((p) => OUTPUTS.includes(p.output)));
  assert.deepEqual(Object.keys(PRESETS).filter((k) => PRESETS[k].verified), ['claude', 't3']);
  assert.match(PRESETS.claude.cmd, / --output-format stream-json --verbose$/);
  e.ok(['init', 'g', '--words', 'go']);
  assert.match(e.ok(['runner']), /worker: none/);
  const out = e.ok(['runner', 'preset', 'claude', '--words', 'use claude']);
  assert.match(out, /--output-format stream-json --verbose · usage claude-json · output claude-stream$/m);
  for (const role of ['worker', 'reviewer', 'lead']) assert.equal(e.json(['config'])[`runner.${role}.output`], 'claude-stream');
  assert.match(e.ok(['runner']), /lead: claude .* · usage claude-json · output claude-stream · timeout/);
  e.ok(['runner', 'preset', 'cursor', '--role', 'lead', '--words', 'grok leads']);
  assert.equal(e.json(['config'])['runner.lead.output'], 'text');
  assert.equal(e.run(['set', 'runner.worker.output', 'xml', '--words', 'w']).code, 1);
}));

test('presets: runner preset cursor writes the cursor-agent command with the prompt, the model and JSON output', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const out = e.ok(['runner', 'preset', 'cursor', '--role', 'worker', '--words', 'cursor works']);
  const cmd = 'cursor-agent -p {prompt} --model {model} --output-format json --force --workspace {dir}';
  assert.ok(out.includes(`worker: ${cmd} `), out);
  assert.equal(e.json(['config'])['runner.worker.cmd'], cmd);
}));

test('runner test prints the messages it read', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const fake = script(e, 'stream.mjs', `process.stdout.write(${JSON.stringify(CLAUDE)});\n`);
  e.ok(['set', 'runner.worker.cmd', `${fake} {prompt}`, '--words', 'fake']);
  e.ok(['set', 'runner.worker.usage', 'claude-json', '--words', 'fake']);
  e.ok(['set', 'runner.worker.output', 'claude-stream', '--words', 'fake']);
  const out = e.ok(['runner', 'test', 'worker']);
  assert.match(out, /^says: I will run the check\.\ndoes: Bash · minions run fast\ngets: minions · R7 fast green · 1 s$/m);
  assert.match(out, /^ends: 41 s · 15 in, 4 out · \$0\.0123 · ready$/m);
  assert.match(out, /usage \(claude-json\): 15 in, 4 out/);
  assert.doesNotMatch(out, /"type":"assistant"/);
  assert.doesNotMatch(out, /^other: /m);
  assert.match(out, /^2 service rows left out$/m);
}));

test('runner test: service rows are left out before the last twenty are taken, so the word the agent said is not pushed out', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const quiet = jsonl(assistant(words('ready')), ...Array.from({ length: 25 }, () => ({ type: 'rate_limit_event' })), { type: 'result', subtype: 'success', result: 'ready', duration_ms: 1000 });
  const fake = script(e, 'quiet.mjs', `process.stdout.write(${JSON.stringify(quiet)});\n`);
  e.ok(['set', 'runner.worker.cmd', `${fake} {prompt}`, '--words', 'fake']);
  e.ok(['set', 'runner.worker.usage', 'claude-json', '--words', 'fake']);
  e.ok(['set', 'runner.worker.output', 'claude-stream', '--words', 'fake']);
  const out = e.ok(['runner', 'test', 'worker']);
  assert.match(out, /^says: ready\nends: 1 s · ready\n25 service rows left out$/m);
  assert.doesNotMatch(out, /^other: /m);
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
  const lines = jsonl(assistant(words('I will run the check.')), assistant(bash('minions run fast')), got('green'));
  const many = jsonl(assistant(...Array.from({ length: 300 }, (_, i) => words(`a${i}`))), assistant(...Array.from({ length: 300 }, (_, i) => words(`b${i}`))));
  const worker = script(e, 'worker.mjs', `process.stdout.write(${JSON.stringify(lines)});\nsetInterval(() => {}, 1000);\n`);
  e.ok(['set', 'runner.worker.cmd', `${worker} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.worker.output', 'claude-stream', '--words', 'w']);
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
    assert.equal(state.agents[0].line, 'minions run fast');
    assert.equal(state.columns.doing[0].line, 'minions run fast');
    await serve(e, async (get) => {
      fs.appendFileSync(log, '{"type":"assist');
      let d = JSON.parse((await get('log/A1?as=messages')).text);
      assert.equal(d.next, 3);
      assert.equal(d.reader, 'claude-stream');
      assert.deepEqual(brief(d.items), [[1, 'says', '', 'I will run the check.'], [2, 'does', 'Bash', 'minions run fast'], [3, 'gets', '', 'green']]);
      assert.equal(d.items[1].raw, lines.split('\n')[1]);
      d = JSON.parse((await get('log/A1?as=messages&after=2')).text);
      assert.deepEqual([d.next, d.items.map((m) => m.line)], [3, [3]]);
      d = JSON.parse((await get('log/A1?as=messages&after=3')).text);
      assert.deepEqual([d.next, d.items, d.more], [3, [], false]);
      fs.writeFileSync(log, many);
      d = JSON.parse((await get('log/A1?as=messages&after=nonsense')).text);
      assert.deepEqual([d.next, d.items.length, d.more], [1, 300, true]);
      d = JSON.parse((await get(`log/A1?as=messages&after=${d.next}`)).text);
      assert.deepEqual([d.next, d.items.length, d.more], [2, 300, false]);
      fs.writeFileSync(log, jsonl(...Array.from({ length: 700 }, (_, i) => assistant(words(`w${i}`)))));
      d = JSON.parse((await get('log/A1?as=messages')).text);
      assert.deepEqual([d.next, d.items.length, d.more], [500, 500, true]);
      assert.equal((await get('log/A9?as=messages')).status, 404);
      assert.equal((await get('log/R1?as=messages')).text, '1\n');
      fs.writeFileSync(log, lines);
      assert.equal((await get('log/A1?tail=1')).text, lines.split('\n')[2] + '\n');
    });
    assert.equal(e.ok(['log', 'A1']), 'says: I will run the check.\ndoes: Bash · minions run fast\ngets: green\n');
    assert.equal(e.ok(['log', 'A1', '--raw']), lines);
    assert.equal(e.ok(['log', 'A1', '--grep', 'Bash']), 'does: Bash · minions run fast\n');
    assert.equal(e.ok(['log', 'A1', '--tail', '1']), 'gets: green\n');
    assert.equal(e.ok(['log', 'A1', '--raw', '--tail', '1']), lines.split('\n')[2] + '\n');
    assert.deepEqual(e.json(['log', 'A1']).items.map((m) => m.kind), ['says', 'does', 'gets']);
    fs.writeFileSync(log, jsonl({ type: 'system', subtype: 'init' }) + lines + jsonl({ type: 'rate_limit_event' }));
    assert.equal(e.ok(['log', 'A1']), 'says: I will run the check.\ndoes: Bash · minions run fast\ngets: green\n');
    assert.equal(e.ok(['log', 'A1', '--all']), 'other: system · init\nsays: I will run the check.\ndoes: Bash · minions run fast\ngets: green\nother: rate_limit_event\n');
    assert.deepEqual(e.json(['log', 'A1', '--all']).items.map((m) => m.service), [true, false, false, false, true]);
    await serve(e, async (get) => {
      const d = JSON.parse((await get('log/A1?as=messages')).text);
      assert.deepEqual(d.items.map((m) => m.service), [true, false, false, false, true]);
    });
    fs.writeFileSync(log, lines);
    assert.equal(e.ok(['log', 'R1']), '1\n');
    e.ok(['set', 'runner.worker.output', 'text', '--words', 'plain']);
    assert.equal(e.ok(['log', 'A1']), lines);
  } finally {
    e.run(['stop', 'A1', '--words', 'enough']);
  }
}));
