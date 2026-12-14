import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf, skillPart, SCRIPT } from './helpers.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { proposals } from '../lib/moves.mjs';
import { COMMANDS } from '../lib/commands.mjs';

const PLAIN = 'The owner would lose time.';
const offered = (e) => proposals(engineCtx(e.dir, e.env()).board(), { every: true }).flatMap((p) => p.cards.map((c) => c.no));
const listed = (e, ...more) => e.json(['list', 'cards', ...more]).cards.map((c) => c.no);

// four Ready cards, each in its own area, under the one tag the engine takes
function four(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  for (const area of ['a', 'b', 'c', 'd']) e.ok(['add', `card ${area}`, '--plain', PLAIN, '--tag', 'feature:work', '--c', '[see] ok', '--area', area, '--words', 'w']);
}

test('add --priority and move --priority record a whole number from 1 on each card, none clears it, and a requirement or a card that has started refuses it', withEnv({}, (e) => {
  four(e);
  e.ok(['move', '1,2', '--priority', '3']);
  assert.equal(e.json(['show', '1']).priority, 3);
  assert.equal(e.json(['show', '2']).priority, 3);
  assert.match(e.ok(['show', '2']), /^ready · priority 3 · standard/m);
  assert.equal(e.events().filter((x) => x.do === 'card.priority').length, 2);
  e.ok(['move', '1', '--priority', 'none']);
  assert.equal(e.json(['show', '1']).priority, undefined);
  assert.match(e.ok(['show', '1']), /^ready · standard/m);
  e.ok(['add', 'five', '--plain', PLAIN, '--c', '[see] ok', '--priority', '2', '--words', 'w']);
  assert.equal(e.json(['show', '5']).priority, 2);
  for (const bad of [['move', '1', '--priority', '0'], ['move', '1', '--priority', 'high'], ['add', 'six', '--plain', PLAIN, '--priority', '0', '--words', 'w']]) {
    const r = e.run(bad);
    assert.equal(r.code, 2, bad.join(' '));
    assert.match(r.err, /priority is a whole number from 1/, bad.join(' '));
  }
  e.ok(['add', 'a requirement', '--kind', 'requirement', '--words', 'w']);
  const requirement = e.run(['move', '6', '--priority', '1']);
  assert.equal(requirement.code, 1);
  assert.match(requirement.err, /card 6 is a requirement: nobody works one, so it takes no priority/);
  assert.match(e.run(['add', 'seven', '--kind', 'requirement', '--priority', '1', '--plain', PLAIN, '--words', 'w']).err, /a requirement takes no priority/);
  assert.match(e.run(['add', 'eight', '--plain', PLAIN, '--priority', '1', '--done', '--words', 'w']).err, /a card filed done takes no priority/);
  e.ok(['dispatch', '3']);
  assert.match(e.run(['move', '3', '--priority', '1']).err, /card 3 is in work: only a card that has not started takes a priority/);
  e.ok(['done', '4', '--words', 'w']);
  assert.match(e.run(['move', '4', '--priority', '1']).err, /card 4 is done/);
  e.ok(['drop', '2', '--why', 'no', '--words', 'w']);
  assert.match(e.run(['move', '2', '--priority', '1']).err, /card 2 is dropped/);
}));

test('list cards, the batches next proposes and the board page data give the cards with a priority first, from the smallest number, then the rest in the order move sets', withEnv({ git: false }, (e) => {
  four(e);
  assert.deepEqual(offered(e), [1, 2, 3, 4]);
  e.ok(['move', '3', '--priority', '2']);
  e.ok(['move', '4', '--priority', '1']);
  assert.deepEqual(listed(e), [4, 3, 1, 2]);
  assert.deepEqual(e.json(['board']).order, [4, 3, 1, 2]);
  assert.deepEqual(e.json(['board']).columns.ready.map((c) => c.no), [4, 3, 1, 2]);
  assert.deepEqual(offered(e), [4, 3, 1, 2]);
}));

test('before and after refuse two cards of different priority with a try line that sets it, and top and bottom move a card among its column\'s cards of its own priority', withEnv({ git: false }, (e) => {
  four(e);
  e.ok(['move', '1,2', '--priority', '1']);
  assert.deepEqual(listed(e), [1, 2, 3, 4]);
  const before = e.run(['move', '3', '--before', '2']);
  assert.equal(before.code, 1);
  assert.match(before.err, /card 3 has no priority and card 2 has priority 1/);
  assert.match(before.err, /move 3 --priority 1/);
  const after = e.run(['move', '2', '--after', '3']);
  assert.equal(after.code, 1);
  assert.match(after.err, /move 2 --priority none/);
  assert.deepEqual(listed(e), [1, 2, 3, 4], 'a refused move changes nothing');
  assert.match(e.ok(['move', '4', '--top']), /^4 is 3 of 4 in ready · 3 of 4 in the whole order$/m);
  assert.deepEqual(listed(e), [1, 2, 4, 3]);
  assert.match(e.ok(['move', '1', '--bottom']), /^1 is 2 of 4 in ready · 2 of 4 in the whole order$/m);
  assert.deepEqual(listed(e), [2, 1, 4, 3]);
}));

