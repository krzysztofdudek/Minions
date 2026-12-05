import fs from 'node:fs';
import path from 'node:path';
import { NEXT } from './store.mjs';
import { splitId } from './ids.mjs';
import { runCommand, probesDir } from './runs.mjs';
import { topLevel, commonDir } from './git.mjs';
import { Refusal, sha256File, samePath } from './util.mjs';
import { probeRoot } from './carried.mjs';

export const PROBE_TIMEOUT = 300;

export function reviewProbeFolder(review) {
  return `V${review.first}-${splitId(review.id)[0]}`;
}

export function probeFiles(root, cmd) {
  const out = [];
  const re = /\{probes\}[\/\\]([^\s"']+)/g;
  let m;
  while ((m = re.exec(String(cmd)))) {
    const rel = m[1].split('\\').join('/');
    const file = path.join(probesDir(root), ...rel.split('/'));
    if (fs.existsSync(file) && fs.statSync(file).isFile() && !out.some((f) => f.path === rel)) out.push({ path: rel, sha256: sha256File(file) });
  }
  return out;
}

export function missingProbeFiles(root, cmd) {
  const out = [];
  const re = /\{probes\}[\/\\]([^\s"']+)/g;
  let m;
  while ((m = re.exec(String(cmd)))) {
    const rel = m[1].split('\\').join('/');
    const file = path.join(probesDir(root), ...rel.split('/'));
    let ok = false;
    try {
      ok = fs.statSync(file).isFile();
    } catch {}
    if (!ok && !out.includes(rel)) out.push(rel);
  }
  return out;
}

export function probeMissingText(missing) {
  return `the probe names ${missing.map((f) => `{probes}/${f}`).join(', ')}, which ${missing.length > 1 ? 'do' : 'does'} not exist: a probe file must exist when the probe is registered`;
}

export function tamperedFile(root, probe) {
  const dir = probeRoot(root, probe);
  for (const f of probe.files ?? []) {
    const file = path.join(dir, ...f.path.split('/'));
    if (!fs.existsSync(file)) return f.path;
    if (sha256File(file) !== f.sha256) return f.path;
  }
  return null;
}

export function runProbe(ctx, probe, cwd, { expect = 'pass', where, batch, review } = {}) {
  const t = tamperedFile(ctx.root, probe);
  const card = ctx.board().cards.get(probe.card);
  const common = { check: 'probe', cmd: probe.cmd, repo: card?.repo ?? null, where: where ?? 'other', batch, review, probe: probe.id, expect };
  if (t) {
    const [ev] = ctx.append([{ do: 'run', no: NEXT, ...common, commit: null, dirty: false, state: 'done', exit: null, secs: 0, tail: `${t} changed since the probe was registered`, tampered: t }]);
    return ev;
  }
  return runCommand(ctx, { ...common, cwd, timeout: PROBE_TIMEOUT, probes: probeRoot(ctx.root, probe) });
}

export function probeCheckout(ctx, card) {
  const top = topLevel(ctx.cwd);
  let repoDir = null;
  try {
    repoDir = ctx.repoDir(card.repo, { quiet: true });
  } catch {}
  if (top && repoDir && samePath(commonDir(top), commonDir(repoDir))) return top;
  if (repoDir) {
    try {
      return ctx.targetCheckout(card.repo);
    } catch {
      return repoDir;
    }
  }
  return ctx.root;
}

export function registerProbe(ctx, card, cmd, { cwd, where, batch, review, by, filed } = {}) {
  const b = ctx.board();
  const who = by ?? ctx.who.by;
  if (b.inOpenBatch(card)) {
    const ob = b.batchOf(card);
    if (ob.workers.includes(who) || ob.worker === who) {
      throw new Refusal(`you carry ${b.label(ob)}: someone other than the worker writes the probe of card ${card.no}`, `do: say what the probe should show in your report, as a proof line or as a card in "found"`);
    }
  }
  const missing = missingProbeFiles(ctx.root, cmd);
  if (missing.length) throw new Refusal(probeMissingText(missing), `do: write ${missing.map((f) => path.join(probesDir(ctx.root), ...f.split('/'))).join(', ')} first, then register the probe again`);
  const dir = cwd ?? probeCheckout(ctx, card);
  const files = probeFiles(ctx.root, cmd);
  const run = runCommand(ctx, { check: 'probe', cmd, repo: card.repo ?? null, where: where ?? 'other', batch, review, cwd: dir, timeout: PROBE_TIMEOUT, expect: 'fail' });
  if (run.exit === 0) return { passes: true, run };
  const [p] = ctx.append([{ do: 'probe.add', no: NEXT, card: card.id, cmd, files, run: run.id, review: review ?? undefined, filed: filed || undefined, ...(by ? { by } : {}) }]);
  return { probe: p, run };
}
