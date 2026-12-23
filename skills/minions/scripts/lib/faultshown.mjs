import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git, head } from './git.mjs';
import { insidePath, samePath, short, cut } from './util.mjs';
import { namedOutcomes, coversNames } from './outcomes.mjs';
import { notRunOf, notRunReason } from './runs.mjs';
import { checkGroup } from './named.mjs';
import { testBackers } from './backing.mjs';
import { checkOfTest } from './bring.mjs';
import { shellCommands } from './probes.mjs';
import { isTestFile } from './served.mjs';

// What shows a reviewer's finding: a named result of a check, or a command. Both are read at the commit the review judges, in its checkout.

export const SHOWN_FORM = '"probe": "<one command, whole, as text: it names only files the judged commit holds, exits 1 while the fault is there and with another code when it cannot look>", with a longer check written inside it (node -e "…"), or "test": "<a result of a check that fails now, by its exact name>" (a check\'s own name is its own result; "check": "<name>" says whose result it is)';

const BOARD_FOLDER = /\{probes\}|\{root\}|\bMINIONS_(?:PROBES|ROOT)\b/;
const RUNNERS = /^(?:node|deno|bun|tsx|ts-node|python[\d.]*|ruby|perl|php|sh|bash|dash|zsh|ksh|pwsh|powershell)(?:\.exe)?$/i;
const BEFORE = /^(?:env|npx|exec|time|timeout|nice|command|!|[\d.]+[smh]?|-.*|[A-Za-z_]\w*=.*)$/;
const INLINE = /^(?:-[a-z]*[cepm]|--eval|--print)(?:=|$)/;
const LOOKERS = /^(?:test|\[|\[\[|ls|stat|git|grep|rg|find|cat|echo|printf|rm|touch|mkdir|cp|mv)$/;
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|pl|php|sh|bash|ps1)$/i;

const isFile = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

// the script an interpreter is handed, or every file of node --test: a file that is not there makes the interpreter fail by itself, which shows nothing of the code
function scriptsOf(words) {
  const at = words.findIndex((w) => !BEFORE.test(w));
  if (at < 0) return [];
  const program = words[at];
  const rest = words.slice(at + 1);
  const end = rest.findIndex((w) => /^\d*[<>]/.test(w));
  const args = end < 0 ? rest : rest.slice(0, end);
  if (LOOKERS.test(program)) return [];
  if (!RUNNERS.test(path.basename(program))) return [...(/[\\/]/.test(program) ? [program] : []), ...args.filter((w) => CODE_FILE.test(w) && isTestFile(w))];
  if (args.some((w) => INLINE.test(w))) return [];
  const files = args.filter((w) => CODE_FILE.test(w));
  return args.includes('--test') ? files : files.slice(0, 1);
}

// a word the shell fills in by itself (a variable, a glob) names a file nobody can tell here; {dir} is the checkout
function placeOf(word, base, dir) {
  const home = word.replace(/^(?:~|\$HOME|\$\{HOME\})(?=[\\/])/, () => os.homedir()).split('{dir}').join(dir);
  if (!home || /[$*?\n]/.test(home) || home.startsWith('-') || home.includes('://')) return null;
  if (path.isAbsolute(home)) return path.normalize(home);
  return base ? path.resolve(base, home) : null;
}

function toolFile(file) {
  return String(process.env.PATH ?? '').split(path.delimiter).some((d) => path.isAbsolute(d) && samePath(path.dirname(file), d));
}

function held(dir, commit, file) {
  if (!commit) return isFile(file) ? 'as it is' : null;
  const rel = path.relative(dir, file).split(path.sep).join('/');
  if (!git(dir, ['cat-file', '-e', `${commit}:${rel}`], { allowFail: true }).ok) return null;
  return isFile(file) && git(dir, ['status', '--porcelain', '--', rel], { allowFail: true }).out.trim() ? 'changed' : 'as it is';
}

const ignored = (dir, commit, file) => !!commit && git(dir, ['check-ignore', '-q', '--', file], { allowFail: true }).ok;

// what is run in the review's checkout speaks for the judged commit only while the checkout holds that commit as it is
function checkoutProblem(dir, commit) {
  if (!commit) return null;
  const at = head(dir);
  if (at !== commit) return `the checkout stands at ${at ? short(at) : 'no commit'}, not at ${short(commit)}, which this review judges (a checkout of your own at that commit serves too: hand the verdict in from there)`;
  const changed = git(dir, ['status', '--porcelain', '--untracked-files=no'], { allowFail: true, raw: true }).out.split('\n').filter(Boolean).map((l) => l.slice(3));
  return changed.length ? `the checkout holds changes ${short(commit)} does not (${cut(changed.join(', '), 200)}): put them back` : null;
}

// a test the reviewer wrote into the checkout is no result of the judged commit
function strayHolding(dir, commit, name) {
  if (!commit) return null;
  const own = name.split(' > ').at(-1);
  const files = git(dir, ['ls-files', '-o', '--exclude-standard', '-z'], { allowFail: true, raw: true }).out.split('\0').filter(Boolean);
  return files.find((f) => {
    try {
      return fs.readFileSync(path.join(dir, f), 'utf8').includes(own);
    } catch {
      return false;
    }
  }) ?? null;
}

// why a command given to show a finding cannot show it, before it is run, or null
export function commandProblem(cmd, dir, commit) {
  if (BOARD_FOLDER.test(cmd)) return 'its command names the board\'s own folder ({probes}/ or {root}), where nothing of it is kept any more: a command stands whole as text';
  const at = commit ? short(commit) : 'the judged work';
  let base = dir;
  for (const words of shellCommands(cmd)) {
    if (words[0] === 'cd') {
      base = words[1] ? placeOf(words[1], base, dir) : null;
      continue;
    }
    const scripts = scriptsOf(words);
    for (const word of words) {
      const file = placeOf(word, base, dir);
      if (!file) continue;
      const script = scripts.includes(word);
      const there = isFile(file);
      if (!script && !there) continue;
      if (!insidePath(file, dir)) {
        if (there && toolFile(file)) continue;
        return there ? `its command names ${file}, a file outside the checkout it judges` : `its command runs ${file}, which cannot be found`;
      }
      const how = held(dir, commit, file);
      if (how === 'as it is' || (!script && ignored(dir, commit, file)) || (script && !there && fs.existsSync(file))) continue;
      const name = path.relative(dir, file).split(path.sep).join('/');
      if (how) return `its command names ${name}, which differs in the checkout from what ${at} holds`;
      return there ? `its command names ${name}, a file ${at} does not hold` : `its command runs ${name}, which cannot be found: ${at} holds no such file`;
    }
  }
  return checkoutProblem(dir, commit);
}

// How a named result went at the judged commit: only its own test runs when its check can run chosen ones, else a whole run recorded at that commit speaks for it, or one made now
export function resultNow(ctx, { name, check: asked = null, criteria = [], repo = null, commit, cwd, where, batch, review }) {
  const b = ctx.board();
  const check = asked ?? (b.config.check(name) ? name : testBackers(b, name, { repo }).map((x) => x.card.named[x.index].check)[0] ?? checkOfTest(b, criteria));
  const chk = check ? b.config.check(check) : null;
  if (asked && !chk) return { why: `there is no check named ${asked}` };
  if (!chk) return { why: `no check of this board says how each test went, so the result "${cut(name, 80)}" can be read nowhere: a command can show the finding instead` };
  const stray = name === check ? null : strayHolding(cwd, commit, name);
  const problem = checkoutProblem(cwd, commit) ?? (stray ? `the test "${cut(name, 80)}" stands in ${stray}, a file ${short(commit)} does not hold` : null);
  if (problem) return { why: problem };
  const g = { check, names: [name] };
  const recorded = b.runsOfCheck(check).filter((r) => !r.asked && r.commit === commit && (r.repo ?? null) === repo && b.outcomeRun(r, check) && coversNames(r, [name]));
  const at = { cwd, where, batch, review, repo, always: true };
  const outcome = (run) => namedOutcomes(run, [name])[0].outcome;
  let { run } = checkGroup(ctx, g, { ...at, whole: chk.only && name !== check ? [] : recorded });
  if (run?.asked && !notRunOf(run) && outcome(run) === 'missing' && recorded.length) run = recorded.at(-1);
  const what = name === check ? `the result of check ${check} itself` : `the result "${cut(name, 80)}" of ${check}`;
  if (notRunOf(run)) return { check, run, why: `${check} not run, ${notRunReason(run)} (R${run.no})` };
  const went = outcome(run);
  if (went === 'failed') return { check, run, failed: true, what };
  if (went === 'missing') return { check, run, why: `R${run.no} of ${check} lists no result "${cut(name, 80)}"${run.tests_note ? ` (${run.tests_note})` : ''}` };
  return { check, run, why: `${what} ${went === 'passed' ? 'passes' : 'was skipped'} (R${run.no})` };
}

// a finding about no card holds its command itself, as text; any other command stands on the card as its probe
export const shownText = (x) => (x.test == null ? `the command \`${cut(x.cmd, 120)}\`` : x.test === x.check ? `the result of check ${x.check} itself` : `the result "${x.test}" of ${x.check}`);

// a confirmed finding as a brief gives it to who mends it or judges it: what shows it stands whole, under Cards when it is the probe of a card the batch holds
export function findingLine(b, no, f, active = null) {
  const p = f.probe ? b.probes.get(f.probe) : null;
  const under = p && (!active || b.guardedCards(p).some((c) => active.includes(c.id)));
  const shows = [
    p ? `Its probe ${b.label(f.probe)} must pass; its command ${under ? 'stands whole under Cards.' : `is \`${p.cmd}\``}` : null,
    f.shown?.test != null ? `T${shownText(f.shown).slice(1)}, which failed in ${b.label(f.shown.run)}, must pass.` : null,
    f.shown?.cmd != null ? `This command, which failed in ${b.label(f.shown.cmdRun)}, must pass: \`${f.shown.cmd}\`` : null,
  ].filter(Boolean);
  return [`V${no} finding: ${f.title}: ${f.why ?? ''}${f.where ? ` (${f.where})` : ''}.`, ...shows].join(' ');
}
