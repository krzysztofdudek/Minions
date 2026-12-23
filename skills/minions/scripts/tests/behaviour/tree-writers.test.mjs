import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, wtOf } from '../board.mjs';

// requirement 2 is the owner's under feature:x; requirement 3, proposed under it by the lead, waits; card 4 from 2 is in work
function tree(e) {
  e.board('g');
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['set', 'engine.tags', 'release:2.2.0', '--words', 'on']);
  const req = e.leaf('invoices show the tax', '[see] shown', ['--tag', 'feature:x', '--words', 'agreed']);
  const proposed = Number(e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', String(req), '--plain', 'Each line of an invoice shows its own tax.']).match(/^(\d+) /m)[1]);
  const card = Number(e.ok(['add', '--under', `${req}.1`, '--area', 'a', '--words', 'w']).match(/^(\d+) /m)[1]);
  return { req, proposed, card };
}

const stage = (e, no) => e.json(['show', String(no)]).stage;

test('a worker, a reviewer or the lead can only propose a requirement; agreeing one is refused', withEnv({}, (e) => {
  const { req, proposed, card } = tree(e);
  assert.equal(stage(e, proposed), 'proposed', 'what the lead files is a proposal');
  const writer = fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim();
  e.ok(['decide', 'the lead takes requirements in', '--scope', 'all', '--accepts', 'kind:requirement', '--words', 'bierz']);
  e.ok(['add', 'the tax in words', '--kind', 'requirement', '--from', String(req), '--plain', 'The tax is also written out in words.']);
  const words4 = Math.max(card, proposed) + 1;
  assert.equal(stage(e, words4), 'proposed', 'no rule agrees a requirement an agent files');

  const refused = (opts, who) => {
    const r = e.run(['accept', String(proposed)], opts);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, new RegExp(`^minions: ${who} only proposes a requirement: agreeing requirement ${proposed} takes the owner's words; nothing is recorded$`, 'm'));
  };
  refused({ env: { MINIONS_AGENT: `${writer}-A7`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } }, 'A7');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const { worker } = e.thing('B1');
  assert.ok(worker);
  refused({ cwd: wt }, worker);
  const words = e.run(['accept', String(proposed), '--words', 'tak'], { cwd: wt });
  assert.equal(words.code, 1, 'an agent records nothing in his name');
  commitFile(wt, 'card-3.txt', 'x\n', `${card}: work`);
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-3.txt'], { cwd: wt });
  const d = e.ok(['review', '--debt']);
  assert.match(d, /^V\d+ open/m);
  const reviewer = e.ok(['list', 'reviews']).match(/^V\d+ debt round \d+ · (\S+) ·/m)[1];
  assert.ok(reviewer);
  refused({ env: { MINIONS_BY: reviewer, MINIONS_ROOT: e.dir } }, reviewer);
  assert.equal(stage(e, proposed), 'proposed');
  assert.equal(stage(e, proposed), 'proposed');
  assert.ok(!e.thing(proposed).accepted, 'nothing agreed the proposed requirement');
}));

test('the tool has no move that sets who agrees a branch: only the owner\'s words agree a requirement, and the session only proposes one', withEnv({}, (e) => {
  const { req, proposed } = tree(e);
  assert.equal(e.wrote(() => {
    for (const args of [['branch', String(req), 'decide', '--words', 'decyduj sam'], ['branch', 'tag:feature:x', 'ask', '--words', 'pytaj mnie'], ['branch', String(req)]]) {
      const r = e.run(args);
      assert.notEqual(r.code, 0, r.all);
      assert.match(r.err, /^minions: unknown command branch$/m);
    }
  }), false);
  assert.doesNotMatch(e.ok(['help']), /^ *branch /m);
  const closed = e.run(['accept', String(proposed)]);
  assert.equal(closed.code, 1);
  assert.match(closed.err, new RegExp(`^minions: lead only proposes a requirement: agreeing requirement ${proposed} takes the owner's words; nothing is recorded$`, 'm'));
  assert.match(closed.err, new RegExp(`^do: show him the requirement and record his yes: minions accept ${proposed} --words "<his exact words>"$`, 'm'));
  assert.equal(stage(e, proposed), 'proposed');
  assert.match(e.ok(['accept', String(proposed), '--words', 'tak, to przyjmuję']), new RegExp(`^accepted ${proposed}: `, 'm'));
  assert.match(e.ok(['show', String(proposed)]), /^accepted: owner$/m);
}));
