import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, script, codeOf, PATIENCE, parts, until, probeScript, makeRepo } from './helpers.mjs';
import { at, clone, world, sameBoard, onMachine, numbered } from './sync-kit.mjs';

test('two clones on one machine that do not drive the board file their labels from ranges of their own, so a label never names two cards', withEnv({ git: false }, (e) => {
  const w = world(e, ['one', 'two', 'three']);
  const mac = onMachine(e, w.one.m, 'Mac');
  const first = onMachine(e, w.two.m, 'Gaia');
  const second = onMachine(e, w.three.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  for (const c of [mac, first, second]) c.ok(['sync']);
  const a = first.ok(['add', 'filed in the first clone', '--c', '[run] there', '--area', 'a', '--words', 'w']).match(/\bgaia-\d+\b/)[0];
  const b = second.ok(['add', 'filed in the second clone', '--c', '[run] there', '--area', 'a', '--words', 'w']).match(/\bgaia-\d+\b/)[0];
  const b2 = second.ok(['add', 'filed in the second clone again', '--c', '[run] there', '--area', 'a', '--words', 'w']).match(/\bgaia-\d+\b/)[0];
  assert.deepEqual([a, b, b2], ['gaia-1', 'gaia-1001', 'gaia-1002']);
  for (const c of [first, second, first, second]) c.ok(['sync']);
  assert.equal(first.ok(['add', 'filed in the first clone again', '--c', '[run] there', '--area', 'a', '--words', 'w']).match(/\bgaia-\d+\b/)[0], 'gaia-2');
  for (const c of [first, second]) {
    assert.equal(c.json(['show', a]).title, 'filed in the first clone');
    assert.equal(c.json(['show', b]).title, 'filed in the second clone');
  }
  first.ok(['sync']);
  assert.match(mac.ok(['sync']), /^numbered: gaia-1 → 1, gaia-1001 → 2, gaia-1002 → 3, gaia-2 → 4$/m);
}));

test('only the clone that drives a shared board gives card numbers: another files under its machine and a sequence, the label stays valid after the number comes, and no number given ever changes', withEnv({ git: false }, (e) => {
  const w = world(e);
  const one = onMachine(e, w.one.m, 'Mac');
  const two = onMachine(e, w.two.m, 'Gaia Box');
  one.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.ok(['sync']);
  two.ok(['sync']);
  one.ok(['add', '--tag', 'feature:work', 'card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  assert.match(two.ok(['add', 'card of two', '--c', '[run] there', '--area', 'b', '--words', 'w']), /gaia-box-1/);
  two.ok(['add', '--tag', 'feature:work', 'second of two', '--c', '[run] there', '--area', 'b', '--words', 'w']);
  assert.equal(one.json(['show', '1']).title, 'card of one');
  assert.equal(two.json(['show', 'gaia-box-1']).title, 'card of two');
  assert.equal(two.json(['show', 'gaia-box-2']).title, 'second of two');
  assert.match(two.run(['show', '1']).all, /there is no card 1/);

  assert.doesNotMatch(two.ok(['sync']), /numbered/);
  assert.match(one.ok(['sync']), /^numbered: gaia-box-1 → 2, gaia-box-2 → 3$/m);
  assert.doesNotMatch(two.ok(['sync']), /numbered/);
  sameBoard(one, two);
  for (const m of [one, two]) {
    assert.deepEqual(numbered(m), ['1 card of one', '2 card of two', '3 second of two']);
    assert.equal(m.json(['show', 'gaia-box-1']).title, 'card of two');
    assert.equal(m.json(['show', 'GAIA-BOX-2']).title, 'second of two');
    assert.doesNotMatch(m.ok(['next']), /renumber|duplicate/);
  }

  two.ok(['runner', 'preset', 't3-workflow', '--words', 'w']);
  two.ok(['engine', 'on', '--words', 'drive it from gaia']);
  assert.match(two.ok(['add', 'late card of two', '--c', '[run] there', '--area', 'b', '--words', 'w']), /gaia-box-3/);
  assert.match(two.ok(['renumber']), /gaia-box-3 get their numbers on Gaia Box once the clone that drove the board has seen the board move and hands the numbering over at its next sync/);
  assert.match(one.ok(['add', 'late card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']), /\b4\b/);
  two.ok(['sync']);
  assert.match(one.ok(['sync']), /^numbering handed to Gaia Box/m);
  assert.match(one.ok(['add', 'after the hand', '--c', '[run] there', '--area', 'a', '--words', 'w']), /mac-1/);
  assert.match(two.ok(['sync']), /^numbered: gaia-box-3 → 5$/m);
  assert.match(two.ok(['add', 'numbered at once', '--c', '[run] there', '--area', 'b', '--words', 'w']), /\b6\b/);
  one.ok(['sync']);
  assert.match(two.ok(['sync']), /^numbered: mac-1 → 7$/m);
  one.ok(['sync']);
  for (const m of [one, two]) {
    assert.deepEqual(numbered(m), ['1 card of one', '2 card of two', '3 second of two', '4 late card of one', '5 late card of two', '6 numbered at once', '7 after the hand']);
    assert.equal(m.json(['show', 'mac-1']).title, 'after the hand');
    assert.equal(m.json(['show', 'gaia-box-3']).title, 'late card of two');
    assert.equal(m.json(['show', 'gaia-box-1']).title, 'card of two');
  }
  assert.match(one.ok(['sync']), /^sync: nothing new in the record · nothing new from origin · in step with origin$/m);
}));

test('when the machine that drove a shared board never syncs again, the session that leads it takes the numbering over on the new one: its labels get numbers there and later cards are numbered at once', withEnv({ git: false }, (e) => {
  const w = world(e);
  const one = onMachine(e, w.one.m, 'Mac');
  const two = onMachine(e, w.two.m, 'Gaia');
  one.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.ok(['add', '--tag', 'feature:work', 'card of one', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  one.ok(['sync']);
  two.ok(['sync']);
  two.ok(['runner', 'preset', 't3-workflow', '--words', 'w']);
  two.ok(['engine', 'on', '--words', 'drive it from gaia']);
  assert.match(two.ok(['add', 'filed after the move', '--c', '[run] there', '--area', 'b', '--words', 'w']), /gaia-1/);
  assert.match(two.ok(['renumber']), /if it will not sync again, the session that leads the board takes the numbering here: minions renumber --take$/m);

  assert.match(two.run(['renumber', '--take', '--by', 'agentA']).all, /taking the numbering is the console's: this call comes from agentA/);
  assert.match(one.run(['renumber', '--take', '--words', 'here']).all, /this clone gives the numbers already \(Mac\)/);
  const took = two.ok(['renumber', '--take']);
  assert.match(took, /^numbering taken by Gaia\b/m);
  assert.match(took, /^numbered: gaia-1 → 2$/m);
  assert.match(two.ok(['add', 'numbered at once', '--c', '[run] there', '--area', 'b', '--words', 'w']), /\b3\b/);
  assert.match(two.run(['renumber', '--take', '--words', 'again']).all, /this clone gives the numbers already \(Gaia\)/);

  two.ok(['sync']);
  one.ok(['sync']);
  assert.match(one.ok(['add', 'the mac came back', '--c', '[run] there', '--area', 'a', '--words', 'w']), /mac-1/);
  one.ok(['sync']);
  assert.match(two.ok(['sync']), /^numbered: mac-1 → 4$/m);
  one.ok(['sync']);
  for (const m of [one, two]) assert.deepEqual(numbered(m), ['1 card of one', '2 filed after the move', '3 numbered at once', '4 the mac came back']);
}));

test('two batches opened on one card in two clones show as a conflict to settle on both, which clears when one of them is cancelled', withEnv({ git: false }, (e) => {
  const w = world(e);
  const one = onMachine(e, w.one.m, 'Mac');
  const two = onMachine(e, w.two.m, 'Gaia');
  one.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  one.ok(['add', '--tag', 'feature:work', 'the card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  one.ok(['sync']);
  two.ok(['sync']);
  one.ok(['dispatch', '1', '--here', '--worker', 'w-one']);
  two.ok(['dispatch', '1', '--here', '--worker', 'w-two']);
  one.ok(['sync']);
  two.ok(['sync']);
  one.ok(['sync']);
  two.ok(['sync']);
  sameBoard(one, two);
  const twins = /card 1 is in B([\w-]+) and B([\w-]+) at once, opened in two places: neither lands until one is cancelled\s+→ .*cancel B([\w-]+) --why/;
  const seen = one.ok(['next']).match(twins);
  assert.ok(seen, 'the conflict shows on the board');
  assert.deepEqual(two.ok(['next']).match(twins).slice(1), seen.slice(1));
  const [first, later] = [seen[1], seen[2]];
  assert.equal(seen[3], later);
  one.ok(['cancel', `B${later}`, '--why', 'the other clone carries it']);
  one.ok(['sync']);
  two.ok(['sync']);
  for (const m of [one, two]) {
    assert.doesNotMatch(m.ok(['next']), /at once, opened in two places/);
    assert.equal(m.json(['show', '1']).batch, `B${first}`);
  }
}));

test('a worker on a clone that does not drive the board reports and shows its card by the label its brief gives, and its report finishes the card', withEnv({ git: false }, (e) => {
  const w = world(e);
  onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  gaia.ok(['sync']);
  assert.match(gaia.ok(['add', 'a card filed on gaia', '--c', '[see] it shows', '--area', 'a', '--words', 'w']), /\bgaia-1\b/);
  const bno = gaia.ok(['dispatch', 'gaia-1', '--here', '--worker', 'w-gaia']).match(/^(B[\w-]+) open/m)[1];
  const brief = gaia.ok(['brief', bno]);
  assert.match(brief, /\{"cards": \{"gaia-1": /);
  const example = brief.split('\n').find((l) => /"exhibits": \[/.test(l));
  assert.deepEqual(JSON.parse(`{${example.trim().replace(/,$/, '')}}`).exhibits[0].card, 'gaia-1');
  const shot = path.join(e.base, 'shot.png');
  fs.writeFileSync(shot, 'png');
  const file = path.join(e.base, 'report.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { 'gaia-1': { state: 'done', proof: 'look at the card' } }, exhibits: [{ card: 'gaia-1', path: shot, caption: 'the card' }], not_covered: 'nothing' }));
  const out = gaia.ok(['report', bno, '--file', file]);
  assert.doesNotMatch(out, /ignored|missing from the report/);
  assert.match(out, /^Bgaia-b1 finished by its report in .*: nothing lands · .* · cards gaia-1 done$/m);
  const card = gaia.json(['show', 'gaia-1']);
  assert.equal(card.column, 'done');
  assert.equal(card.stuck ?? null, null);
}));

test('the move for waiting ideas on a clone that does not drive names a labelled card by its label', withEnv({ git: false }, (e) => {
  const w = world(e);
  const gaia = onMachine(e, w.two.m, 'Gaia');
  gaia.ok(['sync']);
  assert.match(gaia.ok(['add', 'an idea filed on gaia', '--kind', 'idea', '--plain', 'The owner reads this.', '--area', 'a']), /\bgaia-1\b/);
  assert.match(gaia.ok(['owner']), /^1\. gaia-1 {3}→ minions accept gaia-1 --words "…"\n {3}A new idea, not agreed yet: The owner reads this\.$/m);
  assert.deepEqual(gaia.json(['board']).settle.map((x) => [x.kind, x.cards]), []);
}));

test('what a clone that does not drive the board opens takes a label until the driving clone numbers it, so sync never renumbers anything already shown', withEnv({ git: false }, async (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  // a board that names a code repository lands its cards and owes their review, which this test numbers
  const code = makeRepo(path.join(e.base, 'code'));
  for (const m of [mac, gaia]) m.ok(['repo', 'add', 'code', code]);
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  for (const t of ['card one', 'card two']) mac.ok(['add', t, '--c', '[run] there', '--area', t, '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);

  const macBatch = mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
  assert.match(macBatch, /\bB1 open\b/);
  const gaiaBatch = gaia.ok(['dispatch', '2', '--here', '--worker', 'w-gaia']);
  assert.match(gaiaBatch, /\bBgaia-b1 open\b/);
  assert.equal(gaia.json(['show', 'Bgaia-b1']).label, 'Bgaia-b1');
  assert.equal(gaia.json(['show', 'gaia-b1']).label, 'Bgaia-b1');
  assert.equal(gaia.json(['show', '2']).batch, 'Bgaia-b1');

  gaia.ok(['sync']);
  const given = mac.ok(['sync']);
  assert.doesNotMatch(given, /^renumbered/m);
  assert.match(given, /^numbered: Bgaia-b1 → B2$/m);
  gaia.ok(['sync']);
  mac.ok(['sync']);
  sameBoard(mac, gaia);
  for (const m of [mac, gaia]) {
    assert.equal(m.json(['show', 'B1']).cards[0], 1);
    assert.equal(m.json(['show', 'Bgaia-b1']).label, 'B2');
    assert.equal(m.json(['show', 'B2']).cards[0], 2);
    assert.equal(m.json(['show', '1']).batch, 'B1');
    assert.equal(m.json(['show', '2']).batch, 'B2');
    assert.doesNotMatch(m.ok(['next']), /renumber|duplicate/);
  }

  const inbox = gaia.ok(['brief', 'B2']).match(/^(.+Bgaia-b1\.json)$/m)?.[1];
  assert.ok(inbox, 'the brief keeps the report file its worker was told first');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 2: { state: 'done', proof: 'ran it' } }, not_covered: 'nothing' }));
  assert.match(gaia.ok(['report', 'Bgaia-b1']), /^B2 landed/m);
  assert.equal(gaia.json(['show', 'B2']).state, 'landed');

  gaia.ok(['sync']);
  mac.ok(['sync']);
  const gaiaReview = gaia.ok(['review', '--debt', '--reviewer', 'r-gaia']);
  assert.match(gaiaReview, /^Vgaia-v1 open: /m);
  assert.match(mac.ok(['review', '--debt', '--reviewer', 'r-mac']), /^V1 open: /m);
  gaia.ok(['sync']);
  const reviews = mac.ok(['sync']);
  assert.doesNotMatch(reviews, /^renumbered/m);
  assert.match(reviews, /^numbered: Vgaia-v1 → V2$/m);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.match(m.ok(['show', 'V1']), /\br-mac\b/);
    assert.equal(m.json(['show', 'Vgaia-v1']).label, 'V2');
    assert.match(m.ok(['show', 'V2']), /\br-gaia\b/);
  }
  const verdictFile = gaia.ok(['brief', 'V2', '--code', codeOf(gaiaReview)]).match(/^(.+Vgaia-v1\.json)$/m)?.[1];
  assert.ok(verdictFile, 'the reviewer brief keeps the verdict file its reviewer was told first');
  fs.writeFileSync(verdictFile, JSON.stringify({ findings: [], covered: 'everything', not_covered: 'nothing' }));
  assert.match(gaia.ok(['verdict', 'Vgaia-v1', '--code', codeOf(gaiaReview)]), /^V2 /m);

  assert.match(gaia.ok(['ask', '--scope', 'once', 'which colour on gaia?', ...parts({ meanwhile: 'blue' })]), /^Qgaia-q1\b/m);
  assert.match(mac.ok(['ask', '--scope', 'once', 'which colour on the mac?', ...parts({ meanwhile: 'red' })]), /^Q1\b/m);
  gaia.ok(['sync']);
  const questions = mac.ok(['sync']);
  assert.doesNotMatch(questions, /^renumbered/m);
  assert.match(questions, /^numbered: Qgaia-q1 → Q2$/m);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.equal(m.json(['show', 'Q1']).text, 'which colour on the mac?');
    assert.equal(m.json(['show', 'Qgaia-q1']).label, 'Q2');
    assert.equal(m.json(['show', 'Q2']).text, 'which colour on gaia?');
  }
  gaia.ok(['answer', 'Qgaia-q1', 'green', '--pick', 'none', '--words', 'green']);
  assert.equal(gaia.json(['show', 'Q2']).answer.text, 'green');

  const gaiaRule = gaia.ok(['decide', 'paint it green', '--scope', 'all', '--words', 'w']).match(/^(D[\w-]+) recorded/m)[1];
  assert.match(gaiaRule, /^Dgaia-d\d+$/);
  const macRule = mac.ok(['decide', 'paint it red', '--scope', 'all', '--words', 'w']).match(/^(D[\w-]+) recorded/m)[1];
  assert.match(macRule, /^D\d+$/);
  gaia.ok(['sync']);
  const decisions = mac.ok(['sync']);
  assert.doesNotMatch(decisions, /^renumbered/m);
  const ruleNo = decisions.match(new RegExp(`^numbered: .*\\b${gaiaRule} → (D\\d+)`, 'm'))?.[1];
  assert.ok(ruleNo, decisions);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.equal(m.json(['show', macRule]).text, 'paint it red');
    assert.equal(m.json(['show', gaiaRule]).label, ruleNo);
    assert.equal(m.json(['show', gaiaRule.slice(1)]).label, ruleNo);
    assert.equal(m.json(['show', ruleNo]).text, 'paint it green');
  }
  assert.match(gaia.ok(['overturn', gaiaRule, '--words', 'not green after all']), new RegExp(`\\b${ruleNo}\\b`));
  gaia.ok(['sync']);
  assert.match(mac.ok(['sync']), /^numbered: Dgaia-d\d+ → D\d+$/m);
  gaia.ok(['sync']);
  sameBoard(mac, gaia);

  const gaiaRun = gaia.json(['run', 'said', '--cmd', 'echo said-on-gaia']).run;
  assert.match(gaiaRun, /^Rgaia-r\d+$/);
  const gate = path.join(e.base, 'let the run end');
  const slow = script(e, 'slow.mjs', `import fs from 'node:fs';\nconst wait = () => (fs.existsSync(${JSON.stringify(gate)}) ? console.log('ended on gaia') : setTimeout(wait, 50));\nwait();\n`);
  const gaiaDetached = gaia.json(['run', 'slow', '--cmd', slow, '--detach']).run;
  assert.match(gaiaDetached, /^Rgaia-r\d+$/);
  const macRun = mac.json(['run', 'fast']).run;
  assert.match(macRun, /^R\d+$/);
  gaia.ok(['sync']);
  const runs = mac.ok(['sync']);
  assert.doesNotMatch(runs, /^renumbered/m);
  const runNo = runs.match(new RegExp(`^numbered: .*\\b${gaiaRun} → (R\\d+)`, 'm'))?.[1];
  const detachedNo = runs.match(new RegExp(`^numbered: .*\\b${gaiaDetached} → (R\\d+)`, 'm'))?.[1];
  assert.ok(runNo && detachedNo, runs);
  gaia.ok(['sync']);
  assert.equal(gaia.json(['show', gaiaRun]).label, runNo);
  assert.equal(gaia.json(['show', macRun]).label, macRun);
  assert.match(gaia.ok(['log', runNo]), /said-on-gaia/);
  assert.equal(gaia.json(['show', detachedNo]).state, 'running');
  fs.writeFileSync(gate, '');
  await until(`${detachedNo} ends after its gate`, () => (gaia.ok(['runs']), gaia.json(['show', detachedNo]).state !== 'running'));
  const detached = gaia.json(['show', detachedNo]);
  assert.equal(detached.state, 'done');
  assert.equal(detached.exit, 0);
  assert.match(gaia.ok(['log', gaiaDetached]), /ended on gaia/);

  const red = probeScript(e, 'red.mjs', 'process.exit(1);\n', gaia.dir);
  probeScript(e, 'red.mjs', 'process.exit(1);\n', mac.dir);
  const gaiaProbe = gaia.ok(['probe', '2', red]).match(/^(P[\w-]+) guards card 2/m)?.[1];
  assert.match(String(gaiaProbe), /^Pgaia-p1$/);
  assert.match(mac.ok(['probe', '1', red]), /^P1 guards card 1/m);
  gaia.ok(['sync']);
  const probes = mac.ok(['sync']);
  assert.doesNotMatch(probes, /^renumbered/m);
  assert.match(probes, /^numbered: .*\bPgaia-p1 → P2\b/m);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) {
    assert.equal(m.json(['show', 'Pgaia-p1']).label, 'P2');
    assert.equal(m.json(['show', 'P2']).card, 2);
    assert.equal(m.json(['show', 'P1']).card, 1);
  }
}));

test('a duty owed on a clone that does not drive the board takes a label until the driving clone numbers it, and is closed by either', withEnv({ git: false }, (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['owed', 'jira', 'enter:doing', 'Move {key} to In Progress', '--words', 'the table']);
  mac.ok(['add', '--tag', 'feature:work', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--area', 'a', '--words', 'w']);
  mac.ok(['add', '--tag', 'feature:work', 'two', '--c', '[see] ok', '--ref', 'jira:A-2', '--area', 'b', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  gaia.ok(['dispatch', '2', '--here', '--worker', 'w-gaia']);
  mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
  const owed = (m) => m.json(['duties']).duties.map((d) => [d.label, d.ref]).sort();
  assert.deepEqual(owed(gaia), [['Ogaia-o1', 'jira:A-2']]);
  assert.deepEqual(owed(mac), [['O1', 'jira:A-1']]);
  gaia.ok(['sync']);
  const given = mac.ok(['sync']);
  assert.doesNotMatch(given, /^renumbered/m);
  assert.match(given, /^numbered: .*\bOgaia-o1 → O2\b/m);
  gaia.ok(['sync']);
  for (const m of [mac, gaia]) assert.deepEqual(owed(m), [['O1', 'jira:A-1'], ['O2', 'jira:A-2']]);
  assert.match(gaia.ok(['duty', 'done', 'Ogaia-o1', '--note', 'moved']), /^O2 jira:A-2: done: moved$/m);
  assert.match(gaia.ok(['duty', 'done', '1', '--note', 'moved too']), /^O1 jira:A-1: done: moved too$/m);
}));

test('an agent started on a clone that does not number the board yet keeps its log and its end under its label after the number comes', withEnv({ git: false }, async (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  mac.ok(['add', '--tag', 'feature:work', 'the card', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  const gate = path.join(e.base, 'let the worker end');
  const worker = script(e, 'worker.mjs', `import fs from 'node:fs';\nconsole.log('the worker began');\nconst wait = () => (fs.existsSync(${JSON.stringify(gate)}) ? console.log('the worker ended') : setTimeout(wait, 50));\nwait();\n`);
  gaia.ok(['set', 'runner.worker.cmd', `${worker} {prompt}`, '--words', 'use the script']);
  gaia.ok(['engine', 'on', '--words', 'drive it from gaia']);
  gaia.ok(['_engine', '--once']);
  const agent = gaia.json(['list', 'agents']).agents?.[0]?.label;
  assert.match(String(agent), /^Agaia-a1$/);
  gaia.ok(['sync']);
  assert.match(mac.ok(['sync']), /^numbering handed to Gaia/m);
  const given = gaia.ok(['sync']);
  assert.doesNotMatch(given, /^renumbered/m);
  assert.match(given, new RegExp(`^numbered: .*\\b${agent} → A1\\b`, 'm'));
  assert.equal(gaia.json(['show', agent]).label, 'A1');
  assert.equal(gaia.json(['show', 'A1']).state, 'running');
  fs.writeFileSync(gate, '');
  const end = Date.now() + PATIENCE;
  while (gaia.json(['show', 'A1']).state === 'running') {
    if (Date.now() > end) throw new Error('the agent did not end');
    await new Promise((r) => setTimeout(r, 100));
    gaia.ok(['_engine', '--once']);
  }
  assert.equal(gaia.json(['show', 'A1']).state, 'done');
  assert.match(gaia.ok(['log', 'A1', '--raw']), /the worker began[\s\S]*the worker ended/);
}));