test('a fix the tool files for a check red on the target stands before every card with a priority, and no command places it', withEnv({}, (e) => {
  standingProbe(e);
  git(e.dir, 'rm', '-q', 'a.txt');
  git(e.dir, 'commit', '-q', '-m', 'someone takes a out of main');
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  landCard(e, 2, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '2: menu'));
  assert.equal(e.json(['show', '3']).kind, 'defect');
  assert.equal(e.json(['show', '3']).priority, 0);
  e.ok(['add', 'four', '--plain', PLAIN, '--c', '[see] ok', '--area', 'x', '--priority', '1', '--words', 'w']);
  e.ok(['add', 'five', '--plain', PLAIN, '--c', '[see] ok', '--area', 'y', '--priority', '2', '--words', 'w']);
  assert.deepEqual(listed(e, '--column', 'ready'), [3, 4, 5]);
  for (const args of [['move', '3', '--before', '4'], ['move', '4', '--before', '3'], ['move', '4', '--after', '3'], ['move', '3', '--top'], ['move', '3', '--bottom'], ['move', '3', '--priority', '1'], ['move', '3', '--priority', 'none']]) {
    const r = e.run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /card 3 is a fix the tool filed for a red check/, args.join(' '));
  }
  e.ok(['add', 'six', '--plain', PLAIN, '--c', '[see] ok', '--area', 'z', '--top', '--priority', '1', '--words', 'w']);
  assert.deepEqual(listed(e, '--column', 'ready'), [3, 6, 4, 5]);
}));

