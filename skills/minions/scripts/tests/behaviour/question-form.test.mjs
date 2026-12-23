import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { Ctx } from '../../lib/context.mjs';
import { watchEvents } from '../../lib/watch.mjs';
import { LIMITS } from '../../lib/question-form.mjs';

const CONTEXT = 'The invoice page is plain grey today.\n\nCustomers say it looks unfinished, so it matters before the next release.';
const DETAILS = '## Context\nThe page is drawn by the server and most people print it on a small laser printer at their own desk.\n\nBoth ways were tried on paper.';
const full = () => ({
  short: 'Invoice colour',
  text: 'Which colour should the invoice page use?',
  context: CONTEXT,
  details: DETAILS,
  options: [
    { choice: 'gold', leads: 'the page matches the logo', recommended: 'customers know it already', preview: [['header', 'gold'], ['total', 'bold']] },
    { choice: 'bone', leads: 'the page stays easy to print' },
  ],
  links: ['https://example.com/logo'],
  weight: 2,
  stands: 'The page release stands still.',
  stands_short: 'the release',
  meanwhile: 'Both pages are drawn.',
  without: 'The page stays grey.',
  by: '2090-01-31T10:00+01:00',
  permanent: true,
});

const made = (e) => e.board('make the invoices nice');
const fileOf = (e, name, data) => {
  fs.writeFileSync(path.join(e.dir, name), typeof data === 'string' ? data : JSON.stringify(data));
  return name;
};
const ask = (e, name, extra = []) => ['ask', '--scope', 'once', '--nothing-waits', '--file', name, ...extra];

test('`ask` records a question to the owner with each part as a field of its own: its short name, the question, the context, the technical details, two to four options each with what follows and one of them with the advice and why, the pictures and files, what stands still and how urgent it is, what is done meanwhile, what happens without an answer, until when, and whether it can be taken back. `show`, `owner` and `owner --json` give each part as it was written.', withEnv({ git: false }, (e) => {
  made(e);
  const card = e.matter('the invoice page', ['--c', '[see] ok']);
  e.ok(['exhibit', String(card), fileOf(e, 'shot.png', 'x')]);
  const q = full();
  q.files = [`${card}/shot.png`];
  assert.match(e.ok(['ask', '--blocks', String(card), '--file', fileOf(e, 'q.json', q)]), /^Q\d+ asked to the owner/m);
  const piped = { ...full(), text: 'Should the footer name the shop?' };
  e.ok(['ask', '--scope', 'once', '--nothing-waits', '-'], { input: JSON.stringify(piped) });

  const shown = e.ok(['show', 'Q1']);
  const owner = e.ok(['owner']);
  const watched = watchEvents(new Ctx({ args: parseArgs([], new Set()), cwd: e.dir, env: e.env(), stdin: () => '', command: 'watch' })).map((x) => [x.line, ...(x.partLines ?? [])].join('\n')).join('\n');
  for (const out of [shown, owner, watched]) {
    for (const said of [q.short, q.text, q.context, q.details, 'gold => the page matches the logo', 'bone => the page stays easy to print', 'recommended: option 1, because customers know it already', 'header | gold', 'total | bold', 'urgency: 2 of 3', q.stands, q.stands_short, q.meanwhile, q.without, q.by, 'it cannot be taken back', q.links[0], 'shot.png']) {
      assert.ok(out.includes(said), `${said}\nis not in\n${out}`);
    }
  }
  const json = e.json(['owner']).waiting.find((w) => w.label === 'Q1').parts;
  for (const k of ['short', 'context', 'details', 'weight', 'stands', 'stands_short', 'meanwhile', 'without', 'by', 'permanent']) assert.deepEqual(json[k], q[k], k);
  assert.equal(json.question, q.text);
  assert.deepEqual(json.options.map((o) => [o.choice, o.leads, o.preview]), q.options.map((o) => [o.choice, o.leads, o.preview]));
  assert.deepEqual([json.recommend, json.because], [1, q.options[0].recommended]);
  assert.deepEqual(json.look, [{ exhibit: `${card}/shot.png` }, { url: q.links[0] }]);
  assert.match(e.ok(['list', 'questions']), /^Q1 to the owner: Invoice colour$/m);
  assert.deepEqual(e.json(['show', 'Q2']).parts.details, q.details);
}));

