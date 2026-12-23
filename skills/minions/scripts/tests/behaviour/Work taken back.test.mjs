import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { script, commitFile, git } from '../helpers.mjs';

const words = ['--words', 'yes'];
const owner = (e, args) => e.ok([...args, ...words]);
const column = (e, no) => e.json(['show', String(no)]).column;
const met = (e, no) => e.ok(['show', String(no)]).match(/^met on the target: (\d+ of \d+)/m)[1];
const see = (e, no) => e.ok(['see', String(no), '--note', 'a file comes out', '--by', 'tester']);

// a suite that says the export passes while export.txt is there
const SUITE = `import fs from 'node:fs';
const cases = ['other', ...(fs.existsSync('export.txt') ? ['export'] : [])];
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((n) => '<testcase classname="s" name="' + n + '"/>').join('') + '</testsuite>');
`;

function land(e, cards, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `work of card ${cards}\n`, `work of ${file}`);
  e.ok(['land', '--here', String(cards), '--since', start]);
}

// cards 7 and 8 land together, so what the owner does to the one he does to both
const both = (e, [move, ...rest]) => { for (const no of ['7', '8']) owner(e, [move, no, ...rest]); };

// 2 is proven by a look, 3 by the result of a check itself, 4 by a named test and 5 by the owner's tick; 6 is not named by the card. One landing of cards 7 and 8 brings the export.
function board(e) {
  owner(e, ['init', 'a shop', '--check', `fast=${script(e, 'suite.mjs', SUITE)}`, '--check', `file=${script(e, 'file.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('export.txt') ? 0 : 1);\n")}`]);
  owner(e, ['set', 'checks.fast.outcomes', 'junit out/junit.xml']);
  owner(e, ['set', 'checks.fast.only', `${script(e, 'suite.mjs', SUITE)} {tests}`]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  for (const [title, c] of [['the list exports', '[see] a file comes out'], ['the export is a file', '[run] export.txt is there'], ['the export is tested', '[run] the export passes'], ['the export pleases him', '[owner] he likes the file'], ['the list opens', '[see] the list opens']]) {
    owner(e, ['add', title, '--kind', 'requirement', '--from', '1', '--plain', `${title}.`, '--c', c]);
  }
  owner(e, ['add', '--under', '2.1', '--under', '4.1']);
  owner(e, ['add', '--under', '3.1', '--under', '5.1']);
  land(e, '7,8', 'export.txt');
  prove(e);
  e.ok(['probe', '3', '--test', 'file', '--criterion', '1']);
  e.ok(['run', 'file']);
  e.ok(['probe', '4', '--test', 'export', '--criterion', '1']);
  see(e, 6);
  assert.deepEqual([2, 3, 4, 5, 6].map((no) => column(e, no)), Array(5).fill('delivered'));
}

function prove(e) {
  see(e, 2);
  owner(e, ['tick', '5']);
}

const inForce = (e) => e.json(['release', '0.1.0']).leaves.map((x) => x.no);

test('a criterion a card brought the code to reads not met once its landing is reverted, whatever proved it before, and a proof given after the card landed again meets it', withEnv({}, (e) => {
  board(e);
  assert.deepEqual(inForce(e), [2, 3, 4, 5]);
  owner(e, ['revert', 'B1', '--why', 'not this way']);
  assert.deepEqual([2, 3, 4, 5].map((no) => [column(e, no), met(e, no)]), Array(4).fill(['agreed', '0 of 1']));
  assert.equal(column(e, 6), 'delivered', 'a criterion the card did not name keeps its proof');
  assert.deepEqual(inForce(e), [], 'the text of work that was taken back is not in force');
  e.run(['gate']);
  assert.equal(column(e, 3), 'agreed', 'a gate at the code without the work proves nothing');

  land(e, '7,8', 'export.txt');
  assert.equal(column(e, 2), 'agreed', 'the look given before the revert was at other code');
  prove(e);
  e.ok(['run', 'fast']);
  e.run(['gate']);
  assert.deepEqual([2, 3, 4, 5].map((no) => column(e, no)), Array(4).fill('delivered'));
}));

test('a criterion that a card the owner returned names reads not met until that card lands again, whatever its results say', withEnv({}, (e) => {
  board(e);
  both(e, ['return']);
  e.ok(['run', 'fast']);
  see(e, 2);
  assert.deepEqual([2, 3, 4, 5].map((no) => [column(e, no), met(e, no)]), Array(4).fill(['agreed', '0 of 1']));
  assert.match(e.ok(['show', '4']), /^ {2}1\. pending: \[run\] the export passes: not met until card 7, which the owner returned, lands again$/m);
  assert.equal(column(e, 6), 'delivered');

  land(e, '7,8', 'export-2.txt');
  assert.deepEqual([2, 5].map((no) => column(e, no)), Array(2).fill('agreed'), 'a look and a tick given before it landed again were at the work he returned');
  assert.deepEqual([3, 4].map((no) => column(e, no)), Array(2).fill('delivered'), 'the new landing ran the checks its card names, at the new code');
  prove(e);
  e.ok(['run', 'fast']);
  e.run(['gate']);
  assert.deepEqual([2, 3, 4, 5].map((no) => column(e, no)), Array(4).fill('delivered'));
}));

test('a returned card that is put away keeps its criteria not met, and once it is dropped a proof given after that meets them', withEnv({}, (e) => {
  board(e);
  both(e, ['return']);
  both(e, ['defer', '--why', 'later']);
  see(e, 2);
  e.ok(['run', 'fast']);
  assert.deepEqual([2, 4].map((no) => column(e, no)), ['agreed', 'agreed'], 'put away, it has not landed again');
  both(e, ['drop', '--why', 'he takes it as it is']);
  assert.deepEqual([2, 4].map((no) => column(e, no)), ['agreed', 'agreed'], 'what was given before he dropped it was at the work he returned');
  see(e, 2);
  e.ok(['run', 'fast']);
  assert.deepEqual([2, 4].map((no) => column(e, no)), ['delivered', 'delivered']);
  both(e, ['reopen', '--why', 'not as it is after all']);
  assert.deepEqual([2, 4].map((no) => column(e, no)), ['agreed', 'agreed'], 'open again, it waits for its landing again');
}));

test('a revert of the landing that mended a returned card brings back what the owner returned: its criteria read not met until it lands once more', withEnv({}, (e) => {
  board(e);
  both(e, ['return']);
  land(e, '7,8', 'export-2.txt');
  prove(e);
  assert.deepEqual([2, 4, 5].map((no) => column(e, no)), Array(3).fill('delivered'));
  owner(e, ['revert', 'B2', '--why', 'worse']);
  prove(e);
  e.ok(['run', 'fast']);
  assert.deepEqual([2, 4, 5].map((no) => column(e, no)), Array(3).fill('agreed'), 'export.txt, which he returned, is what the target holds');
  assert.match(e.ok(['show', '2']), /not met until card 7, which the owner returned, lands again/);
}));

test('a card declared done with no landing and returned holds its criteria the same way', withEnv({}, (e) => {
  board(e);
  owner(e, ['add', '--under', '6.1']);
  e.ok(['done', '9', '--note', 'by hand']);
  owner(e, ['return', '9']);
  see(e, 6);
  assert.equal(column(e, 6), 'agreed');
  e.ok(['done', '9', '--note', 'by hand again']);
  assert.equal(column(e, 6), 'agreed');
  see(e, 6);
  assert.equal(column(e, 6), 'delivered');
}));

test('a look at a card whose work was taken back counts for the requirement only once it was given to the new work', withEnv({}, (e) => {
  board(e);
  owner(e, ['revert', 'B1', '--why', 'not this way']);
  see(e, 7);
  land(e, '7,8', 'export.txt');
  assert.equal(column(e, 2), 'agreed');
  see(e, 7);
  assert.equal(column(e, 2), 'delivered');
}));

// 9 and 10 build a change that adds a criterion each to 6; done and not landed, so a return is what takes their work back
function change(e) {
  for (let i = 0; i < 2; i++) owner(e, ['add', '--under', '6.1', '--again']);
  owner(e, ['edit', '6', '--add-c', '[see] the list closes', '--add-c', '[see] the list prints', '--with', '9', '--with', '10']);
  e.ok(['edit', '9', '--under', '6.2']);
  e.ok(['edit', '10', '--under', '6.3']);
}
const state = (e) => e.json(['show', 'C1']).state;

test('a change on its way waits again for a landed card that is returned or reverted, for one put away and for one reopened', withEnv({}, (e) => {
  board(e);
  change(e);
  e.ok(['done', '9', '--note', 'closed']);
  owner(e, ['return', '9']);
  e.ok(['done', '10', '--note', 'printed']);
  assert.match(e.ok(['show', 'C1']), /^on its way: 1 of 2 cards landed \(waits for 9\)$/m);
  owner(e, ['defer', '9', '--why', 'later']);
  assert.match(e.ok(['show', 'C1']), /^on its way: 1 of 2 cards landed \(waits for 9\)$/m);
  owner(e, ['reopen', '9', '--why', 'now']);
  land(e, 9, 'close.txt');
  assert.equal(state(e), 'in force');
  assert.equal(column(e, 6), 'agreed');
}));

test('a change in force stays in force when the owner returns a card of it, whose criterion reads not met until it lands again', withEnv({}, (e) => {
  board(e);
  change(e);
  for (const no of [9, 10]) e.ok(['done', String(no), '--note', 'built']);
  see(e, 6);
  assert.equal(column(e, 6), 'delivered');
  owner(e, ['return', '10']);
  see(e, 6);
  assert.equal(state(e), 'in force');
  assert.equal(met(e, 6), '2 of 3');
}));

test('a new requirement whose card was reverted and dropped comes into force once its criterion is proven at code that holds the revert', withEnv({}, (e) => {
  board(e);
  owner(e, ['add', '--under', '6.1', '--again']);
  owner(e, ['add', '--under', '6.1', '--again']);
  owner(e, ['add', 'the list is tested', '--kind', 'requirement', '--from', '1', '--plain', 'The list is tested.', '--c', '[run] other works', '--c', '[see] the list is there', '--with', '9', '--with', '10']);
  e.ok(['edit', '9', '--under', '11.1']);
  e.ok(['edit', '10', '--under', '11.2']);
  e.ok(['probe', '11', '--test', 'other', '--criterion', '1']);
  land(e, 9, 'other.txt');
  owner(e, ['revert', 'B2', '--why', 'not needed']);
  owner(e, ['drop', '9', '--why', 'the product does it']);
  e.ok(['done', '10', '--note', 'there']);
  assert.equal(state(e), 'on its way', 'the green before the revert was at other code');
  commitFile(e.dir, 'hand.txt', 'by hand\n', 'a commit by hand');
  e.ok(['run', 'fast']);
  assert.equal(state(e), 'in force');
}));
