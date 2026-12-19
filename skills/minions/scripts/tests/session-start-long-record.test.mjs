import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, until } from './helpers.mjs';
import { lengthenRecord } from './Long record kit.mjs';

const PAGE = /Minions board at .+\. This is the state from the record, not a summary: act on it\.$/;

function start(e) {
  const began = Date.now();
  const out = e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) });
  return { ms: Date.now() - began, text: JSON.parse(out).hookSpecificOutput.additionalContext };
}

const pages = (e) => path.join(e.dir, '.minions', 'local', 'pages');
const made = (e) => until('the page is kept and no process makes it', () => {
  const names = fs.existsSync(pages(e)) ? fs.readdirSync(pages(e)) : [];
  const page = names.find((f) => f.endsWith('.json'));
  return page && !names.some((f) => f.endsWith('.building')) ? path.basename(page, '.json') : null;
});

test('on a generated board of 100,000 events the session start prints its page within 2 seconds', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  lengthenRecord(e.dir);
  const first = start(e);
  assert.ok(first.ms < 2000, `the first start took ${first.ms} ms`);
  assert.match(first.text, /^The tool: .+ Minions board at /);
  await made(e);
  const kept = start(e);
  assert.ok(kept.ms < 2000, `a start with the page kept took ${kept.ms} ms`);
  assert.match(kept.text.split('\n')[0], /^The tool: /);
  assert.match(kept.text.split('\n')[0], PAGE);
  assert.match(kept.text.split('\n')[1], /^You are this board's console/);
  assert.match(kept.text, /^Nothing else is left to drop: /m);
}));

test('When the page cannot be brought up to date in that time, the start prints the last page kept, with the time it is from and how many events came after it', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  lengthenRecord(e.dir);
  start(e);
  const key = await made(e);
  const before = start(e).text;
  assert.match(before.split('\n')[0], PAGE);
  e.ok(['add', 'a dark theme', '--kind', 'idea', '--plain', 'The screen would be easier on the eyes.']);
  // a process that still makes the page holds it: this one stays alive past the start
  const holder = path.join(pages(e), `${key}.building`);
  fs.writeFileSync(holder, `${process.pid}\n`);
  const late = start(e);
  fs.rmSync(holder);
  assert.ok(late.ms < 2000, `the start took ${late.ms} ms`);
  const lines = late.text.split('\n');
  const note = lines.pop();
  assert.match(lines[0], /^The tool: .+ Minions board at /);
  assert.match(note, /^This is the page kept (just now|\d+ minutes? ago) \(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\), not the board as it stands: 1 event came after it\. /);
  assert.match(note, / next prints the board as it stands now\.$/);
  assert.equal(lines.join('\n'), before);
  start(e);
  await made(e);
  const now = start(e).text;
  assert.match(now.split('\n')[0], PAGE);
  assert.match(now, /^on the owner: 1 idea to accept or put away/m);
}));