test('a question file that does not stand, or gives a part the command line gives too, is refused with the part named and the form, and nothing is recorded', withEnv({ git: false }, (e) => {
  made(e);
  const refused = (data, extra, pattern) => {
    const name = fileOf(e, 'bad.json', data);
    let r;
    assert.equal(e.wrote(() => { r = e.run(ask(e, name, extra)); }), false);
    assert.notEqual(r.code, 0);
    assert.match(r.all, pattern);
  };
  refused({ ...full(), colour: 'x' }, [], /"colour" does not stand: there is no such part.*The form of the file/);
  refused({ ...full(), weight: 7, by: '2090-01-31' }, [], /"weight" is 0.*"by" does not stand: it is a moment still to come/);
  refused({ ...full(), weight: 0 }, [], /what stands still in short does not stand: it goes only with a "weight" of 1 to 3/);
  refused(full(), ['--context', 'x'], /the context does not stand: it is in the file and on the command line/);
  refused('{"short":"a","short":"b"}', [], /"short" does not stand: it is given twice/);
}));

test('A part over its limit is refused with nothing recorded, and the refusal names every such part with its length and its limit: a context over 12,000 characters, technical details over 6,000 or outside 15 to 400 words, an effect of an option over 400, more than 12 pictures, and the limits of the other parts as the specification lists them.', withEnv({ git: false }, (e) => {
  made(e);
  const card = e.matter('the invoice page', ['--c', '[see] ok']);
  const pictures = Array.from({ length: LIMITS.pictures + 1 }, (_, i) => {
    e.ok(['exhibit', String(card), fileOf(e, `shot${i}.png`, 'x')]);
    return `${card}/shot${i}.png`;
  });
  const one = 'é';
  const long = (n) => `${'z'.repeat(n - 1)}${one}`;
  const q = full();
  q.short = long(LIMITS.short + 1);
  q.text = `${long(LIMITS.text)}?`;
  q.context = long(LIMITS.context + 1);
  q.details = long(LIMITS.details + 1);
  q.options[0] = { choice: long(LIMITS.choice + 1), leads: long(LIMITS.leads + 1), recommended: long(LIMITS.recommended + 1), preview: Array.from({ length: LIMITS.preview + 1 }, () => ['a', long(LIMITS.previewText + 1)]) };
  q.files = pictures;
  q.stands = long(LIMITS.stands + 1);
  q.stands_short = long(LIMITS.stands_short + 1);
  q.meanwhile = long(LIMITS.meanwhile + 1);
  q.without = long(LIMITS.without + 1);
  let r;
  assert.equal(e.wrote(() => { r = e.run(ask(e, fileOf(e, 'q.json', q))); }), false);
  assert.notEqual(r.code, 0);
  for (const said of ['it is 46 characters, at most 45', 'the question does not stand: it is 301 characters, at most 300', 'the context does not stand: it is 12001 characters, at most 12000', 'the details does not stand: they are 6001 characters, at most 6000, and they are 1 words, from 15 to 400', 'its choice is 121 characters, at most 120', 'what it leads to is 401 characters, at most 400', 'the reason does not stand: it is 401 characters, at most 400', 'its preview has 7 pairs, at most 6', 'pair 7 of its preview is 80 characters, at most 79', 'they are 13, at most 12', 'what stands still does not stand: it is 401 characters, at most 400', 'what stands still in short does not stand: it is 26 characters, at most 25', 'what is done meanwhile does not stand: it is 201 characters, at most 200', 'what happens without an answer does not stand: it is 401 characters, at most 400']) {
    assert.ok(r.all.includes(said), `${said}\nis not in\n${r.all}`);
  }
  const fits = full();
  fits.context = `a${'👨‍👩‍👧'.repeat(LIMITS.context - 1)}`;
  fits.details = Array.from({ length: 400 }, () => 'word').join(' ');
  fits.files = pictures.slice(1);
  e.ok(['ask', '--blocks', String(card), '--file', fileOf(e, 'fits.json', fits)]);
}));

