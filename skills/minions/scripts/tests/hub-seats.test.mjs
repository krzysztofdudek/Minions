import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, PATIENCE } from './helpers.mjs';
import { seatsView } from '../lib/seats.mjs';
import { HEAD, WORK, state, startHub, stopHub, until, home, board, column, eventsOf, agentsDone } from './hub-drive-kit.mjs';

const SEATED = `${HEAD}const root = process.env.MINIONS_ROOT;
const log = path.join(root, '..', '..', 'seats.log');
const say = (what) => fs.appendFileSync(log, path.basename(root) + ' ' + what + ' ' + Date.now() + '\\n');
say('start');
const flags = [path.join(root, '..', 'release-' + path.basename(root)), path.join(root, '..', 'release-' + path.basename(root) + '-' + label)];
for (const end = Date.now() + ${PATIENCE}; !flags.some((f) => fs.existsSync(f)) && Date.now() < end;) await new Promise((r) => setTimeout(r, 100));
say('end');
${WORK}`;

function seatLog(e) {
  const file = path.join(e.base, 'seats.log');
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  const rows = lines.map((l) => {
    const [board, what, at] = l.split(' ');
    return { board, what, at: Number(at) };
  });
  let now = 0;
  let most = 0;
  for (const r of [...rows].sort((x, y) => x.at - y.at || (x.what === 'end' ? -1 : 1))) {
    now += r.what === 'start' ? 1 : -1;
    most = Math.max(most, now);
  }
  return { starts: rows.filter((r) => r.what === 'start'), most };
}

const history = (dir) => `${path.basename(dir)}: ${eventsOf(dir).filter((x) => ['agent.start', 'agent.end', 'batch.report', 'batch.fail', 'batch.land'].includes(x.do)).map((x) => `${x.id.split('.')[1]} ${x.do} ${(x.ref ?? x.batch ?? x.agent).split('.')[1]}${x.state ? ` ${x.state}` : ''}`).join(', ')}`;

test('a machine limit of 2 agents holds over two boards the hub drives: never more than 2 run, and a free seat goes to the board that waits', withEnv({ git: false }, async (e) => {
  const h = home(e, 'home', { hub: { find: [path.join(e.base, 'boards', '*')], agents: 2 } });
  const env = { MINIONS_HOME: h };
  const alpha = board(e, 'alpha', { worker: SEATED });
  const beta = board(e, 'beta', { worker: SEATED });
  for (const n of [1, 2, 3]) e.ok(['add', '--tag', 'feature:work', `alpha work ${n}`, '--c', 'works', '--area', `a${n}`, '--words', 'w'], { cwd: alpha });
  const release = (dir) => fs.writeFileSync(path.join(e.base, 'boards', `release-${path.basename(dir)}`), '');
  const hub = await startHub(e, h);
  try {
    await until('alpha takes both seats', () => seatLog(e).starts.filter((s) => s.board === 'alpha').length === 2);
    for (const n of [1, 2, 3]) e.ok(['add', '--tag', 'feature:work', `beta work ${n}`, '--c', 'works', '--area', `b${n}`, '--words', 'w'], { cwd: beta });
    await until('beta waits for a seat', () => seatsView(env).waiting.some((w) => w.name === 'beta'));
    assert.equal(seatLog(e).starts.length, 2, 'nothing more starts while both seats are taken');
    assert.equal(seatsView(env).running, 2);

    const status = e.ok(['hub', '--status'], { cwd: e.base, env });
    assert.match(status, /^2 of 2 agents at once on this machine · waiting for a seat: (alpha, )?beta(, alpha)?$/m);
    assert.match((await state(hub.url)).machine.head, /^2 agents at work · 2 of 2 at once on this machine, (alpha, )?beta(, alpha)? waits? for a seat · /);
    const health = e.json(['health'], { cwd: beta, env });
    assert.equal(health.seats.text.startsWith('2 of 2 · waiting for a seat: '), true, health.seats.text);
    assert.equal(health.seats.here, true);
    assert.match(e.json(['board'], { cwd: beta, env }).next.find((x) => x.kind === 'dispatch').waits, /^a seat on this machine \(2 of 2 agents at once\)$/);

    fs.writeFileSync(path.join(e.base, 'boards', 'release-alpha-B1'), '');
    await until('alpha\'s first card lands', () => column(e, alpha, 1) === 'done');
    await until('beta gets the seat alpha freed', () => seatLog(e).starts.length >= 3);
    assert.equal(seatLog(e).starts[2].board, 'beta', 'the seat alpha frees goes to beta, which holds none, and not to alpha\'s third card');
    assert.equal(seatLog(e).most, 2);
    release(alpha);
    release(beta);
    await until('every card lands', () => [alpha, beta].every((d) => [1, 2, 3].every((n) => column(e, d, n) === 'done')));
    const seen = seatLog(e);
    assert.equal(seen.starts.length, 6, `6 batches take 6 agents, ${seen.starts.length} started; ${[alpha, beta].map(history).join('; ')}`);
    assert.ok(seen.most <= 2, `at most 2 agents ran at once, saw ${seen.most}`);
    assert.deepEqual([...new Set(seen.starts.map((s) => s.board))].sort(), ['alpha', 'beta']);
  } finally {
    release(alpha);
    release(beta);
    await stopHub(e, h, hub.child);
    await agentsDone([alpha, beta]);
  }
}));
