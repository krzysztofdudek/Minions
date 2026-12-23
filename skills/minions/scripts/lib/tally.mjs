// What a batch's past adds up to, as values the board keeps: no reader of them searches past entries, runs or agents.
import { resultKey } from './lasts.mjs';

export function newTally() {
  return {
    workers: [], unfollowed: null, commits: new Set(), charged: 0, newConflicts: 0, lastNewConflict: false,
    conflicts: 0, conflicted: new Set(), said: null, criteria: new Map(), wording: new Map(), readAgain: [], ruled: null,
    stuckSaid: new Set(), askedStuck: new Map(),
    rounds: new Set(), verdict: null, lastTo: undefined, probed: null, carried: null, mends: [], approvedTwins: new Set(), greens: new Map(),
  };
}

const NOTED = new Set(['criteria', 'wording', 'readagain']);
export const notedBack = (kind) => NOTED.has(kind);
export const twinKey = (t) => JSON.stringify([t.probe, t.cmd, t.at, t.files]);
export const conflictFiles = (fail) => (fail.files ?? (fail.detail ?? '').split(', ')).filter(Boolean);
export const greenKey = (commit, check) => `${commit}\0${check}`;

// the counts that start over when another worker takes the batch
function takenOver(t) {
  Object.assign(t, { rounds: new Set(), workers: [], unfollowed: null, commits: new Set(), charged: 0, newConflicts: 0, lastNewConflict: false });
}

// tries: the workers raised since the last takeover, less those the batch came back to for nothing its worker caused
export function triesUsed(batch, attempt) {
  const t = batch.tally;
  let count = 0;
  let free = 0;
  let pending = null;
  for (const w of t.workers) {
    pending = w.freeBefore ?? pending;
    if (!attempt(w)) continue;
    count++;
    if (pending != null) {
      free++;
      pending = null;
    }
  }
  pending = t.unfollowed ?? pending;
  const owed = count && pending != null && pending === batch.lastBack?.n ? 1 : 0;
  return count - free - owed;
}

export const backsCharged = (batch) => batch.tally.charged - batch.tally.newConflicts + (batch.tally.lastNewConflict ? 1 : 0);

// a back that costs no try when a worker is raised after it: every kind the free set names, and a conflict at a commit not met before
function came(t, f, freeKinds) {
  const fresh = f.kind === 'conflict' && !!f.commit && !t.commits.has(f.commit);
  if (f.kind === 'conflict' && f.commit) t.commits.add(f.commit);
  if (freeKinds.has(f.kind) || fresh) t.unfollowed = f.n;
  if (freeKinds.has(f.kind)) return;
  t.charged++;
  t.lastNewConflict = fresh;
  if (fresh) t.newConflicts++;
}

function keepKnown(b, batch, f) {
  if (!f.card) return;
  const probe = f.probe ?? null;
  const check = probe ? null : f.check ?? b.runs.get(f.run)?.check ?? null;
  if (!probe && !check) return;
  const repo = batch.repo ?? null;
  const key = probe ? `probe:${probe}` : `check:${check}`;
  b.lasts.known.set(`${repo ?? ''}\0${key}\0${f.card}`, { repo, key, check, probe, card: f.card, run: f.run, commit: f.commit, n: f.n, batch: batch.id });
}

function keepFail(b, batch, e, freeKinds) {
  const t = batch.tally;
  const f = batch.fails[batch.fails.length - 1];
  if (f.kind === 'known' || f.kind === 'waits') keepKnown(b, batch, f);
  if (f.kind === 'ruling') t.ruled = { commit: f.commit, n: f.n, detail: f.detail };
  if (f.kind === 'question') {
    for (const q of f.questions ?? []) t.askedStuck.set(q, new Set([...(t.askedStuck.get(q) ?? []), ...t.stuckSaid]));
  }
  // the latest change, with the criteria as the worker was sent them: those before the first change since its last report
  if (f.kind === 'criteria' && f.card) t.criteria.set(f.card, { ...f, was: t.criteria.has(f.card) ? t.criteria.get(f.card).was : f.was });
  if (f.kind === 'wording' && f.card) t.wording.set(f.card, f);
  if (f.kind === 'readagain') t.readAgain.push(f);
  if (batch.lastBack !== f) return;
  if (f.run) {
    const run = b.runs.get(f.run);
    f.ran = { label: b.label(f.run), no: run?.no, tail: run?.tail ?? '' };
  }
  if (f.kind === 'conflict') {
    t.conflicts++;
    for (const file of conflictFiles(f)) t.conflicted.add(file);
  }
  if (!notedBack(f.kind)) t.said = f;
  came(t, f, freeKinds);
}

// The tip on which what showed each finding of a verdict passed: that of the first report after it, or the mark before that report. While fresh, that report is the
// batch's last, and a look at it that did not pass takes the tip away. unseen: the tip comes from a mark, where nothing was looked at.
const NOT_PASSED = { held: false, fresh: false, unseen: false, tip: null };

