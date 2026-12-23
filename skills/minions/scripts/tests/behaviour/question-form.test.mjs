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
  refused({ ...full(), colour: 'x' }, [], /"colour": there is no such part.*Its form/);
  refused({ ...full(), weight: 7, by: '2090-01-31' }, [], /"weight".*"by": a moment still to come, with its hour/);
  refused({ ...full(), weight: 0 }, [], /"stands_short": only with a "weight" of 1 to 3/);
  refused(full(), ['--context', 'x'], /the context: it is in the file and on the command line/);
  refused('{"short":"a","short":"b"}', [], /"short": it is given twice/);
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
  for (const said of ['the short name is 46 characters, at most 45', 'the question is 301 characters, at most 300', 'the context is 12001 characters, at most 12000', 'the details are 6001 characters, at most 6000', 'the details are 1 words, from 15 to 400', 'option 1, the choice is 121 characters, at most 120', 'option 1, what it leads to is 401 characters, at most 400', 'the reason is 401 characters, at most 400', 'option 1 has 7 pairs in its preview, at most 6', 'pair 7 of its preview is 80 characters, at most 79', 'the pictures and files are 13, at most 12', 'what stands still is 401 characters, at most 400', 'what stands still in short is 26 characters, at most 25', 'what is done meanwhile is 201 characters, at most 200', 'what happens without an answer is 401 characters, at most 400']) {
    assert.ok(r.all.includes(said), `${said}\nis not in\n${r.all}`);
  }
  const fits = full();
  fits.context = `a${'👨‍👩‍👧'.repeat(LIMITS.context - 1)}`;
  fits.details = Array.from({ length: 400 }, () => 'word').join(' ');
  fits.files = pictures.slice(1);
  e.ok(['ask', '--blocks', String(card), '--file', fileOf(e, 'fits.json', fits)]);
}));
