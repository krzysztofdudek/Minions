import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git } from './helpers.mjs';
import { makeServer, listenFree, PAGE_FILE } from '../lib/server.mjs';

const PLAIN = 'You would read the whole analysis on the card.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const DOC = '# What\n\nThe owner takes **items** one by one.\n\n## Acceptance\n\n- an item shows its analysis\n- `minions show` prints it\n';

test('add and edit take --doc <file> or --doc -; show prints it, show --doc prints only it; a longer one is refused with its size', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const file = path.join(e.base, 'analysis.md');
  fs.writeFileSync(file, DOC.replace(/\n/g, '\r\n'));
  e.ok(['add', 'an analysed item', '--doc', file, '--words', 'file it']);
  const ev = e.events().find((x) => x.do === 'card.add');
  assert.equal(ev.doc, DOC.trimEnd());
  const show = e.ok(['show', '1']);
  assert.match(show, /^document \(\d+ characters\):\n {2}# What\n\n {2}The owner takes \*\*items\*\* one by one\.\n/m);
  assert.equal(e.ok(['show', '1', '--doc']), DOC.trimEnd() + '\n');
  assert.equal(e.json(['show', '1']).doc, DOC.trimEnd());
  e.ok(['edit', '1', '--doc', '-'], { input: 'a shorter text\n' });
  assert.equal(e.ok(['show', '1', '--doc']), 'a shorter text\n');
  const before = e.events().length;
  const long = e.run(['edit', '1', '--doc', '-'], { input: 'x'.repeat(20001) });
  assert.equal(long.code, 1);
  assert.match(long.err, /^minions: the document is 20001 characters, and a card's document holds at most 20000; nothing is recorded$/m);
  const longAdd = e.run(['add', 'another', '--doc', '-', '--plain', PLAIN], { input: 'y'.repeat(25000) });
  assert.match(longAdd.err, /the document is 25000 characters/);
  assert.equal(e.events().length, before);
  e.ok(['add', 'no document', '--words', 'w']);
  const none = e.run(['show', '2', '--doc']);
  assert.equal(none.code, 1);
  assert.match(none.err, /card 2 has no document\ntry: minions edit 2 --doc <file>/);
  assert.doesNotMatch(e.ok(['show', '2']), /^document/m);
}));

test('a list of cards and a report\'s found entries carry the document as one string; anything else is refused', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const before = e.events().length;
  const bad = e.run(['add', '-'], { input: JSON.stringify([{ title: 'fine', plain: PLAIN }, { title: 'odd', plain: PLAIN, doc: ['not', 'one string'] }]) });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /card 2 of the list: the document is one string of markdown; nothing is recorded/);
  assert.equal(e.events().length, before);
  e.ok(['add', '-'], { input: JSON.stringify([{ title: 'listed', plain: PLAIN, doc: DOC }]) });
  assert.equal(e.ok(['show', '1', '--doc']), DOC.trimEnd() + '\n');
  e.ok(['add', 'page', '--c', '[see] looks right', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  git(wt, 'commit', '-q', '--allow-empty', '-m', '2: page');
  const n = e.events().length;
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'seen', plain: PLAIN, doc: { text: 'x' } }] }) });
  assert.equal(r.code, 1);
  assert.match(r.err, /found entry 1: the document is one string of markdown; nothing is recorded/);
  assert.equal(e.events().length, n);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'seen on the way', plain: PLAIN, doc: 'what I saw\n\nin detail' }] }) });
  assert.equal(e.ok(['show', '3', '--doc']), 'what I saw\n\nin detail\n');
}));

