import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { commitFile, wtOf } from '../helpers.mjs';
import { Ctx } from '../../lib/context.mjs';
import { watchEvents } from '../../lib/watch.mjs';
import { parseArgs } from '../../lib/args.mjs';

const entry = (question) => ({ question, context: 'It was done while other work was on its way.', options: ['leave it => it stays', 'undo it => it goes back'], recommend: 1, because: 'nothing broke' });
const QUESTIONS = ['The sign-in page changed: keep it?', 'The colours changed: keep them?', 'A menu was added: keep it?', 'The title changed: keep it?'];

const libCtx = (e) => new Ctx({ args: parseArgs([], new Set()), cwd: e.dir, env: e.env(), stdin: () => '', command: 'watch' });

function reviewed(e) {
  e.board('a shop');
  e.ok(['set', 'review.standard', 'before', '--words', 'yes']);
  const req = e.leaf('it is safe', '[see] nobody sees it');
  const no = e.ok(['add', '--under', `${req}.1`, '--words', 'do it', '--class', 'critical']).match(/^(\d+) /m)[1];
  const wt = wtOf(e.ok(['dispatch', no]));
  commitFile(wt, 'app.txt', 'open\n', 'add the page');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'app.txt'], { cwd: wt });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'all', drift: QUESTIONS.map(entry) }));
  e.ok(['verdict', 'V1', '--code', code]);
  return { req, no };
}

test('each drift entry reaches the lead as a watch event and ends with a criterion, a card, a question or his words, which show prints', withEnv({}, (e) => {
  const { req } = reviewed(e);
  const watched = watchEvents(libCtx(e)).filter((x) => x.event === 'decide').map((x) => x.line);
  for (const [i] of QUESTIONS.entries()) assert.ok(watched.some((l) => l.startsWith('drift · ') && l.includes(`(V1 drift ${i + 1})`)), watched.join('\n'));
  const note = ['--note', 'seen'];
  for (const [args, why] of [
    [[...note], /settled with one of --criterion, --card, --asked, --words/],
    [['--left', ...note], /has no option --left/],
    [['--criterion', `${req}.2`, ...note], /has criteria 1 to 1/],
    [['--criterion', '99.1', ...note], /there is no requirement 99/],
  ]) {
    const r = e.run(['drift', 'V1', '1', ...args]);
    assert.notEqual(r.code, 0, r.all);
    assert.match(r.err, why);
  }
  e.ok(['drift', 'V1', '1', '--criterion', `${req}.1`, ...note]);
  const card = e.ok(['add', '--under', `${req}.1`, '--words', 'take it out']).match(/^(\d+) /m)[1];
  e.ok(['drift', 'V1', '2', '--card', card, ...note]);
  const q = e.ok(['ask', 'A menu was added: keep it?', '--context', 'It was done while other work was on its way.', '--option', 'leave it => it stays', '--option', 'undo it => it goes back', '--recommend', '1', '--because', 'nothing broke', '--scope', 'once', '--nothing-waits']).match(/\bQ\d+\b/)[0];
  e.ok(['drift', 'V1', '3', '--asked', q, ...note]);
  e.ok(['drift', 'V1', '4', '--words', 'leave the title', ...note]);
  const shown = e.ok(['show', 'V1']);
  assert.match(shown, new RegExp(`→ asked for by ${req}\\.1 \\(V1 drift 1\\)`));
  assert.match(shown, new RegExp(`→ filed as card ${card} \\(V1 drift 2\\)`));
  assert.match(shown, new RegExp(`→ asked the owner as ${q}`));
  assert.match(shown, /→ kept by his words: "leave the title" \(V1 drift 4\)/);
  assert.doesNotMatch(e.ok(['next']), /saw work that went beyond/);
}));
