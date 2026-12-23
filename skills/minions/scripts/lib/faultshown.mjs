import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git, head } from './git.mjs';
import { Refusal, insidePath, samePath, short, cut, quote } from './util.mjs';
import { namedOutcomes, coversNames } from './outcomes.mjs';
import { notRunOf, notRunReason, substitute, probeBox, probeContainer, commandInContainer } from './runs.mjs';
import { endedLine } from './reviews.mjs';
import { checkGroup } from './named.mjs';
import { testBackers } from './backing.mjs';
import { checkOfTest } from './bring.mjs';
import { RECORDING_WAY, recordingOnBoard, recordingText, shellCommands } from './probes.mjs';
import { isTestFile } from './served.mjs';

// What shows a fault: a named result of a check, or a command, which stands whole as text and reaches no further than the checkout it runs in. A reviewer's finding is read at the commit the review judges.

export const COMMAND_FORM = 'one command, whole, as text: it names only files of the checkout it runs in, exits 1 while the fault is there and with another code when it cannot look; a longer check is a program written inside it (node -e "…"), with no file beside it; {dir} in it becomes the path of the checkout, inside a program too (there { dir } stays as it is), and {root} names no place for it';

export const SHOWN_FORM = `"probe": "<${COMMAND_FORM}>", or "test": "<a result of a check that fails now, by its exact name>" (a check\'s own name is its own result; "check": "<name>" says whose result it is)`;