test('a brief gives a document whole when it fits its budget, and otherwise its first part and the command for the rest', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const small = 'Example: an item of 300 words\n\nIt must show whole.';
  const big = Array.from({ length: 120 }, (_, i) => `line ${i} of a long analysis with examples`).join('\n');
  e.ok(['add', 'first', '--c', '[see] ok', '--area', 'a', '--doc', '-', '--words', 'w'], { input: small });
  e.ok(['add', 'second', '--c', '[see] ok', '--area', 'a', '--doc', '-', '--words', 'w'], { input: big });
  e.ok(['add', 'third', '--c', '[see] ok', '--area', 'a', '--doc', '-', '--words', 'w'], { input: big });
  const wt = wtOf(e.ok(['dispatch', '1', '2', '3']));
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /^1 · first.*\n {3}document:\n {3}Example: an item of 300 words\n\n {3}It must show whole\.\n {3}done when:/m);
  assert.ok(big.length < 8000 && small.length + 2 * big.length > 8000);
  assert.match(brief, /^2 · second.*\n {3}document:\n {3}line 0 of/m);
  assert.match(brief, / {3}line 119 of a long analysis with examples\n {3}done when:/);
  const third = brief.slice(brief.indexOf('3 · third'));
  assert.match(third, /^3 · third.*\n {3}document, its first part:\n {3}line 0 of/);
  assert.match(third, /\n {3}… \d+ more characters: minions show 3 --doc\n {3}done when:/);
  assert.doesNotMatch(third.slice(0, third.indexOf('done when')), /line 119/);
}));

test('the page renders a card\'s document from the card state and runs nothing in it', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const evil = '# Title\n\n<script>alert(1)</script> and <img src=x onerror=alert(2)>\n\n[click](javascript:alert(3)) and [ok](https://example.com/a?b=1&c=2)\n\n```\n<b>code</b>\n```\n\n| a | b |\n|---|---|\n| 1 | **2** |';
  e.ok(['add', 'with a document', '--doc', '-', '--words', 'w'], { input: evil });
  const { server } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  try {
    const card = (await (await fetch(`http://127.0.0.1:${port}/state?card=1`)).json()).card;
    assert.equal(card.doc, evil);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
  const page = fs.readFileSync(PAGE_FILE, 'utf8');
  const pick = (re) => page.match(re)[0];
  const code = [pick(/const esc = .*\n/), pick(/function mdInline\(t\) \{[\s\S]*?\n\}\n/), pick(/function mdHtml\(src\) \{[\s\S]*?\n\}\n/)].join('');
  const mdHtml = new Function(`${code}; return mdHtml;`)();
  const html = mdHtml(evil);
  assert.doesNotMatch(html, /<script|<img|onerror=alert\(2\)>|href="javascript/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /<h4 class="md-h1">Title<\/h4>/);
  assert.match(html, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">ok<\/a>/);
  assert.match(html, /\[click\]\(javascript:alert\(3\)\)/);
  assert.match(html, /<pre><code>&lt;b&gt;code&lt;\/b&gt;<\/code><\/pre>/);
  assert.match(html, /<table><thead><tr><th>a<\/th><th>b<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td><b>2<\/b><\/td><\/tr><\/tbody><\/table>/);
  assert.match(page, /<div class="md" data-k="wl-d-doc">' \+ mdHtml\(WL\.docs\[arg\]\.data\)/, 'the card sheet folds the document under one line and renders it with that formatter');
}));

test('the card state carries a card\'s document as written, and a wall row shows a card by its plain line and title, never its document', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const evil = '# Title\n\n<script>alert(1)</script> and <img src=x onerror=alert(2)>\n\n[click](javascript:alert(3)) and [ok](https://example.com/a?b=1&c=2)';
  e.ok(['add', 'with a document', '--doc', '-', '--words', 'w'], { input: evil });
  const { server } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  try {
    const card = (await (await fetch(`http://127.0.0.1:${port}/state?card=1`)).json()).card;
    assert.equal(card.doc, evil);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
  const page = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.doesNotMatch(page.match(/const wlRow = .*\n/)[0], /\.doc\b|mdHtml/, 'a wall row shows a card by its plain line and title; its document shows on the card sheet only');
}));
