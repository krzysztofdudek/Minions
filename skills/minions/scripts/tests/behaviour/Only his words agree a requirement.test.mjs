import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, makeRepo } from '../board.mjs';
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
  'moving a tree from another board': (e) => {
    const old = path.join(e.base, 'old');
    makeRepo(old);
    e.board('the old shop', [], { cwd: old });
    e.leaf('parcels are tracked', SUM, [], { cwd: old });
    const dir = path.join(e.base, 'tree');
    e.ok(['requirements', 'export', dir], { cwd: old });
    assert.match(refused(e, ['requirements', 'import', dir]), /needs his exact words/);
    assert.doesNotMatch(e.ok(['requirements']), /parcels are tracked/);
    return {};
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

// a change filed with his words whose account is still open, and a new requirement that joined it with them: his yes on the whole is held
const held = (e) => {
  const top = e.leaf('refunds', '[see] `refund.currency` sets the currency');
  const req = e.leaf('invoices', SUM);
  const card = Number(e.ok(['add', '--under', `${req}.1`, ...words]).match(/^(\d+) /m)[1]);
  e.ok(['edit', String(req), '--add-c', '[see] `refund.currency` is on the invoice', '--with', String(card), ...words]);
  const added = Number(e.ok(['add', 'receipts', '--kind', 'requirement', '--plain', 'Receipts come.', '--c', '[see] receipts come', '--in', 'C1', ...words]).match(/^(\d+) /m)[1]);
  assert.equal(isAgreed(e, added), false);
  return { top, req, card, added };
};
const answer = (e, no) => e.ok(['change', 'account', 'C1', String(no), '--as', 'untouched', '--why', 'it stays as it is']);

const EDITS = {
  'its criteria': ({ added }) => ['edit', String(added), '--replace-c', '[see] everything is free'],
  'its title': ({ added }) => ['edit', String(added), '--title', 'everything is free'],
  'its line for him': ({ added }) => ['edit', String(added), '--plain', 'Everything is free.'],
  'its document': ({ added }, e) => {
    fs.writeFileSync(path.join(e.dir, 'free.md'), 'Everything is free.\n');
    return ['edit', String(added), '--doc', 'free.md'];
  },
  'its parent': ({ added, top }) => ['edit', String(added), '--from', String(top)],
};

for (const [what, edit] of Object.entries(EDITS)) {
  test(`his held yes is let go by an edit of what it covers, without his words: ${what}`, withEnv({}, (e) => {
    e.board('a shop that sells');
    const at = held(e);
    assert.match(e.ok(edit(at, e)), /C1: .* that yes is let go and it waits for a new one/);
    e.run(['change', 'account', 'C1', String(at.top), '--as', 'untouched', '--why', 'it stays as it is']);
    assert.equal(isAgreed(e, at.added), false);
    assert.equal(e.json(['show', 'C1']).state, 'proposed');
    assert.match(e.ok(['next']), /C1 waits: .*it is the owner's/);
  }));
}

test('an answer to the account of a change changes no text, and his held yes then agrees it', withEnv({}, (e) => {
  e.board('a shop that sells');
  const { top, added } = held(e);
  assert.match(answer(e, top), /C1 agreed by the owner's words it was filed with/);
  assert.equal(isAgreed(e, added), true);
  assert.equal(e.json(['show', 'C1']).state, 'on its way');
}));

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
