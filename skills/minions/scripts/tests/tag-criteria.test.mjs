import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const W = 'bbbbbbbb';
const events = [];
const ev = (fields) => events.push({ id: `${W}.${events.length + 1}`, n: events.length + 1, at: `2026-02-01T00:00:${String(events.length + 1).padStart(2, '0')}Z`, ...fields });
const owner = (words, fields) => ev({ by: 'owner', via: 'cli', words, ...fields });

owner('start it', { do: 'init', goal: 'A record that holds the older events', target: 'main', mode: 'local', loop: 'old456', commit: null });
owner('the release is a whole', { do: 'series', tag: 'rel', title: 'First release', criteria: [{ text: 'you can ship it', by: 'owner' }, { text: 'it reads well', by: 'see' }], state: 'open', declare: true });
owner('the old work is a whole', { do: 'series', tag: 'done-with', title: 'Done with', criteria: [{ text: 'it held', by: 'owner' }], state: 'open', declare: true });
owner('not now', { do: 'series', tag: 'later', title: 'Later', criteria: [], state: 'open', declare: true });
for (const [no, tag] of [[1, 'rel'], [2, 'done-with'], [3, 'later']]) owner('file it', { do: 'card.add', no, title: `Card of ${tag}`, criteria: [{ text: 'ok', by: 'see' }], kind: 'task', tags: [tag], after: [], caused_by: [], rank: no });
owner('it held', { do: 'tick', series: 'done-with', index: null });
owner('close it', { do: 'series', tag: 'done-with', state: 'closed' });
owner('put it on the shelf', { do: 'series', tag: 'later', state: 'parked', why: 'after the release' });

function writeRecord(dir) {
  const rec = path.join(dir, '.minions');
  fs.mkdirSync(path.join(rec, 'events'), { recursive: true });
  fs.mkdirSync(path.join(rec, 'local'), { recursive: true });
  fs.writeFileSync(path.join(rec, '.gitignore'), '*\n');
  fs.writeFileSync(path.join(rec, '.gitattributes'), '* -text\n');
  fs.writeFileSync(path.join(rec, 'local', 'writer'), `${W}\n`);
  const file = path.join(rec, 'events', `${W}.jsonl`);
  fs.writeFileSync(file, events.map((x) => JSON.stringify(x)).join('\n') + '\n');
  return file;
}

const OLD_WORD = /\bseries\b/i;
const silent = (text, what) => assert.doesNotMatch(text, OLD_WORD, what);

