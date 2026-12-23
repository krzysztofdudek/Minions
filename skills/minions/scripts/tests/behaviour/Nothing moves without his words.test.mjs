import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { COMMANDS } from '../../lib/commands.mjs';

const WHY = ['--why', 'not now'];
const WORDS = ['--words', 'do that'];
const agent = { env: { MINIONS_BY: 'w9' } };
const TAGS = ['held', 'under', 'his', 'spare', 'shelf', 'work'];

// the things of one board by what the session that leads it may do to each without his words: nothing, or only drop it
function board(e) {
  e.board('a shop');
  const top = e.leaf('it is safe', '[see] nobody sees it');
  for (const tag of TAGS) e.ok(['tag', tag, '--title', tag, ...WORDS]);
  e.ok(['tag', 'under', '--parent', 'held', ...WORDS]);
  const card = (title, more) => e.card(title, '[see] it is', more);
  const matter = (title, more) => e.matter(title, ['--result', 'record', '--c', '[see] ok', ...more]);
  const filed = (args) => Number(e.ok(['add', ...args], agent).match(/^(\d+) /m)[1]);
  const things = {
    'an accepted card': { no: card('it is quick', ['--tag', 'work']), mayDrop: true },
    'a matter he ordered': { no: matter('write to them', ['--tag', 'work']) },
    'a finding of an agent': { no: filed(['tell them', '--plain', 'The owner meets this.', '--result', 'record', '--c', '[see] ok', '--tag', 'spare']) },
    'a card his words put away': { no: card('it is small', []) },
    'a card his words dropped': { no: card('it is new', []) },
    'a card in a tag his words put away': { no: card('it is old', ['--tag', 'his']) },
    'a card under a tag under one his words put away': { no: card('it is red', ['--tag', 'under']) },
  };
  e.ok(['defer', String(things['a card his words put away'].no), ...WHY, ...WORDS]);
  e.ok(['drop', String(things['a card his words dropped'].no), ...WHY, ...WORDS]);
  e.ok(['tag', 'his', '--park', ...WORDS]);
  e.ok(['tag', 'held', '--park', ...WORDS]);
  e.ok(['tag', 'shelf', '--park']);
  const proposal = e.ok(['prune', String(top), 'on a phone', '--why', 'nobody does'], agent).match(/\bX\d+\b/)[0];
  return { things, proposal };
}

const eachCard = (things, make) => Object.values(things).map(({ no }) => make(String(no)));
const eachTag = (make) => TAGS.map(make);

// every command of the tool that can put away, drop or bring back, in every form of it
const WALKS = {
  drop: ({ things }) => eachCard(things, (no) => ['drop', no, ...WHY]),
  defer: ({ things }) => eachCard(things, (no) => ['defer', no, ...WHY]),
  reopen: ({ things }) => eachCard(things, (no) => ['reopen', no, ...WHY]),
  mark: ({ things }) => ['open', 'deferred', 'dropped', 'deferred', 'open'].flatMap((state) => eachCard(things, (no) => ['mark', no, state, ...WHY])),
  edit: ({ things }) => ['shelf', 'work', 'his'].flatMap((tag) => eachCard(things, (no) => ['edit', no, '--tag', tag])),
  accept: ({ things }) => eachCard(things, (no) => ['accept', no]),
  tag: () => [
    ...['--park', '--unpark', '--reopen', '--park', '--unpark', '--unparent', '--close', '--reopen'].flatMap((flag) => eachTag((tag) => ['tag', tag, flag])),
    ...eachTag((tag) => ['tag', tag, '--parent', 'shelf']),
    ...eachTag((tag) => ['tag', tag, '--parent', 'work']),
  ],
  prune: ({ proposal }) => [['prune', 'drop', proposal, ...WHY]],
};

// the commands that put nothing away and bring nothing back; a command the tool gains stands in neither list until somebody says which it is
const LEAVES_ALONE = `init set mode config goal repo reach engine add pick move probe exhibit decide change requirements source trace outside impact home sift quote overturn
  ask answer withdraw later done carry see form retire tick return renumber sync share owed duties duty fine stop pause start resume next show rules list plan watch owner
  filed health stats pace release gate board dispatch brief ended takeover cancel tidy run runs log report land keep pr visit scrub revert review verdict drift doubt close
  doctor hub runner _engine use hook help`.split(/\s+/);

const place = (e, no) => {
  const column = e.thing(String(no)).column;
  return ['parked', 'dropped'].includes(column) ? column : 'in';
};

test('no command of the tool is left out of the walk of what puts away, drops and brings back', () => {
  assert.deepEqual([...Object.keys(WALKS), ...LEAVES_ALONE].sort(), Object.keys(COMMANDS).sort());
});

for (const [command, acts] of Object.entries(WALKS)) {
  test(`${command}: no act without his words changes the state of a thing that needs them`, withEnv({}, (e) => {
    const made = board(e);
    const was = Object.entries(made.things).map(([name, x]) => ({ name, ...x, place: place(e, x.no) }));
    for (const args of acts(made)) {
      if (!e.wrote(() => e.run(args))) continue;
      for (const x of was) {
        const now = place(e, x.no);
        if (now !== x.place) assert.ok(x.mayDrop && now === 'dropped', `${args.join(' ')} moved ${x.name} from ${x.place} to ${now}`);
      }
      assert.ok(command === 'prune' ? e.thing(made.proposal).proposed : true, `${args.join(' ')} dropped the proposal`);
    }
  }));
}