test('A question with five options and a context over its limit is refused once, with the number of options and the length of the context both named, each with its limit.', withEnv({ git: false }, (e) => {
  made(e);
  const q = { ...full(), context: 'z'.repeat(LIMITS.context + 1), weight: 0, by: '2090-02-31T10:00' };
  q.options = [q.options[0], ...Array.from({ length: 4 }, (_, i) => ({ choice: `way ${i}`, leads: 'it follows' }))];
  const r = e.run(ask(e, fileOf(e, 'q.json', q)));
  assert.notEqual(r.code, 0);
  for (const said of ['there are 5: give two to four', 'it is 12001 characters, at most 12000', 'it goes only with a "weight" of 1 to 3', 'on a day that exists']) assert.ok(r.all.includes(said), `${said}\nis not in\n${r.all}`);
  assert.equal(r.all.split('the context does not stand').length, 2);
}));

test('A question, a choice, an effect and an advice exactly at their limits, written in letters with combining marks or in emoji, are recorded.', withEnv({ git: false }, (e) => {
  made(e);
  const marked = (n) => 'e\u0301'.repeat(n);
  const q = full();
  q.text = `${marked(LIMITS.text - 1)}?`;
  q.options[0] = { choice: `a${'👨‍👩‍👧'.repeat(LIMITS.choice - 1)}`, leads: marked(LIMITS.leads), recommended: marked(LIMITS.recommended) };
  e.ok(ask(e, fileOf(e, 'q.json', q)));
}));

test('A question whose preview holds a pair with a text of one sign, such as a dash or a tick, is recorded and shown with that pair as written.', withEnv({ git: false }, (e) => {
  made(e);
  const q = full();
  q.options[0].preview = [['price', '–'], ['✓', 'print']];
  q.by = '2090-01-31T10:00';
  e.ok(ask(e, fileOf(e, 'q.json', q)));
  const shown = e.ok(['show', 'Q1']);
  assert.ok(shown.includes('price | –') && shown.includes('✓ | print'), shown);
  assert.match(shown, /^answer wanted by: 2090-01-31T10:00[+-]\d\d:\d\d$/m);
}));

