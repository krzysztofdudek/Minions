import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, probeScript } from './helpers.mjs';

const col = (e, no) => e.json(['show', String(no)]).column;

test('init, bulk add, acceptance by each rule and intake, add --done', withEnv({}, (e) => {
  const out = e.ok(['init', 'ship the board', '--words', 'ship it']);
  assert.match(out, /no landing check: work will land unverified by a machine \(minions set checks.fast.cmd "<command>" --words "<the owner's exact words>"\)/);
  assert.match(out, /^the record is local: .* it stays local, because it sits in /m);
  assert.equal(out.split('\n').filter((l) => l && !l.startsWith('no landing') && !l.startsWith('next:') && !l.startsWith('this board changes the product')).length, 6);
  assert.match(out, /^this board changes the product repo, the repository it lies in, /m);
  assert.match(out, /^no lead thread: this session runs in no T3 thread, so the watch's events reach no session until the one that leads the board sets its own \(minions watch thread here\)$/m);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  const bulk = path.join(e.base, 'cards.json');
  fs.writeFileSync(bulk, JSON.stringify({ defaults: { area: 'ui' }, cards: [
    { plain: 'The owner would lose time.', title: 'an agent task' },
    { plain: 'The owner would lose time.', title: 'an idea', kind: 'idea' },
    { plain: 'The owner would lose time.', title: 'a defect caused by 1', kind: 'defect', caused_by: [1] },
    { plain: 'The owner would lose time.', title: 'a defect with a probe', kind: 'defect', probe: fail },
  ] }));
  const r = e.ok(['add', '--file', bulk]);
  assert.match(r, /^1 ideas \(waits for the owner: minions accept 1 --words "…"\)$/m);
  assert.match(r, /^2 ideas/m);
  assert.match(r, /^3 ideas \(waits for the owner/m);
  assert.match(r, /^4 ideas \(waits for the owner/m);
  assert.match(r, /^P1 registered: red now/m);
  assert.match(e.ok(['add', 'owner card', '--c', '[see] ok', '--words', 'please']), /^5 ready \(owner\)/m);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'five.txt', '5\n', '5: five');
  e.ok(['land', '--here', '5', '--since', start]);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'caused by a landed card', '--kind', 'defect', '--caused-by', '5', '--probe', fail]), /^6 ready \(defect caused by 5\)/m);
  assert.equal(e.run(['run', 'smoke', '--cmd', fail]).code, 1);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'from an ad hoc run', '--kind', 'defect', '--from', 'R3']), /^7 ideas/m);
  e.ok(['set', 'checks.smoke.cmd', fail, '--words', 'smoke is a check']);
  assert.equal(e.run(['run', 'smoke']).code, 1);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'from a run', '--kind', 'defect', '--from', 'R4']), /^8 ready \(defect from R4\)/m);
  e.ok(['drop', '6', '7', '8', '--why', 'done with them', '--words', 'drop them']);
  assert.equal(e.run(['decide', 'ui tasks go', '--accepts', 'kind:task area:ui', '--words', 'his word']).code, 1);
  e.ok(['decide', 'ui tasks go', '--scope', 'lead', '--accepts', 'kind:task area:ui', '--words', 'ui tasks are fine']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'ui task', '--area', 'ui']), /^9 ready \(rule D1\)/m);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'api task', '--area', 'api']), /^10 ideas/m);
  e.ok(['set', 'intake', 'open', '--words', 'open it']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'open task']), /^11 ready \(open intake\)/m);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'open idea', '--kind', 'idea']), /^12 ideas/m);
  e.ok(['set', 'intake', 'closed', '--words', 'w']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'closed defect', '--kind', 'defect', '--caused-by', '5']), /^13 ideas/m);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'closed ui', '--area', 'ui']), /^14 ideas/m);
  e.ok(['tag', 'history', '--title', 'History', '--words', 'w']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'shipped long ago', '--done', '--note', 'in 0.9', '--tag', 'history']), /^15 done \(register entry\)/m);
  assert.equal(col(e, 15), 'done');
  e.ok(['edit', '1', '--kind', 'defect', '--caused-by', '5']);
  assert.equal(col(e, 1), 'ideas');
  assert.equal(e.run(['accept', '1']).code, 2);
  e.ok(['accept', '1', '--note', 'a defect in the card 5 the owner accepted']);
  e.ok(['accept', '2', '--words', 'take them']);
  assert.equal(col(e, 1), 'ready');
}));
