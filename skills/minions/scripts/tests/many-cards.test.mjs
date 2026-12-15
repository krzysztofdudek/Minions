import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf } from './helpers.mjs';

const CARDS = [
  { title: 'sign in', area: 'auth', class: 'critical' },
  { title: 'sign out', area: 'auth' },
  { title: 'reset a password', area: 'auth', class: 'critical' },
  { title: 'list invoices', area: 'billing' },
  { title: 'number invoices', area: 'billing' },
  { title: 'fix a typo in the footer', area: 'billing', class: 'routine' },
  { title: 'search by name', area: 'search' },
  { title: 'search by date', area: 'search' },
  { title: 'charge a card', area: 'payments', class: 'critical' },
  { title: 'export to a file', area: 'export' },
  { title: 'import from a file', area: 'export', class: 'routine' },
  { title: 'a dark theme', area: 'page' },
];
const CRITICAL = CARDS.flatMap((c, i) => (c.class === 'critical' ? [i + 1] : []));
const SENT_BACK = [1, 9];
const FOUND_BY_DEBT_REVIEW = 4;

function inbox(e, label, data) {
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${label}.json`), JSON.stringify(data));
}

function probeFor(e, label, file) {
  const dir = path.join(e.dir, '.minions', 'probes', label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'there.mjs'), `import fs from 'node:fs';\nprocess.exit(fs.existsSync(${JSON.stringify(file)}) ? 0 : 1);\n`);
  return `node {probes}/${label}/there.mjs`;
}

function finding(e, label, about, blocks) {
  return { breaks: { card: about, quote: 'green' }, plain: 'The owner would lose work.', title: `card ${about} misses a case`, why: 'users hit it', blocks, about, probe: probeFor(e, label, `fixed-${about}.txt`) };
}

function standIns(e) {
  const worktrees = new Map();
  const owed = new Map();
  const foundIn = new Map();
  const seen = { reviewed: new Set(), sentBack: new Set(), debtReviews: 0 };
  const cardsOf = (label) => e.json(['show', label]).cards.map(Number);

  function work(label, files) {
    const wt = worktrees.get(label);
    for (const [file, no] of files) commitFile(wt, file, `${label}\n`, `${no}: ${file}`);
    e.ok(['report', label, '--done', 'all', '--note', files.map(([f]) => f).join(' ')], { cwd: wt });
  }

  function dispatch(args) {
    const out = e.ok(args);
    const [, label, wt] = out.match(/^(B\d+) open: .* · (.+)$/m);
    worktrees.set(label, wt);
    e.ok(['brief', label], { cwd: wt });
    const nos = args.slice(1).map(Number);
    work(label, nos.map((no) => [foundIn.has(no) ? `fixed-${foundIn.get(no)}.txt` : `card-${no}.txt`, no]));
  }

  function review(args) {
    const out = e.ok(args);
    const label = out.match(/^(V\d+) open/m)[1];
    const code = codeOf(out);
    e.ok(['brief', label, '--code', code]);
    const findings = [];
    if (args[1] === '--debt') {
      if (!seen.debtReviews++) findings.push(finding(e, label, FOUND_BY_DEBT_REVIEW, true));
    } else {
      const batch = args[1];
      const nos = cardsOf(batch);
      for (const no of nos) seen.reviewed.add(no);
      for (const no of nos.filter((x) => SENT_BACK.includes(x) && !seen.sentBack.has(x))) {
        seen.sentBack.add(no);
        owed.set(batch, no);
        findings.push(finding(e, label, no, true));
      }
    }
    inbox(e, label, { findings, covered: 'the whole diff' });
    e.ok(['verdict', label, '--code', code]);
    if (args[1] === '--debt' && findings.length) {
      const filed = e.json(['list', 'cards']).cards.find((c) => c.title === findings[0].title);
      foundIn.set(Number(filed.no), FOUND_BY_DEBT_REVIEW);
      e.ok(['accept', String(filed.no), '--words', 'fix it first']);
    }
  }

  function fix(args) {
    const label = args[1];
    assert.ok(owed.has(label), `${label} came back for a reason no stand-in gave`);
    const no = owed.get(label);
    owed.delete(label);
    work(label, [[`fixed-${no}.txt`, no]]);
  }

  return {
    seen,
    move({ cmd }) {
      const args = cmd.split(/\s+/).slice(1);
      if (args[0] === 'dispatch') dispatch(args);
      else if (args[0] === 'review') review(args);
      else if (args[0] === 'show' && /^B\d+$/.test(args[1])) fix(args);
      else if (args[0] === 'land') e.ok(args);
      else assert.fail(`no stand-in makes this move: ${cmd}`);
    },
  };
}

test('about twelve cards of mixed class and area go through the whole tool to a finished board', withEnv({}, (e) => {
  // started from a session in T3, whose thread leads the board: next asks for no lead thread
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`], { env: { T3CODE_THREAD_ID: 'the-lead-thread' } });
  e.ok(['add', '-', '--words', 'make them'], { input: JSON.stringify({ cards: CARDS.map((c) => ({ ...c, c: ['[run] green'], tags: ['feature:work'] })) }) });
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);

  const standIn = standIns(e);
  // a drained board's debt waits for the release, whose gate asks for its review
  const owed = () => (/^not ready: .*\bdebt \d/m.test(e.run(['gate']).all) ? [{ cmd: 'minions review --debt' }] : []);
  let moves = e.json(['next']).moves;
  for (let made = 0; moves.length; made++) {
    assert.ok(made < 60, `the board does not finish: ${JSON.stringify(moves)}`);
    standIn.move(moves[0]);
    for (const c of e.json(['list', 'cards', '--column', 'ready']).cards) if (!c.tags.includes('feature:work')) e.ok(['edit', String(c.no), '--tag', 'feature:work', '--words', 'the work is on']);
    moves = e.json(['next']).moves;
    if (!moves.length) moves = owed();
  }

  const cards = e.json(['list', 'cards']).cards;
  assert.equal(cards.length, CARDS.length + 1);
  assert.deepEqual(cards.filter((c) => c.column !== 'done').map((c) => `${c.no} ${c.column}`), []);
  assert.deepEqual([...standIn.seen.sentBack].sort((a, b) => a - b), SENT_BACK);
  assert.deepEqual(CRITICAL.filter((no) => !standIn.seen.reviewed.has(no)), []);
  assert.ok(standIn.seen.debtReviews > 0);
  const events = e.events();
  assert.equal(events.filter((x) => x.do === 'review.verdict' && x.verdict === 'changes').length, SENT_BACK.length);
  assert.deepEqual(events.filter((x) => x.do === 'batch.fail'), []);
  assert.match(e.ok(['gate']), /^ready$/m);
  assert.match(e.ok(['close', '--words', 'done']), /landings: /);
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions')));
}));
