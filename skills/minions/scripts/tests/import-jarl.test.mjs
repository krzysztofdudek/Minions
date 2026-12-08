import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { withEnv } from './helpers.mjs';

function issue(no, title, { status = 'open', kind = 'gap', key, tags = '', tier = 'standard', priority = 2, after, parent, why = '', what = '' } = {}) {
  return [
    `# ${no} · ${title}`, '',
    `**Status:** ${status}`, `**Kind:** ${kind}`, `**Priority:** ${priority}`, `**Tier:** ${tier}`, `**Key:** ${key}`, `**Tags:** ${tags}`, '**Files:** ',
    ...(after ? [`**After:** ${after}`] : []), ...(parent ? [`**Parent:** ${parent}`] : []), '**Found by:** jarl', '',
    '## What', what, '', '## Why', why, '', '## Acceptance', '[owner] the totals page shows the week · material: a screenshot · check: the sums', '', '## Evidence', '',
  ].join('\n');
}

const KEYS = ['20261102T0901-aaaa', '20261102T0901-bbbb', '20261102T0901-cccc', '20261102T0901-dddd', '20261102T0901-eeee', '20261102T0901-ffff', '20261102T0901-gggg'];

function makeLoop(dir, { format = '4' } = {}) {
  const j = path.join(dir, '.jarl');
  fs.mkdirSync(path.join(j, 'issues'), { recursive: true });
  fs.writeFileSync(path.join(j, 'goal.md'), `# Goal\n\nWeekly totals for a made-up shop.\n\nFormat: ${format}\n`);
  const issues = [
    issue(1, 'Export the weekly totals', { key: KEYS[0], kind: 'gap', tags: 'ABC-7, totals', why: 'The shop cannot close the week.', what: 'A file with the totals of each day.' }),
    issue(2, 'Totals round the wrong way', { key: KEYS[1], kind: 'bug', status: 'in-progress', tags: 'totals', tier: 'strong', priority: 1, after: '1' }),
    issue(3, 'Compare totals with the ledger', { key: KEYS[2], kind: 'research', status: 'open', tier: 'light' }),
    issue(4, 'Totals in a second currency', { key: KEYS[3], kind: 'gap', status: 'dropped' }),
    issue(5, 'Totals by hour', { key: KEYS[4], kind: 'gap', status: 'deferred', tags: 'ABC-9' }),
    issue(6, 'A chart of the week', { key: KEYS[5], kind: 'gap', parent: '1' }),
  ];
  issues.forEach((text, n) => fs.writeFileSync(path.join(j, 'issues', `${n + 1}-issue.md`), text));
  fs.writeFileSync(path.join(j, 'log.md'), [
    '# Log', '',
    '- 2026-11-02 09:00 by jarl · opened · Weekly totals for a made-up shop.',
    `- 2026-11-02 09:01 key ${KEYS[0]} by owner · filed 1 · Export the weekly totals`,
    ...[2, 3, 4, 5, 6].map((n) => `- 2026-11-02 09:01 key ${KEYS[n - 1]} by jarl · filed ${n} · a title`),
    `- 2026-11-02 09:05 key ${KEYS[1]} by jarl · 2 → in-progress · started · branch fix-2 · worker w1`,
    `- 2026-11-02 10:00 key ${KEYS[2]} by jarl · 3 → in-progress · started · worker w2`,
    `- 2026-11-02 11:00 key ${KEYS[2]} by jarl · 003 → done · the totals match the ledger to the cent`,
    `- 2026-11-02 11:10 key ${KEYS[3]} by jarl · 4 → dropped · nobody pays in a second currency`,
    `- 2026-11-02 11:20 key ${KEYS[4]} by jarl · 5 → deferred · after the first release`,
    `- 2026-11-02 11:30 key ${KEYS[5]} by owner · 6 tick · line 1 · by owner · [owner] the chart looks right`,
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(j, 'decisions.md'), [
    '# Decisions', '',
    '## 2026-11-02 · totals-in-euro', 'Totals are shown in euro.', '', 'The owner\'s words: "Everything in euro, please."', '', '**Applies to:** loop', '**By:** owner', '',
    '## 2026-11-02 · round-half-up', 'Totals round half up.', '', '**By:** jarl', '**Superseded by:** round-half-even (2026-11-03)', '',
    '## 2026-11-03 · round-half-even', 'Totals round half to even.', '', 'Made under: totals-in-euro', '', '**Applies to:** role worker or role reviewer', '**By:** jarl', '**Supersedes:** round-half-up', '',
    '## 2026-11-03 · export-first', 'The export goes before the rounding fix.', '', '**Applies to:** issue 1', '**By:** owner', '',
    '## 2026-11-03 · gaps-on-strong', 'Gaps run on strong models.', '', '**Applies to:** kind gap', '**By:** jarl', '',
  ].join('\n'));
  return j;
}

function hashTree(dir) {
  const h = crypto.createHash('sha256');
  const walk = (d) => {
    for (const f of fs.readdirSync(d).sort()) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else h.update(p).update(fs.readFileSync(p));
    }
  };
  walk(dir);
  return h.digest('hex');
}

