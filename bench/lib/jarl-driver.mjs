import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Meter, commandLine } from './meter.mjs';
import { McpClient } from './mcp.mjs';
import { makeRepo, tmpDir, doTasks, doFix, diskSize, git, runCheck, slug, CHECK_CMD } from './repo.mjs';
import { GOAL } from './minions-driver.mjs';

const MODEL_W = 'model-w';
const MODEL_R = 'model-r';
const TIER = { routine: 'light', standard: 'standard', critical: 'strong' };
const KIND = { design: 'gap', review: 'bug', usability: 'bug' };

export function jarlPaths(jarlDir) {
  const scripts = path.join(jarlDir, 'skills', 'jarl', 'scripts');
  return { cli: path.join(scripts, 'jarl.mjs'), mcp: path.join(scripts, 'jarl-mcp.mjs'), skill: path.join(jarlDir, 'skills', 'jarl', 'SKILL.md'), reference: path.join(jarlDir, 'skills', 'jarl', 'references', 'jarl.md') };
}

export async function runJarl(scenario, { jarlDir, keep = false, log = false } = {}) {
  const paths = jarlPaths(jarlDir);
  const base = tmpDir('bench-jarl-');
  const repo = makeRepo(base);
  const env = { ...process.env };
  delete env.JARL_ROOT;
  const meter = new Meter(['director', 'worker', 'reviewer', 'merger']);
  meter.keepLog = log;
  const sizes = {};
  const snapshots = {};
  const counts = { boot: { calls: 0, read: 0 }, showAfterDone: { calls: 0, read: 0 }, spawnBriefs: 0, evidenceRows: 0, leases: 0, examinations: 0, verdicts: { approve: 0, changes: 0 }, rounds: 0, findingsRaised: 0, merges: 0, packagesWithoutReview: 0 };
  let stopped = null;
  const refusals = [];

  const mcp = new McpClient(paths.mcp, repo, env);
  const standing = await mcp.initialize();

  const call = async (role, tool, args, { mayFail = false } = {}) => {
    const name = `jarl_${tool}`;
    const r = await mcp.callTool(name, args);
    meter.call(role, JSON.stringify({ name, arguments: args }), r.text, { refused: r.isError });
    if (r.isError) refusals.push({ role, call: name, text: r.text.slice(0, 400) });
    if (r.isError && !mayFail) throw new Error(`${name} ${JSON.stringify(args)} (${role}) refused:\n${r.text}`);
    return r;
  };
  const peek = async (tool, args = {}) => (await mcp.callTool(`jarl_${tool}`, args)).text;
  const cli = (role, words, cwd) => {
    const r = spawnSync(process.execPath, [paths.cli, ...words], { cwd, env, encoding: 'utf8' });
    const out = (r.stdout ?? '') + (r.stderr ?? '');
    meter.call(role, commandLine(['node', paths.cli, ...words]), out, { refused: r.status !== 0 });
    if (r.status !== 0) throw new Error(`jarl ${words.join(' ')} exited ${r.status}\n${out}`);
    return out;
  };
  const other = (role, words, cwd, run) => {
    const out = run ? run() : git(cwd, words.slice(1));
    meter.other(role, commandLine(words), out);
    return out;
  };
  const boot = async () => {
    for (const tool of ['resume', 'branches']) {
      const r = await call('director', tool, {});
      counts.boot.calls++;
      counts.boot.read += r.text.length;
    }
  };

  await call('director', 'init', { goal: `${GOAL}.\nCheck: ${CHECK_CMD}`, by: 'jarl' });

  const issueOf = new Map();
  const found = new Set();
  const ready = [];
  const agents = [];
  let inflight = 0;
  let packetIdx = 0;
  let donePackages = 0;
  let middleTaken = false;
  let workerSeq = 0;
  let reviewerSeq = 0;

  const filePacket = async () => {
    const packet = scenario.packets[packetIdx++];
    for (const t of packet.tasks) {
      const acceptance = [`[test] ${t.test}`];
      if (t.judgement) acceptance.push(`[read] ${t.judgement}`);
      const r = await call('director', 'new', { title: t.title, kind: KIND[t.type], tier: TIER[t.cls], why: t.why, files: [t.file], acceptance, by: 'jarl' });
      const id = Number(r.text.match(/^filed (\d+)/m)?.[1]);
      if (!id) throw new Error(`new filed nothing:\n${r.text}`);
      issueOf.set(t.id, id);
    }
    for (const pkg of packet.packages) ready.push(pkg);
  };

  const lease = async (pkg) => {
    const ids = pkg.tasks.map((t) => issueOf.get(t.id));
    const u = { pkg, ids: ids.join(','), worker: `w${++workerSeq}` };
    u.branch = `jarl/${ids[0]}-${slug(pkg.tasks[0].title)}`;
    u.wt = path.join(base, 'worktrees', u.branch.replace('/', '-'));
    await call('director', 'set', { ids: u.ids, status: 'in-progress', text: `package ${pkg.no}`, branch: u.branch, worker: u.worker, model: MODEL_W, by: 'jarl' });
    other('director', ['git', 'worktree', 'add', u.wt, '-b', u.branch, 'feature'], repo);
    const brief = (await call('director', 'brief', { id: u.ids })).first;
    if (pkg.no === scenario.middle) sizes.workerBrief = { chars: brief.length, issues: u.ids, package: pkg.no, tasks: pkg.tasks.length };
    meter.spawn('director', 'worker', brief);
    counts.spawnBriefs += brief.length;
    counts.leases++;
    inflight++;
    agents.push({ role: 'worker', u, stage: 'first' });
  };

  const workerRun = async (u, stage) => {
    if (stage === 'first') {
      other('worker', ['git', 'merge', 'feature'], u.wt);
      doTasks(u.wt, u.pkg.tasks, (t) => issueOf.get(t.id));
    } else doFix(u.wt, u.pkg.tasks[0], issueOf.get(u.pkg.tasks[0].id));
    const saw = other('worker', ['node', 'check.mjs'], u.wt, () => runCheck(u.wt));
    counts.evidenceRows += u.pkg.tasks.length;
    await call('worker', 'evidence', { ids: u.ids, ran: [CHECK_CMD], saw: [saw], line: ['1'], by: u.worker, root: repo });
    const commits = git(u.wt, ['log', '--oneline', 'feature..HEAD']).trim().split('\n').join('; ');
    const report = stage === 'first'
      ? `Changed: ${u.pkg.tasks.map((t) => `${issueOf.get(t.id)} ${t.title}`).join('; ')}. Ran ${CHECK_CMD}: ${saw}. Assumed: none. Found: none. Commits: ${commits}`
      : `Fixed the round's finding. Ran ${CHECK_CMD}: ${saw}. Assumed: none. Found: none. Commits: ${commits}`;
    meter.message('worker', 'director', report);
  };

  const needsReview = (pkg) => pkg.cls !== 'routine' || pkg.judgement;

  const examine = async (u) => {
    const brief = (await call('director', 'brief', { id: u.ids, role: 'reviewer' })).first;
    if (u.pkg.no === scenario.middle && !sizes.reviewerBrief) sizes.reviewerBrief = { chars: brief.length, issues: u.ids, scope: 'one lease' };
    u.reviewer = `r${++reviewerSeq}`;
    meter.spawn('director', 'reviewer', brief);
    counts.spawnBriefs += brief.length;
    counts.examinations++;
    agents.push({ role: 'reviewer', u });
  };

  const reviewerRun = async (u) => {
    const saw = other('reviewer', ['node', 'check.mjs'], u.wt, () => runCheck(u.wt));
    counts.evidenceRows += u.pkg.tasks.length;
    await call('reviewer', 'evidence', { ids: u.ids, ran: [CHECK_CMD], saw: [saw], line: ['1'], by: u.reviewer, root: repo });
    let verdict = 'approve';
    let text;
    if (u.pkg.rework && !found.has(u.pkg.no)) {
      verdict = 'changes';
      found.add(u.pkg.no);
      counts.findingsRaised++;
      u.finding = `Important: ${u.pkg.tasks[0].file} misses a case the acceptance names; a traveller who takes that path sees the old behaviour.`;
      text = u.finding;
    } else {
      const reads = u.pkg.tasks.filter((t) => t.judgement).map((t) => `"${t.judgement}" holds for ${issueOf.get(t.id)}`);
      text = `No Critical or Important finding.${reads.length ? ` Read lines: ${reads.join('; ')}.` : ''}`;
    }
    const r = await call('reviewer', 'review', { ids: u.ids, verdict, text, by: u.reviewer, model: MODEL_R, root: repo });
    counts.verdicts[verdict]++;
    meter.message('reviewer', 'director', `${verdict}: ${text}\n${r.text.split('\n')[0]}`);
    return verdict;
  };

  const raiseMerger = async (u) => {
    const brief = (await call('director', 'brief', { role: 'merger' })).first;
    if (u.pkg.no === scenario.middle) sizes.mergerBrief = { chars: brief.length };
    meter.spawn('director', 'merger', `${brief}\nMerge ${u.branch} (issues ${u.ids}).`);
    counts.spawnBriefs += brief.length;
    agents.push({ role: 'merger', u });
  };

  const mergerRun = async (u) => {
    const flags = cli('merger', ['merge-driver', 'flags'], repo).trim();
    await call('merger', 'scope', { branch: u.branch, root: repo });
    const msg = `Merge ${u.branch}`;
    meter.other('merger', `git ${flags} merge --no-ff ${u.branch} -m "${msg}"`, git(repo, ['merge', '--no-ff', u.branch, '-m', msg]));
    const saw = other('merger', ['node', 'check.mjs'], repo, () => runCheck(repo));
    const sha = other('merger', ['git', 'rev-parse', 'HEAD'], repo).trim();
    await call('merger', 'merged', { ids: u.ids, sha, ran: [CHECK_CMD], saw: [saw], by: 'merger', root: repo });
    await call('merger', 'set', { ids: u.ids, status: 'done', text: 'merged, check green', by: 'merger', root: repo });
    for (const id of u.ids.split(',')) {
      const r = await call('merger', 'show', { id, root: repo });
      counts.showAfterDone.calls++;
      counts.showAfterDone.read += r.text.length;
    }
    counts.merges++;
    meter.message('merger', 'director', `merged ${sha.slice(0, 12)}`);
  };

  const directorMoves = async () => {
    if (!ready.length && packetIdx < scenario.packets.length) await filePacket();
    while (inflight < scenario.params.wip && ready.length) await lease(ready.shift());
    if (!middleTaken && donePackages >= Math.floor(scenario.packages.length / 2)) {
      middleTaken = true;
      snapshots.middle = { resume: (await peek('resume')).length };
    }
  };

  try {
    await boot();
    await directorMoves();
    for (let guard = 0; guard < 100000 && agents.length; guard++) {
      const a = agents.shift();
      if (a.role === 'worker') {
        await workerRun(a.u, a.stage);
        await boot();
        if (needsReview(a.u.pkg)) await examine(a.u);
        else {
          counts.packagesWithoutReview++;
          await raiseMerger(a.u);
        }
      } else if (a.role === 'reviewer') {
        const verdict = await reviewerRun(a.u);
        await boot();
        if (verdict === 'changes') {
          await call('director', 'round', { id: a.u.ids, text: a.u.finding, 'finding-count': '1', by: 'jarl' });
          meter.message('director', 'worker', a.u.finding);
          counts.rounds++;
          agents.push({ role: 'worker', u: a.u, stage: 'fix' });
        } else await raiseMerger(a.u);
      } else {
        await mergerRun(a.u);
        await boot();
        inflight--;
        donePackages++;
      }
      await directorMoves();
    }
    const resume = await peek('resume');
    snapshots.end = { resume: resume.length };
    const m = resume.match(/open (\d+) · in flight (\d+) · done (\d+) · dropped (\d+) · deferred (\d+)/);
    const end = m ? { open: +m[1], inFlight: +m[2], done: +m[3], dropped: +m[4], deferred: +m[5] } : { raw: resume.slice(0, 400) };
    if (!m || end.open || end.inFlight || end.done !== scenario.tasks.length) stopped = `the loop did not reach every issue done: ${JSON.stringify(end)}`;
    const record = diskSize(path.join(repo, '.jarl'));
    counts.logLines = fs.readFileSync(path.join(repo, '.jarl', 'log.md'), 'utf8').split('\n').filter((l) => l.startsWith('- ')).length;
    return {
      tool: 'jarl',
      meter: meter.totals(),
      log: log ? meter.log : undefined,
      sizes,
      snapshots,
      counts,
      refusals,
      standing: { toolNames: standing.tools.reduce((n, t) => n + t.name.length, 0), toolsList: standing.toolsList.length, instructions: standing.instructions.length, tools: standing.tools.length, version: JSON.parse(standing.initialize).result.serverInfo.version },
      end: { ...end, tasks: scenario.tasks.length, stopped },
      record: { all: record },
      base,
    };
  } finally {
    mcp.close();
    if (!keep) fs.rmSync(base, { recursive: true, force: true });
  }
}
