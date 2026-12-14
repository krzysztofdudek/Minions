import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const W = 'aaaaaaaa';
let seq = 0;
const ev = (fields) => {
  seq++;
  return { id: `${W}.${seq}`, n: seq, at: `2026-01-0${1 + Math.floor(seq / 10)}T0${seq % 10}:00:00Z`, ...fields };
};
const id = (k) => `${W}.${k}`;

const OLD_EVENTS = [
  ev({ by: 'owner', via: 'cli', words: 'start it', do: 'init', goal: 'A board written before links, consideration and documents', target: 'main', mode: 'local', loop: 'old123', commit: null }),
  ev({ by: 'owner', via: 'cli', words: 'call it old', do: 'series', tag: 'old', title: 'The old series', criteria: [], declare: true }),
  ev({ by: 'owner', via: 'cli', words: 'file the first one', do: 'card.add', no: 1, title: 'Owner card', why: 'the owner wants it', criteria: [{ text: 'it works', by: 'see' }], kind: 'task', area: 'ui', tags: ['old'], after: [], caused_by: [], rank: 1 }),
  ev({ by: 'lead', do: 'card.add', no: 2, title: 'An idea of the lead', why: 'maybe', plain: 'You would get a quicker board.', criteria: [], kind: 'idea', tags: [], after: [], caused_by: [], rank: 2 }),
  ev({ by: 'owner', via: 'cli', words: 'do it this way', do: 'decision', no: 1, text: 'do it this way', scope: ['lead'], replaces: [] }),
  ev({ by: 'lead', do: 'card.add', no: 3, title: 'A card from a rule', plain: 'The rule would hold everywhere.', criteria: [{ text: 'held', by: 'see' }], kind: 'task', tags: [], after: [], caused_by: [], from: id(5), rank: 3 }),
  ev({ by: 'owner', via: 'cli', words: 'a defect of the first', do: 'card.add', no: 4, title: 'A defect of the first card', criteria: [{ text: 'fixed', by: 'see' }], kind: 'defect', area: 'ui', tags: [], after: [id(3)], caused_by: [id(3)], rank: 4 }),
  ev({ by: 'lead', do: 'card.mark', cards: [id(6)], state: 'deferred', why: 'later' }),
  ev({ by: 'owner', via: 'cli', words: 'already done', do: 'card.add', no: 5, title: 'A register entry', criteria: [{ text: 'looked at', by: 'see' }], kind: 'task', tags: ['old'], after: [], caused_by: [], rank: 5 }),
  ev({ by: 'owner', via: 'cli', words: 'already done', do: 'card.done', cards: [id(9)], note: 'done by hand' }),
  ev({ by: 'r1', do: 'card.see', cards: [id(9)], note: 'looked at it' }),
  ev({ by: 'lead', do: 'card.edit', card: id(3), set: { why: 'the owner wants it, edited' } }),
  ev({ by: 'lead', do: 'question', no: 1, text: 'Which way first?', default: 'the first way', options: [], blocks: [id(7)], to: 'owner' }),
  ev({ by: 'lead', do: 'card.add', no: 6, title: 'A dropped card', plain: 'Nothing changes for you.', criteria: [], kind: 'idea', tags: [], after: [], caused_by: [], rank: 6 }),
  ev({ by: 'lead', do: 'card.mark', cards: [id(14)], state: 'dropped', why: 'not wanted' }),
];

function writeOldRecord(dir) {
  const rec = path.join(dir, '.minions');
  fs.mkdirSync(path.join(rec, 'events'), { recursive: true });
  fs.mkdirSync(path.join(rec, 'local'), { recursive: true });
  fs.writeFileSync(path.join(rec, '.gitignore'), '*\n');
  fs.writeFileSync(path.join(rec, '.gitattributes'), '* -text\n');
  fs.writeFileSync(path.join(rec, 'local', 'writer'), `${W}\n`);
  fs.writeFileSync(path.join(rec, 'events', `${W}.jsonl`), OLD_EVENTS.map((x) => JSON.stringify(x)).join('\n') + '\n');
}

