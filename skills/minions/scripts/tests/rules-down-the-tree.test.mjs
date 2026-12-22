import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const ruleNos = (brief) => [...brief.matchAll(/^- D(\d+) \(/gm)].map((m) => Number(m[1]));

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function tree(e) {
  e.ok(['add', 'seed of x', '--c', 'works', '--tag', 'feature:x', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['add', 'seed of y', '--c', 'works', '--tag', 'feature:y', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'ecom under x']);
}

function briefs(e, card) {
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const batch = e.json(['show', String(card)]).batch;
  const worker = e.ok(['brief', batch]);
  commitFile(wt, `c${card}.txt`, 'c\n', `${card}: c`);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
  e.ok(['review', batch]);
  const review = e.events().filter((x) => x.do === 'review.open').at(-1);
  return { worker, reviewer: e.ok(['brief', `V${review.no}`]) };
}

test('a card filed later under a child tag gets the rules of the child, its parent and the release, in every brief, and not those of a sibling', withEnv({}, (e) => {
  setup(e);
  tree(e);
  e.ok(['decide', 'the release keeps its old api', '--scope', 'tag:release:2.2.0', '--words', 'his word']);
  e.ok(['decide', 'feature x keeps its flag', '--scope', 'tag:feature:x', '--words', 'his word']);
  e.ok(['decide', 'ecom pages stay light', '--scope', 'tag:ecom-template:1.0.0', '--words', 'his word']);
  e.ok(['decide', 'feature y writes no migration', '--scope', 'tag:feature:y', '--words', 'his word']);
  e.ok(['add', 'a page of the ecom template', '--c', 'works', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  const got = briefs(e, 3);
  for (const [role, brief] of Object.entries(got)) {
    assert.deepEqual(ruleNos(brief), [1, 2, 3], `${role} brief holds the rules of the release, the feature and its own tag, from the top down`);
    assert.doesNotMatch(brief, /feature y writes no migration/, `${role} brief carries no rule of a sibling tag`);
  }
  assert.match(got.worker, /^- D3 \(owner: "his word"\) \[tag release:2\.2\.0 › feature:x › ecom-template:1\.0\.0\]: ecom pages stay light$/m);
}));

test('after a tag moves to another parent the next brief holds the rules of the new branch and not of the old one', withEnv({}, (e) => {
  setup(e);
  tree(e);
  e.ok(['decide', 'the release keeps its old api', '--scope', 'tag:release:2.2.0', '--words', 'his word']);
  e.ok(['decide', 'the next release drops the old api', '--scope', 'tag:release:2.3.0', '--words', 'his word']);
  e.ok(['add', 'a page of the ecom template', '--c', 'works', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  const before = e.ok(['brief', 'B1']);
  assert.match(before, /^- D1 \(owner: "his word"\) \[tag release:2\.2\.0\]: the release keeps its old api$/m);
  assert.doesNotMatch(before, /D2 \(/);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.3.0', '--words', 'x moves to 2.3.0']);
  const after = e.ok(['brief', 'B1']);
  assert.match(after, /^- D2 \(owner: "his word"\) \[tag release:2\.3\.0\]: the next release drops the old api$/m);
  assert.doesNotMatch(after, /D1 \(/);
  e.ok(['tag', 'feature:x', '--unparent', '--words', 'x stands alone']);
  assert.deepEqual(ruleNos(e.ok(['brief', 'B1'])), []);
  assert.ok(wt);
}));

test('every rule in a brief names its ground, widest first, and the brief says that the lower one holds and that a boundary always does', withEnv({}, (e) => {
  setup(e);
  tree(e);
  e.ok(['add', 'a page of the ecom template', '--c', 'works', '--area', 'shop/pages', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['decide', 'this page keeps its title', '--scope', 'card:3', '--words', 'his word']);
  e.ok(['decide', 'ecom pages stay light', '--scope', 'tag:ecom-template:1.0.0', '--words', 'his word']);
  e.ok(['decide', 'shop pages use the shared grid', '--scope', 'area:shop/pages', '--words', 'his word']);
  e.ok(['decide', 'the release keeps its old api', '--scope', 'tag:release:2.2.0', '--words', 'his word']);
  e.ok(['decide', 'workers write short commits', '--scope', 'worker', '--words', 'his word']);
  e.ok(['decide', 'the shop keeps its prices', '--scope', 'area:shop', '--words', 'his word']);
  e.ok(['decide', 'feature x keeps its flag', '--scope', 'tag:feature:x', '--words', 'his word']);
  e.ok(['decide', 'never push', '--boundary', '--scope', 'all', '--words', 'nie pushuj']);
  e.ok(['dispatch', '3']);
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /## Boundaries\n- D8 \(owner: "nie pushuj"\): never push\n/);
  const rules = brief.slice(brief.indexOf('## Rules in force for you'));
  const lines = rules.split('\n').slice(1, 9);
  assert.deepEqual(lines, [
    '- D5 (owner: "his word"): workers write short commits',
    '- D6 (owner: "his word") [area shop]: the shop keeps its prices',
    '- D3 (owner: "his word") [area shop/pages]: shop pages use the shared grid',
    '- D4 (owner: "his word") [tag release:2.2.0]: the release keeps its old api',
    '- D7 (owner: "his word") [tag release:2.2.0 › feature:x]: feature x keeps its flag',
    '- D2 (owner: "his word") [tag release:2.2.0 › feature:x › ecom-template:1.0.0]: ecom pages stay light',
    '- D1 (owner: "his word") [card 3]: this page keeps its title',
    'A rule hangs on the ground in brackets, a tag with the tags above it, an area or a card; one without brackets holds on the whole board. They stand widest first: of two rules here that contradict each other, the lower one holds, and a boundary always holds, over any rule.',
  ]);
}));

test('a rule recorded over another says so in a brief that holds both, the other gives way to it, and naming a rule it never meets is refused', withEnv({}, (e) => {
  setup(e);
  tree(e);
  e.ok(['add', 'a page of the ecom template', '--c', 'works', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['add', 'a page of feature y', '--c', 'works', '--tag', 'feature:y', '--words', 'w']);
  e.ok(['decide', 'feature x pages load lazily', '--scope', 'tag:feature:x', '--words', 'his word']);
  e.ok(['decide', 'feature y pages load eagerly', '--scope', 'tag:feature:y', '--words', 'his word']);
  assert.match(e.ok(['decide', 'every page of the release loads eagerly', '--scope', 'tag:release:2.2.0', '--over', 'D1', '--words', 'his word']), /^D3 recorded: reaches every brief holding tag release:2\.2\.0 or a tag under it · holds over D1 where they contradict each other$/m);
  e.ok(['dispatch', '3']);
  const brief = e.ok(['brief', 'B1']);
  assert.deepEqual(ruleNos(brief), [1, 3], 'the rule recorded over another stands below it, wider as it is');
  assert.match(brief, /^- D1 \(owner: "his word"\) \[tag release:2\.2\.0 › feature:x\] gives way to D3: feature x pages load lazily$/m);
  assert.match(brief, /^- D3 \(owner: "his word"\) \[tag release:2\.2\.0\] holds over D1: every page of the release loads eagerly$/m);
  e.ok(['dispatch', '4']);
  const other = e.ok(['brief', 'B2']);
  assert.match(other, /^- D3 \(owner: "his word"\) \[tag release:2\.2\.0\]: every page of the release loads eagerly$/m, 'a brief without D1 does not speak of it');
  assert.match(e.ok(['show', 'D1']), /^gives way to D3 where they contradict each other$/m);
  assert.deepEqual([e.json(['show', 'D3']).over, e.json(['show', 'D1']).givesWayTo], [['D1'], ['D3']]);

  const count = () => e.events().filter((x) => x.do === 'decision').length;
  const before = count();
  const sibling = e.run(['decide', 'feature x pages show no banner', '--scope', 'tag:feature:x', '--over', 'D2', '--words', 'his word']);
  assert.equal(sibling.code, 1);
  assert.match(sibling.err, /D2 reaches no card in a brief this rule reaches \(D2 reaches every brief holding tag feature:y or a tag under it\), so it never stands beside it: --over names a rule it meets; nothing is recorded/);
  assert.equal(count(), before);
  e.ok(['decide', 'leads keep the pages', '--scope', 'lead', '--scope', 'tag:feature:x', '--words', 'his word']);
  const lead = e.run(['decide', 'workers keep the pages', '--scope', 'worker', '--scope', 'tag:feature:x', '--over', `D${before + 1}`, '--words', 'his word']);
  assert.equal(lead.code, 1, 'a rule for workers never stands beside a rule for the lead');
  assert.match(lead.err, /reaches no card in a brief this rule reaches/);
  assert.equal(count(), before + 1);
  const owners = e.ok(['decide', 'pages of the release stay small', '--scope', 'tag:release:2.2.0', '--words', 'małe strony']);
  assert.match(owners, /D\d+ recorded/);
  const ownerNo = e.events().filter((x) => x.do === 'decision').length;
  const over = e.run(['decide', 'ecom pages may be large', '--scope', 'tag:ecom-template:1.0.0', '--over', `D${ownerNo}`, '--by', 'agentA']);
  assert.equal(over.code, 1);
  assert.match(over.err, /a rule of the board is the owner's: it needs his exact words/);
  assert.equal(count(), ownerNo);
  assert.match(e.ok(['decide', 'ecom pages may be large', '--scope', 'tag:ecom-template:1.0.0', '--over', `D${ownerNo}`, '--words', 'his word']), new RegExp(`holds over D${ownerNo} where they contradict each other`), 'his words record a rule over one of his');
}));

test('a rule recorded over a rule of a tag under its tag is accepted before any card is filed under that tag, and the rule it gives way to is named where the rules are listed', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'seed of y', '--c', 'works', '--tag', 'feature:y', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['tag', 'feature:y', '--parent', 'release:2.2.0', '--words', 'y in 2.2.0']);
  e.ok(['decide', 'feature x pages load lazily', '--scope', 'tag:feature:x', '--words', 'his word']);
  assert.match(e.ok(['decide', 'every page of the release loads eagerly', '--scope', 'tag:release:2.2.0', '--over', 'D1', '--words', 'his word']), /^D2 recorded: reaches every brief holding tag release:2\.2\.0 or a tag under it · holds over D1 where they contradict each other$/m);
  const titles = e.ok(['decide', 'release pages keep their titles', '--scope', 'tag:release:2.2.0', '--words', 'his word']);
  assert.match(titles.split('\n')[0], /^D3 recorded: reaches every brief holding tag release:2\.2\.0 or a tag under it$/);
  assert.match(titles, /^in force over the same ground:\n- D1 \(owner: "his word"\) \[tag release:2\.2\.0 › feature:x\] gives way to D2: feature x pages load lazily$/m);
  assert.match(e.ok(['list', 'decisions']), /^D1 \(owner: "his word"\) \[tag release:2\.2\.0 › feature:x\] gives way to D2: feature x pages load lazily/m);
}));

test('a rule for an area recorded over a rule of an area under it is accepted before any card is filed there, and a rule for a sibling area is still refused', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'seed of the shop', '--c', 'works', '--area', 'shop', '--words', 'w']);
  e.ok(['decide', 'shop pages load lazily', '--scope', 'area:shop/pages', '--words', 'his word']);
  assert.match(e.ok(['decide', 'every shop page loads eagerly', '--scope', 'area:shop', '--over', 'D1', '--words', 'his word']), /^D2 recorded: reaches every brief holding area shop or an area under it · holds over D1 where they contradict each other$/m);
  e.ok(['add', 'a page of the shop', '--c', 'works', '--area', 'shop/pages', '--words', 'w']);
  e.ok(['dispatch', '2']);
  const brief = e.ok(['brief', 'B1']);
  assert.deepEqual(ruleNos(brief), [1, 2], 'the rule for the shop holds over the rule for its pages, and the pages rule stands first');
  assert.match(brief, /^- D1 \(owner: "his word"\) \[area shop\/pages\] gives way to D2: shop pages load lazily$/m);
  assert.match(brief, /^- D2 \(owner: "his word"\) \[area shop\] holds over D1: every shop page loads eagerly$/m);
  const sibling = e.run(['decide', 'shop admin pages keep their menu', '--scope', 'area:shop/admin', '--over', 'D1', '--words', 'his word']);
  assert.equal(sibling.code, 1);
  assert.match(sibling.err, /D1 reaches no card in a brief this rule reaches \(D1 reaches every brief holding area shop\/pages or an area under it\), so it never stands beside it: --over names a rule it meets; nothing is recorded/);
}));

test('a rule for every card recorded over a rule of a tag is accepted while the tag has no card yet, and the brief holds it over that rule once a card is filed under the tag', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'seed of y', '--c', 'works', '--tag', 'feature:y', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'x in 2.2.0']);
  e.ok(['decide', 'feature x pages load lazily', '--scope', 'tag:feature:x', '--words', 'his word']);
  assert.match(e.ok(['decide', 'every page loads eagerly', '--scope', 'all', '--over', 'D1', '--words', 'his word']), /^D2 recorded: reaches every brief · holds over D1 where they contradict each other$/m);
  e.ok(['add', 'a page of x', '--c', 'works', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['dispatch', '2']);
  const brief = e.ok(['brief', 'B1']);
  assert.deepEqual(ruleNos(brief), [1, 2], 'the rule recorded over the tag rule stands below it');
  assert.match(brief, /^- D1 \(owner: "his word"\) \[tag release:2\.2\.0 › feature:x\] gives way to D2: feature x pages load lazily$/m);
  assert.match(brief, /^- D2 \(owner: "his word"\) holds over D1: every page loads eagerly$/m);
}));

test('show a card and list decisions say which rule gives way to a rule recorded over it', withEnv({}, (e) => {
  setup(e);
  tree(e);
  e.ok(['decide', 'this page loads lazily', '--scope', 'card:1', '--words', 'his word']);
  e.ok(['decide', 'every page of the release loads eagerly', '--scope', 'tag:release:2.2.0', '--over', 'D1', '--words', 'his word']);
  assert.match(e.ok(['show', '1']), /^  D1 \(owner: "his word"\) \[card 1\] gives way to D2: this page loads lazily$/m);
  assert.match(e.ok(['list', 'decisions']), /^D1 \(owner: "his word"\) \[card 1\] gives way to D2: this page loads lazily/m);
}));
