import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, probeScript, commitFile, git } from '../helpers.mjs';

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

function land(e, card, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `work of card ${card}\n`, `work of ${file}`);
  e.ok(['land', '--here', String(card), '--since', start]);
}

// 2 is proven by a look, 3 by a command, 4 by a named test and 5 by the owner's tick; 6 is not named by the card. One landing of card 7 brings the export.
function board(e) {
  owner(e, ['init', 'a shop', '--check', `fast=${script(e, 'suite.mjs', SUITE)}`]);
  owner(e, ['set', 'checks.fast.outcomes', 'junit out/junit.xml']);
  owner(e, ['set', 'checks.fast.only', `${script(e, 'suite.mjs', SUITE)} {tests}`]);
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  for (const [title, c] of [['the list exports', '[see] a file comes out'], ['the export is a file', '[run] export.txt is there'], ['the export is tested', '[run] the export passes'], ['the export pleases him', '[owner] he likes the file'], ['the list opens', '[see] the list opens']]) {
    owner(e, ['add', title, '--kind', 'requirement', '--from', '1', '--plain', `${title}.`, '--c', c]);
  }
  owner(e, ['add', '--under', '2.1', '--under', '3.1', '--under', '4.1', '--under', '5.1']);
  land(e, 7, 'export.txt');
  prove(e);
  e.ok(['probe', '3', probeScript(e, 'export.test.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('export.txt') ? 0 : 1);\n"), '--criterion', '1']);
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

  land(e, 7, 'export.txt');
  assert.equal(column(e, 2), 'agreed', 'the look given before the revert was at other code');
  prove(e);
  e.ok(['run', 'fast']);
  e.run(['gate']);
  assert.deepEqual([2, 3, 4, 5].map((no) => column(e, no)), Array(4).fill('delivered'));
}));

test('a criterion that a card the owner returned names reads not met until that card lands again, whatever its results say', withEnv({}, (e) => {
  board(e);
  owner(e, ['return', '7']);
  e.ok(['run', 'fast']);
  see(e, 2);
  assert.deepEqual([2, 3, 4, 5].map((no) => [column(e, no), met(e, no)]), Array(4).fill(['agreed', '0 of 1']));
  assert.match(e.ok(['show', '4']), /^ {2}1\. pending: \[run\] the export passes: not met until card 7, which the owner returned, lands again$/m);
  assert.equal(column(e, 6), 'delivered');

  land(e, 7, 'export-2.txt');
  prove(e);
  e.ok(['run', 'fast']);
  e.run(['gate']);
  assert.deepEqual([2, 3, 4, 5].map((no) => column(e, no)), Array(4).fill('delivered'));
}));