const TEXTS = {
 "show 1": "1 · Owner card\nready · standard · task · area ui · tags old · by owner\nwhy: the owner wants it, edited\naccepted: owner\ndone when:\n  1. pending: [see] it works\nwaits outside the engine's tags (none): the engine takes nothing until a tag is listed\n",
 "show 2": "2 · An idea of the lead\nideas · standard · idea · by lead\nfor the owner: You would get a quicker board.\nwhy, for agents: maybe\nheld by: the owner, whose word lets it in\n",
 "show 3": "3 · A card from a rule\nparked · standard · task · by lead\nfor the owner: The rule would hold everywhere.\ndone when:\n  1. pending: [see] held\nfrom: D1\ndeferred: later\n",
 "show 4": "4 · A defect of the first card\nready · standard · defect · area ui · by owner\naccepted: owner\ndone when:\n  1. pending: [see] fixed\nblocked by: card 1, Q1\nwaits outside the engine's tags (none): the engine takes nothing until a tag is listed\ncaused by: 1\nafter: 1\n",
 "show 5": "5 · A register entry\ndone · standard · task · tags old · by owner\naccepted: owner\ndone when:\n  1. said: [see] looked at: seen by r1: looked at it\n",
 "show 6": "6 · A dropped card\ndropped · standard · idea · by lead\nfor the owner: Nothing changes for you.\ndropped: not wanted\n",
 "list cards": "1 · Owner card   [standard (default) · area ui · old] · ready\n2 · An idea of the lead   [standard (default) · idea] · ideas\n3 · A card from a rule   [standard (default)] · parked\n4 · A defect of the first card   [standard (default) · defect · area ui] · ready (blocked)\n5 · A register entry   [standard (default) · old] · done\n6 · A dropped card   [standard (default) · idea] · dropped\n",
 "list tags": "no family:\n  old (The old series) · open · 1 ready · 1 done\n",
 "owner": "waiting on you\n1. 2   → minions accept 2 --words \"…\"\n   A new idea, not agreed yet: You would get a quicker board.\n   Nobody works on it until you take it.\n   If you say \"accept\", it goes into the work that is ready to start.\n   If you say \"put away\", nobody works on it until you bring it back.\n   If you say \"drop\", it leaves the board.\n   or put it away: minions drop 2 --why \"…\" --words \"…\"\n   he answers an agent with: 2: accept · 2: put away · 2: drop\nthe board's first question, which holds nothing until you answer: the work on this board cannot be traced: it has no requirement tree; start one from the goal, or take the board out   → minions trace start --words \"…\", or take it out: minions trace out --words \"…\"\n   The work on this board cannot be traced to what the product promises: the board has no list of promises yet.\n   If you start one, it begins from the goal you gave the board: A board written before links, consideration and documents.\n   Agents then write under it what the product already does, and new work enters only under a promise you agreed.\n   If this board builds no product, you can take it out instead, and it goes on as it does now.\n   If you say \"start\", the board starts its list of promises from its goal, and new work enters only under a promise you agreed.\n   If you say \"out\", the board goes on as it does now, and does not ask again.\n   he answers an agent with: trace: start · trace: out\nto be written up for you, by whoever leads the board:\n- Q1 was asked without its five parts: the owner does not see it until it is rewritten   → minions ask \"Which way first?\" --context \"<what he needs to know to answer>\" --option \"the first way => <what it leads to>\" --option \"<choice> => <what it leads to>\" --recommend <n> --because \"<why you advise it>\" --blocks 4 --rewrites Q1\n",
 "next": "Minions · A board written before links, consideration and documents\nbalanced · intake guarded · target main · landing check none · engine off\ncards: 1 ideas · 2 ready (1 blocked, 2 outside the engine's tags) · 0 doing in 0 batches · 0 checking · 1 done · 1 parked\nthis board's work cannot be traced: it has no requirement tree, so no card shows what the product promises it serves; nothing is held for it until the owner answers whether to start one from the goal (minions trace start --words \"<his exact words>\") or to take the board out (minions trace out --words \"<his exact words>\")\ntags: old 1/2\non the owner: 0 questions written · 1 thing to write up · 1 idea to accept or put away     → minions owner\nwhat waits on the owner, by the name he answers with (<name>: <answer>): 2 idea \"You would get a quicker board.\"\nhealth: side work 0 commits · debt 0 cards, 0 lines · red landings 0 · stale 0 · protection changes 0 · probes 0 standing\n\nmoves:\n1. Q1 was asked without its five parts: the owner does not see it until it is rewritten → minions ask \"Which way first?\" --context \"<what he needs to know to answer>\" --option \"the first way => <what it leads to>\" --option \"<choice> => <what it leads to>\" --recommend <n> --because \"<why you advise it>\" --blocks 4 --rewrites Q1\n2. 1 ready defect card has nothing a command can run to show its fault: 4 → minions probe 4 \"<a command that fails now>\"\nboundaries and rules for you:\n- D1 (owner: \"do it this way\"): do it this way\n",
 "board": "IDEAS (1)\n  2 · An idea of the lead   [idea]\nREADY (2)\n  1 · Owner card   [area ui · old] (outside the engine's tags)\n  4 · A defect of the first card   [defect · area ui] (blocked) (outside the engine's tags)\nDOING (0)\nCHECKING (0)\nDONE (1)\n  5 · A register entry   [old]\nPARKED (1)\n  3 · A card from a rule\n"
};

