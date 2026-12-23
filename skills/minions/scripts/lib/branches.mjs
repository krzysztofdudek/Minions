import { git, revParse, keepRef, isAncestor } from './git.mjs';
import { cut, plural } from './util.mjs';

const firstLine = (r) => cut((r.err || r.out).split('\n')[0], 200);

// the commits of the tips that no branch, remote branch or tag holds once the branch `without` is gone; null when git cannot count them
export function onNoOtherBranch(repoDir, tips, without = null) {
  if (!tips.length) return 0;
  const others = [...(without ? [`--exclude=${without}`] : []), '--branches', '--remotes', '--tags'];
  const r = git(repoDir, ['rev-list', '--count', ...tips, '--not', ...others], { allowFail: true });
  return r.ok ? Number(r.out || 0) : null;
}

// never moves a reference off commits it alone may hold: a second tip of the same name takes the next one
function freeRef(repoDir, loop, name, tip) {
  for (let i = 1; ; i++) {
    const ref = keepRef(loop, i > 1 ? `${name}-${i}` : name);
    const held = revParse(repoDir, ref);
    if (!held || held === tip || isAncestor(repoDir, held, tip)) return ref;
  }
}

// Keeps the commits of the tips that would be lost: one reference for each tip that no other of them contains, the second one named -head.
export function keepCommits(repoDir, tips, { loop, name, without = null, dry = false }) {
  const given = tips.filter((tip, i) => tip && tips.indexOf(tip) === i);
  const counts = given.map((tip) => onNoOtherBranch(repoDir, [tip], without));
  const carrying = given.filter((_, i) => counts[i]);
  const top = carrying.filter((tip) => !carrying.some((other) => other !== tip && isAncestor(repoDir, tip, other)));
  const count = onNoOtherBranch(repoDir, top, without);
  if (counts.includes(null) || count === null) return { error: 'git could not tell which of its commits stand on another branch' };
  if (!count) return { kept: null };
  const refs = top.map((tip, i) => ({ tip, ref: freeRef(repoDir, loop, i ? `${name}-head` : name, tip) }));
  for (const { tip, ref } of dry ? [] : refs) {
    const r = git(repoDir, ['update-ref', ref, tip], { allowFail: true });
    if (!r.ok) return { error: `its ${plural(count, 'commit')} could not be kept on ${ref}: ${firstLine(r)}` };
  }
  return { kept: { count, refs } };
}

// The one place that takes a branch of a batch away: what stands on no other branch is kept under a reference of the record first,
// and a branch git refuses to delete is told as staying. state: gone (there was none), removed or stays.
export function dropBranch(repoDir, branch, { loop, name, dry = false }) {
  const tip = branch ? revParse(repoDir, `refs/heads/${branch}`) : null;
  if (!tip) return { state: 'gone', branch, kept: null };
  const keep = keepCommits(repoDir, [tip], { loop, name, without: branch, dry });
  if (keep.error) return { state: 'stays', branch, kept: null, why: keep.error };
  if (dry) return { state: 'removed', branch, kept: keep.kept };
  const r = git(repoDir, ['branch', '-D', branch], { allowFail: true });
  return r.ok ? { state: 'removed', branch, kept: keep.kept } : { state: 'stays', branch, kept: keep.kept, why: firstLine(r) };
}

export const staysText = (dropped) => (dropped.state === 'stays' ? `the branch ${dropped.branch} stays: ${dropped.why}` : null);

export const refsText = (kept) => kept.refs.map((r) => r.ref).join(' and ');

export const keptText = (kept, { dry = false } = {}) => `its ${plural(kept.count, 'commit')} ${dry ? 'would be' : kept.count === 1 ? 'is' : 'are'} kept under ${refsText(kept)}`;
