import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, git, script, wtOf } from '../board.mjs';

const PLAIN = 'The prices of the three suppliers stand side by side.';
const WORDS = ['--words', 'do it'];
const AGENT = ['--by', 'w9'];
const AS_DONE = /filing a card as done is (the console's|the owner's)/;

const numberOf = (out) => Number(out.match(/^(\d+) /m)[1]);
const column = (e, no) => e.thing(no).column;

const refused = (e, args, what, opts) => {
  let r;
  assert.equal(e.wrote(() => { r = e.run(args, opts); }), false, `${args.join(' ')} records nothing`);
  assert.equal(r.code, 1, args.join(' '));
  assert.match(r.err, what);
};

// a suite whose one test fails while broken.txt is there
const SUITE = `import fs from 'node:fs';
const bad = fs.existsSync('broken.txt');
fs.writeFileSync('report.xml', '<testsuite><testcase name="tax">' + (bad ? '<failure/>' : '') + '</testcase></testsuite>');
process.exitCode = bad ? 1 : 0;
`;

test('only a rule with the owner\'s words, beside his own accept, lets in a finding or a matter, and only what its selector matches; by: matches no name a caller gives itself', withEnv({}, (e) => {
  const cmd = script(e, 'suite.mjs', SUITE);
  e.board('a shop', ['--check', `fast=${cmd}`]);
  e.ok(['set', 'checks.fast.outcomes', 'junit report.xml', ...WORDS]);
  e.ok(['set', 'checks.fast.only', `${cmd} {tests}`, ...WORDS]);
  commitFile(e.dir, '.gitignore', 'report.xml\n', 'ignore');
  const taxed = e.leaf('invoices show the tax', '[run] invoices show the tax', WORDS);
  e.ok(['probe', String(taxed), '--test', 'tax', '--criterion', '1']);
  e.ok(['decide', 'matters of the office go in', '--scope', 'all', '--accepts', 'area:office', ...WORDS]);
  e.ok(['tag', 'pass', '--title', 'Pass', ...WORDS]);
  e.ok(['decide', 'defects go in', '--scope', 'all', '--accepts', 'kind:defect', '--until', 'tag:pass', ...WORDS]);
  e.ok(['tag', 'pass', '--close', ...WORDS]);
  commitFile(e.dir, 'broken.txt', 'x\n', 'the tax breaks');
  e.run(['run', 'fast', '--test', 'tax']);
  const waiting = numberOf(e.ok(['add', '--kind', 'defect', '--under', `${taxed}.1`, '--test', 'tax', '--by', 'agentB']));
  assert.equal(column(e, waiting), 'ideas');
  e.run(['run', 'fast']);
  assert.equal(column(e, waiting), 'ideas', 'a red result on the target, past no rule, one that does not match and one that ended');
  git(e.dir, 'rm', '-q', 'broken.txt');
  git(e.dir, 'commit', '-qm', 'the tax is mended');
  e.ok(['set', 'land.auto', 'false', ...WORDS]);
  const card = e.card('invoice totals', '[see] the total adds up every line', ['--area', 'a', ...WORDS]);
  const leaf = card - 1;
  const matter = (title, ...by) => numberOf(e.ok(['add', title, '--plain', PLAIN, '--result', 'record', '--area', 'a', ...by]));
  const finding = (test, ...by) => numberOf(e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', test, '--again', ...by]));

  const lead = matter('ask the banks');
  const posing = matter('ask the landlord', '--by', 'agentB');
  const found = finding('a total drops its last line', '--by', 'agentB');
  assert.deepEqual([lead, posing, found].map((n) => column(e, n)), ['ideas', 'ideas', 'ideas']);
  refused(e, ['accept', String(lead), '--note', 'read'], /is a matter/);
  refused(e, ['accept', String(found), '--note', 'read'], /is a finding/);
  refused(e, ['dispatch', String(lead)], /ideas/);
  refused(e, ['carry', String(lead), '--carrier', 't', '--progress', 'p'], /ideas/);
  refused(e, ['done', String(lead), '--note', 'read'], /waits in ideas|is the console's/);
  refused(e, ['decide', 'the lead lets its own in', '--scope', 'all', '--accepts', 'by:lead'], /the owner's/);

  e.ok(['decide', 'what agentB files goes in', '--scope', 'all', '--accepts', 'by:agentB', ...WORDS]);
  assert.equal(column(e, matter('ask the gas company', '--by', 'agentB')), 'ideas', 'agentB is a name the caller gave itself');
  assert.equal(column(e, finding('a total rounds the wrong way', '--by', 'agentB')), 'ideas');

  e.ok(['decide', 'the matters of the lead go in', '--scope', 'all', '--accepts', 'by:lead area:a', ...WORDS]);
  assert.equal(column(e, matter('ask the water company')), 'ready', 'a rule of his that selects it');
  assert.equal(column(e, numberOf(e.ok(['add', 'ask the post', '--plain', PLAIN, '--result', 'record', '--area', 'b']))), 'ideas', 'the selector does not match');

  e.ok(['decide', 'what workers file goes in', '--scope', 'all', '--accepts', 'by:w*', ...WORDS]);
  assert.equal(column(e, matter('ask the baker', '--by', 'w9')), 'ideas', 'no worker w9 was raised here');
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'totals.txt', 'x\n', 'totals');
  const raised = numberOf(e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', 'a total skips a discount', '--again'], { cwd: wt }));
  assert.equal(column(e, raised), 'ready', 'the worker the tool raised is matched');

  e.ok(['decide', 'what reviewers file goes in', '--scope', 'all', '--accepts', 'by:r*', ...WORDS]);
  e.ok(['decide', 'what the console files goes in', '--scope', 'all', '--accepts', 'by:console', ...WORDS]);
  const other = numberOf(e.ok(['add', 'ask the florist', '--plain', PLAIN, '--result', 'record', '--by', 'r4'], { cwd: wt }));
  assert.equal(column(e, other), 'ideas', 'a raised worker under another name');
  assert.equal(column(e, matter('ask the printer', '--by', 'console')), 'ideas', 'console is no name a rule matches');
}));

test('the owner\'s words that a matter filed as done is not done bring it to Ready', withEnv({}, (e) => {
  e.board('a shop', e.passing());
  const bare = numberOf(e.ok(['add', 'sent letter', '--plain', PLAIN, '--result', 'record', '--done']));
  const judged = numberOf(e.ok(['add', 'sent parcel', '--plain', PLAIN, '--result', 'record', '--c', '[see] it was sent', '--done']));
  for (const no of [bare, judged]) {
    assert.match(e.ok(['return', String(no), '--words', 'it was not sent']), /back in Ready/);
    assert.equal(column(e, no), 'ready');
  }
}));

test('add --done from the owner\'s words or the lead files a matter, with criteria or without, straight into done, and refuses an agent', withEnv({}, (e) => {
  e.board('a shop', e.passing());
  const bare = numberOf(e.ok(['add', 'ask the banks', '--plain', PLAIN, '--result', 'record', '--done', '--note', 'asked in May']));
  const judged = numberOf(e.ok(['add', 'the letter is out', '--plain', PLAIN, '--result', 'record', '--c', '[see] it was sent', '--done', '--note', 'sent']));
  const tested = numberOf(e.ok(['add', 'the rent is paid', '--plain', PLAIN, '--result', 'record', '--c', '[run] paid', '--done', ...WORDS]));
  const his = numberOf(e.ok(['add', 'call the bank', '--plain', PLAIN, '--for', 'owner', '--done', ...WORDS]));
  assert.deepEqual([bare, judged, tested, his].map((n) => column(e, n)), ['done', 'done', 'done', 'done']);
  assert.match(e.ok(['show', String(judged)]), /sent/);

  refused(e, ['add', 'ask the landlord', '--plain', PLAIN, '--result', 'record', '--done', ...AGENT], AS_DONE);
  refused(e, ['add', 'ask the landlord', '--plain', PLAIN, '--result', 'record', '--c', '[see] ok', '--done', ...AGENT], AS_DONE);
  refused(e, ['add', 'call the baker', '--plain', PLAIN, '--for', 'owner', '--why', 'the bread', '--done', ...AGENT], /closed only by his words|is the console's/);
  refused(e, ['add', 'call the baker', '--plain', PLAIN, '--for', 'owner', '--why', 'the bread', '--done'], /closed only by his words/);

  const leaf = e.leaf('invoice totals', '[see] the total adds up every line');
  const built = numberOf(e.ok(['add', '--under', `${leaf}.1`, '--done', '--note', 'built before']));
  assert.equal(column(e, built), 'checking', 'declared done, and waits for the proof of its criterion');
  e.ok(['see', String(built), '--note', 'it does', '--words', 'it does']);
  assert.equal(column(e, built), 'done');
  refused(e, ['add', 'a total that was done', '--done', ...WORDS], /holds no text of its own/);
  refused(e, ['add', '--under', `${leaf}.1`, '--done', '--again', ...AGENT], AS_DONE);
}));
