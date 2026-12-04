import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Meter, commandLine } from './meter.mjs';
import { makeRepo, tmpDir, doTasks, doFix, diskSize, CHECK_CMD, FIX_MARK } from './repo.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MINIONS_ROOT = path.resolve(HERE, '..', '..');
export const MINIONS_SCRIPT = path.join(MINIONS_ROOT, 'skills', 'minions', 'scripts', 'minions.mjs');
const BIN = path.join(MINIONS_ROOT, 'bin');

export const GOAL = 'Build the next release of the travel planner from its design, its reviews and its usability test';
export const WORDS = 'build what the design asks, fix what the reviews and the test find, take every task in';
const MODEL_W = 'model-w';
const MODEL_R = 'model-r';

export async function runMinions(scenario, { mode = 'balanced', keep = false, log = false } = {}) {
  const base = tmpDir('bench-minions-');
  const repo = makeRepo(base);
  const env = { ...process.env, PATH: [BIN, process.env.PATH].join(path.delimiter) };
  for (const k of ['MINIONS_ROOT', 'MINIONS_BY', 'MINIONS_WORKTREES', 'MINIONS_DEBUG']) delete env[k];
  const meter = new Meter(['console', 'worker', 'reviewer']);
  meter.keepLog = log;
  const sizes = {};
  const snapshots = {};
  const counts = { boot: { calls: 0, read: 0 }, batches: 0, batchReviews: 0, debtReviews: 0, verdicts: { approve: 0, changes: 0, findings: 0 }, findingsRaised: 0, rework: 0, seeByHand: 0, debtReviewsAtEnd: 0 };
  let stopped = null;
  const refusals = [];

  const exec = (args, cwd = repo) => {
    const r = spawnSync(process.execPath, [MINIONS_SCRIPT, ...args], { cwd, env, encoding: 'utf8' });
    return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '', all: (r.stdout ?? '') + (r.stderr ?? '') };
  };
  const call = (role, args, { cwd = repo, mayFail = false } = {}) => {
    const r = exec(args, cwd);
    meter.call(role, commandLine(['minions', ...args]), r.all, { refused: r.code !== 0 });
    if (args[0] === 'next') {
      counts.boot.calls++;
      counts.boot.read += r.all.length;
    }
    if (r.code !== 0) refusals.push({ role, call: commandLine(['minions', ...args]), text: r.all.slice(0, 400) });
    if (r.code !== 0 && !mayFail) throw new Error(`minions ${args.join(' ')} (${role}) exited ${r.code}\n${r.all}`);
    return r;
  };
  const peek = (args, cwd = repo) => {
    const r = exec(args, cwd);
    if (r.code !== 0) throw new Error(`minions ${args.join(' ')} exited ${r.code}\n${r.all}`);
    return r.out;
  };
  const board = () => JSON.parse(peek(['board', '--json']));
  const lastLine = (text) => text.trim().split('\n').filter(Boolean).pop() ?? '';
  let freshNext = false;
  let lastNext = '';
  const startTurn = () => {
    lastNext = call('console', ['next']).out;
    freshNext = true;
  };
  const turn = (move) => {
    if (!freshNext) lastNext = call('console', ['next']).out;
    freshNext = false;
    return move();
  };
  const writeFile = (role, file, content) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    meter.file(role, file, content);
  };
  const codeOf = (prompt) => prompt.match(/ --code ([a-z0-9]+)/)?.[1];
  const spawnFrom = (out) => {
    const lines = out.split('\n');
    const i = lines.findIndex((l) => l.startsWith('Raise a fresh agent with exactly this prompt:'));
    return lines[i + 1];
  };

  const initArgs = ['init', GOAL, '--words', WORDS, '--intake', 'open', '--check', `fast=${CHECK_CMD}`];
  if (mode !== 'balanced') initArgs.push('--mode', mode);
  call('console', initArgs);

  const cardOf = new Map();
  const found = new Set();
  const taskOfCard = new Map();
  const ready = [];
  const agents = [];
  const work = new Map();
  let inflight = 0;
  let packetIdx = 0;
  let landedPackages = 0;
  let debtOpen = false;
  let middleTaken = false;
  let fixSeq = 0;
  const inbox = (label) => path.join(repo, '.minions', 'local', 'inbox', `${label}.json`);
  const probeDir = path.join(repo, '.minions', 'probes');

  const filePacket = () => {
    const packet = scenario.packets[packetIdx++];
    const cards = packet.tasks.map((t) => {
      const c = { title: t.title, why: t.why, c: [`[run] ${t.test}`] };
      if (t.judgement) c.c.push(`[see] ${t.judgement}`);
      if (t.cls !== 'standard') c.class = t.cls;
      c.area = `p${t.package}`;
      return c;
    });
    const kind = packet.tasks[0].type === 'design' ? 'task' : 'defect';
    const content = `{"defaults": {"kind": "${kind}"}, "cards": [\n${cards.map((c) => JSON.stringify(c)).join(',\n')}\n]}\n`;
    const file = path.join(base, 'packets', `packet-${packet.no}.json`);
    turn(() => {
      writeFile('console', file, content);
      const r = call('console', ['add', '--file', file]);
      const nos = [...r.out.matchAll(/^(\d+) (\w+)/gm)].map((m) => [Number(m[1]), m[2]]);
      if (nos.length !== packet.tasks.length) throw new Error(`add filed ${nos.length} cards for ${packet.tasks.length} tasks:\n${r.all}`);
      nos.forEach(([no, col], i) => {
        if (col !== 'ready') throw new Error(`card ${no} went to ${col}:\n${r.all}`);
        cardOf.set(packet.tasks[i].id, no);
        taskOfCard.set(no, packet.tasks[i]);
      });
    });
    for (const pkg of packet.packages) ready.push({ kind: 'package', pkg, cards: pkg.tasks.map((t) => cardOf.get(t.id)) });
  };

  const dispatch = (unit) => {
    const r = turn(() => call('console', ['dispatch', ...unit.cards.map(String), '--model', MODEL_W], { mayFail: true }));
    if (r.code !== 0) return false;
    const m = r.out.match(/^B(\d+) open: .* · (.+)$/m);
    unit.batch = Number(m[1]);
    unit.wt = m[2];
    counts.batches++;
    inflight++;
    meter.spawn('console', 'worker', spawnFrom(r.out));
    work.set(unit.batch, unit);
    agents.push({ role: 'worker', unit, stage: 'first' });
    return true;
  };

  const workerRun = (unit, stage) => {
    const brief = call('worker', ['brief', `B${unit.batch}`], { cwd: unit.wt }).out;
    if (unit.kind === 'package' && unit.pkg.no === scenario.middle && stage === 'first') sizes.workerBrief = { chars: brief.length, batch: `B${unit.batch}`, package: unit.pkg.no, tasks: unit.pkg.tasks.length };
    if (stage === 'first') {
      if (unit.kind === 'package') doTasks(unit.wt, unit.pkg.tasks, (t) => cardOf.get(t.id));
      else for (const f of unit.fixes) doFix(unit.wt, f.task, f.card);
    } else doFix(unit.wt, unit.pkg.tasks[0], unit.cards[0]);
    call('worker', ['run', 'fast'], { cwd: unit.wt });
    const args = ['report', `B${unit.batch}`, '--done', 'all'];
    if (unit.kind === 'package' && unit.pkg.judgement) args.push('--note', `the changed texts are in src/p${unit.pkg.no}`);
    const r = call('worker', args, { cwd: unit.wt });
    meter.message('worker', 'console', lastLine(r.out));
    return r.out;
  };

  const seeByHand = (about, why) => {
    const col = JSON.parse(peek(['show', String(about), '--json'])).column;
    if (col !== 'checking') return;
    turn(() => call('console', ['see', String(about), '--note', why]));
    counts.seeByHand++;
  };

  const afterLanding = (unit) => {
    inflight--;
    if (unit.kind === 'package') {
      landedPackages++;
      if (unit.seeAfter) seeByHand(unit.seeAfter, `the finding of the review about card ${unit.seeAfter} is fixed and its probe is green`);
      return;
    }
    for (const f of unit.fixes) if (f.aboutSee) seeByHand(f.about, `the fix for card ${f.about} landed with its probe green (card ${f.card})`);
  };

  const handleReport = (unit, out) => {
    if (/ landed at /.test(out)) return afterLanding(unit);
    if (/waits for a review/.test(out)) {
      const r = turn(() => call('console', ['review', `B${unit.batch}`, '--model', MODEL_R]));
      const m = r.out.match(/^V(\d+) open: .* · (.+)$/m);
      counts.batchReviews++;
      meter.spawn('console', 'reviewer', spawnFrom(r.out));
      agents.push({ role: 'reviewer', kind: 'batch', unit, review: Number(m[1]), wt: m[2], code: codeOf(spawnFrom(r.out)) });
      return;
    }
    throw new Error(`B${unit.batch}: unexpected answer to report:\n${out}`);
  };

  const finding = (pkg, review, aboutCard) => {
    const rel = `V${review}/p${pkg.no}.mjs`;
    const file = pkg.tasks[0].file;
    const src = `import fs from 'node:fs';\nconst f = '${file}';\nprocess.exit(fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('${FIX_MARK}') ? 0 : 1);\n`;
    writeFile('reviewer', path.join(probeDir, ...rel.split('/')), src);
    counts.findingsRaised++;
    found.add(pkg.no);
    return { title: `${file} misses a case the card names`, why: 'a traveller who takes that path sees the old behaviour', where: file, blocks: true, probe: `node {probes}/${rel}`, about: aboutCard };
  };

  const reviewerRun = (a) => {
    const brief = call('reviewer', ['brief', `V${a.review}`, '--code', a.code], { cwd: a.wt }).out;
    const findings = [];
    let scope = [];
    if (a.kind === 'batch') {
      scope = [a.unit];
      if (a.unit.kind === 'package' && a.unit.pkg.no === scenario.middle) sizes.reviewerBrief = { chars: brief.length, review: `V${a.review}`, scope: 'batch' };
      if (a.unit.kind === 'package' && a.unit.pkg.rework && !found.has(a.unit.pkg.no)) {
        findings.push(finding(a.unit.pkg, a.review, a.unit.cards[0]));
        if (a.unit.pkg.tasks[0].judgement) a.unit.seeAfter = a.unit.cards[0];
      }
    } else {
      const nos = [...brief.matchAll(/^(\d+) · /gm)].map((m) => Number(m[1]));
      const pkgs = [...new Set(nos.map((n) => taskOfCard.get(n)?.package).filter(Boolean))].map((no) => scenario.packages[no - 1]);
      if (pkgs.some((p) => p.no === scenario.middle) && !sizes.reviewerBrief) sizes.reviewerBrief = { chars: brief.length, review: `V${a.review}`, scope: `debt, ${nos.length} cards` };
      for (const p of pkgs) if (p.rework && !found.has(p.no)) findings.push(finding(p, a.review, cardOf.get(p.tasks[0].id)));
      scope = pkgs;
    }
    const covered = a.kind === 'batch' ? `the diff of B${a.unit.batch} and its cards` : 'the diff since the last debt review and every card in it';
    const data = { findings, covered, not_covered: 'the parts of the app the cards do not touch' };
    if (a.kind === 'debt') data.drift = [];
    writeFile('reviewer', inbox(`V${a.review}`), JSON.stringify(data, null, 1) + '\n');
    const r = call('reviewer', ['verdict', `V${a.review}`, '--code', a.code], { cwd: a.wt });
    meter.message('reviewer', 'console', lastLine(r.out));
    return { out: r.out, findings, scope };
  };

  const handleVerdict = (a, res) => {
    const out = res.out;
    const word = out.match(/^V\d+ (approve|changes|findings)/m)?.[1];
    if (!word) throw new Error(`V${a.review}: no verdict word:\n${out}`);
    counts.verdicts[word]++;
    if (a.kind === 'batch') {
      if (word === 'changes') {
        counts.rework++;
        turn(() => meter.message('console', 'worker', lastLine(out.split('\n')[0])));
        agents.push({ role: 'worker', unit: a.unit, stage: 'fix' });
        return;
      }
      if (/ landed at /.test(out)) return afterLanding(a.unit);
      throw new Error(`V${a.review} approve without a landing:\n${out}`);
    }
    debtOpen = false;
    if (!res.findings.length) return;
    const filed = out.match(/cards? filed \(([\d ]+)\)/)?.[1].split(' ').map(Number) ?? [];
    if (filed.length !== res.findings.length) throw new Error(`V${a.review}: ${res.findings.length} findings, filed ${filed.join(' ')}:\n${out}`);
    counts.rework += filed.length;
    const fixes = filed.map((card, i) => {
      const about = res.findings[i].about;
      const pkg = scenario.packages[taskOfCard.get(about).package - 1];
      return { card, about, pkg, task: taskOfCard.get(about), aboutSee: !!taskOfCard.get(about).judgement };
    });
    ready.unshift({ kind: 'fix', id: `fix${++fixSeq}`, fixes, cards: fixes.map((f) => f.card) });
  };

  const openDebt = () => {
    const r = turn(() => call('console', ['review', '--debt', '--model', MODEL_R], { mayFail: true }));
    if (r.code !== 0) return false;
    const m = r.out.match(/^V(\d+) open: .* · (.+)$/m);
    counts.debtReviews++;
    debtOpen = true;
    meter.spawn('console', 'reviewer', spawnFrom(r.out));
    agents.push({ role: 'reviewer', kind: 'debt', review: Number(m[1]), wt: m[2], code: codeOf(spawnFrom(r.out)) });
    return true;
  };

  const consoleMoves = () => {
    if (!debtOpen && /review --debt/.test(lastNext)) openDebt();
    if (!ready.length && packetIdx < scenario.packets.length) filePacket();
    while (inflight < scenario.params.wip && ready.length) {
      const unit = ready[0];
      if (!dispatch(unit)) {
        if (!debtOpen && openDebt()) continue;
        break;
      }
      ready.shift();
    }
    if (!middleTaken && landedPackages >= Math.floor(scenario.packages.length / 2)) {
      middleTaken = true;
      snapshots.middle = { next: peek(['next']).length, hook: hookContext(repo, env).length };
    }
  };

  consoleMoves();
  for (let guard = 0; guard < 100000; guard++) {
    if (agents.length) {
      const a = agents.shift();
      const out = a.role === 'worker' ? workerRun(a.unit, a.stage) : reviewerRun(a);
      startTurn();
      if (a.role === 'worker') handleReport(a.unit, out);
      else handleVerdict(a, out);
      consoleMoves();
      freshNext = false;
      continue;
    }
    const b = board();
    const open = b.columns.ideas.length + b.columns.ready.length + b.columns.doing.length + b.columns.checking.length;
    if (!open && packetIdx >= scenario.packets.length && !ready.length) break;
    if (b.columns.checking.length && b.health.debt.value && !debtOpen && !ready.length && packetIdx >= scenario.packets.length) {
      startTurn();
      if (openDebt()) {
        counts.debtReviewsAtEnd++;
        continue;
      }
    }
    if (ready.length || packetIdx < scenario.packets.length) {
      consoleMoves();
      if (agents.length) continue;
    }
    stopped = `nothing left to do with ${open} cards not done: ${JSON.stringify({ ready: b.columns.ready.map((c) => c.no), checking: b.columns.checking.map((c) => c.no), doing: b.columns.doing.length })}`;
    break;
  }

  const end = board();
  snapshots.end = { next: peek(['next']).length, hook: hookContext(repo, env).length };
  const doneCards = end.columns.done.count;
  const record = diskSize(path.join(repo, '.minions'));
  const evDir = path.join(repo, '.minions', 'events');
  counts.events = fs.readdirSync(evDir).reduce((n, f) => n + fs.readFileSync(path.join(evDir, f), 'utf8').split('\n').filter(Boolean).length, 0);
  const recordCommitted = { ...record };
  const local = diskSize(path.join(repo, '.minions', 'local'));
  recordCommitted.bytes -= local.bytes;
  recordCommitted.files -= local.files;
  const result = {
    tool: 'minions',
    mode,
    meter: meter.totals(),
    log: log ? meter.log : undefined,
    sizes,
    snapshots,
    counts,
    refusals,
    end: { cards: doneCards + end.columns.ready.length + end.columns.checking.length + end.columns.doing.length + end.columns.ideas.length, done: doneCards, tasks: scenario.tasks.length, stopped },
    record: { all: record, withoutLocal: recordCommitted },
    base,
  };
  if (!keep) fs.rmSync(base, { recursive: true, force: true });
  return result;
}

export function hookContext(repo, env) {
  const r = spawnSync(process.execPath, [MINIONS_SCRIPT, 'hook', 'session-start', '--platform', 'claude'], { cwd: repo, env, encoding: 'utf8', input: JSON.stringify({ cwd: repo, hook_event_name: 'SessionStart' }) });
  try {
    return JSON.parse(r.stdout).hookSpecificOutput?.additionalContext ?? '';
  } catch {
    return '';
  }
}