const card = (e, no) => e.json(['show', String(no)]);
const byTitle = (e, title) => {
  for (let n = 1; ; n++) {
    const c = card(e, n);
    if (c.title === title) return c;
  }
};

test('import jarl takes tags with a family and refuses one with an empty name before anything is recorded', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = makeLoop(path.join(e.base, 'loop'));
  const file = path.join(loop, 'issues', '2-issue.md');
  const text = fs.readFileSync(file, 'utf8');
  const before = e.events().length;
  fs.writeFileSync(file, text.replace('**Tags:** totals', '**Tags:** release:'));
  assert.match(e.run(['import', 'jarl', loop, '--words', 'w']).err, /issue 2 of the loop: "release:" has an empty name: write <family>:<name>; nothing is recorded/);
  assert.equal(e.events().length, before);
  fs.writeFileSync(file, text.replace('**Tags:** totals', '**Tags:** Release:0.3.0'));
  e.ok(['import', 'jarl', loop, '--words', 'w']);
  assert.deepEqual(byTitle(e, 'Totals round the wrong way').tags, ['release:0.3.0']);
}));

test('import jarl refuses a folder with no loop and a loop of another format, and records nothing', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const before = e.events().length;
  const none = e.run(['import', 'jarl', path.join(e.base, 'nothing'), '--dry']);
  assert.equal(none.code, 1);
  assert.match(none.err, /holds no Jarl loop/);
  const old = path.join(e.base, 'old');
  makeLoop(old, { format: '3' });
  const r = e.run(['import', 'jarl', old, '--words', 'take it']);
  assert.equal(r.code, 1);
  assert.match(r.err, /of format 3, and the import reads format 4/);
  const loop = path.join(e.base, 'loop');
  makeLoop(loop);
  const no = e.run(['import', 'jarl', loop]);
  assert.equal(no.code, 1);
  assert.match(no.err, /the owner's: it needs his exact words/);
  assert.equal(e.events().length, before);
}));

test('import jarl --dry prints in numbers what it would file and writes nothing, neither into the loop nor onto the board', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const j = makeLoop(loop);
  const hash = hashTree(j);
  const before = e.events().length;
  const out = e.ok(['import', 'jarl', loop, '--dry', '--kind', 'research=idea', '--ref', 'jira=^ABC-\\d+$']);
  assert.match(out, /6 issues · 5 rulings/);
  assert.match(out, /^would file: 6 cards \(2 agreed by the owner, 1 as an idea, 1 done, 1 dropped, 1 parked\) · 5 decisions · 2 references from tags$/m);
  assert.match(out, /^kinds: bug → defect · gap → task · research → idea$/m);
  assert.match(out, /^reaching nobody, 2 decisions:\n {2}round-half-up: it has no scope\n {2}gaps-on-strong: the board has no scope for kind gap$/m);
  assert.equal(e.events().length, before);
  assert.equal(hashTree(j), hash);
  assert.equal(fs.existsSync(path.join(e.dir, '.minions', 'Jarl import.md')), false);
  const json = e.json(['import', 'jarl', loop, '--dry']);
  assert.deepEqual(json.cards, { filed: 6, agreed: 2, ideas: 1, done: 1, dropped: 1, parked: 1 });
}));

