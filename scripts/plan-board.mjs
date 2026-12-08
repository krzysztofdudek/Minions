// Fills an empty board for the page check of the screen Plan: 300 cards not done under 12 tags of the family
// release (23 the owner filed and 2 ideas in each; each card also under the epic paper or mail, a few under both, the
// last nine under none), a requirement with cards cut from it, waits inside and across
// groups, cards with two releases, ideas and one in consideration, a card in work, cards with no release, done
// cards, a card put away and a dropped one. Then the owner marks it all seen, and in release 0.5 a card is filed, one
// reworded, one moved up, one dropped and an idea accepted, so the plan has its marks of what changed.
// Release r holds the cards (r - 1) * 23 + 1 to r * 23 and two of the ideas filed after them.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [root] = process.argv.slice(2);
if (!root) { console.error('usage: node scripts/plan-board.mjs <root of a board made with init>'); process.exit(2); }
const cli = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'skills', 'minions', 'scripts', 'minions.mjs');
const m = (...a) => {
  try {
    return execFileSync('node', [cli, ...a, '--root', root], { stdio: 'pipe' }).toString();
  } catch (e) {
    console.error(`minions ${a.join(' ')}: ${e.stderr}`);
    process.exit(1);
  }
};

const RELEASES = 12;
const OWN = 23;
const WORDS = 'the plan of twelve releases';
const no = (r, i) => (r - 1) * OWN + i;
const own = [];
const links = [];
for (let r = 1; r <= RELEASES; r++) {
  const tag = `release:0.${r}`;
  for (let i = 1; i <= OWN; i++) {
    const card = { title: `Release 0.${r}, step ${i}: the page keeps what the owner typed`, plain: `Step ${i} of release 0.${r}: what the owner typed stays on the page after a reload.`, c: ['[see] it holds'], tags: [tag], area: `area-${(i % 5) + 1}` };
    if (i === 1 && r <= 3) Object.assign(card, { kind: 'requirement', title: `Release 0.${r} agrees what an invoice says`, plain: `Before release 0.${r} we agree what an invoice says.` });
    if (i === 2 && r === 3) Object.assign(card, { kind: 'requirement', title: 'Release 0.3 agrees the paper size', plain: 'We agree the paper size, and nothing is cut from it yet.' });
    if (r <= 3 && i >= 2 && i <= 4 && card.kind !== 'requirement') links.push([no(r, i), '--from', no(r, 1)]);
    if (i === 6) links.push([no(r, i), '--after', no(r, 8)]);
    if (i === 9 && r > 1) links.push([no(r, i), '--after', no(r - 1, 11)]);
    if (i === 10 && r < RELEASES) card.tags = [tag, `release:0.${r + 1}`];
    if (i === 12) card.refs = [`jira:REL-${r}${i}`];
    if (i === 14 && r <= 2) card.refs = ['jira:REL-1', 'jira:REL-2'];
    if (i <= 8) card.tags.push('epic:paper');
    else if (i <= 14) card.tags.push('epic:mail');
    if (i === 13 && r <= 2) card.tags.push('epic:paper');
    own.push(card);
  }
}
for (let i = 1; i <= 6; i++) own.push({ title: `Housekeeping ${i} with no release`, plain: `Housekeeping ${i}: nothing a release waits for.`, c: ['[see] it holds'], area: 'house' });
const house = RELEASES * OWN;
const ideas = [];
for (let r = 1; r <= RELEASES; r++) for (const k of [1, 2]) ideas.push({ title: `Release 0.${r} could also print a copy, idea ${k}`, plain: `An idea for release 0.${r}: a printed copy, take ${k}.`, kind: 'idea', tags: [`release:0.${r}`], area: 'print' });
const done = [];
for (let i = 1; i <= 8; i++) done.push({ title: `Release 0.${(i % 4) + 1} shipped part ${i}`, plain: `Part ${i} is done already.`, tags: [`release:0.${(i % 4) + 1}`], done: true, note: 'register entry' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-board-'));
try {
  const file = (name, cards) => { const f = path.join(tmp, name); fs.writeFileSync(f, JSON.stringify({ cards })); return f; };
  m('add', '--file', file('own.json', own), '--words', WORDS);
  m('add', '--file', file('ideas.json', ideas));
  m('add', '--file', file('done.json', done), '--words', WORDS);
  links.forEach(([card, flag, to]) => m('edit', String(card), flag, String(to), '--words', WORDS));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
for (let r = 1; r <= RELEASES; r++) m('tag', `release:0.${r}`, '--title', `Release 0.${r}: invoices ${r <= 6 ? 'on paper' : 'by e-mail'}`, '--c', `[owner] release 0.${r} reads well`, '--words', `release 0.${r}`);
m('tag', `release:0.${RELEASES}`, '--close', '--words', 'closed early');
m('tick', 'release:0.1', '--words', 'it reads well');
m('decide', 'Release 0.1 keeps the paper size', '--scope', 'tag:release:0.1', '--words', 'keep it');
m('consider', String(house + 7), '--note', 'worth a look');
m('dispatch', String(no(1, 16)), '--bring');
m('mark', String(house + 5), 'deferred', '--why', 'later', '--words', 'later');
m('mark', String(house + 6), 'dropped', '--why', 'not needed', '--words', 'not needed');
const { act } = await import(path.join(path.dirname(cli), 'lib', 'server.mjs'));
const said = await act(root, { do: 'seen' });
if (!said.ok) { console.error(`seen: ${said.said ?? JSON.stringify(said)}`); process.exit(1); }
m('add', 'Release 0.5 prints a summary page', '--plain', 'A summary page comes out with release 0.5.', '--c', '[see] it prints', '--tag', 'release:0.5', '--words', 'add a summary');
m('edit', String(no(5, 8)), '--plain', 'Step 8 of release 0.5: what the owner typed stays after a reload and a restart.', '--words', 'and a restart');
m('move', String(no(5, 20)), '--before', String(no(5, 2)));
m('mark', String(no(5, 18)), 'dropped', '--why', 'not needed', '--words', 'not needed');
m('accept', String(house + 6 + 9), '--words', 'take the copy');
const st = JSON.parse(m('board', '--json'));
const open = st.plan.cards.filter((c) => !['done', 'delivered', 'parked', 'dropped'].includes(c.column) && (c.tags ?? []).some((t) => t.startsWith('release:'))).length;
console.log(`plan board: ${open} cards not done under ${st.plan.tags.filter((t) => t.family === 'release').length} release tags`);
