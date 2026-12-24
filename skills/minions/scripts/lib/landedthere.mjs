// Whether the branch at the remote holds the cards of this board that landed, and which commits this machine alone has. Work starts from that branch
// and goes back onto it, so a landing it lacks would be missing under the next work, and a commit nobody of the board made would go out with it.
import { git, isAncestor, revParse, checkoutOf } from './git.mjs';
import { servesOf } from './traces.mjs';
import { Refusal, cut, plural, quote, readJson, short, writeJson } from './util.mjs';

const SHOWN = 6;
const lines = (r) => r.out.split('\n').filter(Boolean);
const all = (list) => `${list.slice(0, SHOWN).join(', ')}${list.length > SHOWN ? ` and ${list.length - SHOWN} more` : ''}`;

const landedCards = (b, repo) => [...b.cards.values()].filter((c) => c.landed?.commit && !c.landed.result && b.sameRepo(c.repo, repo));
export const landedRepos = (b) => b.reposOf([...b.cards.values()].filter((c) => c.landed?.commit && !c.landed.result).map((c) => c.repo ?? null));

// the commits of these that git reaches from none of the others
const reached = (dir, from, without) => git(dir, ['rev-list', '--topo-order', '--stdin'], { allowFail: true, input: `${[...from, ...without.map((x) => `^${x}`)].join('\n')}\n` });

// The commits of these that the branch at this tip does not hold: `absent` are on no branch this machine ever read. null when git cannot tell.
function lackingOf(dir, commits, tip) {
  const r = reached(dir, commits, [tip]);
  const among = (out, asked) => asked.filter((c) => out.has(c));
  if (r.ok) return { here: among(new Set(lines(r)), commits), absent: [] };
  // git ends at the first commit it does not have, such as one landed on another machine
  const known = git(dir, ['cat-file', '--batch-check=%(objectname) %(objecttype)'], { allowFail: true, input: `${commits.join('\n')}\n` });
  if (!known.ok) return null;
  const gone = new Set(lines(known).filter((l) => l.endsWith(' missing')).map((l) => l.split(' ')[0]));
  if (!gone.size || git(dir, ['rev-parse', '--is-shallow-repository'], { allowFail: true }).out === 'true') return null;
  const left = commits.filter((c) => !gone.has(c));
  const again = left.length ? reached(dir, left, [tip]) : { ok: true, out: '' };
  return again.ok ? { here: among(new Set(lines(again)), left), absent: [...gone] } : null;
}

// The landed cards that the fetched branch t lacks, null when it holds them all. Asked of git once for a tip and a set of landings, and read from this machine's note after that.
export function missingThere(ctx, dir, t) {
  const b = ctx.board();
  if (!t.remote || !t.tip) return null;
  const cards = landedCards(b, t.repo);
  const commits = [...new Set(cards.map((c) => c.landed.commit))].sort();
  if (!commits.length) return null;
  const file = ctx.local('landed-there.json');
  const key = `${b.repoKey(t.repo)}\0${t.name}`;
  const notes = readJson(file, {});
  const note = notes[key];
  const said = note?.tip === t.tip && note.landed === commits.join(' ') ? note.lacks : null;
  const lacks = said ?? lackingOf(dir, commits, t.tip);
  if (!lacks) return null;
  if (!said) writeJson(file, { ...notes, [key]: { tip: t.tip, landed: commits.join(' '), lacks } });
  const missing = new Set([...lacks.here, ...lacks.absent]);
  return missing.size ? { ...lacks, cards: cards.filter((c) => missing.has(c.landed.commit)) } : null;
}

// the commits a record tells as somebody's work on this board
function knownCommits(b) {
  const known = new Set();
  for (const x of b.batches.values()) for (const c of [x.landed?.commit, x.landed?.checked, x.reverted?.commit, x.reverted?.checked, ...servesOf(x).keys()]) if (c) known.add(c);
  for (const c of b.cards.values()) if (c.landed?.commit) known.add(c.landed.commit);
  return known;
}

export function named(dir, commits) {
  const r = commits.length ? git(dir, ['log', '--no-walk=unsorted', '--format=%h %s', ...commits.slice(0, SHOWN)], { allowFail: true }) : null;
  return all([...(r?.ok ? lines(r).map((l) => cut(l, 60)) : commits.slice(0, SHOWN).map(short)), ...commits.slice(SHOWN)]);
}