test('import jarl --dry names the kinds that read as analysis, not tasks, and the mapping that files them as requirements; a mapping of its own ends the suggestion', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  makeLoop(loop);
  const out = e.ok(['import', 'jarl', loop, '--dry']);
  assert.match(out, /^kinds: bug → defect · gap → task · research → task$/m);
  assert.match(out, /^kinds that read as analysis, not tasks: gap · to file them as requirements: --kind gap=requirement$/m);
  assert.doesNotMatch(e.ok(['import', 'jarl', loop, '--dry', '--kind', 'gap=requirement']), /read as analysis/);
  assert.doesNotMatch(e.ok(['import', 'jarl', loop, '--dry', '--kind', 'gap=task']), /read as analysis/);
  const filed = e.ok(['import', 'jarl', loop, '--words', 'take my loop over']);
  assert.doesNotMatch(filed, /read as analysis/);
}));

test('each issue becomes a card with its state, its kind by the mapping, its text, tags and references; each ruling a decision; a second run files only what is new', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const j = makeLoop(loop);
  const hash = hashTree(j);
  const out = e.ok(['import', 'jarl', loop, '--kind', 'research=idea,gap=task', '--ref', 'jira=^(ABC-\\d+)$', '--words', 'take my loop over']);
  assert.equal(hashTree(j), hash);
  assert.match(out, /^filed: 6 cards \(2 agreed by the owner, 1 as an idea, 1 done, 1 dropped, 1 parked\) · 5 decisions · 2 references from tags$/m);
  assert.match(out, /^reaching nobody, 2 decisions:\n {2}D2 round-half-up: it has no scope\n {2}D5 gaps-on-strong: the board has no scope for kind gap$/m);

  const exp = byTitle(e, 'Export the weekly totals');
  assert.equal(exp.column, 'ready');
  assert.equal(exp.kind, 'task');
  assert.deepEqual(exp.tags, ['totals']);
  assert.deepEqual(exp.refs, ['jira:ABC-7']);
  assert.equal(exp.why, 'The shop cannot close the week.');
  assert.match(exp.doc, /## What\nA file with the totals of each day\./);
  assert.match(exp.doc, /\*\*Kind:\*\* gap/);
  assert.doesNotMatch(e.ok(['show', String(exp.no)]), /came from outside/);
  const addEvent = (title) => e.events().find((x) => x.do === 'card.add' && x.title === title);
  assert.deepEqual(addEvent(exp.title).criteria, [{ text: 'the totals page shows the week · material: a screenshot · check: the sums', by: 'owner' }]);
  assert.equal(addEvent('Compare totals with the ledger').criteria?.length ?? 0, 0, 'a done card gets none');

  const fix = byTitle(e, 'Totals round the wrong way');
  assert.equal(fix.no, 1, 'priority 1 comes first');
  assert.equal(fix.column, 'ideas');
  assert.equal(fix.kind, 'defect');
  assert.equal(fix.difficulty, 'hard');
  const addOf = (title) => e.events().find((x) => x.do === 'card.add' && x.title === title);
  assert.deepEqual(e.events().find((x) => x.do === 'card.edit' && x.card === addOf(fix.title).id).set.after, [addOf(exp.title).id]);

  const research = byTitle(e, 'Compare totals with the ledger');
  assert.equal(research.column, 'done');
  assert.equal(research.kind, 'idea');
  assert.equal(research.difficulty, 'mechanical');
  const done = e.events().find((x) => x.do === 'card.done');
  assert.equal(done.note, 'the totals match the ledger to the cent');

  const dropped = byTitle(e, 'Totals in a second currency');
  assert.equal(dropped.column, 'dropped');
  assert.equal(e.events().find((x) => x.do === 'card.mark' && x.state === 'dropped').why, 'nobody pays in a second currency');
  const parked = byTitle(e, 'Totals by hour');
  assert.equal(parked.column, 'parked');
  assert.deepEqual(parked.refs, ['jira:ABC-9']);
  assert.deepEqual(parked.tags, []);

  const chart = byTitle(e, 'A chart of the week');
  assert.equal(chart.column, 'ready', 'the owner ticked a line of it');
  assert.deepEqual(chart.links.from, [exp.no]);

  const decisions = e.events().filter((x) => x.do === 'decision');
  const d = Object.fromEntries(decisions.map((x) => [x.text.split('\n')[0], x]));
  const euro = d['Totals are shown in euro.'];
  assert.equal(euro.by, 'owner');
  assert.equal(euro.words, 'Everything in euro, please.');
  assert.deepEqual(euro.scope, ['all']);
  assert.equal(euro.text, 'Totals are shown in euro.');
  const half = d['Totals round half up.'];
  assert.equal(half.by, 'jarl');
  assert.deepEqual(half.scope, ['once']);
  const even = d['Totals round half to even.'];
  assert.deepEqual(even.scope, ['worker', 'reviewer']);
  assert.deepEqual(even.replaces, [half.id]);
  assert.match(even.text, /Made under: totals-in-euro/);
  const first = d['The export goes before the rounding fix.'];
  assert.equal(first.by, 'owner');
  assert.equal(first.words, 'take my loop over');
  const expEv = e.events().find((x) => x.do === 'card.add' && x.title === 'Export the weekly totals');
  assert.deepEqual(first.scope, [`card:${expEv.id}`]);
  const strong = d['Gaps run on strong models.'];
  assert.deepEqual(strong.scope, ['once']);
  assert.match(strong.text, /\(In the Jarl loop it applied to: kind gap\.\)/);
  assert.match(e.ok(['show', 'D2']), /^ended · reaches nobody/m);
  assert.match(e.ok(['show', 'D3']), /^in force · reaches workers and reviewers/m);

  const table = fs.readFileSync(path.join(e.dir, '.minions', 'Jarl import.md'), 'utf8');
  assert.match(table, new RegExp(`^\\| 1 \\| ${KEYS[0]} \\| Export the weekly totals \\| ${exp.no} \\| ready \\| jira:ABC-7 \\|$`, 'm'));
  assert.match(table, /^\| 2026-11-03 · export-first \| D4 \| card:\d+ \|$/m);

  const count = e.events().length;
  const again = e.ok(['import', 'jarl', loop, '--kind', 'research=idea', '--words', 'again']);
  assert.match(again, /^filed: 0 cards · 0 decisions$/m);
  assert.match(again, /^already on the board, left as they are: 6 cards · 5 decisions$/m);
  assert.equal(e.events().length, count);

  fs.writeFileSync(path.join(j, 'issues', '7-issue.md'), issue(7, 'Totals for a month', { key: KEYS[6], kind: 'gap' }));
  fs.appendFileSync(path.join(j, 'log.md'), `- 2026-11-04 09:00 key ${KEYS[6]} by jarl · filed 7 · Totals for a month\n`);
  const third = e.ok(['import', 'jarl', loop, '--words', 'one more']);
  assert.match(third, /^filed: 1 card \(1 as an idea\) · 0 decisions$/m);
  assert.equal(byTitle(e, 'Totals for a month').column, 'ideas');
  assert.match(fs.readFileSync(path.join(e.dir, '.minions', 'Jarl import.md'), 'utf8'), /^\| 7 \| .* \| Totals for a month \| 7 \| ideas \|  \|$/m);
}));