test('declared, closed and put-away series of an older record read as tags in list tags, show and gate', withEnv({ git: false }, (e) => {
  const file = writeRecord(e.dir);
  const written = fs.readFileSync(file, 'utf8');

  const rows = e.json(['list', 'tags']).tags;
  assert.deepEqual(rows.map((t) => [t.tag, t.title, t.state, t.criteria.map((c) => c.ticked)]), [
    ['done-with', 'Done with', 'closed', [true]],
    ['later', 'Later', 'parked', []],
    ['rel', 'First release', 'open', [false, false]],
  ]);
  assert.equal(e.ok(['list', 'tags']).trim(), [
    'no family:',
    '  done-with (Done with) · closed · 1 ready',
    '  later (Later) · put away · 1 parked',
    '  rel (First release) · open · 1 ready',
  ].join('\n'));

  const closed = e.ok(['show', 'done-with']);
  assert.match(closed, /^done-with \(Done with\) 0\/1 · closed$/m);
  assert.match(closed, /^ {2}1\. ticked: \[owner\] it held$/m);
  assert.match(closed, /^the owner's words: "the old work is a whole"$/m);
  assert.match(closed, /owner: declared: Done with \("the old work is a whole"\)\n.*owner: ticked \("it held"\)\n.*owner: closed \("close it"\)/);
  assert.match(e.ok(['show', 'later']), /owner: put away: after the release \("put it on the shelf"\)/);
  assert.match(e.ok(['show', 'tag:rel']), /^ {2}1\. waits for the owner's tick: \[owner\] you can ship it\n {2}2\. \[see\] it reads well$/m);
  assert.equal(e.ok(['tag', 'rel']), e.ok(['show', 'rel']));
  assert.deepEqual(e.json(['show', 'done-with']).history.map((h) => [h.what, h.words]), [['declared: Done with', 'the old work is a whole'], ['ticked', 'it held'], ['closed', 'close it']]);

  const gate = e.run(['gate', '--tag', 'rel']);
  assert.equal(gate.code, 1);
  assert.match(gate.out, /^ticks: rel$/m);
  assert.doesNotMatch(e.run(['gate', '--tag', 'done-with']).out, /^ticks:/m);

  assert.match(e.ok(['next']), /^tags: rel 0\/1 · later 0\/1 \(parked\)$/m);
  assert.equal(fs.readFileSync(file, 'utf8'), written, 'reading rewrote nothing');
  e.ok(['done', '1', '--words', 'w']);
  assert.match(e.ok(['next']), /^\d+\. the tag rel waits for the owner's tick on "you can ship it": settle it, or write it up for the owner /m);
}));

test('nothing printed about an older record uses the old word', withEnv({ git: false }, (e) => {
  writeRecord(e.dir);
  for (const args of [['next'], ['owner'], ['show', 'rel'], ['show', '1'], ['list', 'tags'], ['tag'], ['tag', 'rel'], ['gate'], ['gate', '--tag', 'rel'], ['list', 'cards'], ['board'], ['filed', '--all'], ['help']]) silent(e.run(args).all, args.join(' '));
  for (const args of [['show', 'nothing'], ['tick', 'nothing', '--words', 'w'], ['tag', 'rel', '--close'], ['add', '--plain', 'The owner would lose time.', 'x', '--tag', 'fresh', '--by', 'agentA'], ['list', 'odd']]) {
    const r = e.run(args);
    assert.notEqual(r.code, 0, args.join(' '));
    silent(r.all, args.join(' '));
  }
}));

test('the commands of earlier versions are refused with the command to run in their place and record nothing', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const before = e.events().length;
  const refused = [
    [['series', 'rel', '--title', 'R', '--words', 'w'], /^do: .* tag rel --title R --words w$/m],
    [['series', 'rel', '--park', '--why', 'later on', '--words', 'w'], /^do: .* tag rel --park --why "later on" --words w$/m],
    [['series', 'rel', '--close'], /^do: .* tag rel --close$/m],
    [['series'], /^do: .* list tags$/m],
    [['list', 'series'], /^do: .* list tags$/m],
  ];
  for (const [args, hint] of refused) {
    const r = e.run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, hint, args.join(' '));
    silent(r.err.replace(/^do: .*$/m, ''), args.join(' '));
  }
  assert.equal(e.events().length, before);
  silent(e.ok(['help']), 'help');
}));

test('any tag, one with a family too, takes a title and criteria and is closed by the console, never by an agent', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a', '--c', '[see] ok', '--tag', 'release:0.3.0', '--words', 'w']);
  const agent = e.run(['tag', 'release:0.3.0', '--title', 'Third', '--c', '[owner] ships', '--by', 'agentA']);
  assert.equal(agent.code, 1);
  assert.match(agent.err, /giving the tag release:0\.3\.0 a title or criteria is the console's: this call comes from agentA/);
  assert.match(e.ok(['tag', 'release:0.3.0', '--title', 'Third', '--c', '[owner] ships']), /^tag release:0\.3\.0 declared: 0\/1 done · 1 criterion of its own$/m);
  assert.match(e.ok(['next']), /^tags: release:0\.3\.0 0\/1$/m);
  e.ok(['dispatch', '1']);
  silent(e.ok(['brief', 'B1']), 'brief');
  assert.match(e.run(['tag', 'release:0.3.0', '--close', '--by', 'agentA']).err, /closing the tag release:0\.3\.0 is the console's: this call comes from agentA/);
  assert.match(e.ok(['tick', 'release:0.3.0', '--words', 'it ships']), /^ticked tag release:0\.3\.0$/m);
  e.ok(['cancel', 'B1', '--why', 'the release ships without it']);
  e.ok(['drop', '1', '--why', 'the release ships without it', '--words', 'w']);
  assert.match(e.ok(['tag', 'release:0.3.0', '--close', '--words', 'done']), /^tag release:0\.3\.0 closed$/m);
  assert.doesNotMatch(e.ok(['next']), /^tags:/m);
  assert.match(e.ok(['tag', 'release:0.3.0', '--reopen', '--words', 'again']), /^tag release:0\.3\.0 open again$/m);
  assert.deepEqual(e.events().filter((x) => x.do === 'series'), []);
  assert.deepEqual(e.events().filter((x) => x.do === 'tick').map((x) => x.tag), ['release:0.3.0']);
  silent(e.ok(['owner']) + e.ok(['filed', '--all']), 'owner and filed');
}));
