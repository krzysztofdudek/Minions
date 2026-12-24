import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitFile, withEnv, wtOf } from '../board.mjs';

const LEAD = { env: { MINIONS_BY: 'lead' } };

// every card finishes by another way in, and one is dropped
function finished(e) {
  e.board('the goal', e.passing());
  const leaf = e.leaf('the product works', ['[run] the product works', '[run] the product opens', '[run] the product closes', '[run] the product stays']);
  e.ok(['decide', 'matters in area b go in by themselves', '--scope', 'area:b', '--accepts', 'area:b', '--words', 'go']);
  const added = (args, opts) => Number(e.ok(['add', ...args], opts).match(/^(\d+) /m)[1]);
  const matter = (title, args, opts) => added([title, '--plain', 'The door is blue.', '--why', 'it is grey', '--result', 'record', ...args], opts);
  const own = added(['--under', `${leaf}.1`, '--area', 'a', '--tag', 'release:1.0.0', '--class', 'routine', '--words', 'go']);
  const under = added(['--under', `${leaf}.2`, '--area', 'b'], LEAD);
  const ruled = matter('paint the door', ['--area', 'b', '--tag', 'door', '--difficulty', 'hard'], LEAD);
  const byHim = matter('paint the gate', ['--area', 'c', '--class', 'routine'], LEAD);
  e.ok(['accept', String(byHim), '--words', 'yes, the gate']);
  const gone = added(['--under', `${leaf}.3`, '--area', 'd', '--words', 'go']);
  e.ok(['drop', String(gone), '--why', 'no more', '--words', 'drop it']);
  const found = added(['--under', `${leaf}.4`, '--area', 'b'], { env: { MINIONS_BY: 'w9' } });
  e.ok(['move', String(found), '--top']);
  e.ok(['move', String(byHim), '--priority', '2']);
  for (const no of [own, under, found]) {
    const out = e.ok(['dispatch', String(no)]);
    const label = out.match(/^(B\d+) open/m)[1];
    commitFile(wtOf(out), `page${no}.txt`, 'here\n', `the page ${no}`);
    e.ok(['report', label, '--done', 'all'], { cwd: wtOf(out) });
  }
  for (const no of [ruled, byHim]) e.ok(['done', String(no), '--note', 'painted']);
  return { own, under, ruled, byHim, gone, found };
}

// what each command says of the finished cards, by the numbers they got
const SAID = [
  [['list', 'cards'], `6 · paint the gate   [priority 2 · routine · area c] · done
1 · the product   [standard (default) · requirement] · delivered: by the requirements under it on DATE at HASH · holds 1 agreed requirement: 1 delivered
2 · the product works   [standard (default) · requirement] · delivered: its own criteria proven on the target on DATE at HASH · 3 cards came from it, all done
8 · the product works (criterion 4)   [standard (default) · area b] · done
3 · the product works (criterion 1)   [routine · area a · release:1.0.0] · done
4 · the product works (criterion 2)   [standard (default) · area b] · done
5 · paint the door   [standard (default) · hard · area b · door] · done
7 · the product works (criterion 3)   [standard (default) · area d] · dropped`],
  [['list', 'cards', '--area', 'b'], `8 · the product works (criterion 4)   [standard (default) · area b] · done
4 · the product works (criterion 2)   [standard (default) · area b] · done
5 · paint the door   [standard (default) · hard · area b · door] · done`],
  [['list', 'cards', '--tag', 'door'], '5 · paint the door   [standard (default) · hard · area b · door] · done'],
  [['list', 'cards', '--column', 'done'], `6 · paint the gate   [priority 2 · routine · area c] · done
8 · the product works (criterion 4)   [standard (default) · area b] · done
3 · the product works (criterion 1)   [routine · area a · release:1.0.0] · done
4 · the product works (criterion 2)   [standard (default) · area b] · done
5 · paint the door   [standard (default) · hard · area b · door] · done`],
  [['list', 'areas'], `a · 1 done · no batch open
b · 3 done · no batch open
c · 1 done · no batch open
d · 1 dropped · no batch open`],
  [['list', 'tags'], `release:
  release:1.0.0 · open · 1 done
no family:
  door · open · 1 done`],
  [['show', 'D1'], `D1 (owner: "go") [area b]: matters in area b go in by themselves
in force · reaches every brief holding area b or an area under it · accepts area:b
built under it: B2 (landed) B3 (landed)
let in 2 cards:
  5 · paint the door   [hard · area b · door] (done)
  8 · the product works (criterion 4)   [area b] (done)`],
  [['show', 'door'], `door 1/1 · open
cards:
  5 · paint the door   [hard · area b · door] (done)`],
  [['show', 'release:1.0.0'], `release:1.0.0 1/1 · open
cards:
  3 · the product works (criterion 1)   [routine · area a · release:1.0.0] (done)`],
];
const LINES = [
  [['health', 'let_in'], 'cards let in without the owner: 2 (under 1, decision 1)'],
  [['stats'], 'cards: delivered 2 · done 5 · dropped 1 | requirement 2 · task 6'],
  [['show', '2'], 'came from it: 3 the product works (criterion 1) (done) · 4 the product works (criterion 2) (done) · 7 the product works (criterion 3) (dropped) · 8 the product works (criterion 4) (done)'],
  [['release', '1.0.0'], '  2 · added · the product works · by 3 4 8'],
];

const bare = (text) => text.trim().replace(/\d{4}-\d{2}-\d{2}/g, 'DATE').replace(/\b[0-9a-f]{7,40}\b/g, 'HASH');

test('a card that ended reads in every list, in health, in the statistics, in a rule, a tag and a requirement with its number, its title, its labels and how it ended', withEnv({}, (e) => {
  const { own, under, ruled, byHim, gone, found } = finished(e);
  assert.deepEqual([own, under, ruled, byHim, gone, found], [3, 4, 5, 6, 7, 8]);
  for (const [args, text] of SAID) assert.equal(bare(e.ok(args)), text, `minions ${args.join(' ')}`);
  for (const [args, line] of LINES) assert.ok(e.ok(args).split("\n").includes(line), `minions ${args.join(" ")}\n${e.ok(args)}`);
}));