test('a ruling that only settles an issue is no agreement, a rule past its date reaches nobody, and sign-off lines are read under the heading the profile names', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const j = path.join(loop, '.jarl');
  fs.mkdirSync(path.join(j, 'issues'), { recursive: true });
  fs.writeFileSync(path.join(j, 'goal.md'), '# Goal\n\nA shop\n\nFormat: 4\n');
  fs.writeFileSync(path.join(j, 'profile.json'), JSON.stringify({ 'acceptance-heading': 'Done when' }));
  fs.writeFileSync(path.join(j, 'issues', '1-newsletter.md'), [
    '# 1 · A weekly newsletter', '', '**Status:** open', `**Key:** ${KEYS[0]}`, '',
    '## Done when', '- [owner] the letter reads well · material: a draft · check: the tone', '[read] it goes out', '',
  ].join('\n'));
  fs.writeFileSync(path.join(j, 'log.md'), `# Log\n\n- 2026-11-02 09:01 key ${KEYS[0]} by jarl · filed 1 · A weekly newsletter\n`);
  fs.writeFileSync(path.join(j, 'decisions.md'), [
    '# Decisions', '',
    '## 2026-11-02 · no-newsletter', 'We do not send newsletters.', '', '**Applies to:** history', '**Settles:** 1', '**By:** owner', '',
    '## 2026-11-02 · old-freeze', 'No merges.', '', '**Applies to:** loop · until 2020-01-01', '**By:** owner', '',
    '## 2026-11-02 · long-freeze', 'No releases.', '', '**Applies to:** loop · until 2999-01-01', '**By:** owner', '',
  ].join('\n'));
  const out = e.ok(['import', 'jarl', loop, '--words', 'take it']);
  assert.match(out, /D2 old-freeze: it ended on 2020-01-01 in the loop/);
  assert.match(out, /^note: D3 long-freeze: it holds through 2999-01-01, as in the loop, and ends at the start of 2999-01-02$/m);
  assert.equal(card(e, 1).column, 'ideas');
  assert.deepEqual(e.events().find((x) => x.do === 'card.add').criteria, [{ text: 'the letter reads well · material: a draft · check: the tone', by: 'owner' }]);
  assert.match(e.ok(['show', 'D2']), /^in force · reaches nobody \(recorded once\)/m);
  assert.match(e.ok(['show', 'D3']), /^in force · reaches every brief, until 2999-01-02$/m);
}));