function probedByReport(t, tip, carries) {
  if (!t.probed) return;
  if (!t.probed.held) t.probed = { held: true, fresh: true, unseen: false, tip };
  else if (carries && carries === t.probed.tip) t.probed = { held: true, fresh: t.probed.unseen, unseen: false, tip };
  else t.probed = { ...t.probed, fresh: false, unseen: false };
}

function probedByMark(t, tip) {
  if (!t.probed) return;
  t.probed = t.probed.held ? { ...t.probed, fresh: false } : { held: true, fresh: false, unseen: true, tip };
}

function notPassed(t) {
  if (t.probed?.held && t.probed.fresh) t.probed = NOT_PASSED;
}

// the findings of a card that went back stand on the batch that takes it next, until one of that batch's own ways ends them
function takeFindings(b, batch, cards, n) {
  const t = batch.tally;
  for (const id of cards) {
    for (const x of b.findingsOn(id)) if (!t.mends.some((y) => y.key === x.key)) t.mends.push({ ...x, n, judged: false, off: null, ended: null, upheld: null, taken: true });
  }
}

const stands = (x) => !x.judged && !x.off && !x.ended;

// a finding ends once, with who ended it and why; what ends it for one batch alone is only `off` there
const endFinding = (b, key, how) => { if (!b.endedFindings.has(key)) b.endedFindings.set(key, how); };

function judge(b, t, which, how) {
  t.mends = t.mends.map((x) => {
    if (!stands(x) || !which(x)) return x;
    endFinding(b, x.key, how);
    return { ...x, judged: true };
  });
}

const KEEP = {
  'batch.open'(b, batch, e) {
    takeFindings(b, batch, batch.cards, e.n);
  },
  'batch.join'(b, batch, e) {
    takeFindings(b, batch, e.cards ?? [], e.n);
  },
  // nothing lands on a finding that stands, so what lands has mended those that were still this batch's
  'batch.land'(b, batch, e) {
    for (const x of batch.tally.mends) if (stands(x)) endFinding(b, x.key, { how: 'landed', by: batch.worker, batch: batch.id, why: 'what shows it passed on what landed', n: e.n, at: e.at });
    for (const x of batch.tally.mends) if (x.off?.how === 'files' && !x.finding.about && !x.judged && !x.ended) endFinding(b, x.key, { how: 'gone', by: batch.worker, batch: batch.id, why: x.off.why, n: e.n, at: e.at });
  },
  'finding.off'(b, batch, e) {
    const off = new Map((e.findings ?? []).map((x) => [x.key, x]));
    batch.tally.mends = batch.tally.mends.map((x) => (off.has(x.key) ? { ...x, ...(off.get(x.key).probe ? { finding: { ...x.finding, probe: off.get(x.key).probe } } : {}), off: { ...off.get(x.key), n: e.n, at: e.at } } : x));
    for (const x of off.values()) if (x.card) b.faultCards.set(x.key, x.card);
  },
  'batch.report'(b, batch, e) {
    const t = batch.tally;
    Object.assign(t, { said: null, criteria: new Map(), wording: new Map(), readAgain: [] });
    for (const [card, r] of Object.entries(e.cards ?? {})) if (r?.state === 'stuck') t.stuckSaid.add(card);
    t.mends = t.mends.map((x) => ({ ...x, off: null }));
    probedByReport(t, e.tip ?? null, e.carries ?? null);
    if (e.carries && e.carries === (t.carried ?? t.verdict?.to)) t.carried = e.tip ?? null;
  },
  'batch.mark'(b, batch, e) {
    probedByMark(batch.tally, e.tip ?? null);
  },
  'batch.fail'(b, batch, e, freeKinds) {
    const f = batch.fails[batch.fails.length - 1];
    if ((f.kind === 'probe' && b.runs.get(f.run)?.where === 'batch') || (e.unmended && b.runs.get(f.run)?.where !== 'landing')) notPassed(batch.tally);
    keepFail(b, batch, e, freeKinds);
  },
  'batch.unshown'(b, batch) {
    notPassed(batch.tally);
  },
  'batch.takeover'(b, batch) {
    takenOver(batch.tally);
  },
};

// a finding a review of it or the lead has ended is ended on every batch it stands on
function endEverywhere(b, e) {
  endFinding(b, e.finding, { how: e.how, by: e.by, says: e.says ?? null, review: e.review ?? null, why: e.why ?? null, words: e.words ?? null, n: e.n, at: e.at });
  for (const batch of b.batches.values()) {
    const t = batch.tally;
    if (t.mends.some((x) => x.key === e.finding)) t.mends = t.mends.map((x) => (x.key === e.finding ? { ...x, ended: b.endedFindings.get(e.finding) } : x));
  }
}

