import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from '../board.mjs';

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal of the board', ['--check', `fast=${chk}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function card(e, title, area, ...tags) {
  return String(e.card(title, 'works', ['--area', area, ...tags.flatMap((t) => ['--tag', t]), '--words', 'w']));
}

function reviewerBrief(e, batch, wt, no) {
  commitFile(wt, `c${no}.txt`, 'c\n', `${no}: c`);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
  e.ok(['review', batch]);
  return e.ok(['brief', e.json(['list', 'reviews']).reviews.at(-1).label]);
}

test('a rule with two tags reaches a card of either; a tag and an area reach only a card with both; a role narrows that to its brief', withEnv({}, (e) => {
  setup(e);
  const nos = [
    card(e, 'api card of a', 'api', 'a'),
    card(e, 'ui card of b', 'ui', 'b'),
    card(e, 'api card of c', 'api', 'c'),
    card(e, 'ui card of a', 'ui', 'a'),
  ];
  assert.match(e.ok(['decide', 'cards of a or b keep their names', '--scope', 'tag:a', '--scope', 'tag:b', '--words', 'his word']), /D1 recorded: reaches every brief with a card holding tag a or a tag under it, or tag b or a tag under it$/m);
  assert.match(e.ok(['decide', 'api cards of a keep their routes', '--scope', 'tag:a', '--scope', 'area:api', '--words', 'his word']), /D2 recorded: reaches every brief with a card holding tag a or a tag under it and in area api or an area under it$/m);
  e.ok(['decide', 'reviewers of api cards of a read the routes', '--scope', 'tag:a', '--scope', 'area:api', '--scope', 'reviewer', '--words', 'his word']);
  const wts = {};
  const worker = {};
  for (const no of [1, 2, 3, 4]) {
    wts[no] = wtOf(e.ok(['dispatch', nos[no - 1], '--force']));
    worker[no] = e.ok(['brief', `B${no}`]);
  }
  const has = (brief, d) => new RegExp(`^- D${d} \\(`, 'm').test(brief);
  assert.deepEqual([1, 2, 3, 4].map((no) => has(worker[no], 1)), [true, true, false, true], 'the two-tag rule reaches a card of either tag');
  assert.match(worker[2], /^- D1 \(owner: "his word"\) \[tag a or tag b\]: cards of a or b keep their names$/m);
  assert.deepEqual([1, 2, 3, 4].map((no) => has(worker[no], 2)), [true, false, false, false], 'a tag and an area reach only the card that has both');
  assert.match(worker[1], /^- D2 \(owner: "his word"\) \[tag a · area api\]: api cards of a keep their routes$/m);
  assert.ok(!Object.values(worker).some((b) => has(b, 3)), 'a rule for reviewers is in no worker brief');
  const v1 = reviewerBrief(e, 'B1', wts[1], 1);
  const v4 = reviewerBrief(e, 'B4', wts[4], 4);
  assert.match(v1, /^- D3 \(owner: "his word"\) \[tag a · area api\]: reviewers of api cards of a read the routes$/m);
  assert.ok(!has(v4, 3), 'the reviewer of a card of a outside area api does not get it');
  assert.ok(has(v4, 1) && !has(v4, 2));
}));

test('a rule that meets on cards says what each card is, not that a card holds a card', withEnv({}, (e) => {
  setup(e);
  const first = card(e, 'first card', 'api', 'a');
  const second = card(e, 'second card', 'ui', 'b');
  assert.match(e.ok(['decide', 'both cards keep their names', '--scope', `card:${first}`, '--scope', `card:${second}`, '--words', 'his word']), new RegExp(`^D1 recorded: reaches every brief with a card that is card ${first} or a card that came from it, or card ${second} or a card that came from it$`, 'm'));
  assert.match(e.ok(['decide', 'the first card keeps its route', '--scope', `card:${first}`, '--scope', 'area:api', '--words', 'his word']), new RegExp(`^D2 recorded: reaches every brief with a card that is card ${first} or a card that came from it and in area api or an area under it$`, 'm'));
}));

test('two cards of one batch that meet the tag and the area separately do not bring the rule into the brief', withEnv({}, (e) => {
  setup(e);
  const without = card(e, 'api card without the tag', 'api', 'c');
  const tagged = card(e, 'ui card with the tag', 'ui', 'a');
  e.ok(['decide', 'api cards of a keep their routes', '--scope', 'tag:a', '--scope', 'area:api', '--words', 'his word']);
  e.ok(['decide', 'cards of a keep their names', '--scope', 'tag:a', '--words', 'his word']);
  wtOf(e.ok(['dispatch', without, tagged]));
  const brief = e.ok(['brief', 'B1']);
  assert.doesNotMatch(brief, /api cards of a keep their routes/);
  assert.match(brief, /^- D2 \(owner: "his word"\) \[tag a\]: cards of a keep their names$/m);
  assert.match(e.ok(['show', 'D1']), /reaches every brief with a card holding tag a/);
}));

test('a rule on either of two grounds of different depth stands by the ground that reached the brief, so a wider ground puts it above a narrower rule', withEnv({}, (e) => {
  setup(e);
  const login = card(e, 'a login card', 'api/auth/login', 'feature:x');
  const pageCard = card(e, 'a page card', 'ui/pages', 'feature:y');
  e.ok(['decide', 'login answers in one round', '--scope', 'area:api/auth/login', '--words', 'his word']);
  e.ok(['decide', 'answers may take two rounds', '--scope', 'area:api', '--scope', 'area:ui/pages/deep', '--words', 'his word']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'w']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.3.0', '--words', 'w']);
  e.ok(['decide', 'the login keeps its form', '--scope', 'tag:feature:x', '--words', 'his word']);
  e.ok(['decide', 'forms may change', '--scope', 'tag:release:2.2.0', '--scope', 'tag:feature:y', '--words', 'his word']);
  e.ok(['decide', 'forms of 2.3.0 keep their fields', '--scope', 'tag:release:2.3.0', '--words', 'his word']);
  e.ok(['dispatch', login, '--force']);
  e.ok(['dispatch', pageCard, '--force']);
  const at = (brief, d) => brief.split('\n').findIndex((l) => l.startsWith(`- ${d} (`));
  const first = e.ok(['brief', 'B1']);
  assert.ok(at(first, 'D2') >= 0 && at(first, 'D2') < at(first, 'D1'), `the rule that reaches the login through area api stands above the login's own rule:\n${first}`);
  assert.ok(at(first, 'D4') >= 0 && at(first, 'D4') < at(first, 'D3'), `the rule that reaches feature:x through its release stands above the feature's rule:\n${first}`);
  const second = e.ok(['brief', 'B2']);
  assert.ok(at(second, 'D5') >= 0 && at(second, 'D5') < at(second, 'D4'), `on a card of feature:y the same rule stands by the deeper ground that reached it, below the release's rule:\n${second}`);
}));