function rewrite(e, change) {
  const dir = path.join(e.dir, '.minions', 'events');
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    fs.writeFileSync(file, lines.map((x) => JSON.stringify(change(JSON.parse(x)))).join('\n') + '\n');
  }
}

function shopLoop(dir) {
  const j = path.join(dir, '.jarl');
  fs.mkdirSync(path.join(j, 'issues'), { recursive: true });
  fs.writeFileSync(path.join(j, 'goal.md'), '# Goal\n\nA shop\n\nFormat: 4\n');
  const put = (no, title, opts = {}) => fs.writeFileSync(path.join(j, 'issues', `${no}-issue.md`), issue(no, title, { key: KEYS[no - 1], ...opts }));
  const log = (...lines) => fs.appendFileSync(path.join(j, 'log.md'), lines.map((l) => `- 2026-11-02 09:00 ${l}\n`).join(''));
  const filed = (no, by = 'owner') => log(`key ${KEYS[no - 1]} by ${by} · filed ${no} · a title`);
  const move = (no, to, why = 'because') => log(`key ${KEYS[no - 1]} by jarl · ${no} → ${to} · ${why}`);
  const rulings = (...blocks) => fs.writeFileSync(path.join(j, 'decisions.md'), ['# Decisions', '', ...blocks.flat()].join('\n') + '\n');
  fs.writeFileSync(path.join(j, 'log.md'), '# Log\n\n');
  return { j, put, log, filed, move, rulings };
}

const bring = (e, loop, ...more) => e.ok(['import', 'jarl', loop, ...more, '--words', 'bring it over']);

