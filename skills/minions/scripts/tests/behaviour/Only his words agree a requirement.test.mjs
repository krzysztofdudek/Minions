import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { FIXED } from '../../lib/config.mjs';
import fs from 'node:fs';

const words = ['--words', 'tak'];
const SUM = '[see] totals add up';
const TAX = '[see] tax is rounded once';

const proposal = (e, title) => {
  e.ok(['add', title, '--kind', 'requirement', '--plain', `${title}.`, '--c', SUM]);
  return Number(e.ok(['requirements']).match(new RegExp(`^(\\d+) · ${title} `, 'm'))[1]);
};
const isAgreed = (e, no) => ['agreed', 'delivered'].includes(e.thing(no).column);
const textOf = (e, no) => [...e.ok(['show', String(no)]).matchAll(/^ {2}\d+\. \w+: (\[see\] [^:\n]+)/gm)].map((m) => m[1]);
const refused = (e, args, opts) => {
  const r = e.run(args, opts);
  assert.notEqual(r.code, 0, `minions ${args.join(' ')} went through\n${r.all}`);
  return r.all;
};
// an agreed requirement with a card under it, so that an agent's edit of its text waits as a change
const built = (e) => {
  const req = e.leaf('invoices add up', SUM);
  const card = Number(e.ok(['add', '--under', `${req}.1`, ...words]).match(/^(\d+) /m)[1]);
  return { req, card };
};

const rewrite = (dir, change) => {
  for (const entry of fs.readdirSync(dir, { recursive: true })) {
    const file = path.join(dir, entry);
    if (file.endsWith('.md')) fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')));
  }
};

// each way in, tried without his words: it returns the requirement that must not be agreed, or must still read as it did
const WAYS = {
  'accept of one requirement': (e) => {
    const no = proposal(e, 'one');
    assert.match(refused(e, ['accept', String(no)]), /takes the owner's words/);
    return { waits: [no] };
  },
  'accept of a list': (e) => {
    const list = [proposal(e, 'first'), proposal(e, 'second')];
    refused(e, ['accept', list.join(',')]);
    return { waits: list };
  },
  'accept of a selector and of all': (e) => {
    const no = proposal(e, 'selected');
    refused(e, ['accept', '--select', 'kind:requirement']);
    refused(e, ['accept', 'all']);
    return { waits: [no] };
  },
  'accept in the name of the owner': (e) => {
    const no = proposal(e, 'named');
    refused(e, ['accept', String(no), '--by', 'owner']);
    refused(e, ['accept', String(no)], { env: { MINIONS_BY: 'owner' } });
    return { waits: [no] };
  },
  'filing under a rule of his that selects requirements': (e) => {
    e.ok(['decide', 'take every requirement', '--accepts', 'kind:requirement', '--scope', 'once', ...words]);
    e.ok(['add', 'filed by an agent', '--kind', 'requirement', '--plain', 'Filed.', '--c', SUM, '--by', 'r1']);
    const no = Number(e.ok(['requirements']).match(/^(\d+) · filed by an agent /m)[1]);
    return { waits: [no] };
  },
  'turning a matter taken into work into a requirement': (e) => {
    const no = e.matter('call them');
    assert.match(refused(e, ['edit', String(no), '--kind', 'requirement', '--result', 'merge', '--c', SUM]), /plain/);
    assert.equal(e.thing(no).kind, 'task');
    const out = e.ok(['edit', String(no), '--kind', 'requirement', '--result', 'merge', '--c', SUM, '--plain', 'They are called.']);
    assert.match(out, new RegExp(`requirement ${no} waits for his yes`));
    return { waits: [no] };
  },
  'an edit of an agreed text with work under it': (e) => {
    const { req } = built(e);
    e.ok(['edit', String(req), '--replace-c', SUM, '--replace-c', TAX]);
    return { reads: [req, [SUM]] };
  },
  'applying a change': (e) => {
    const { req } = built(e);
    e.ok(['edit', String(req), '--replace-c', SUM, '--replace-c', TAX]);
    assert.match(refused(e, ['change', 'apply', 'C1']), /his yes|owner's/);
    return { reads: [req, [SUM]] };
  },
  'agreeing a change that travels with a card, and landing that card': (e) => {
    const { req, card } = built(e);
    e.ok(['edit', String(req), '--replace-c', SUM, '--replace-c', TAX, '--with', String(card)]);
    refused(e, ['change', 'agree', 'C1']);
    refused(e, ['change', 'apply', 'C1']);
    e.ok(['edit', String(card), '--under', `${req}.2`]);
    e.run(['done', String(card), '--note', 'built']);
    return { reads: [req, [SUM]] };
  },
  'the act of an option, answered without his words': (e) => {
    const no = proposal(e, 'asked');
    e.ok(['ask', 'Do you want it?', '--context', 'A requirement waits.', '--option', 'Yes => it is agreed', '--option', 'No => it waits', '--recommend', '1', '--because', 'it is small', '--act', `1 accept ${no}`, '--scope', 'once']);
    refused(e, ['answer', 'Q1', 'yes', '--pick', '1']);
    return { waits: [no] };
  },
  'importing files with a changed text and a new requirement': (e) => {
    const { req } = built(e);
    const dir = path.join(e.base, 'files');
    e.ok(['requirements', 'export', dir]);
    rewrite(dir, (text) => text.replace('totals add up', 'totals add up twice'));
    e.ok(['requirements', 'import', dir]);
    assert.equal(e.json(['show', 'C1']).state, 'proposed');
    return { reads: [req, [SUM]] };
  },
};

for (const [way, tried] of Object.entries(WAYS)) {
  test(`without the owner's words no requirement is agreed: ${way}`, withEnv({}, (e) => {
    e.board('a shop that sells');
    const { waits = [], reads } = tried(e);
    for (const no of waits) assert.equal(isAgreed(e, no), false, `requirement ${no} stands agreed`);
    if (reads) assert.deepEqual(textOf(e, reads[0]), reads[1]);
  }));
}

test('no setting lets an agent agree a requirement, and there is none that sets a branch to decide', withEnv({}, (e) => {
  e.board('a shop that sells');
  for (const args of [['branch', '1', 'decide'], ['set', 'branch.1', 'decide'], ['set', 'branch.decide', 'true']]) {
    refused(e, [...args, ...words]);
  }
  const values = Object.entries(FIXED).flatMap(([key, spec]) => (spec.values ? spec.values : spec.type === 'bool' ? ['true', 'false'] : []).map((value) => [key, String(value)]));
  assert.ok(values.length > 20);
  values.forEach(([key, value], i) => {
    if (e.run(['set', key, value, ...words]).code !== 0) return;
    const no = proposal(e, `under setting ${i}`);
    refused(e, ['accept', String(no)]);
    assert.equal(isAgreed(e, no), false, `${key} ${value} agreed requirement ${no}`);
  });
}));