// a review of one finding that finds it right leaves it standing, with what it said
function uphold(b, r, e) {
  const t = b.batches.get(r.batch)?.tally;
  if (t && e.says === 'stands') t.mends = t.mends.map((x) => (x.key === r.finding ? { ...x, upheld: { by: e.by, review: r.id, why: e.because ?? null, n: e.n } } : x));
}

function keepVerdict(b, e, freeKinds) {
  const r = b.reviews.get(e.review);
  if (r?.finding) return uphold(b, r, e);
  const batch = r?.kind === 'batch' ? b.batches.get(r.batch) : null;
  // a verdict that comes after its batch was closed changes nothing of what the batch was
  if (!batch || (e.verdict !== 'approve' && !b.isOpenBatch(batch))) return;
  const t = batch.tally;
  const findings = r.verdict.findings.filter((f) => f.confirmed);
  if (e.verdict === 'approve') {
    t.rounds.delete(r.id);
    judge(b, t, () => true, { how: 'review', says: 'approved', by: e.by, review: r.id, why: 'it approved the work', n: e.n, at: e.at });
    for (const twin of batch.reports.filter((x) => x.n < r.n).at(-1)?.probe_twins ?? []) t.approvedTwins.add(twinKey(twin));
  }
  if (!t.verdict || batch.reviews.indexOf(r.id) >= batch.reviews.indexOf(t.verdict.id)) {
    t.verdict = { id: r.id, no: r.no, n: r.n, to: r.to, verdict: { n: e.n, verdict: e.verdict, findings } };
    t.probed = NOT_PASSED;
    t.carried = null;
  }
  if (e.verdict === 'changes') {
    const f = batch.lastBack;
    f.v = { label: b.label(r.id), no: r.no, findings };
    // a delta round lists every finding that stands: one its verdict does not give again is mended by its word
    if (!r.passed) judge(b, t, (x) => x.n < r.n, { how: 'review', says: 'not given again', by: e.by, review: r.id, why: 'it read the finding and did not give it again', n: e.n, at: e.at });
    r.verdict.findings.forEach((finding, i) => {
      if (!finding.confirmed) return;
      const x = { key: `${r.id}:${i}`, n: e.n, no: r.no, finding };
      t.mends.push({ ...x, judged: false, off: null, ended: null, upheld: null });
      if (finding.about) b.cardFindings.set(finding.about, [...(b.cardFindings.get(finding.about) ?? []), x]);
    });
    t.said = f;
    came(t, f, freeKinds);
  }
}

function keepGreen(b, r) {
  const batch = r?.batch ? b.batches.get(r.batch) : null;
  if (!batch || r.probe || !r.configured || r.state !== 'done' || r.dirty || r.tampered || (r.detached && r.endCommit !== r.commit)) return;
  const key = greenKey(r.commit, r.check);
  batch.tally.greens.set(key, batch.tally.greens.get(key) || r.exit === 0);
}

function keepWorker(b, e) {
  const a = b.agents.get(e.do === 'agent.start' ? e.id : e.agent);
  const t = a?.role === 'worker' ? b.batches.get(a.ref)?.tally : null;
  if (!t) return;
  if (e.do === 'agent.start') {
    t.workers.push({ id: a.id, n: a.n, state: a.state, freeBefore: t.unfollowed });
    t.unfollowed = null;
    return;
  }
  const w = t.workers.find((x) => x.id === a.id);
  if (w) w.state = a.state;
}

export function keepTally(b, e, freeKinds) {
  if (e.do === 'agent.start' || e.do === 'agent.end' || e.do === 'agent.resume') return keepWorker(b, e);
  if (e.do === 'run') return keepGreen(b, b.runs.get(e.id));
  if (e.do === 'run.end') return keepGreen(b, b.runs.get(e.run));
  if (e.do === 'finding.end') return endEverywhere(b, e);
  if (e.do === 'review.open') {
    const r = b.reviews.get(e.id);
    const batch = r?.kind === 'batch' && !r.finding ? b.batches.get(r.batch) : null;
    if (batch) {
      // a review of what came after a pass spends no round, whatever it says
      if (!r.passed) batch.tally.rounds.add(r.id);
      batch.tally.lastTo = r.to;
    }
    return;
  }
  if (e.do === 'review.verdict') return keepVerdict(b, e, freeKinds);
  const batch = KEEP[e.do] ? b.batches.get(e.do === 'batch.open' ? e.id : e.batch) : null;
  if (batch) KEEP[e.do](b, batch, e, freeKinds);
}

export function knownByChecks(b, repo, fixing) {
  const out = new Map();
  for (const k of b.lasts.known.values()) {
    if (!b.sameRepo(k.repo, repo)) continue;
    const card = fixing(k.card);
    if (card && !(out.get(k.key)?.n >= k.n)) out.set(k.key, { key: k.key, check: k.check, probe: k.probe, card, run: k.run, commit: k.commit, n: k.n, batch: k.batch });
  }
  return [...out.values()].sort((p, q) => p.n - q.n);
}