test('a second import brings over what changed in issues already imported, and keeps what the board changed itself', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const l = shopLoop(loop);
  const titles = ['Gets done', 'Gets dropped', 'Gets retagged', 'Gets reopened', 'Renamed on both sides', 'Newly agreed'];
  const tags = 'ABC-1, totals';
  for (const no of [1, 2, 3, 4, 5]) {
    l.put(no, titles[no - 1], { tags });
    l.filed(no);
  }
  l.put(6, titles[5]);
  l.filed(6, 'jarl');
  l.move(4, 'dropped');
  const ref = ['--ref', 'jira=^(ABC-\\d+)$'];
  bring(e, loop, ...ref);
  assert.equal(card(e, 4).column, 'dropped');
  assert.equal(card(e, 6).column, 'ideas');

  e.ok(['edit', '3', '--tag', 'totals', '--tag', 'mine', '--words', 'also mine']);
  e.ok(['edit', '5', '--title', 'My own name', '--words', 'rename it']);
  l.move(1, 'done', 'it is built');
  l.move(2, 'dropped', 'nobody needs it');
  l.put(3, titles[2], { tags: 'ABC-2, weekly', after: '1', what: 'More to say.' });
  l.move(4, 'open', 'wanted after all');
  l.put(5, 'The name in the loop', { tags });
  l.log(`key ${KEYS[5]} by owner · 6 tick · line 1 · by owner · [owner] the totals page shows the week`);

  const before = e.events().length;
  const dry = e.ok(['import', 'jarl', loop, ...ref, '--dry']);
  assert.match(dry, /^would bring up to date: 5 cards$/m);
  assert.equal(e.events().length, before);

  const out = bring(e, loop, ...ref);
  assert.match(out, /^brought up to date: 5 cards$/m);
  assert.match(out, /^note: 5: left as the board has it: title$/m);
  assert.equal(card(e, 1).column, 'done');
  assert.equal(card(e, 2).column, 'dropped');
  const retagged = card(e, 3);
  assert.deepEqual(retagged.tags, ['mine', 'weekly']);
  assert.deepEqual(retagged.refs, ['jira:ABC-2']);
  assert.match(retagged.doc, /More to say\./);
  const added = (title) => e.events().find((x) => x.do === 'card.add' && x.title === title).id;
  assert.deepEqual(e.events().findLast((x) => x.do === 'card.edit' && x.card === added(titles[2]) && x.set.after).set.after, [added(titles[0])]);
  assert.equal(card(e, 4).column, 'ready');
  assert.equal(card(e, 5).title, 'My own name');
  assert.equal(card(e, 6).column, 'ready');

  const count = e.events().length;
  const again = bring(e, loop, ...ref);
  assert.doesNotMatch(again, /up to date|left as the board/);
  assert.equal(e.events().length, count);
}));

test('a card imported before the loop\'s words were kept on it is still brought up to date', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const l = shopLoop(loop);
  l.put(1, 'Old import', { tags: 'totals' });
  l.filed(1);
  bring(e, loop);
  const dir = path.join(e.dir, '.minions', 'events');
  for (const f of fs.readdirSync(dir)) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x));
    for (const ev of lines) delete ev.source;
    fs.writeFileSync(path.join(dir, f), lines.map((ev) => JSON.stringify(ev)).join('\n') + '\n');
  }
  l.put(1, 'Old import', { tags: 'weekly' });
  l.move(1, 'deferred', 'later');
  assert.match(bring(e, loop), /^brought up to date: 1 card\n {2}1: parked, document, tags$/m);
  assert.equal(card(e, 1).column, 'parked');
  assert.deepEqual(card(e, 1).tags, ['weekly']);
}));