test('show and list cards print a card\'s priority, and the answer that sets one on a card waiting for a later open card names that card and the line that gives it the same priority', withEnv({ git: false }, (e) => {
  four(e);
  e.ok(['edit', '4', '--after', '2', '--words', 'w']);
  const out = e.ok(['move', '4', '--priority', '1']);
  assert.match(out, /^4 has priority 1 · \d+ of 4 in the whole order$/m);
  assert.match(out, /^card 4 waits for card 2, which has no priority: .*move 2 --priority 1$/m);
  assert.match(e.ok(['show', '4']), /^ready · priority 1 · standard/m);
  assert.match(e.ok(['list', 'cards']), /^4 · card d +\[priority 1 · /m);
  const added = e.ok(['add', 'five', '--plain', PLAIN, '--c', '[see] ok', '--tag', 'feature:work', '--after', '1', '--priority', '2', '--words', 'w']);
  assert.match(added, /^card 5 waits for card 1, which has no priority: .*move 1 --priority 2$/m);
}));

test('the engine starts Ready cards with a priority from the smallest number, each before every card without one, and cards that share a number keep the order move sets', withEnv({ git: false }, (e) => {
  four(e);
  e.ok(['move', '3', '--priority', '2']);
  e.ok(['move', '2', '--priority', '1']);
  e.ok(['move', '4', '--priority', '1']);
  assert.deepEqual(offered(e), [2, 4, 3, 1]);
  e.ok(['move', '4', '--top']);
  assert.deepEqual(offered(e), [4, 2, 3, 1]);
  e.ok(['move', '4', '--priority', '1']);
  assert.deepEqual(offered(e), [4, 2, 3, 1], 'a card that already has the number keeps its place');
  e.ok(['move', '1', '--priority', '1']);
  assert.deepEqual(offered(e), [4, 2, 1, 3], 'a card that takes a number joins the back of the cards that have it');
}));

test('the skill names the priority in its model, and The commands gives add and move the flag', () => {
  const skill = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', 'SKILL.md'), 'utf8');
  assert.match(skill, /^- \*\*Priority\.\*\* A whole number on a card not yet started: cards with one start from the smallest, before every card without one \(`move --priority`\)\./m);
  const part = skillPart('The commands');
  for (const name of ['add', 'move']) {
    const at = part.indexOf(`\n#### \`${name}\`\n`);
    const next = part.indexOf('\n#### ', at + 1);
    assert.ok(at >= 0, name);
    assert.match(part.slice(at, next), /`--priority/, name);
  }
});

test('edit --priority records the priority as move --priority does, alone or with other fields, and none clears it', withEnv({ git: false }, (e) => {
  four(e);
  assert.match(e.ok(['edit', '1', '--priority', '2']), /^1 edited: priority · /m);
  assert.equal(e.json(['show', '1']).priority, 2);
  assert.match(e.ok(['show', '1']), /^ready · priority 2 · standard/m);
  assert.equal(e.events().filter((x) => x.do === 'card.priority').length, 1);
  assert.match(e.ok(['edit', '2', '--title', 'card b, renamed', '--priority', '1']), /^2 edited: title, priority · /m);
  assert.equal(e.json(['show', '2']).title, 'card b, renamed');
  assert.match(e.ok(['show', '2']), /^ready · priority 1 · standard/m);
  assert.deepEqual(listed(e), [2, 1, 3, 4]);
  e.ok(['edit', '2', '--priority', 'none']);
  assert.equal(e.json(['show', '2']).priority, undefined);
  assert.deepEqual(listed(e), [1, 3, 4, 2], 'clearing a number sends the card to the back of the cards without one');
  e.ok(['edit', '3', '--priority', '2']);
  e.ok(['edit', '4', '--priority', '2']);
  assert.deepEqual(listed(e), [1, 3, 4, 2], 'a card that takes a number joins the back of the cards that have it');
}));

test('edit refuses --priority with the refusals move gives, and records nothing of the call, other fields included', withEnv({}, (e) => {
  four(e);
  e.ok(['add', 'a requirement', '--kind', 'requirement', '--words', 'w']);
  const requirement = e.run(['edit', '5', '--priority', '1']);
  assert.equal(requirement.code, 1);
  assert.match(requirement.err, /card 5 is a requirement: nobody works one, so it takes no priority/);
  assert.match(e.run(['edit', '1', '--kind', 'requirement', '--priority', '1']).err, /card 1 is a requirement: nobody works one/);
  e.ok(['dispatch', '3']);
  assert.match(e.run(['edit', '3', '--title', 'renamed', '--priority', '1']).err, /card 3 is in work: only a card that has not started takes a priority/);
  e.ok(['done', '4', '--words', 'w']);
  assert.match(e.run(['edit', '4', '--priority', '1']).err, /card 4 is done/);
  e.ok(['drop', '2', '--why', 'no', '--words', 'w']);
  assert.match(e.run(['edit', '2', '--priority', '1']).err, /card 2 is dropped/);
  const events = e.events().length;
  for (const bad of [['edit', '1', '--title', 'renamed', '--priority', '0'], ['edit', '1', '--title', 'renamed', '--priority', 'high']]) {
    const r = e.run(bad);
    assert.equal(r.code, 2, bad.join(' '));
    assert.match(r.err, /priority is a whole number from 1/, bad.join(' '));
  }
  assert.match(e.run(['edit', '1,2', '--priority', '3']).err, /the edit of 2 cards takes no priority/);
  assert.equal(e.json(['show', '1']).title, 'card a', 'a refused edit changes nothing');
  assert.match(e.ok(['show', '1']), /^ready · standard/m);
  assert.equal(e.events().length, events, 'a refused edit records nothing');
}));

test('the commands gives edit the --priority flag in the same words as move', () => {
  const part = skillPart('The commands');
  const entry = (name) => {
    const at = part.indexOf(`\n#### \`${name}\`\n`);
    return part.slice(at, part.indexOf('\n#### ', at + 1));
  };
  for (const name of ['move', 'edit']) {
    assert.match(COMMANDS[name].usage, /--priority <n>\|none/, name);
    assert.match(entry(name), /^- `--priority <n>\|none`: /m, name);
  }
});

// the fix the tool files for a check that goes red on the target, as the test of the gates files it
function okCheck(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
}

// card 1 lands a.txt with P1 guarding it, so P1 stands on main
function standingProbe(e) {
  okCheck(e);
  e.ok(['set', 'probes.when', 'landing', '--words', 'w']);
  const probes = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(probes, { recursive: true });
  fs.writeFileSync(path.join(probes, 'has-a.mjs'), "import fs from 'node:fs';\nprocess.exit(fs.existsSync('a.txt') ? 0 : 1);\n");
  e.ok(['add', 'make a', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['probe', '1', 'node {probes}/x/has-a.mjs']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at .* · probes 1\/1 · /m);
}

function landCard(e, no, change) {
  const out = e.ok(['dispatch', String(no)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  change(wtOf(out));
  return e.run(['report', batch, '--done', 'all'], { cwd: wtOf(out) }).all;
}