function whereText(b, cards) {
  const by = (c) => {
    const own = b.batches.get(c.landed.batch);
    const who = own ? null : b.past?.writer(c.landed.batch);
    return own ? `B${own.no}` : who ? `${who.person} on ${who.machine}` : 'another machine';
  };
  return all(cards.map((c) => `card ${c.no} (${short(c.landed.commit)}, ${by(c)})`));
}

// the command that brings the branch at the remote to the landings it lacks
function bringThere(ctx, dir, t, missing) {
  const b = ctx.board();
  const pr = b.deliversPr(t.repo) ? `; where ${t.branch} takes no push, open a pull request from there and merge it with a merge commit, never squashed` : '';
  const onto = `:refs/heads/${t.branch}`;
  if (!missing.here.length) {
    const last = [...missing.cards].sort((x, y) => String(x.landed.at).localeCompare(String(y.landed.at))).at(-1);
    return `do: in the checkout of the machine it landed on, git push ${t.remote} ${short(last.landed.commit)}${onto}${pr}; then run the command again`;
  }
  const line = lines(reached(dir, missing.here, [t.tip]));
  const [top] = line;
  const single = !lines(reached(dir, missing.here, [t.tip, top])).length;
  if (single && isAncestor(dir, t.tip, top)) {
    const known = knownCommits(b);
    const loose = lines(git(dir, ['rev-list', '--first-parent', '--no-merges', `${t.tip}..${top}`], { allowFail: true })).filter((c) => !known.has(c));
    const along = loose.length ? `; with them go ${plural(loose.length, 'commit')} no card of the board brought: ${named(dir, loose)}` : '';
    return `do: git -C ${quote(dir)} push ${t.remote} ${short(top)}${onto}${pr}; then run the command again${along}`;
  }
  const own = revParse(dir, `refs/heads/${t.branch}`);
  const holds = !!own && !lines(reached(dir, missing.here, [own])).length;
  const at = checkoutOf(dir, t.branch);
  const [first, place] = at ? ['', at] : [`git -C ${quote(dir)} switch ${t.branch}, `, dir];
  const merges = holds ? t.name : `${t.name} and ${missing.here.length > 1 ? 'each of ' : ''}${all(missing.here.map(short))}`;
  return `do: ${first}git -C ${quote(place)} merge ${merges}, then git -C ${quote(place)} push ${t.remote} ${t.branch}${pr}; then run the command again`;
}

// what a person reads when landed work is not where the next work starts, and what brings it there
export function lackText(ctx, dir, t, missing) {
  const n = missing.cards.length;
  return { said: `${t.name} at ${short(t.tip)} does not hold ${n > 1 ? `${n} landed cards` : 'a landed card'}: ${whereText(ctx.board(), missing.cards)}`, todo: bringThere(ctx, dir, t, missing) };
}

export function refuseLacking(ctx, dir, t, stay) {
  const missing = missingThere(ctx, dir, t);
  if (!missing) return;
  const { said, todo } = lackText(ctx, dir, t, missing);
  throw Object.assign(new Refusal(`${said}; whoever starts from it starts without that work${stay ? `: ${stay}` : ''}`, todo), { behind: said });
}

// what `set deliver` says at once of the landings that the branch each of these repositories goes over to lacks
export function lackLines(ctx, repos, fresh) {
  const b = ctx.board();
  return [...repos].filter((repo) => b.landsAtRemote(repo) && landedCards(b, repo).length).flatMap((repo) => {
    const dir = ctx.repoDir(repo, { quiet: true });
    if (!dir) return [];
    const t = fresh(dir, repo);
    if (t.unfetched) return [`${t.remote} did not answer (${t.unfetched}), so whether ${t.name} holds what landed is asked at the next dispatch`];
    if (!t.tip) return [`${t.remote} answers and has no branch ${t.branch}: no work starts until it is there`];
    const missing = missingThere(ctx, dir, t);
    if (!missing) return [];
    const { said, todo } = lackText(ctx, dir, t, missing);
    return [`${said}; no work starts until it does`, todo];
  });
}

// The commits `head` would carry onto the branch at this tip and that stood below the batch's own work: those reachable from `below`, which this machine alone has.
export function carriedBelow(dir, head, below, tip) {
  const under = below.filter((c) => c && revParse(dir, c));
  const alone = under.length ? lines(git(dir, ['rev-list', '--no-merges', ...under, `^${tip}`], { allowFail: true })) : [];
  if (!alone.length) return [];
  const carried = new Set(lines(git(dir, ['rev-list', '--no-merges', head, `^${tip}`], { allowFail: true })));
  return alone.filter((c) => carried.has(c));
}