// One example of each kind of fault: the part it stands on, what is said of it, what it changes, and the field it takes, so that two of
// one field are not laid together.
const long = (most) => 'z'.repeat(most + 1);
const option = (n, more) => (q) => Object.assign(q.options[n - 1], more);
const FAULTS = [
  ['short', 'the short name', 'it is 46 characters', (q) => { q.short = long(LIMITS.short); }],
  ['short', 'the short name', 'it is one string', (q) => { q.short = 7; }],
  ['text', 'the question', 'it is 302 characters', (q) => { q.text = `${long(LIMITS.text)}?`; }],
  ['text', 'the question', 'it is missing', (q) => { delete q.text; }],
  ['text', 'the question', 'it is one string', (q) => { q.text = 7; }],
  ['text', 'the question', 'it does not end with a question mark', (q) => { q.text = 'Tell me the colour'; }],
  ['context', 'the context', 'it is 12001 characters', (q) => { q.context = long(LIMITS.context); }],
  ['context', 'the context', 'it is missing', (q) => { delete q.context; }],
  ['context', 'the context', 'it is one string', (q) => { q.context = ['x']; }],
  ['context', 'the context', 'it holds a file name', (q) => { q.context = 'The colour lives in views.mjs.'; }],
  ['details', 'the details', 'they are 6001 characters', (q) => { q.details = long(LIMITS.details); }],
  ['details', 'the details', 'they are 2 words', (q) => { q.details = 'too short'; }],
  ['details', 'the details', 'it is one string', (q) => { q.details = false; }],
  ['options', 'the number of options', 'there are 5', (q) => { q.options.push(...[3, 4, 5].map((n) => ({ choice: `way ${n}`, leads: 'it follows' }))); }],
  ['options', 'the number of options', '"options" is a list', (q) => { q.options = 'gold'; }],
  ['choice', 'option 2', 'its choice is 121 characters', option(2, { choice: long(LIMITS.choice) })],
  ['choice', 'option 2', 'it has no choice', (q) => { delete q.options[1].choice; }],
  ['choice', 'option 2', 'its choice is one string', option(2, { choice: 7 })],
  ['leads', 'option 2', 'what it leads to is 401 characters', option(2, { leads: long(LIMITS.leads) })],
  ['leads', 'option 2', 'it does not say what it leads to', (q) => { delete q.options[1].leads; }],
  ['leads', 'option 2', 'what it leads to is one string', option(2, { leads: 7 })],
  ['field', 'option 2', 'there is no such part as "colour"', option(2, { colour: 1 })],
  ['preview', 'option 2', 'its preview has 7 pairs', option(2, { preview: Array.from({ length: 7 }, () => ['a', 'b']) })],
  ['preview', 'option 2', 'its preview is a list of pairs', option(2, { preview: ['a'] })],
  ['advice', 'the reason', 'it is 401 characters', option(1, { recommended: long(LIMITS.recommended) })],
  ['advice', 'the reason', 'it is one string', option(1, { recommended: 7 })],
  ['advice', 'the recommendation', 'it is missing', (q) => { delete q.options?.[0].recommended; }],
  ['advice', 'the recommendation', 'option 1 is recommended already', option(2, { recommended: 'also this one' })],
  ['files', 'the pictures and files', 'they are 13', (q, pictures) => { q.files = pictures; }],
  ['files', 'what there is to look at', 'card 1 has no exhibit none.png', (q) => { q.files = ['1/none.png']; }],
  ['files', 'what there is to look at', '"files" is a list of strings', (q) => { q.files = 7; }],
  ['links', 'what there is to look at', 'ftp://x is no http', (q) => { q.links = ['ftp://x']; }],
  ['weight', 'the weight', '"weight" is 0', (q) => { q.weight = 7; }],
  ['stands', 'what stands still', 'it is 401 characters', (q) => { q.stands = long(LIMITS.stands); }],
  ['stands_short', 'what stands still in short', 'it is 26 characters', (q) => { q.stands_short = long(LIMITS.stands_short); }],
  ['meanwhile', 'what is done meanwhile', 'it is 201 characters', (q) => { q.meanwhile = long(LIMITS.meanwhile); }],
  ['without', 'what happens without an answer', 'it is 401 characters', (q) => { q.without = long(LIMITS.without); }],
  ['permanent', '"permanent"', 'it is true or false', (q) => { q.permanent = 'yes'; }],
  ['by', '"by"', 'it is a moment still to come', (q) => { q.by = '2090-02-31T10:00'; }],
  ['unknown', '"colour"', 'there is no such part', (q) => { q.colour = 'x'; }],
];
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('every two faults of a question file are both told in the one refusal', withEnv({ git: false }, (e) => {
  made(e);
  const card = e.matter('the invoice page', ['--c', '[see] ok']);
  const pictures = Array.from({ length: LIMITS.pictures + 1 }, (_, i) => {
    e.ok(['exhibit', String(card), fileOf(e, `shot${i}.png`, 'x')]);
    return `${card}/shot${i}.png`;
  });
  const missed = [];
  let pairs = 0;
  for (const [i, a] of FAULTS.entries()) {
    for (const b of FAULTS.slice(i + 1)) {
      // the list of options replaced by a word leaves none to be wrong
      const gone = [a, b].some((f) => f[2] === '"options" is a list') && [a, b].some((f) => ['choice', 'leads', 'field', 'preview', 'advice'].includes(f[0]));
      if (a[0] === b[0] || gone) continue;
      pairs++;
      const q = full();
      a[3](q, pictures);
      b[3](q, pictures);
      const r = e.run(ask(e, fileOf(e, 'q.json', q)));
      const said = r.all.split('. A question to the owner has')[0];
      const told = ([, part, problem]) => new RegExp(`${escaped(part)} does not stand: (?:(?! does not stand).)*${escaped(problem)}`, 's').test(said);
      if (r.code === 0 || !told(a) || !told(b)) missed.push(`${a[1]}: ${a[2]} + ${b[1]}: ${b[2]}\n  ${said.slice(0, 600)}`);
    }
  }
  assert.ok(pairs > 600, `${pairs} pairs`);
  assert.equal(missed.length, 0, `${missed.length} of ${pairs} pairs\n${missed.slice(0, 8).join('\n')}`);
  assert.doesNotMatch(e.ok(['list', 'questions']), /^Q\d/m);
}));

test('a question with no question in it is refused with nothing recorded, whoever asks and with whatever words', withEnv({ git: false }, (e) => {
  made(e);
  const q = full();
  delete q.text;
  for (const extra of [[], ['--words', 'ask me this']]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(ask(e, fileOf(e, 'q.json', q), extra)); }), false);
    assert.notEqual(r.code, 0);
    assert.match(r.all, /the question does not stand: it is missing/);
  }
}));
