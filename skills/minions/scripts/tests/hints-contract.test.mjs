import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, codeOf, wtOf, script } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { watchEvents } from '../lib/watch.mjs';

// a refusal that names who calls rather than what is asked: the command was printed to someone who may not run it
const WHO = /this call comes from|is the owner's: it needs his exact words|you carry B\d+|only the agent that added it|is the console's|needs the owner's say-so|only the lead (?:retires|brings)|is the lead's to ask/;
// commands that keep running or reach outside the board
const SKIP = new Set(['watch', 'serve', 'hub', 'use', 'engine', 'sync', 'stop', '_engine', '_exec']);
const PROSE = new Set(['then', 'or', 'and', 'to', 'for', 'with', 'if', 'when', 'which', 'that', 'as', 'it', 'is', 'are', 'gives', 'shows', 'lists', 'records', 'makes', 'takes', 'puts', 'reads', 'runs', 'brings', 'starts', 'mends', 'frees', 'the', 'a', 'an', 'once', 'until', 'before', 'after', 'in', 'on', 'nothing', 'no', '—', '·', '|', '=>']);

// the minions commands a text prints, each as its arguments, its placeholders filled with plain words
function printedCommands(text) {
  const out = [];
  const re = /(?:^|[\s(`'"→:])minions (?=[a-z_])/g;
  let m;
  while ((m = re.exec(text))) {
    let i = m.index + m[0].length;
    const args = [];
    for (;;) {
      while (text[i] === ' ') i++;
      if (i >= text.length || text[i] === '\n' || text[i] === '`') break;
      let tok;
      let quoted = false;
      if (text[i] === '"') {
        const end = text.indexOf('"', i + 1);
        if (end < 0) break;
        tok = text.slice(i + 1, end);
        i = end + 1;
        quoted = true;
      } else {
        let j = i;
        while (j < text.length && !/[\s`]/.test(text[j])) j++;
        tok = text.slice(i, j);
        i = j;
      }
      if (!quoted && args.length && PROSE.has(tok)) break;
      let stop = false;
      if (!quoted) {
        const t = tok.replace(/[),;:]+$/, '');
        if (t !== tok || (/\.$/.test(t) && !/^(\.\.\.|…)$/.test(t))) stop = true;
        tok = t.replace(/\.$/, '');
        if (!tok) break;
      }
      args.push(tok);
      if (stop || (!quoted && /[)]/.test(text[i] ?? ''))) break;
    }
    const filled = args.map((a) => a.replace(/<[^<>]*>/g, 'x').replace(/^(…|\.\.\.)$/, 'a plain note of a few words').replace(/…/g, 'more'));
    if (filled.length && !SKIP.has(filled[0])) out.push(filled);
  }
  return out;
}

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const cardOf = (b, no) => [...b.cards.values()].find((c) => String(c.no) === String(no));

// runs every command a text prints, as the one it is printed to, and gives back those refused because of who calls
function refusedForWho(e, text, as) {
  const cmds = printedCommands(text);
  const refused = [];
  for (const args of cmds) {
    const r = e.run(args, as);
    if (r.code !== 0 && WHO.test(r.err)) refused.push(`minions ${args.join(' ')}\n  ${r.err.split('\n').filter(Boolean).join('\n  ')}`);
  }
  return { cmds, refused };
}

function board(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  commitFile(e.dir, 'CHANGELOG.md', '# Changelog\n\n## Unreleased\n', 'changelog');
  e.ok(['add', 'totals', '--plain', 'A total can be off by one cent.', '--c', '[see] totals add up', '--class', 'critical', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'export', '--plain', 'You cannot export the list.', '--c', '[see] it exports', '--area', 'b', '--words', 'w']);
  e.ok(['add', 'an idea', '--kind', 'idea', '--plain', 'You would find things sooner.']);
}

test('for each role on a fixture board, and for each matter the watch sends the lead, every printed command runs and none is refused because of who calls', withEnv({}, (e) => {
  board(e);
  const check = (who, text, as) => {
    const r = refusedForWho(e, text, as);
    assert.ok(r.cmds.length, `${who}: its text prints commands`);
    assert.deepEqual(r.refused, [], `${who} is told to run commands it may not`);
  };
  // what the hub sends the lead's thread, each matter as its line and the command that settles it
  const decide = () => watchEvents(libCtx(e)).filter((x) => x.event === 'decide').map((x) => `${x.line}   → ${x.cmd}`).join('\n');

  const wt = wtOf(e.ok(['dispatch', '1']));
  check('the worker', e.ok(['brief', 'B1'], { cwd: wt }), { cwd: wt });

  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'export.txt', 'csv\n', 'export');
  e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: { state: 'stuck', note: 'which format do they want for the export' } } }) });
  assert.ok(libCtx(e).board().questionsOpen()[0], 'the stop asks a question');
  check('the lead on a stop', decide(), {});

  commitFile(wt, 'totals.txt', 'right\n', 'totals');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt', changelog: 'fixed: Totals are right now.' } } }) });
  const review = e.ok(['review', 'B1']);
  const rwt = review.match(/^V1 open: .* · (\S+)$/m)?.[1];
  assert.ok(rwt, review);
  const reviewer = { cwd: rwt, env: { MINIONS_BY: 'r1', MINIONS_REVIEW_CODE: codeOf(review) } };
  check('the reviewer', e.ok(['brief', 'V1'], reviewer), reviewer);

  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  e.ok(['add', 'waits for the whole suite', '--c', '[run] it works', '--area', 'c', '--words', 'w']);
  e.ok(['done', '4', '--note', 'made by hand', '--by', 'w7']);
  check('the lead on a wait', decide(), {});

  e.ok(['set', 'stale', '0', '--words', 'at once']);
  e.ok(['add', 'another idea', '--kind', 'idea', '--plain', 'You would wait less.']);
  e.ok(['consider', '5', '--note', 'worth a look']);
  check('the lead on a card in consideration', decide(), {});

  check('the console', e.ok(['next']), {});
}));

// the arguments of a try line, as a shell reads the line the tool quoted
function tryArgs(err) {
  const line = err.match(/^try: minions (.*)$/m)?.[1];
  assert.ok(line, err);
  const args = [];
  const re = /"((?:\\.|[^"\\])*)"|(\S+)/g;
  let m;
  while ((m = re.exec(line))) args.push(m[1] != null ? m[1].replace(/\\(.)/g, '$1') : m[2]);
  return args;
}

test('add --from with a value it refuses prints a try line whose command is accepted', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'export', '--plain', 'You cannot export the list.', '--c', '[see] it exports', '--words', 'w']);
  for (const from of ['minions-lead handover', 'handover, 1', 'V9 handover 1', 'Q7 R8', '1 77 x']) {
    const refused = e.run(['add', `a fault from a handover: ${from}`, '--plain', 'The export loses the last row.', '--c', '[see] the last row is exported', '--from', from]);
    assert.equal(refused.code, 1, refused.all);
    const again = e.run(tryArgs(refused.err));
    assert.equal(again.code, 0, `--from "${from}": the try line is refused too\n${refused.err}\n${again.all}`);
    assert.match(again.out, /^\d+ /m);
  }
  assert.equal(e.events().filter((x) => x.do === 'card.add' && x.title.startsWith('a fault from a handover')).length, 5);
}));
