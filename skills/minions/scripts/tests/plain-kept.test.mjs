import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile } from './helpers.mjs';
import { append } from '../lib/store.mjs';

const PLAIN = 'Twoje zdjęcia znikają po powrocie do listy, więc ich szukasz od nowa.';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'Chcę, żeby zdjęcia zostawały na miejscu po powrocie', '--check', `fast=${chk}`]);
}

test('the owner\'s list holds each idea with a plain line; one without it waits for the session that leads the board, which next names', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go ahead with this board']);
  e.ok(['add', 'photos vanish', '--kind', 'idea', '--why', 'cache', '--plain', PLAIN]);
  e.ok(['add', 'old idea', '--kind', 'idea', '--why', 'older', '--plain', 'Older ideas wait for you too.']);
  append(e.dir, { by: 'w1' }, [{ do: 'card.add', no: '+', title: 'filed before plain lines', kind: 'idea', why: 'legacy', criteria: [], tags: [], after: [], caused_by: [] }]);
  assert.match(e.ok(['owner']), new RegExp(`^1\\. 1 {3}→ minions accept 1 --words "…"\\n {3}A new idea, not agreed yet: ${PLAIN.replace(/\./g, '\\.')}$`, 'm'));
  assert.match(e.ok(['owner']), /^2\. 2 {3}→ minions accept 2 --words "…"\n {3}A new idea, not agreed yet: Older ideas wait for you too\.$/m);
  assert.deepEqual(e.json(['owner']).waiting.map((w) => [w.kind, w.label]), [['idea', '1'], ['idea', '2']]);
  assert.match(e.ok(['next']), /^\d+\. 1 idea in Ideas has no plain line, and only the owner's words take it in: give it one so that he can read it: 3 → minions edit 3 --plain "…"$/m);
  assert.doesNotMatch(e.ok(['next']), /accept 3 --note/, 'the session is not offered an accept it would be refused');
  assert.match(e.ok(['show', '3']), /^held by: the session that leads the board, which writes its plain line so that the owner can take it in$/m);
}));

test("the worker and reviewer briefs say how to write the plain line and quote the owner's words, and neither tells the agent to write to him as to a stranger", withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'x', '--c', 'y', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const stranger = /Write to (?:the owner|him) as to a stranger who knows only the product: what the thing is, why now, what each choice costs him; no card number, label, file, command or setting name\. Not "Keep P12 of card 1482\?" but "A slow invoice test runs on every change: keep it, or only before releases\?"/;
  const wb = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(wb, /carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool\. His words: "Chcę, żeby zdjęcia zostawały na miejscu po powrocie"\./);
  assert.doesNotMatch(wb, stranger);
  assert.match(wb, /"found": \[\{"title": "…", "plain": "…", "why": "…"/);
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const rb = e.ok(['brief', 'V1']);
  assert.match(rb, /Every finding carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool\. His words: "Chcę, żeby zdjęcia zostawały na miejscu po powrocie"\./);
  assert.doesNotMatch(rb, stranger);
  assert.match(rb, /\{"findings": \[\{"title": "…", "plain": "…"/);
}));
