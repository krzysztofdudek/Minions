import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { PRESETS } from '../lib/presets.mjs';
import { DIFFICULTIES } from '../lib/agents.mjs';

const words = ['--words', 'go'];
const claudeTable = { mechanical: 'haiku effort=medium', ordinary: 'haiku effort=max', hard: 'opus effort=high', hardest: 'opus effort=xhigh' };

test('difficulty: a line an older preset wrote, with neither its name nor the owner\'s words, is replaced; the line the owner set with his words is kept and named', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  const older = DIFFICULTIES.map((d, i) => ({ id: `older.${i + 1}`, n: 900 + i, at: '2026-01-01T00:00:00.000Z', do: 'config', key: `agents.worker.${d}`, value: `old-${d} effort=low` }));
  fs.writeFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), older.map((x) => `${JSON.stringify(x)}\n`).join(''));
  e.ok(['set', 'agents.worker.hard', 'mine effort=high', ...words]);
  assert.match(e.ok(['runner', 'preset', 't3-workflow', ...words]), /^kept as you set them: agents\.worker\.hard$/m);
  const config = e.json(['config']);
  assert.equal(config['agents.worker.hard'], 'mine effort=high');
  for (const d of ['mechanical', 'ordinary', 'hardest']) assert.equal(config[`agents.worker.${d}`], PRESETS['t3-workflow'].table[d], d);
}));

test('difficulty: a line an older preset wrote with only its own words, such as "use claude", and no mark is replaced; the owner\'s words keep a line', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  const phrases = ['use claude', 'use codex', 'use copilot', 'use cursor', 'use t3', 'use t3-workflow'];
  const older = phrases.map((w, i) => ({ id: `older.${i + 1}`, n: 900 + i, at: '2026-01-01T00:00:00.000Z', do: 'config', key: `agents.${i < DIFFICULTIES.length ? 'worker' : 'reviewer'}.${DIFFICULTIES[i % DIFFICULTIES.length]}`, value: `old-${i} effort=low`, words: w }));
  fs.writeFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), older.map((x) => `${JSON.stringify(x)}\n`).join(''));
  e.ok(['set', 'agents.reviewer.hard', 'mine effort=high', ...words]);
  assert.match(e.ok(['runner', 'preset', 't3-workflow', ...words]), /^kept as you set them: agents\.reviewer\.hard$/m);
  const config = e.json(['config']);
  assert.equal(config['agents.reviewer.hard'], 'mine effort=high');
  for (const x of older) assert.equal(config[x.key], PRESETS['t3-workflow'].table[x.key.split('.')[2]], x.key);
}));

test('difficulty: a line an older preset wrote in a call that took longer than five seconds is replaced; his set of the same words right after it, with another value, is kept', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  const start = Date.parse('2026-01-01T00:00:00.000Z');
  const keys = ['runner.worker.cmd', 'runner.worker.usage', 'runner.worker.output', 'runner.worker.session', ...DIFFICULTIES.map((d) => `agents.worker.${d}`)];
  const older = keys.map((key, i) => ({ id: `older.${i + 1}`, n: 900 + i, at: new Date(start + i * 60000).toISOString(), do: 'config', by: 'owner', key, value: key.startsWith('runner.') ? `old-${i}` : claudeTable[key.split('.')[2]], words: 'go' }));
  fs.writeFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), older.map((x) => `${JSON.stringify(x)}\n`).join(''));
  e.ok(['set', 'agents.worker.hard', 'mine effort=high', ...words]);
  assert.match(e.ok(['runner', 'preset', 't3-workflow', ...words]), /^kept as you set them: agents\.worker\.hard$/m);
  const config = e.json(['config']);
  assert.equal(config['agents.worker.hard'], 'mine effort=high');
  for (const d of ['mechanical', 'ordinary', 'hardest']) assert.equal(config[`agents.worker.${d}`], PRESETS['t3-workflow'].table[d], d);
}));

test('difficulty: his set of the same words right after an older preset\'s call that wrote no table line for that key stays his', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  const keys = ['runner.worker.cmd', 'runner.worker.usage', 'runner.worker.output', 'runner.worker.session'];
  const older = keys.map((key, i) => ({ id: `older.${i + 1}`, n: 900 + i, at: '2026-01-01T00:00:00Z', do: 'config', by: 'owner', key, value: `old-${i}`, words: 'go' }));
  fs.writeFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), older.map((x) => `${JSON.stringify(x)}\n`).join(''));
  e.ok(['set', 'agents.worker.hard', 'mine effort=high', ...words]);
  assert.match(e.ok(['runner', 'preset', 't3-workflow', ...words]), /^kept as you set them: agents\.worker\.hard$/m);
  assert.equal(e.json(['config'])['agents.worker.hard'], 'mine effort=high');
}));

test('difficulty: a line an older preset wrote in its own call with the owner\'s words is replaced; a line he set later with the same words is kept', withEnv({}, (e) => {
  e.ok(['init', 'g', ...words]);
  const keys = ['runner.worker.cmd', 'runner.worker.usage', 'runner.worker.output', 'runner.worker.session', ...DIFFICULTIES.map((d) => `agents.worker.${d}`)];
  const older = keys.map((key, i) => ({ id: `older.${i + 1}`, n: 900 + i, at: '2026-01-01T00:00:00Z', do: 'config', by: 'owner', key, value: key.startsWith('runner.') ? `old-${i}` : claudeTable[key.split('.')[2]], words: 'go' }));
  fs.writeFileSync(path.join(e.dir, '.minions', 'events', 'older.jsonl'), older.map((x) => `${JSON.stringify(x)}\n`).join(''));
  e.ok(['set', 'agents.worker.hard', 'mine effort=high', ...words]);
  assert.match(e.ok(['runner', 'preset', 't3-workflow', ...words]), /^kept as you set them: agents\.worker\.hard$/m);
  const config = e.json(['config']);
  assert.equal(config['agents.worker.hard'], 'mine effort=high');
  for (const d of ['mechanical', 'ordinary', 'hardest']) assert.equal(config[`agents.worker.${d}`], PRESETS['t3-workflow'].table[d], d);
}));