const JSON_BEFORE = {"columns": {"ideas": [{"no": 2, "title": "An idea of the lead", "class": "standard", "kind": "idea", "area": null, "tags": [], "by": "lead", "blocked": false, "unshaped": true, "evidence": []}], "ready": [{"no": 1, "title": "Owner card", "class": "standard", "kind": "task", "area": "ui", "tags": ["old"], "by": "owner", "blocked": false, "unshaped": false, "evidence": [{"level": "pending", "text": "[see] it works"}]}, {"no": 4, "title": "A defect of the first card", "class": "standard", "kind": "defect", "area": "ui", "tags": [], "by": "owner", "blocked": true, "unshaped": false, "evidence": [{"level": "pending", "text": "[see] fixed"}]}], "doing": [], "checking": [], "done": {"count": 1, "latest": [{"no": 5, "title": "A register entry", "class": "standard", "kind": "task", "area": null, "tags": ["old"], "by": "owner", "blocked": false, "unshaped": false, "evidence": [{"level": "said", "text": "[see] looked at: seen by r1: looked at it"}]}]}, "parked": {"count": 1, "latest": [{"no": 3, "title": "A card from a rule", "class": "standard", "kind": "task", "area": null, "tags": [], "by": "lead", "blocked": false, "unshaped": false, "evidence": [{"level": "pending", "text": "[see] held"}]}]}}, "waiting": [{"kind": "idea", "label": "2"}], "series": [{"tag": "old", "title": "The old series", "declared": true, "done": 1, "total": 2, "state": "open", "notes": []}], "show 1": {"label": "1", "no": 1, "title": "Owner card", "class": "standard", "kind": "task", "area": "ui", "tags": ["old"], "by": "owner", "blocked": false, "unshaped": false, "evidence": [{"level": "pending", "text": "[see] it works"}], "column": "ready", "plain": null, "why": "the owner wants it, edited", "batch": null}, "list cards": {"cards": [{"no": 1, "title": "Owner card", "class": "standard", "kind": "task", "area": "ui", "tags": ["old"], "by": "owner", "blocked": false, "unshaped": false, "evidence": [{"level": "pending", "text": "[see] it works"}], "column": "ready"}, {"no": 2, "title": "An idea of the lead", "class": "standard", "kind": "idea", "area": null, "tags": [], "by": "lead", "blocked": false, "unshaped": true, "evidence": [], "column": "ideas"}, {"no": 3, "title": "A card from a rule", "class": "standard", "kind": "task", "area": null, "tags": [], "by": "lead", "blocked": false, "unshaped": false, "evidence": [{"level": "pending", "text": "[see] held"}], "column": "parked"}, {"no": 4, "title": "A defect of the first card", "class": "standard", "kind": "defect", "area": "ui", "tags": [], "by": "owner", "blocked": true, "unshaped": false, "evidence": [{"level": "pending", "text": "[see] fixed"}], "column": "ready"}, {"no": 5, "title": "A register entry", "class": "standard", "kind": "task", "area": null, "tags": ["old"], "by": "owner", "blocked": false, "unshaped": false, "evidence": [{"level": "said", "text": "[see] looked at: seen by r1: looked at it"}], "column": "done"}, {"no": 6, "title": "A dropped card", "class": "standard", "kind": "idea", "area": null, "tags": [], "by": "lead", "blocked": false, "unshaped": true, "evidence": [], "column": "dropped"}]}};

function holds(now, before, at = '') {
  if (before === null || typeof before !== 'object') {
    assert.deepEqual(now, before, at);
    return;
  }
  if (Array.isArray(before)) {
    assert.ok(Array.isArray(now), `${at} is a list`);
    assert.equal(now.length, before.length, `${at} keeps its length`);
    before.forEach((x, i) => holds(now[i], x, `${at}[${i}]`));
    return;
  }
  assert.ok(now && typeof now === 'object', `${at} is an object`);
  for (const [k, v] of Object.entries(before)) holds(now[k], v, `${at}.${k}`);
}

test('a record written before card links, consideration and documents reads as before', withEnv({}, (e) => {
  writeOldRecord(e.dir);
  for (const [cmd, out] of Object.entries(TEXTS)) assert.equal(e.run(cmd.split(' ')).out, out, cmd);
  assert.doesNotMatch(e.run(['health']).out, /^record:/m, 'health');
  assert.equal(e.json(['health']).record, undefined, 'the record indicator of health');
  const board = e.json(['board']);
  holds(board.columns, JSON_BEFORE.columns, 'columns');
  holds(board.waiting, JSON_BEFORE.waiting, 'waiting');
  holds(board.tags, JSON_BEFORE.series, 'tags');
  holds(e.json(['show', '1']), JSON_BEFORE['show 1'], 'show 1');
  holds(e.json(['list', 'cards']), JSON_BEFORE['list cards'], 'list cards');
}));

test('a record written before card links, consideration and documents shows no record line in a folder that is no repository', withEnv({ git: false }, (e) => {
  writeOldRecord(e.dir);
  assert.doesNotMatch(e.run(['next']).out, /^record:/m, 'next');
  assert.doesNotMatch(e.run(['health']).out, /^record:/m, 'health');
  assert.equal(e.json(['health']).record, undefined, 'the record indicator of health');
}));

test('a record written before card links, consideration and documents keeps its target in a folder that is no repository, and shows no line about a missing repository or a rule cost', withEnv({ git: false }, (e) => {
  writeOldRecord(e.dir);
  assert.match(e.run(['next']).out, /^balanced · intake guarded · target main · landing check none · engine off$/m, 'next');
  assert.doesNotMatch(e.run(['next']).out, /repository/, 'next');
  assert.doesNotMatch(e.run(['health']).out, /requirement rule costs/, 'health');
  assert.equal(e.json(['health']).rule_cost, undefined, 'the rule cost of health');
}));
