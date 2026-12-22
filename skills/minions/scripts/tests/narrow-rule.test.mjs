import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const LEAD = { env: { MINIONS_BY: 'lead' } };
const WORDS = 'krótkie odpowiedzi w całym api';

function setUp(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'a login card', '--c', 'works', '--area', 'api/auth', '--words', 'w']);
  e.ok(['add', 'a search card', '--c', 'works', '--area', 'api/search', '--words', 'w']);
  e.ok(['decide', 'answers stay short', '--scope', 'area:api', '--words', WORDS]);
}

const rule = (e) => e.json(['show', 'D1']);
const decisions = (e) => e.events().filter((x) => x.do === 'decision' || x.do === 'decision.narrow').length;

test('an agent narrows the owner\'s rule: its number, text and his words stay, the daily line names it, and one move takes it back', withEnv({}, (e) => {
  setUp(e);
  const out = e.ok(['narrow', 'D1', '--scope', 'area:api/auth'], LEAD);
  assert.match(out, /^D1 narrowed: it now reaches every brief holding area api\/auth or an area under it, where before it reached every brief holding area api or an area under it\. Its text and the owner's words stay; he sees it in his daily line and takes it back with .*narrow D1 --back/m);
  e.ok(['narrow', 'D1', '--scope', 'area:api/auth', '--scope', 'worker'], LEAD);
  const d = rule(e);
  assert.equal(d.text, 'answers stay short');
  assert.equal(d.by, 'owner');
  assert.equal(d.words, WORDS);
  assert.deepEqual(d.scope, ['area:api/auth', 'worker']);
  assert.equal(e.events().filter((x) => x.do === 'decision').length, 1, 'no new rule is recorded: the same rule reaches less');
  assert.match(e.ok(['show', 'D1']), /^D1 \(owner: "krótkie odpowiedzi w całym api"\) \[area api\/auth\]: answers stay short$/m);

  const day = e.json(['board']).intake;
  assert.deepEqual(day.cards, []);
  assert.equal(day.rules.length, 1);
  assert.deepEqual([day.rules[0].label, day.rules[0].by, day.rules[0].undo, day.rules[0].say], ['D1', 'lead', 'back', 'D1: take the narrowing back']);
  assert.equal(day.rules[0].reach, 'it now reaches workers holding area api/auth or an area under it, where before it reached every brief holding area api or an area under it');
  const next = e.ok(['owner']);
  assert.match(next, /^the lead's intake of the last day: 1 rule of yours narrowed \(D1\)$/m);
  assert.match(next, /^ {2}D1 narrowed by lead, it now reaches workers holding area api\/auth or an area under it, where before it reached every brief holding area api or an area under it: answers stay short · undo with .*narrow D1 --back$/m);

  e.ok(['dispatch', '2', '--force']);
  assert.doesNotMatch(e.ok(['brief', 'B1']), /answers stay short/, 'the search card is no longer reached');

  assert.match(e.ok(['narrow', 'D1', '--back', '--words', 'cofnij']), /^D1 reaches again what it reached before lead narrowed it: it reaches every brief holding area api or an area under it$/m);
  assert.deepEqual(rule(e).scope, ['area:api'], 'one move gives back the reach the owner gave, past both narrowings');
  assert.match(e.ok(['brief', 'B1']), /^- D1 \(owner: "krótkie odpowiedzi w całym api"\) \[area api\]: answers stay short$/m);
  const after = e.json(['board']).intake.rules[0];
  assert.deepEqual([after.undo, after.back, after.reach], [null, true, 'taken back: it reaches every brief holding area api or an area under it again']);
  const r = e.run(['narrow', 'D1', '--back'], LEAD);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /D1 has no narrowing to take back/);
}));

test('narrow refuses widening, a reach only partly inside and a new text, and a change of a boundary or of a rule of the owner is an act of the console, refused to anyone else; none records anything', withEnv({ git: false }, (e) => {
  setUp(e);
  e.ok(['decide', 'reviewers read every route', '--scope', 'reviewer', '--scope', 'area:api', '--words', 'w']);
  e.ok(['decide', 'never touch the payments', '--scope', 'area:api', '--boundary', '--words', 'nigdy']);
  e.ok(['narrow', 'D1', '--scope', 'area:api/auth'], LEAD);
  const before = decisions(e);
  const refused = (args, why) => {
    const r = e.run(args, LEAD);
    assert.notEqual(r.code, 0, `${args.join(' ')} is refused`);
    assert.match(r.all, why);
    assert.equal(decisions(e), before, `${args.join(' ')} records nothing`);
  };
  refused(['narrow', 'D1', '--scope', 'area:api'], /the reach you gave \(every brief holding area api or an area under it\) is wider than it: .*widening a rule is a new rule, recorded over it with the owner's words and only proposed without them; nothing is recorded/);
  refused(['narrow', 'D1', '--scope', 'area:api/auth', '--scope', 'area:api/search'], /is wider than it/);
  refused(['narrow', 'D1', '--scope', 'area:web'], /the reach you gave \(every brief holding area web or an area under it\) is not inside it/);
  refused(['narrow', 'D2', '--scope', 'area:api/auth'], /D2 reaches reviewers holding area api or an area under it, and the reach you gave \(every brief holding area api\/auth or an area under it\) is not inside it/);
  refused(['narrow', 'D2', '--scope', 'reviewer', '--scope', 'area:api/auth', '--scope', 'area:web'], /is not inside it/);
  refused(['narrow', 'D1', '--scope', 'area:api/auth'], /already: that reach narrows nothing/);
  refused(['narrow', 'D1', 'answers stay very short', '--scope', 'area:api/auth/login'], /narrow changes only whom D1 reaches, never its text/);
  refused(['narrow', 'D1', '--boundary', 'yes', '--scope', 'area:api/auth/login'], /narrow has no option --boundary; nothing is recorded/);
  refused(['decide', 'answers stay short', '--scope', 'area:api/auth/login', '--boundary', '--by', 'agentA'], /a rule of the board is the owner's: it needs his exact words/);
  refused(['narrow', 'D3', '--scope', 'area:api/auth', '--by', 'agentA'], /narrowing the boundary D3 is the console's: this call comes from agentA/);
  refused(['narrow', 'D1', '--scope', 'once'], /ending a rule is not narrowing it/);

  const hint = e.run(['decide', 'answers stay short', '--scope', 'area:api/auth/login', '--replaces', 'D1'], LEAD);
  assert.notEqual(hint.code, 0);
  assert.match(hint.all, /a reach inside the one it has now keeps its text and his words: narrow it instead/);
  assert.match(hint.all, /narrow D1 --scope area:api\/auth\/login/);
  assert.equal(decisions(e), before);

  for (const [args, no] of [[['decide', 'answers stay very short', '--scope', 'area:api/auth/login', '--replaces', 'D1', '--by', 'agentA'], 1], [['decide', 'never touch the payments', '--scope', 'area:api/auth', '--replaces', 'D3', '--by', 'agentA'], 3]]) {
    assert.match(e.ok(args), new RegExp(`^C\\d+ proposed: replace D${no} with ".*"\\. Nothing of it holds`, 'm'), 'an agent only proposes to replace a rule');
    assert.equal(e.json(['show', `D${no}`]).inForce, true);
  }
  assert.equal(decisions(e), before);

  e.ok(['decide', 'answers stay short', '--scope', 'area:api', '--replaces', 'D1', '--words', 'jednak w całym api']);
  e.ok(['narrow', 'D3', '--scope', 'area:api/auth', '--words', 'tylko logowanie']);
  assert.deepEqual(e.json(['show', 'D3']).scope, ['area:api/auth'], 'with his words the owner narrows his boundary himself');
}));

test('a narrowing to a release never ends the owner\'s rule: a closed release is refused, and one closed later leaves the rule in force with its undo', withEnv({ git: false }, (e) => {
  setUp(e);
  e.ok(['tag', 'release:1.0.0', '--title', 'one', '--words', 'w']);
  e.ok(['tag', 'release:1.0.0', '--close', '--words', 'w']);
  e.ok(['tag', 'release:2.0.0', '--title', 'two', '--words', 'w']);
  const before = decisions(e);
  const r = e.run(['narrow', 'D1', '--scope', 'area:api', '--scope', 'tag:release:1.0.0'], LEAD);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /release:1\.0\.0 is in a closed branch, whose work is finished: narrowed to it, D1 would reach no work left; nothing is recorded/);
  assert.equal(decisions(e), before);

  e.ok(['narrow', 'D1', '--scope', 'area:api', '--scope', 'tag:release:2.0.0'], LEAD);
  e.ok(['tag', 'release:2.0.0', '--close', '--words', 'w']);
  assert.equal(rule(e).inForce, true, 'closing the release the agent narrowed to does not end the owner\'s rule');
  const day = e.json(['board']).intake.rules[0];
  assert.deepEqual([day.label, day.undo], ['D1', 'back']);
  e.ok(['narrow', 'D1', '--back', '--words', 'cofnij']);
  assert.deepEqual(rule(e).scope, ['area:api']);
  assert.equal(rule(e).inForce, true);

  e.ok(['decide', 'routes keep their names', '--scope', 'tag:release:3.0.0', '--words', 'w']);
  e.ok(['tag', 'release:3.0.0', '--close', '--words', 'w']);
  assert.equal(e.json(['show', 'D2']).inForce, false, 'a rule the owner gave on a release still ends when it closes');
}));