// a word that starts at the board's folder; the same words further on in it are a text handed to something else
const BOARD_FOLDER = /^(?:[^\s"']*[=<>])?(?:\{(?:probes|root)\}|(?:\$\{?|%)MINIONS_(?:PROBES|ROOT)\b)/;
const SHELLS = /^(?:sh|bash|dash|zsh|ksh)(?:\.exe)?$/i;
const RUNNERS = /^(?:node|deno|bun|tsx|ts-node|python[\d.]*|ruby|perl|php|sh|bash|dash|zsh|ksh|pwsh|powershell)(?:\.exe)?$/i;
const BEFORE = /^(?:env|npx|exec|time|timeout|nice|command|!|[\d.]+[smh]?|-.*|[A-Za-z_]\w*=.*)$/;
const INLINE = /^(?:-[a-z]*[cepm]|--eval|--print)(?:=|$)/;
const LOOKERS = /^(?:test|\[|\[\[|ls|stat|git|grep|rg|find|cat|echo|printf|rm|touch|mkdir|cp|mv)$/;
const REDIRECT = /^(?:\d*|&)(?:>>|>\||<>|>|<)&?/;
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|pl|php|sh|bash|ps1)$/i;

const isFile = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

// where the program of a command stands: after its assignments and its redirections, which are no program wherever they stand; -1 for none
function programAt(words) {
  for (let i = 0; i < words.length; i++) {
    const to = words[i].match(REDIRECT);
    if (to) i += to[0] === words[i] ? 1 : 0;
    else if (!BEFORE.test(words[i])) return i;
  }
  return -1;
}

// what a command hands the tool when the tool is its program, run by itself or by node, or null
export function toolCall(words) {
  const at = programAt(words);
  if (at < 0) return null;
  const isTool = (w) => /^minions(?:\.(?:mjs|cjs|js|cmd))?$/i.test(String(w ?? '').split(/[\\/]/).pop());
  if (isTool(words[at])) return words.slice(at + 1);
  const next = words.findIndex((w, i) => i > at && !w.startsWith('-'));
  return /^node(?:\.exe)?$/i.test(path.basename(words[at])) && isTool(words[next]) ? words.slice(next + 1) : null;
}

// a program that carries its own text: which word that text is, or -1
function inlineAt(words) {
  const at = programAt(words);
  if (at < 0 || !RUNNERS.test(path.basename(words[at]))) return -1;
  const file = words.findIndex((w, i) => i > at && CODE_FILE.test(w));
  const flag = words.findIndex((w, i) => i > at && INLINE.test(w));
  if (flag < 0 || (file >= 0 && file < flag)) return -1;
  return words[flag].includes('=') ? flag : flag + 1;
}

const runsShell = (words, at) => at > 0 && SHELLS.test(path.basename(words[programAt(words)]));

// the commands a command holds inside its words: what sh -c is handed, and a $(…) in quotes
export function innerCommands(words) {
  const at = inlineAt(words);
  return [
    ...(runsShell(words, at) && words[at] != null ? [words[at]] : []),
    ...words.flatMap((w, i) => (i === at ? [] : [...w.matchAll(/\$\(([^()]*)\)/g)].map((m) => m[1]))),
  ];
}

// the words that are text and no file: what a search looks for, the script of sed or awk, what echo says, what test compares with
function textWords(words) {
  const at = programAt(words);
  if (at < 0) return new Set();
  const start = words[at] === 'git' && words.includes('grep') ? words.indexOf('grep') : at;
  const name = path.basename(words[start]);
  const rest = words.map((_, i) => i).slice(start + 1);
  if (/^(?:echo|printf)$/.test(name)) {
    const out = rest.findIndex((i) => REDIRECT.test(words[i]));
    return new Set(out < 0 ? rest : rest.slice(0, out));
  }
  if (/^(?:test|\[|\[\[)$/.test(name)) return new Set(rest.filter((i) => /^(?:==?|!=|=~)$/.test(words[i - 1])));
  if (!/^(?:[ef]?grep|rg|ag|ack|sed|g?awk|jq)$/.test(name)) return new Set();
  const given = rest.filter((i) => /^(?:-[A-Za-z]*e|--regexp|--expression)$/.test(words[i - 1]));
  if (given.length) return new Set(given);
  if (rest.some((i) => /^(?:-[A-Za-z]*f|--file(?:=.*)?|--from-file)$/.test(words[i]))) return new Set();
  return new Set(rest.filter((i) => !/^(?:-.*|\d+)$/.test(words[i])).slice(0, 1));
}

// the text of a command without the bodies its here-documents hand on, and those bodies
function withoutBodies(cmd) {
  const bodies = [];
  const text = String(cmd).replace(/(?<!<)<<-?\s*(["']?)([A-Za-z_]\w*)\1([^\n]*)\n([\s\S]*?)\n[ \t]*\2(?=\n|$)/g, (all, q, word, rest, body) => {
    bodies.push(body);
    return rest;
  });
  return { text, bodies };
}

// the script an interpreter is handed, or every file of node --test: a file that is not there makes the interpreter fail by itself, which shows nothing of the code
function scriptsOf(words) {
  const at = programAt(words);
  if (at < 0) return [];
  const program = words[at];
  const rest = words.slice(at + 1);
  const end = rest.findIndex((w) => REDIRECT.test(w));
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

// a letter, a colon and a slash start a path on Windows alone: elsewhere they are a text
const DRIVE = process.platform === 'win32' ? '|[A-Za-z]:[\\\\/]|\\\\' : '';
const FULL = new RegExp(`^(?:~|\\$HOME\\b|\\$\\{HOME\\}|/${DRIVE})`);
const boardText = (name) => (/\{root\}|MINIONS_ROOT/.test(name) ? `its command names ${name}, a place in the folder this board lives in: it reaches only the checkout it runs in, whose files it names from their top or as {dir}/<the file>`
  : `its command names ${name}, in the board's own folder, where nothing of it is kept: a command stands whole as text`);
const mainText = (root) => `its command names the main checkout, ${root}: it runs in a checkout of its own, whose files it names from their top or as {dir}/<the file>`;
const outsideText = (file) => `its command names ${file}, a file outside the checkout it judges`;

// Where a place a command names lies: `full` when it is written as a full path, `sure` when the word is a file name and no other text.
function placeProblem(root, dir, name, file, { full, sure }) {
  const inDir = insidePath(file, dir);
  if ([root, dir].some((top) => insidePath(file, path.join(top, '.minions')) && !(inDir && !insidePath(file, path.join(dir, '.minions')))) && (sure || isFile(file))) return boardText(name);
  if (full && insidePath(file, root) && (!inDir || samePath(root, dir))) return mainText(root);
  return !inDir && isFile(file) && !toolFile(file) ? outsideText(file) : null;
}

const SEARCH = '(?:includes|indexOf|startsWith|endsWith|match|matchAll|search|split|replace|replaceAll|test|exec|RegExp)';
const LOOKED_FOR = new RegExp(`\\b${SEARCH}\\(\\s*["'\`/][^"'\`\\n]*$`);
const COMPARED = /[=!]==?\s*["'`][^"'`\n]*$/;
const REMARK = /(?:^|\s)\/\/[^\n]*$/;
const KEPT = /\b(\w+)\s*=\s*(\[[^\]]*)?["'`/][^"'`\n]*$/;
const IN_PROGRAM = [new RegExp(`(["'\`])((?:/${DRIVE})[^"'\`\\n]*)\\1`, 'dg'), new RegExp(`(^|[\\s"'\`=:(<>|;&])((?:/${DRIVE})[^\\s"'\`;|&<>()]+)`, 'dg'), /(^|[^\w./\\-])((?:\.[\\/])?\.minions[\\/][^\s"'`;|&<>()]+)/dg];

// a name joined to the folder the program runs in lies there; one joined to any other folder lies where nobody can tell here
const OF_CHECKOUT = /\bcwd\(\)\s*[,+]\s*["'`]$/;
const JOINED = /[\w)\]]\s*\+\s*["'`]$/;
const PART_OF_PATH = /[\w)\]]\s*,\s*["'`]$/;

// whether a name in a program is only a text there: looked for, compared, said in a remark, or kept under a name that is used for nothing but a search
function onlyText(text, at) {
  const before = text.slice(Math.max(0, at - 300), at);
  if (LOOKED_FOR.test(before) || COMPARED.test(before) || REMARK.test(before)) return true;
  const kept = before.match(KEPT);
  if (!kept) return false;
  const uses = (re) => text.slice(at).match(new RegExp(re, 'g'))?.length ?? 0;
  return !!kept[2] || uses(`\\b${kept[1]}\\b`) === uses(`\\b${SEARCH}\\(\\s*${kept[1]}\\b`) + uses(`\\b${kept[1]}\\.(?:test|exec)\\(`);
}

// a program is read as text, and what cannot be told there is left: a name counts when a file has it and the program does more with it than look for it
function programProblem(root, dir, text) {
  const own = text.match(/\bMINIONS_(?:ROOT|PROBES)\s*[+,}]/);
  if (own) return boardText(own[0].replace(/\W+$/, ''));
  for (const names of IN_PROGRAM) {
    for (const m of text.matchAll(names)) {
      const [at] = m.indices[2];
      const before = text.slice(Math.max(0, at - 60), at);
      const joined = OF_CHECKOUT.test(before);
      if (onlyText(text, at) || (!joined && (JOINED.test(before) || (!FULL.test(m[2]) && PART_OF_PATH.test(before))))) continue;
      const name = joined ? `./${m[2]}` : m[2];
      const problem = placeProblem(root, dir, m[2], path.resolve(dir, name), { full: FULL.test(name), sure: false });
      if (problem) return problem;
    }
  }
  return null;
}

// a variable of the shell that is only looked for is a text
function onlySearched(commands, word) {
  const name = word.match(/^([A-Za-z_]\w*)=/)?.[1];
  if (!name) return false;
  const uses = commands.flatMap((words) => {
    const texts = textWords(words);
    return words.map((w, i) => (new RegExp(`\\$(?:${name}\\b|\\{${name}\\b)`).test(w) ? texts.has(i) : null)).filter((x) => x != null);
  });
  return uses.length > 0 && uses.every(Boolean);
}

function shellProblem(root, dir, text, from) {
  let base = from;
  const commands = shellCommands(text);
  for (const words of commands) {
    const inline = inlineAt(words);
    const texts = textWords(words);
    const scripts = scriptsOf(words);
    for (const inner of innerCommands(words)) {
      const problem = shellProblem(root, dir, inner, base);
      if (problem) return problem;
    }
    for (const [i, word] of words.entries()) {
      if (texts.has(i) || onlySearched(commands, word)) continue;
      if (i === inline) {
        const problem = runsShell(words, inline) ? null : programProblem(root, dir, word);
        if (problem) return problem;
        continue;
      }
      if (BOARD_FOLDER.test(word)) return boardText(word);
      const name = word.replace(REDIRECT, '');
      const value = name.replace(/^(?:-{1,2})?[\w-]+=/, '');
      const file = placeOf(value.replace(/[*?[].*$/s, ''), base, dir);
      if (!file) continue;
      const problem = placeProblem(root, dir, value, file, { full: FULL.test(value), sure: value === name });
      if (problem) return problem;
      if (scripts.includes(word) && !insidePath(file, dir) && !toolFile(file)) return outsideText(file);
    }
    if (words[0] === 'cd') base = words[1] ? placeOf(words[1], base, dir) : null;
  }
  return null;
}

// why a command reaches past the checkout it runs in, or null: it names a file outside it or in the board's folder, or records on this board
export function reachProblem(root, cmd, dir) {
  const { text, bodies } = withoutBodies(cmd);
  const problem = shellProblem(root, dir, text, dir) ?? bodies.map((x) => programProblem(root, dir, x)).find(Boolean);
  if (problem) return { text: problem };
  const writes = recordingOnBoard(root, text, dir);
  return writes ? { text: recordingText(root, writes), way: RECORDING_WAY } : null;
}

export const wayOf = (reach) => reach?.way ?? `give ${COMMAND_FORM}`;

export function refuseCommand(root, cmd, dir) {
  const reach = reachProblem(root, cmd, dir);
  const text = reach?.text ?? commandProblem(cmd, dir, null);
  if (text) throw new Refusal(`${text}; nothing is recorded`, `do: ${wayOf(reach)}`);
}

// why a command that keeps to its checkout cannot show a fault there, before it is run, or null: at a commit, only what that commit holds counts
export function commandProblem(cmd, dir, commit) {
  const at = commit ? short(commit) : 'the checkout';
  const made = new Set();
  let base = dir;
  for (const words of shellCommands(withoutBodies(cmd).text)) {
    if (words[0] === 'cd') {
      base = words[1] ? placeOf(words[1], base, dir) : null;
      continue;
    }
    const scripts = scriptsOf(words);
    const texts = textWords(words);
    for (const [i, word] of words.entries()) {
      const file = texts.has(i) ? null : placeOf(word, base, dir);
      if (!file || !insidePath(file, dir) || made.has(file)) continue;
      const script = scripts.includes(word);
      const there = isFile(file);
      if (!script && !there) continue;
      const how = held(dir, commit, file);
      if (how === 'as it is' || (!script && ignored(dir, commit, file)) || (script && !there && fs.existsSync(file))) continue;
      const name = path.relative(dir, file).split(path.sep).join('/');
      if (how) return `its command names ${name}, which differs in the checkout from what ${at} holds`;
      return there ? `its command names ${name}, a file ${at} does not hold` : `its command runs ${name}, which cannot be found: ${at} holds no such file`;
    }
    // a file the command writes itself is there when a later part of it runs it
    const writes = /^(?:tee|cp|mv|ln|install)$/.test(words[programAt(words)] ?? '');
    words.forEach((word, i) => {
      const target = word.match(/^\d*>[>|]?/)?.[0];
      const file = target ? (target === word ? words[i + 1] : word.slice(target.length)) : writes ? word : null;
      const place = file && placeOf(file, base, dir);
      if (place) made.add(place);
    });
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
  const recorded = b.runsOfCheck(check).filter((r) => !r.asked && r.commit === commit && b.sameRepo(r.repo, repo) && b.outcomeRun(r, check) && coversNames(r, [name]));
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

const single = (text) => `'${text.replaceAll("'", "'\\''")}'`;

// a command as whoever mends a finding types it in their checkout: {dir} is that folder's whole path, since the command may leave it, and a project with a dev container runs it there
function ready(ctx, dir, cmd) {
  const box = probeBox(ctx.root, dir, { container: probeContainer(ctx) });
  return box ? `devcontainer exec --workspace-folder ${quote(box.top)} sh -c ${single(commandInContainer(box, cmd))}` : substitute(cmd, { dir });
}

// the command that runs a named result: the test alone where its check can run chosen ones, the whole check elsewhere, and none where only the CI runs it
function resultLine(ctx, b, shown) {
  const failed = `T${shownText(shown).slice(1)}, which failed in ${b.label(shown.run)}, must pass.`;
  const chk = b.config.check(shown.check);
  if (!ctx) return failed;
  if (!chk) return `${failed} The board has no check ${shown.check} any more.`;
  if (chk.ci) return `${failed} Check ${shown.check} reads the CI, which runs it after a landing: no command here runs it.`;
  const chosen = chk.only && shown.test !== shown.check ? ` --test ${quote(shown.test)}` : '';
  return `${failed} Run it: \`${ctx.cmd(`run ${quote(shown.check)}${chosen}`)}\``;
}

// a confirmed finding with what shows it, the same wherever it is read by who mends it or judges it
export function findingText(ctx, b, f, dir, { commands = true } = {}) {
  // the command that stands for it now is the one a report and a landing look at
  const p = b.standingProbe(f.probe);
  const shows = [
    p ? `Its probe ${b.label(p.id)} must pass${commands ? `; its command is \`${ready(ctx, dir, p.cmd)}\`` : '.'}` : null,
    f.shown?.test != null ? resultLine(commands ? ctx : null, b, f.shown) : null,
    f.shown?.cmd != null ? `${commands ? 'This' : 'A'} command, which failed in ${b.label(f.shown.cmdRun)}, must pass${commands ? `: \`${ready(ctx, dir, f.shown.cmd)}\`` : '.'}` : null,
  ].filter(Boolean);
  return [`${f.title}: ${f.why ?? ''}${f.where ? ` (${f.where})` : ''}.`, ...shows].join(' ');
}

export const checkoutOfBatch = (ctx, batch) => batch.worktree ?? ctx.repoDir(batch.repo ?? null, { quiet: true });

// every finding of a batch with what became of it: one that stands is to be mended, one that has ended says how and asks for nothing
export function batchFindingTexts(ctx, b, batch, how) {
  const dir = checkoutOfBatch(ctx, batch);
  return batch.tally.mends.map((x) => ({ ...x, label: b.findingLabel(x.key), text: x.end ? `finding ${endedLine(b, x)}` : findingText(ctx, b, x.finding, dir, how) }));
}