test('a rule that lasted until an issue closed ends when that issue is dropped or deferred, before the import or after it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const l = shopLoop(loop);
  const rule = (slug, no) => [`## 2026-10-01 · ${slug}`, 'No merges.', '', `**Applies to:** loop · until issue ${no} closes`, '**By:** owner', ''];
  [1, 2, 3, 4].forEach((no) => {
    l.put(no, `Audit ${no}`);
    l.filed(no);
  });
  l.move(1, 'dropped');
  l.move(2, 'deferred');
  l.rulings(rule('one', 1), rule('two', 2), rule('three', 3), rule('four', 4));
  const out = bring(e, loop);
  assert.match(out, /^ {2}D1 one: it ended when issue 1 closed in the loop \(dropped\)\n {2}D2 two: it ended when issue 2 closed in the loop \(deferred\)$/m);
  assert.match(e.ok(['show', 'D1']), /reaches nobody \(recorded once\)/);
  assert.match(e.ok(['show', 'D2']), /reaches nobody \(recorded once\)/);
  const inForce = (d) => e.json(['show', d]).inForce;
  assert.deepEqual(['D3', 'D4'].map(inForce), [true, true]);

  l.move(3, 'dropped');
  bring(e, loop);
  assert.equal(inForce('D3'), false);
  e.ok(['mark', '4', 'deferred', '--why', 'later', '--words', 'put it away']);
  assert.equal(inForce('D4'), false);
}));

test('an issue the owner filed or ticked and later settled by a ruling comes in as an idea, and one already agreed is put away', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const l = shopLoop(loop);
  const settle = (slug, no) => [`## 2026-11-02 · ${slug}`, 'Not that.', '', '**Applies to:** history', `**Settles:** ${no}`, '**By:** owner', ''];
  const decided = (slug) => l.log(`by owner · decided ${slug} · by owner · applies to history`);
  const tick = (no) => l.log(`key ${KEYS[no - 1]} by owner · ${no} tick · line 1 · by owner · [owner] the totals page`);
  [1, 2, 3].forEach((no) => {
    l.put(no, `Issue ${no}`);
    l.filed(no);
  });
  tick(1);
  l.rulings(settle('not-one', 1), settle('about-two', 2));
  decided('not-one');
  decided('about-two');
  tick(2);
  const out = bring(e, loop);
  assert.match(out, /^as an idea: issue 1, because the owner's ruling not-one settles it$/m);
  assert.deepEqual([1, 2, 3].map((no) => card(e, no).column), ['ideas', 'ready', 'ready']);

  l.rulings(settle('not-one', 1), settle('about-two', 2), settle('not-three', 3));
  decided('not-three');
  assert.match(bring(e, loop), /^ {2}3: put away: the owner's ruling not-three settles it$/m);
  assert.equal(card(e, 3).column, 'parked');

  e.ok(['mark', '3', 'open', '--why', 'wanted', '--words', 'bring it back']);
  bring(e, loop);
  assert.equal(card(e, 3).column, 'ready');
}));

test('a second import files again a ruling whose scope the loop changed, and leaves a ruling the owner ended on the board as it is', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const l = shopLoop(loop);
  const rule = (slug, applies) => [`## 2026-10-01 · ${slug}`, `Rule ${slug}.`, '', `**Applies to:** ${applies}`, '**By:** owner', ''];
  l.rulings(rule('freeze', 'role worker'), rule('long', 'loop · until 2999-01-01'), rule('by-hand', 'loop'));
  bring(e, loop);
  assert.equal(e.json(['show', 'D3']).inForce, true);
  e.ok(['overturn', 'D3', '--words', 'no longer']);
  assert.equal(e.json(['show', 'D3']).inForce, false);

  l.rulings(rule('freeze', 'role reviewer'), rule('long', 'loop · until 2020-01-01'), rule('by-hand', 'role lead'));
  const before = e.events().length;
  const dry = e.ok(['import', 'jarl', loop, '--dry']);
  assert.match(dry, /^would bring up to date: 2 decisions$/m);
  assert.match(dry, /^ {2}D1 freeze: the loop changed who it applies to; would be filed again$/m);
  assert.equal(e.events().length, before);

  const out = bring(e, loop);
  assert.match(out, /^brought up to date: 2 decisions$/m);
  assert.match(out, /^ {2}D1 freeze: the loop changed who it applies to; filed again as D5$/m);
  assert.match(out, /^ {2}D2 long: the loop changed who it applies to; filed again as D6$/m);
  assert.match(out, /^reaching nobody, 1 decision:\n {2}D6 long: it ended on 2020-01-01 in the loop$/m);
  assert.equal(e.json(['show', 'D1']).inForce, false);
  assert.equal(e.json(['show', 'D5']).inForce, true);
  assert.equal(e.json(['show', 'D3']).inForce, false);
  assert.doesNotMatch(out, /D3 by-hand/);

  const count = e.events().length;
  const again = bring(e, loop);
  assert.doesNotMatch(again, /brought up to date/);
  assert.equal(e.events().length, count);
}));

