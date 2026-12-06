import { git } from './git.mjs';
import { targetOf, deliversPr } from './batches.mjs';
import { roundsUsed, reviewStalled } from './engine.mjs';

const conflicts = (batch) => batch.fails.filter((f) => f.kind === 'conflict');
const reportedAt = (batch) => batch.reports.at(-1)?.n ?? batch.n;

export function filesOf(fail) {
  return (fail.files ?? (fail.detail ?? '').split(', ')).filter(Boolean);
}

export function conflicted(batch) {
  return { times: conflicts(batch).length, files: [...new Set(conflicts(batch).flatMap(filesOf))] };
}

// the batch that conflicted most comes first, then the one reported first: one order for all, so two batches never wait for each other
export function byTurn(x, y) {
  return conflicts(y).length - conflicts(x).length || reportedAt(x) - reportedAt(y);
}

// a batch that cannot move without a person or a lead keeps nobody waiting
function canMove(ctx, batch) {
  const b = ctx.board();
  if (batch.busy || b.heldByTarget(batch) || b.batchHold(batch) || ctx.awayBatch(batch)) return false;
  const needs = b.needsReview(batch);
  const review = needs ? b.openReview(batch) : null;
  if (needs && !b.config.get('runner.reviewer.cmd') && (!review || review.opener === 'engine')) return false;
  return !roundsUsed(b, batch) && !(review && reviewStalled(b, review));
}

// the reported batch that came back for a conflict in a file this one changes, and so lands before it; stopped names one whose landing was tried and refused
export function landsAfter(ctx, batch, stopped = () => false) {
  const b = ctx.board();
  if (!b.engine.on || !b.config.get('land.auto') || deliversPr(b) || batch.state !== 'reported' || batch.here || (batch.result ?? 'merge') !== 'merge' || !batch.tip) return null;
  const repo = batch.repo ?? null;
  const ahead = b.openBatches().filter((x) => x.id !== batch.id && x.state === 'reported' && (x.repo ?? null) === repo && conflicts(x).length && byTurn(x, batch) < 0 && canMove(ctx, x) && !stopped(x)).sort(byTurn);
  const dir = ahead.length ? ctx.repoDir(repo, { quiet: true }) : null;
  if (!dir) return null;
  const changed = new Set(git(dir, ['diff', '--no-renames', '--name-only', `${targetOf(b, repo).ref}...${batch.tip}`], { allowFail: true }).out.split('\n'));
  for (const x of ahead) {
    const file = conflicted(x).files.find((f) => changed.has(f));
    if (file) return { batch: x, file };
  }
  return null;
}

export function turnText(turn) {
  return `B${turn.batch.no} came back for a conflict in ${turn.file} and lands first`;
}
