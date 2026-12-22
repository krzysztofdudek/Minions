import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

// Written by minions 0.3.0 (git tag v0.3.0), with the text and JSON it printed for this record.
const W = 'kfvo5gp7';
const OLD = [
  { id: `${W}.1`, n: 1, at: '2026-12-07T10:53:52Z', by: 'owner', via: 'lead', words: 'go', do: 'init', goal: 'old goal', target: 'master', mode: 'local', loop: '0o5zxv', commit: null },
  { id: `${W}.2`, n: 2, at: '2026-12-07T10:53:52Z', by: 'owner', via: 'lead', words: 'w', do: 'card.add', no: 1, title: 'first', criteria: [{ text: 'ok', by: 'see' }], kind: 'task', area: 'ui', tags: ['release:0.3.0', 'ux'], after: [], caused_by: [], rank: 1 },
  { id: `${W}.3`, n: 3, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'card.add', no: 2, title: 'second', criteria: [{ text: 'ok', by: 'see' }], kind: 'task', tags: ['release:0.3.0', 'epic:plan'], after: [], caused_by: [], rank: 2 },
  { id: `${W}.4`, n: 4, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'tag', tag: 'release:0.3.0', title: 'The release', criteria: [{ text: 'it ships', by: 'owner' }], state: 'open', declare: true },
  { id: `${W}.5`, n: 5, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'tag', tag: 'epic:plan', state: 'parked', why: 'later' },
  { id: `${W}.6`, n: 6, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'tag', tag: 'ux', state: 'closed' },
  { id: `${W}.7`, n: 7, at: '2026-12-07T10:53:53Z', by: 'owner', via: 'lead', words: 'w', do: 'decision', no: 1, text: 'keep it small', scope: ['tag:release:0.3.0'], replaces: [] },
];

const OLD_TEXT = {
  'show tag:release:0.3.0': 'release:0.3.0 (The release) 0/2 · open\ncriteria of its own:\n  1. waits for the owner\'s tick: [owner] it ships\nthe owner\'s words: "w"\ncards:\n  1 · first   [area ui · release:0.3.0 ux] (ready)\n  2 · second   [release:0.3.0 epic:plan] (parked)\nD1 (owner: "w"): keep it small\nhistory:\n  2026-12-07T10:53:53Z owner: declared: The release ("w")\n',
  'show tag:epic:plan': 'epic:plan 0/1 · parked\ncards:\n  2 · second   [release:0.3.0 epic:plan] (parked)\nhistory:\n  2026-12-07T10:53:53Z owner: put away: later ("w")\n',
  'show tag:ux': 'ux 0/1 · closed\ncards:\n  1 · first   [area ui · release:0.3.0 ux] (ready)\nhistory:\n  2026-12-07T10:53:53Z owner: closed ("w")\n',
  'list tags': 'epic:\n  epic:plan · put away · 1 parked\nrelease:\n  release:0.3.0 (The release) · open · 1 ready · 1 parked\n    D1 (owner: "w"): keep it small\nno family:\n  ux · closed · 1 ready\n',
  'list tags --family release': 'release:\n  release:0.3.0 (The release) · open · 1 ready · 1 parked\n    D1 (owner: "w"): keep it small\n',
};

const OLD_JSON = {
  'list tags': { tags: [{ tag: 'epic:plan', family: 'epic', title: null, state: 'parked', columns: { ideas: 0, ready: 0, doing: 0, checking: 0, done: 0, parked: 1, dropped: 0 }, criteria: [], rules: [] }, { tag: 'release:0.3.0', family: 'release', title: 'The release', state: 'open', columns: { ideas: 0, ready: 1, doing: 0, checking: 0, done: 0, parked: 1, dropped: 0 }, criteria: [{ text: '[owner] it ships', by: 'owner', ticked: false }], rules: [{ label: 'D1', text: 'keep it small', boundary: false, by: 'owner', words: 'w' }] }, { tag: 'ux', family: null, title: null, state: 'closed', columns: { ideas: 0, ready: 1, doing: 0, checking: 0, done: 0, parked: 0, dropped: 0 }, criteria: [], rules: [] }] },
  'show tag:release:0.3.0': { tag: 'release:0.3.0', family: 'release', title: 'The release', state: 'open', columns: { ideas: 0, ready: 1, doing: 0, checking: 0, done: 0, parked: 1, dropped: 0 }, criteria: [{ text: '[owner] it ships', by: 'owner', ticked: false }], rules: [{ label: 'D1', text: 'keep it small', boundary: false, by: 'owner', words: 'w' }], declared: true, done: 0, total: 2, by: 'owner', words: 'w', cards: [1, 2], history: [{ at: '2026-12-07T10:53:53Z', by: 'owner', words: 'w', what: 'declared: The release' }] },
};

// Every key 0.3.0 printed keeps its value; the keys added since (parent, ancestors, children) hold an empty tree.
function holds(now, before, at) {
  if (before === null || typeof before !== 'object') return assert.deepEqual(now, before, at);
  if (Array.isArray(before)) {
    assert.equal(now.length, before.length, at);
    return before.forEach((x, i) => holds(now[i], x, `${at}[${i}]`));
  }
  for (const [k, v] of Object.entries(before)) holds(now[k], v, `${at}.${k}`);
  for (const k of Object.keys(now).filter((k) => !(k in before))) assert.ok(k === 'engineTag' ? now[k] === false : ['parent', 'ancestors', 'children'].includes(k) && (now[k] === null || (Array.isArray(now[k]) && !now[k].length)), `${at}.${k} is new and holds nothing`);
}

test('a record written by 0.3.0, with no parents, reads as 0.3.0 printed it', withEnv({ git: false }, (e) => {
  const rec = path.join(e.dir, '.minions');
  fs.mkdirSync(path.join(rec, 'events'), { recursive: true });
  fs.mkdirSync(path.join(rec, 'local'), { recursive: true });
  fs.writeFileSync(path.join(rec, '.gitignore'), '*\n');
  fs.writeFileSync(path.join(rec, 'local', 'writer'), `${W}\n`);
  fs.writeFileSync(path.join(rec, 'events', `${W}.jsonl`), OLD.map((x) => JSON.stringify(x)).join('\n') + '\n');
  for (const [cmd, out] of Object.entries(OLD_TEXT)) assert.equal(e.ok(cmd.split(' ')), out, cmd);
  for (const [cmd, json] of Object.entries(OLD_JSON)) holds(e.json(cmd.split(' ')), json, cmd);
}));