test('a second import brings back a ruling the loop no longer has superseded, and the ruling that replaced it stays in force', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const l = shopLoop(loop);
  const first = ['## 2026-10-01 · first-rule', 'Freeze on.', '', '**Applies to:** loop', '**By:** owner', ''];
  const second = (...meta) => ['## 2026-10-02 · second-rule', 'Freeze off.', '', '**Applies to:** loop', '**By:** jarl', ...meta, ''];
  l.rulings(first, second('**Supersedes:** first-rule'));
  bring(e, loop);
  assert.equal(e.json(['show', 'D1']).inForce, false);
  assert.equal(e.json(['show', 'D2']).inForce, true);

  l.rulings(
    ['## 2026-10-01 · first-rule', 'Freeze on.', '', '**Applies to:** loop', '**By:** owner', '**Superseded by:** (withdrawn) second-rule', ''],
    second('**Supersedes:** first-rule'),
  );
  const out = bring(e, loop);
  assert.match(out, /^brought up to date: 1 decision$/m);
  assert.match(out, /^ {2}D1 first-rule: the loop no longer has it superseded; filed again as D3$/m);
  assert.equal(e.json(['show', 'D3']).inForce, true);
  assert.equal(e.json(['show', 'D2']).inForce, true);

  const count = e.events().length;
  assert.doesNotMatch(bring(e, loop), /brought up to date/);
  assert.equal(e.events().length, count);
}));

test('a second import carries the end date the loop changed, and files again a dated rule imported without one', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const loop = path.join(e.base, 'loop');
  const l = shopLoop(loop);
  const rule = (until) => ['## 2026-10-01 · freeze', 'No releases.', '', `**Applies to:** loop${until ? ` · until ${until}` : ''}`, '**By:** owner', ''];
  const until = () => e.events().filter((x) => x.do === 'decision').at(-1).until;
  l.rulings(rule('2999-01-01'));
  bring(e, loop);
  assert.equal(until(), 'date:2999-01-02');
  assert.doesNotMatch(bring(e, loop), /brought up to date/);

  l.rulings(rule('2999-12-31'));
  assert.match(bring(e, loop), /^ {2}D1 freeze: the loop has another end date for it than the board; filed again as D2$/m);
  assert.equal(until(), 'date:3000-01-01');
  assert.equal(e.json(['show', 'D1']).inForce, false);

  rewrite(e, (x) => (x.until === 'date:3000-01-01' ? { ...x, until: undefined } : x));
  assert.match(bring(e, loop), /filed again as D3$/m);
  assert.equal(until(), 'date:3000-01-01');

  rewrite(e, (x) => (x.until ? { ...x, until: 'date:2020-01-01' } : x));
  assert.equal(e.json(['show', 'D3']).inForce, false);
  assert.match(bring(e, loop), /^ {2}D3 freeze: .*filed again as D4$/m);
  assert.equal(e.json(['show', 'D4']).inForce, true);

  l.rulings(rule(null));
  assert.match(bring(e, loop), /filed again as D5$/m);
  assert.equal(until(), undefined);
}));
