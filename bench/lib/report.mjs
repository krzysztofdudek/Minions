const n = (x) => (x == null || Number.isNaN(x) ? 'n/a' : Math.round(x).toLocaleString('en-US'));
const d1 = (x) => (x == null ? 'n/a' : x.toFixed(1));
const row = (cells) => `| ${cells.join(' | ')} |`;
const head = (cells) => [row(cells), row(cells.map(() => '---'))].join('\n');

export const REAL_LOOP = { tasks: 188, packages: 56, verdicts: 151, changes: 84, approves: 67, rounds: 76, evidence: 1196, logLines: 3818 };

export function label(r) {
  return r.tool === 'jarl' ? `Jarl ${r.standing?.version ?? ''}`.trim() : `Minions ${r.mode}`;
}

export function toMarkdown(res) {
  const { meta, scenario, runs, texts } = res;
  const tasks = scenario.shape.tasks;
  const out = [];
  out.push('# Results: the cost of running the process');
  out.push('');
  out.push(`Run on ${meta.date} in the dev container (Node ${meta.node}, ${meta.platform}). Minions at commit ${meta.commit}. Jarl ${meta.jarlVersion}, read from \`${meta.jarlDir}\`.`);
  out.push('');
  out.push(`Seed ${scenario.params.seed}. ${tasks} tasks in ${scenario.shape.packets} packets (${Object.entries(scenario.shape.packetsByType).map(([k, v]) => `${v} ${k}`).join(', ')}), carried in ${scenario.shape.packages} packages of ${scenario.shape.tasksPerPackage.min} to ${scenario.shape.tasksPerPackage.max} tasks. Classes of the tasks: ${Object.entries(scenario.shape.tasksByClass).map(([k, v]) => `${v} ${k}`).join(', ')} (Jarl tiers light, standard, strong). ${scenario.shape.tasksWithJudgement} tasks carry a line that needs judgement. ${scenario.shape.reworkPackages.length} packages (${Math.round(scenario.params.rework * 100)} percent) hold one review finding that sends work back. Three packages in flight at once.`);
  out.push('');
  out.push('Characters are counted as JavaScript string length. Four characters are roughly one token.');
  out.push('');

  out.push('## 1. Calls to the tool, by role');
  out.push('');
  out.push('Written: the command line, or the MCP call as name and JSON arguments. Read: everything the tool printed back.');
  out.push('');
  out.push(head(['Tool', 'Role', 'Calls', 'Written', 'Read', 'Calls per task', 'Written per task', 'Read per task']));
  for (const r of runs) {
    for (const [role, m] of Object.entries(r.meter)) {
      if (role !== 'all' && !m.calls && !m.sessions) continue;
      out.push(row([label(r), role === 'all' ? '**all**' : role, n(m.calls), n(m.callW), n(m.callR), d1(m.calls / tasks), n(m.callW / tasks), n(m.callR / tasks)]));
    }
  }
  out.push('');

  out.push('## 2. Everything each role writes and reads');
  out.push('');
  out.push('Adds to the calls: other commands of the process (git worktree, git merge, running the check by hand), files an agent composes (a packet of cards, a verdict, a probe), the prompt that raises an agent (written by whoever raises it, read by the agent), and the report an agent hands back.');
  out.push('');
  out.push(head(['Tool', 'Role', 'Agents raised', 'Other commands', 'Files written', 'Written in all', 'Read in all', 'Written per task', 'Read per task']));
  for (const r of runs) {
    for (const [role, m] of Object.entries(r.meter)) {
      if (role !== 'all' && !m.calls && !m.sessions) continue;
      out.push(row([label(r), role === 'all' ? '**all**' : role, n(m.sessions), n(m.other), n(m.files), n(m.written), n(m.read), n(m.written / tasks), n(m.read / tasks)]));
    }
  }
  out.push('');

  out.push('## 3. What each tool did to reach the end');
  out.push('');
  out.push('The real loop the scenario takes its shape from is in the last column. The benchmark did not aim at its counts.');
  out.push('');
  const cols = runs.map(label);
  out.push(head(['', ...cols, 'The real loop']));
  const get = (r, f) => f(r) ?? 'n/a';
  const lines = [
    ['Every task done', (r) => (r.end.stopped ? `no: ${r.end.stopped}` : 'yes'), 'yes'],
    ['Leases or batches', (r) => n(r.tool === 'jarl' ? r.counts.leases : r.counts.batches), REAL_LOOP.packages],
    ['Reviews of one lease or batch', (r) => n(r.tool === 'jarl' ? r.counts.examinations : r.counts.batchReviews), ''],
    ['Debt reviews', (r) => (r.tool === 'jarl' ? '' : n(r.counts.debtReviews)), ''],
    ['Verdicts', (r) => n(r.tool === 'jarl' ? r.counts.verdicts.approve + r.counts.verdicts.changes : r.counts.verdicts.approve + r.counts.verdicts.changes + r.counts.verdicts.findings), REAL_LOOP.verdicts],
    ['Verdicts that sent work back', (r) => n(r.tool === 'jarl' ? r.counts.verdicts.changes : r.counts.verdicts.changes), REAL_LOOP.changes],
    ['Planted findings raised', (r) => `${n(r.counts.findingsRaised)} of ${scenario.shape.reworkPackages.length}`, ''],
    ['Work sent back: rounds, returns and fix cards', (r) => n(r.tool === 'jarl' ? r.counts.rounds : r.counts.rework), REAL_LOOP.rounds],
    ['Packages landed with no review', (r) => (r.tool === 'jarl' ? n(r.counts.packagesWithoutReview) : ''), ''],
    ['Evidence rows typed by agents', (r) => (r.tool === 'jarl' ? n(r.counts.evidenceRows) : '0'), REAL_LOOP.evidence],
    ['Lines in the log, or events', (r) => n(r.tool === 'jarl' ? r.counts.logLines : r.counts.events), REAL_LOOP.logLines],
    ['Marked seen by hand (a defect, see the README)', (r) => (r.tool === 'jarl' ? '' : n(r.counts.seeByHand)), ''],
    ['Boot calls: resume and branches, or next', (r) => n(r.counts.boot.calls), ''],
    ['Characters the boot calls printed', (r) => n(r.counts.boot.read), ''],
    ['Briefs the director copied into prompts (characters)', (r) => (r.tool === 'jarl' ? n(r.counts.spawnBriefs) : '0'), ''],
    ['show after done: calls, characters', (r) => (r.tool === 'jarl' ? `${n(r.counts.showAfterDone.calls)}, ${n(r.counts.showAfterDone.read)}` : ''), ''],
    ['Refused calls', (r) => n(r.meter.all.refused), ''],
  ];
  for (const [name, f, real] of lines) out.push(row([name, ...runs.map((r) => get(r, f)), String(real)]));
  out.push('');

  const jarl = runs.find((r) => r.tool === 'jarl');
  const mb = runs.find((r) => r.tool === 'minions' && r.mode === 'balanced');
  out.push('## 4. What a role reads once');
  out.push('');
  out.push(`The briefs are those of package ${scenario.shape.middlePackage}, a middle package of ${scenario.packages[scenario.shape.middlePackage - 1].tasks} tasks. Under Minions balanced the reviewer of a standard package is the debt reviewer, so its brief covers every card of that debt.`);
  out.push('');
  out.push(head(['Text', ...runs.map(label)]));
  const t = texts;
  out.push(row(['Director or console: skill and reference', ...runs.map((r) => (r.tool === 'jarl' ? `${n(t.jarl.skill + t.jarl.reference)} (SKILL.md ${n(t.jarl.skill)} + jarl.md ${n(t.jarl.reference)})` : `${n(t.minions.skill)} (SKILL.md)`))]));
  out.push(row(['Worker: role definition', ...runs.map((r) => (r.tool === 'jarl' ? 'none' : n(t.minions.agents.worker.file)))]));
  out.push(row(['Worker brief', ...runs.map((r) => (r.sizes.workerBrief ? n(r.sizes.workerBrief.chars) : 'n/a'))]));
  out.push(row(['Reviewer: role definition', ...runs.map((r) => (r.tool === 'jarl' ? 'none' : n(t.minions.agents.reviewer.file)))]));
  out.push(row(['Reviewer brief', ...runs.map((r) => (r.sizes.reviewerBrief ? `${n(r.sizes.reviewerBrief.chars)} (${r.sizes.reviewerBrief.scope})` : 'no review'))]));
  out.push(row(['Merger brief', ...runs.map((r) => (r.tool === 'jarl' ? n(r.sizes.mergerBrief?.chars) : 'no merger: the tool lands'))]));
  out.push('');

  out.push('## 5. Where am I');
  out.push('');
  out.push('Jarl: `resume`. Minions: `next`. Taken once half of the packages had landed, and at the end.');
  out.push('');
  out.push(head(['', ...runs.map(label)]));
  out.push(row(['Middle', ...runs.map((r) => n(r.tool === 'jarl' ? r.snapshots.middle?.resume : r.snapshots.middle?.next))]));
  out.push(row(['End', ...runs.map((r) => n(r.tool === 'jarl' ? r.snapshots.end?.resume : r.snapshots.end?.next))]));
  out.push('');

  out.push('## 6. Standing context');
  out.push('');
  out.push('What sits in a session before any work.');
  out.push('');
  if (jarl) {
    out.push(`- Jarl, in every session that has the plugin, the raised agents included: the MCP tool list, ${n(jarl.standing.toolsList)} characters (the \`tools/list\` answer of ${jarl.standing.tools} tools), the server's instructions, ${n(jarl.standing.instructions)}, and the skill's description, ${n(t.jarl.skillDescription)}. Together ${n(jarl.standing.toolsList + jarl.standing.instructions + t.jarl.skillDescription)}. A host that loads tool schemas only on demand holds the ${jarl.standing.tools} names instead, ${n(jarl.standing.toolNames)} characters.`);
  }
  const agentsDesc = Object.values(t.minions.agents).reduce((s, a) => s + a.description, 0);
  out.push(`- Minions, in every session: the skill's description, ${n(t.minions.skillDescription)}, and the descriptions of its three agents, ${n(agentsDesc)}. Together ${n(t.minions.skillDescription + agentsDesc)}.`);
  if (mb) out.push(`- Minions, in the console's session only: the session-start hook prints the board, ${n(mb.snapshots.middle?.hook)} characters at the middle and ${n(mb.snapshots.end?.hook)} at the end.`);
  out.push('');
  out.push('Agents raised in all, and the standing context they carry when each one loads the whole list:');
  out.push('');
  out.push(head(['', ...runs.map(label)]));
  out.push(row(['Agents raised', ...runs.map((r) => n(r.meter.all.sessions))]));
  if (jarl) out.push(row(['Standing context of those agents', ...runs.map((r) => n(r.meter.all.sessions * (r.tool === 'jarl' ? jarl.standing.toolsList + jarl.standing.instructions + t.jarl.skillDescription : t.minions.skillDescription + agentsDesc)))]));
  out.push('');

  out.push('## 7. The record on disk at the end');
  out.push('');
  out.push(head(['', ...runs.map(label)]));
  out.push(row(['Bytes', ...runs.map((r) => n(r.record.all.bytes))]));
  out.push(row(['Files', ...runs.map((r) => n(r.record.all.files))]));
  out.push(row(['Without `local/` (what a shared record commits)', ...runs.map((r) => (r.record.withoutLocal ? `${n(r.record.withoutLocal.bytes)} bytes, ${n(r.record.withoutLocal.files)} files` : 'the whole `.jarl/`'))]));
  out.push('');

  out.push('## Parameters');
  out.push('');
  out.push('```');
  out.push(JSON.stringify(scenario.params));
  out.push('```');
  out.push('');
  out.push(`Rework packages: ${scenario.shape.reworkPackages.join(', ')}.`);
  out.push('');
  return out.join('\n');
}
