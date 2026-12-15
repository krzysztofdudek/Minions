import { kindsTable } from './kinds.mjs';

const loaded = new Map();

export async function loadModule(mod) {
  if (!loaded.has(mod)) loaded.set(mod, await import(mod));
  return loaded.get(mod);
}

export function loadedModule(mod) {
  const m = loaded.get(mod);
  if (!m) throw new Error(`${mod} is not loaded`);
  return m;
}

const lazy = (mod, fn, ...extra) => Object.assign((ctx) => (loaded.has(mod) ? loaded.get(mod)[fn](ctx, ...extra) : loadModule(mod).then((m) => m[fn](ctx, ...extra))), { mod });
// a command that only reads the record; every other command records what it runs against
export const isRead = (spec, args) => (typeof spec.read === 'function' ? spec.read(args) : !!spec.read) || (!!spec.readUnless && !args.bool(spec.readUnless));

const B = './cmd-board.mjs';
const V = './views.mjs';
const W = './cmd-work.mjs';

const TAG_USAGE = 'tag [<tag>] [--title "…"] [--c "<criterion>"]… [--parent <tag>|--unparent] [--close|--reopen|--park [--why "…"]|--unpark] [--words "…"]';
const TAG_BOOLEANS = ['close', 'reopen', 'park', 'unpark', 'unparent'];

export const COMMANDS = {
  init: { usage: 'init "<goal>" --words "…" [--shared|--local] [--target <branch>] [--intake <v>] [--mode <v>] [--check "<name>=<command>"]…', booleans: ['shared', 'local'], root: false, run: lazy(B, 'cmdInit') },
  set: { usage: 'set <key> <value>', run: lazy(B, 'cmdSet') },
  mode: { usage: 'mode <fast|balanced|strict>', run: lazy(B, 'cmdMode') },
  config: { usage: 'config', read: true, run: lazy(B, 'cmdConfig') },
  goal: { usage: 'goal "<goal>" --words "…"', run: lazy(B, 'cmdGoal') },
  tag: { usage: TAG_USAGE, booleans: TAG_BOOLEANS, run: lazy(B, 'cmdTag') },
  series: { usage: TAG_USAGE, booleans: TAG_BOOLEANS, hidden: true, root: false, run: lazy(B, 'cmdOldTag') },
  repo: { usage: 'repo [list] | repo add <name> <path>', run: lazy(B, 'cmdRepo') },
  reach: { usage: 'reach [<name>…] [--drop <name>]', run: lazy(B, 'cmdReach') },
  engine: { usage: 'engine on|off', run: lazy(B, 'cmdEngine') },
  add: { usage: 'add "<title>" --plain "<for the owner>" [--why "…"] [--c "<criterion>"]… [--probe "<command>"] [--class <c>] [--difficulty mechanical|ordinary|hard|hardest] [--kind <k>] [--area <a>] [--tag <t>]… [--after <cards>] [--caused-by <cards>] [--from <cards and a label>] [--related <cards>] [--remark <address> --from <B>] [--doc <file>|-] [--repo <name>] [--ref <system>:<key>]… [--out <system>:<key>] [--for owner] [--needs <name>]… [--result merge|show|record] [--on <branch>] [--once] [--top] [--priority <n>] [--window <from>-<to>] [--done [--note "…"]] [--again] [--words "…" (one card: it is filed and accepted with those words in one step, as accept would)] [--under <requirement>.<n>, with --kind defect: the criterion it breaks] [--with <cards>, with --kind requirement] [--in C<n>, with --kind requirement: a part of a change on its way]   or   add --file <path> | add -', booleans: ['top', 'done', 'again', 'once'], run: lazy(B, 'cmdAdd') },
  edit: { usage: 'edit <card> [the add flags] [--priority <n>|none] [--window <from>-<to>|none] [--add-c "<criterion>"]… [--replace-c "<criterion>"]… [--unref <system>:<key>]… [--replace-ref <system>:<key>]… [--unfrom <cards>] [--unrelated <cards>] [--title "…"] [--after none]   or   edit <requirement> [--title, --plain, --c, --add-c, --replace-c or --doc] --with <cards> [--onto C<n>]   or   edit <requirement> [the same] --in C<n> [--onto C<n>]   (a part of a change on its way; --onto writes it onto the text a change on its way to the same requirement leaves, and it comes into force after that one)', run: lazy(B, 'cmdEdit') },
  changelog: { usage: 'changelog <card> "<group>: <line>"   or   changelog <card> --none', booleans: ['none'], run: lazy('./changelog.mjs', 'cmdChangelog') },
  pick: { usage: 'pick <cards> [--worker "<model> [provider=<p>] effort=<level>, because <why>"] [--reviewer "…"] --data <yyyy-mm-dd>   or   pick <cards> --clear', booleans: ['clear'], run: lazy(B, 'cmdPick') },
  accept: { usage: 'accept <cards|all> [--select "<selector>"] [--words "…"] (the owner\'s words, one act whatever the set, for an idea, a finding an agent filed and a requirement; the console accepts any other card without them, a card from a remark on a pull request, and a finding whose named test fails at the tip of the target; the session that leads the board, on an idea about work the owner commissioned: --note "…" --line "…") [--under <requirement>.<n>] (the criterion of a text in force a defect breaks)   or, by the session, on a requirement in a branch set to decide,   accept <requirement> --note "…" [--about "…" --decided "…" --means "…"] (the write-up of a text it brings in the owner\'s place)', run: lazy(B, 'cmdAccept') },
  consider: { usage: 'consider <cards> [--note "…"] [--back]', booleans: ['back'], run: lazy(B, 'cmdConsider') },
  mark: { usage: 'mark <cards> dropped|deferred|open --why "…" (the lead, for its intake: --line "…")   or, for a card of a change partly landed, the flags of drop: --narrow [--replace-c "<criterion>"]… [--plain "…"] [--title "…"] [--doc <file>|-] or --revert', booleans: ['narrow', 'revert'], run: lazy(B, 'cmdMark') },
  drop: { usage: 'drop <cards> --why "…" (the lead, for its intake: --line "…")   or, for a card of a change partly landed, with the owner\'s words,   drop <card> --why "…" --narrow [--replace-c "<criterion>"]… [--plain "…"] [--title "…"] [--doc <file>|-]   or   drop <card> --why "…" --revert', booleans: ['narrow', 'revert'], run: lazy(B, 'cmdMark', 'dropped') },
  defer: { usage: 'defer <cards> --why "…" (the lead, for its intake: --line "…")', run: lazy(B, 'cmdMark', 'deferred') },
  reopen: { usage: 'reopen <cards> --why "…"', run: lazy(B, 'cmdMark', 'open') },
  move: { usage: 'move <card> --top | --bottom | --before <card> | --after <card>   or   move <cards> --priority <n>|none', booleans: ['top', 'bottom'], run: lazy(B, 'cmdMove') },
  probe: { usage: 'probe <card> "<command>" [--at <commit>]   or   probe <card>   (the first run of its probes that add filed in a dev container)   or   probe <requirement> "<command that runs only its test>" [--criterion <n>]   or   probe <card or requirement> --test "<test name>"… [--check <check>] [--criterion <n>]   or   probe move <P> <new path>   or   probe retire <P> --why "…"   or   probe exclusive <P> [--off] --why "…"', booleans: ['off'], run: lazy(B, 'cmdProbe') },
  exhibit: { usage: 'exhibit <card> <file> [--caption "…"]', run: lazy(B, 'cmdExhibit') },
  import: { usage: 'import jarl <loop folder> [--dry] [--kind <jarl kind>=<card kind>]… [--ref <system>=<pattern>]… --words "…"', booleans: ['dry'], run: lazy('./import.mjs', 'cmdImport') },
  decide: { usage: 'decide "<text>" --scope <s>… [--replaces <D>] [--over <D>] [--accepts "<selector>"] [--until <card, tag or date>] [--boundary] [--in C<n>]   (with --in, a part of a change on its way: it holds when the change comes into force)', booleans: ['boundary'], run: lazy(B, 'cmdDecide') },
  prune: { usage: 'prune <card or tag> "<what is out>" [--branch] --why "…" [--group <name>] [--until <a date, a card, a tag or words>] [--words "…"]   (without his words it is filed as a proposal, X<n>, that prunes nothing until he puts it in force; with --in C<n> it is a part of a change on its way, in force when the change comes in)   or   prune <X>… --words "…"   or   prune --group <name> --words "…"   (a pruning filed with --group <name> belongs to that group; several put in force together are one act of the owner)   or   prune drop <X> --why "…" --words "…"   or   prune lift <X> [--why "…"] --words "…"', booleans: ['branch'], run: lazy('./requirements.mjs', 'cmdPrune') },
  branch: { usage: 'branch <card or tag> [written|decide|ask] --words "…"   (no setting: reads the one that holds)', run: lazy('./requirements.mjs', 'cmdBranch') },
  change: { usage: 'change [list] [--all]   or   change show <C>   or   change apply <C> --words "…"   or, by the session, on a change that alters nothing the owner gets,   change apply <C> --note "…"   or, by the session, on a change that brings a missing criterion in a branch set to decide,   change apply <C> --note "…" --about "…" --decided "…" --means "…"   or, on a change that travels with cards,   change agree <C> --words "…"   or   change account <C> <requirement, D<n> or C<n>>… --as changed|narrowed|retired|untouched [--why "…"]   (what the change does to each candidate it touches; untouched takes --why, one reason may answer a group)   or   change drop <C> --why "…"', booleans: ['all'], run: lazy('./changes.mjs', 'cmdChange') },
  requirements: { usage: 'requirements [<card or tag>]   or   requirements --undelivered [<card or tag>]   or   requirements --unreasoned [<card or tag>]   or   requirements --first-day [<card or tag>]   or   requirements --demote [<card or tag>]   (--json: the tree, or the list)   or   requirements export <folder>   or   requirements import <folder> [--dry]   (files another board exported move here with --words "…")', booleans: ['undelivered', 'unreasoned', 'first-day', 'dry', 'demote'], read: (args) => (args.pos[0] !== 'import' || args.bool('dry')) && !args.bool('demote'), run: lazy('./requirements.mjs', 'cmdRequirements') },
  source: { usage: 'source <system>:<key> --file <path>|- [--day <YYYY-MM-DD>]   (show source <system>:<key> reads it back, line by line)   or   source <system>:<key>[#<lines>] --overrides <system>:<key>#<lines>…   (the lines of another source this one overrides; #none takes it off)   or   source <system>:<key> --under <system>:<key>   (a source under another, such as a comment under its ticket, with its own copy and day; --under none takes it off)', run: lazy('./sources.mjs', 'cmdSource') },
  trace: { usage: 'trace   or   trace start --words "…"   (the board traces its work from a tree started from its goal)   or   trace out --words "…"   (a board that builds no product goes on untraced)', run: lazy('./door.mjs', 'cmdTrace') },
  outside: { usage: 'outside [<branch>] [--repo <name>]   (what is not in the requirement tree, per branch: the sources\' lines and the owner\'s words not decided, tests no requirement names, surface no requirement names, files no requirement claims)   or   outside take <entry>… --by <requirement> [--repo <name>]   (a surface item or a file held by an agreed requirement)   or   outside cut <entry>… --why "…" [--on <requirement>] [--repo <name>] [--words "…"]   (without his words, one proposed cut per branch for him to answer)', read: (args) => !['cut', 'take'].includes(args.pos[0]), run: lazy('./outside.mjs', 'cmdOutside') },
  impact: { usage: 'impact <requirement | card | commit | C<n> | file> [--repo <name>]   (as it is: cards done, landings, commits, named tests, places; on its way: the changes, their cards, what their accounts name, the files their landed parts touched; commit:<sha> and file:<path> say which is meant)', read: true, run: lazy('./impact.mjs', 'cmdImpact') },
  home: { usage: 'home <card> [<requirement>]   (where it hangs in the requirement tree, or puts it among that requirement\'s cards, the link it came from)   or   home --all [--again]   (the decision model places every card with no place yet)', booleans: ['all', 'again'], run: lazy('./homes.mjs', 'cmdHome') },
  sift: { usage: 'sift <requirement>   (reads it against its places in code)   or   sift <card> | C<n> | <system>:<key>   (asks the decision model again)', run: lazy('./sift.mjs', 'cmdSift') },
  quote: { usage: 'quote <card or X> <system>:<key>#<lines>…   or   quote <card>.<point> <system>:<key>#<lines>…   or   quote context <system>:<key>#<lines>…   (lines such as 3, 3-5 or 2,7-9; a context mark adds to the lines marked before, and #none takes the quote or every context mark of the source off)', run: lazy('./sources.mjs', 'cmdQuote') },
  narrow: { usage: 'narrow <D> --scope <s>… [--in C<n>]   or   narrow <D> --back', booleans: ['back'], run: lazy(B, 'cmdNarrow') },
  overturn: { usage: 'overturn <D> ["<what holds instead>"]   or   overturn <D> --in C<n> ["<what holds instead>"]   (a part of a change on its way)', run: lazy(B, 'cmdOverturn') },
  ask: { usage: 'ask "<question>?" --context "<what he needs to know>" --option "<choice> => <what it leads to>"… --recommend <n> --because "<why>" (--meanwhile <n> | --blocks <cards or references> | --nothing-waits) [--look <card>/<exhibit>|<http address>]… [--not-before <a date, a card or a tag>] [--act "<option> <act> <what it acts on>"]… [--card <card> | --tag <tag>] [--rewrites <Q>] [--remark <address> --from <B>]   or   ask "<question>" --to lead|outside [--who "<who outside>"] [--default "<what happens meanwhile>"] [--option "<a choice>"]… [--blocks <cards or references>] [--about "<what it was about>" --decided "<what was decided>" --means "<what it means for the owner>"]', booleans: ['nothing-waits'], run: lazy(B, 'cmdAsk') },
  answer: { usage: 'answer <Q> "<text>" [--pick <n>] [--who "<who gave it>"] [--scope <s>] [--about "<what it was about>" --decided "<what was decided>" --means "<what it means for the owner>"]   or, on an answer that left an act open, answer <Q> --pick <n>|none --words "…"   or, on an answer whose words the tool cannot read against its default, answer <Q> --read keeps|against --note "…"   or, by the lead, on a question about a defect no command shows, answer <Q> --take-back --note "…"', booleans: ['take-back'], run: lazy(B, 'cmdAnswer') },
  withdraw: { usage: 'withdraw <Q> --why "…"', run: lazy(B, 'cmdWithdraw') },
  later: { usage: 'later <Q|B|card|X> [--until <a date, a card or a tag> | --back] --words "…"', booleans: ['back'], run: lazy(B, 'cmdLater') },
  done: { usage: 'done <cards> --note "…"', run: lazy(B, 'cmdDone') },
  carry: { usage: 'carry <card> --carrier "<thread or agent>" --progress <path>   or   carry <card> --off --why "…"', booleans: ['off'], run: lazy(B, 'cmdCarry') },
  see: { usage: 'see <cards> --note "<what you looked at>"', run: lazy(B, 'cmdSee') },
  confirm: { usage: 'confirm <cards> --note "<what you compared>"', run: lazy(B, 'cmdConfirm') },
  retire: { usage: 'retire <requirement> --in C<n> [--into <requirement>]… [--place <card>:<requirement>]…   (a part of a change on its way: the requirement is retired when the change comes into force, and points at it)', run: lazy('./changes.mjs', 'cmdRetire') },
  cut: { usage: 'cut <requirement or C> --finished --note "…"   or   cut <requirement or C> --open --why "…"', booleans: ['finished', 'open'], run: lazy(B, 'cmdCut') },
  tick: { usage: 'tick <card or tag> [<n>] --words "…"   or   tick <card>,<card>…|<from>-<to> --words "…"   or   tick --select "<selector>" --words "…"   (a set is ticked as one act of the owner; a selector takes kind:, area:, tag:, by:, class:, ref: or state:agreed; state:agreed ticks only the requirements the owner agreed and lists the rest)', run: lazy(B, 'cmdTick') },
  return: { usage: 'return <card> --words "…"', run: lazy(B, 'cmdReturn') },
  renumber: { usage: 'renumber   or   renumber --take', booleans: ['take'], run: lazy(B, 'cmdRenumber') },
  sync: { usage: 'sync', run: lazy('./sync.mjs', 'cmdSync') },
  share: { usage: 'share --words "…"', run: lazy('./sync.mjs', 'cmdShare') },
  owed: { usage: 'owed   or   owed <system> enter:<column>|leave:<column>|done|back "<text with {ref} or {key}>" --words "…"   or   owed <system> <moment> --off --words "…"', booleans: ['off'], run: lazy('./owed.mjs', 'cmdOwed') },
  duties: { usage: 'duties [--all]', booleans: ['all'], read: true, run: lazy('./owed.mjs', 'cmdDuties') },
  duty: { usage: 'duty done <n> --note "<what was done outside>"   or   duty skip <n> --why "…"', run: lazy('./owed.mjs', 'cmdDuty') },
  fine: { usage: 'fine <B|P>', run: lazy(B, 'cmdFine') },
  stop: { usage: 'stop <A>   or   stop [--soft]   (the board: every agent is asked to end at its next safe point)   or   stop --hard   (the board: every agent is stopped at once)', booleans: ['soft', 'hard'], run: lazy(W, 'cmdStop') },
  pause: { usage: 'pause [--soft]   (stop --hard, or with --soft stop --soft)', booleans: ['soft'], run: lazy(W, 'cmdPause') },
  start: { usage: 'start   (after a stop: each stopped agent goes on in its own T3 thread)', run: lazy(W, 'cmdResume') },
  resume: { usage: 'resume   (the same as start)', run: lazy(W, 'cmdResume') },
  send: { usage: 'send <cards> --to <file>   or   send --results <cards|all> --to <file>   or   send --back <cards>', booleans: ['results', 'back'], run: lazy('./handover.mjs', 'cmdSend') },
  take: { usage: 'take <file>', run: lazy('./handover.mjs', 'cmdTake') },
  next: { usage: 'next [--check]', booleans: ['check'], read: true, run: lazy(V, 'cmdNext') },
  show: { usage: 'show <label or tag> [--tree] [--doc]   or   show ref <system>:<key>   or   show source <system>:<key>', booleans: ['tree', 'doc'], read: true, run: lazy(V, 'cmdShow') },
  rules: { usage: 'rules <card>   or   rules tag:<t>   or   rules area:<a>   (--json: what it prints)', read: true, run: lazy('./briefs.mjs', 'cmdRules') },
  list: { usage: 'list [cards|findings|batches|runs|probes|reviews|decisions|prunings|changes|questions|agents|tags|areas|refs|sources] [--column <c>] [--area <a>] [--tag <t>] [--family <f>] [--from <card>] [--all]', booleans: ['all'], read: true, run: lazy(V, 'cmdList') },
  plan: { usage: 'plan [--by <family|request|area>[,<family|request|area>…]] [--tag <tag>] [--done]   or   plan --changes [--tag <tag>]   (--json: what the page reads)', booleans: ['done', 'changes'], read: true, run: lazy(V, 'cmdPlan') },
  watch: { usage: 'watch [--for <minutes>]   (the one watch every lead of the board runs)   or   watch events   or   watch react <event> act|tell --words "…"   or   watch thread here|<thread>|--off   (the T3 thread the hub sends each event to)', booleans: ['off'], read: (args) => args.pos[0] !== 'react', run: lazy('./watch.mjs', 'cmdWatch') },
  owner: { usage: 'owner [--wait] [--period day|week|all]', booleans: ['wait'], read: true, run: lazy(V, 'cmdOwner') },
  filed: { usage: 'filed [--words "<start of a sentence>" | --all | --ref <system>:<key>…]', booleans: ['all'], wordsFilter: true, read: true, run: lazy('./filed.mjs', 'cmdFiled') },
  health: { usage: 'health [<indicator>]', read: true, run: lazy(V, 'cmdHealth') },
  stats: { usage: 'stats', read: true, run: lazy(V, 'cmdStats') },
  pace: { usage: 'pace [--tag <tag>] [--json]', read: true, run: lazy(V, 'cmdPace') },
  release: { usage: 'release <version> [--date <yyyy-mm-dd>] [--repo <name>] [--batch <B>] [--write --words "…"]', booleans: ['write'], readUnless: 'write', run: lazy('./changelog.mjs', 'cmdRelease') },
  gate: { usage: 'gate [--tag <t>] [--over --words "…"]', booleans: ['over'], readUnless: 'over', run: lazy(V, 'cmdGate') },
  board: { usage: 'board [--json]', read: true, run: lazy(V, 'cmdBoard') },
  dispatch: { usage: 'dispatch <cards> [--worker <name>] [--model "<text>"] [--here | --bring] [--carrier <thread id or label>] [--force]', booleans: ['here', 'bring', 'force'], run: lazy(W, 'cmdDispatch') },
  brief: { usage: 'brief <B|V> [--code <code>] [--raised]', booleans: ['raised'], read: true, run: lazy(W, 'cmdBrief') },
  ended: { usage: 'ended <B|V> --said "<what its platform printed last>"', run: lazy(W, 'cmdEnded') },
  takeover: { usage: 'takeover <B> [--worker <name>] [--model "<text>"] [--hand [--carrier <thread id or label>]] --why "…"', booleans: ['hand'], run: lazy(W, 'cmdTakeover') },
  cancel: { usage: 'cancel <B> --why "…"', run: lazy(W, 'cmdCancel') },
  tidy: { usage: 'tidy [--dry | --check]', booleans: ['dry', 'check'], run: lazy(W, 'cmdTidy') },
  run: { usage: 'run <check> [--cmd "<command>" | --test "<name>"…] [--detach] [--not-covered "<text>"]', booleans: ['detach'], run: lazy(W, 'cmdRun') },
  runs: { usage: 'runs', read: true, run: lazy(W, 'cmdRuns') },
  log: { usage: 'log <R|A> [--tail <n>] [--grep <pattern>] [--raw] [--all]', booleans: ['raw', 'all'], read: true, run: lazy(W, 'cmdLog') },
  report: { usage: 'report <B> [-|--file <path>]   or   report <B> --done all [--note "…"]', run: lazy(W, 'cmdReport') },
  land: { usage: 'land <B> [--commit <commit>]   or   land --here <cards> [--since <commit>]', booleans: ['here'], run: lazy(W, 'cmdLand') },
  keep: { usage: 'keep <B>', run: lazy(W, 'cmdKeep') },
  pr: { usage: 'pr <B> <address> [--base <branch>]   or   pr <B> --closed --why "…"   or   pr <B> --seen --gates green|red|pending [--remark <address>]… --mergeable yes|no [--note "…"]   or   pr <B> --look   or   pr <B> --wake [--why "…"]', booleans: ['closed', 'seen', 'look', 'wake'], run: lazy(W, 'cmdPr') },
  visit: { usage: 'visit <B> [--key <key>]', read: true, run: lazy(W, 'cmdVisit') },
  scrub: { usage: 'scrub [--repo <name>] [--dry] --words "…"   (rewrites the target\'s commits no remote holds yet so they carry no mark of the board; --dry shows what it would change)', booleans: ['dry'], read: (args) => args.bool('dry'), run: lazy('./traces.mjs', 'cmdScrub') },
  revert: { usage: 'revert <B> --why "…" [--message "<the revert commit\'s message, by the repository\'s rules>"] [--commit <commit>]   or   revert <B> --closed --why "…"', booleans: ['closed'], run: lazy(W, 'cmdRevert') },
  review: { usage: 'review <B> [--reviewer <name>] [--model "<text>"]   or   review --debt [--area <a>] [--repo <name>]', booleans: ['debt'], run: lazy(W, 'cmdReview') },
  verdict: { usage: 'verdict <V> --code <code> [-|--file <path>]', run: lazy(W, 'cmdVerdict') },
  drift: { usage: 'drift <V> <entry> --left|--card <n>|--asked <Q> --note "<what you decided and why>"   (the session that leads the board, on a drift entry of a review: left as it is, filed as a card, or asked of the owner)', booleans: ['left'], run: lazy(W, 'cmdDrift') },
  doubt: { usage: 'doubt <V> <entry> --keep|--card <n> --note "<what you decided and why>"   (the session that leads the board, on a doubt of a review about a change to what protects: kept, or restored by a card; never handed to the owner)', booleans: ['keep'], run: lazy(W, 'cmdDoubt') },
  close: { usage: 'close [--summary "…"] --words "…"', run: lazy(W, 'cmdClose') },
  doctor: { usage: 'doctor', read: true, run: lazy(W, 'cmdDoctor') },
  serve: { usage: 'serve [--port <n>] [--host <h>] [--allow-host <name>]… [--drive]   or   serve --stop | --status', booleans: ['drive', 'stop', 'status'], run: lazy('./server.mjs', 'cmdServe') },
  hub: { usage: 'hub [--port <n>] [--host <h>] [--allow-host <name>]… [--sync-every <seconds>] [--door <host> [--door-port <n>]]   or   hub --status | --stop   or   hub find add|remove|list [<folder pattern>]   or   hub agents [<n>|none]   or   hub suites [<n>|none]   or   hub resource [<name> [--what "<what loads it>" | --drop]]   or   hub key [--new | - | --drop]', booleans: ['stop', 'status', 'drop', 'new'], root: false, run: lazy('./hub.mjs', 'cmdHub') },
  runner: { usage: 'runner preset <t3|t3-workflow> [--role <role>]   or   runner test <role>   or   runner', run: lazy('./runners.mjs', 'cmdRunner') },
  _engine: { usage: '_engine [--once]', booleans: ['once', 'parent-pipe'], hidden: true, run: lazy('./engine.mjs', 'cmdEngineLoop') },
  use: { usage: 'use <resource> -- <command> [<argument>…]', root: false, run: lazy('./use.mjs', 'cmdUse') },
  hook: { usage: 'hook session-start --platform <claude|codex|copilot|cursor|antigravity>', root: false, run: lazy('./hook.mjs', 'cmdHook') },
  help: { usage: 'help [<command>]', root: false, run: helpCmd },
};

const ALWAYS_FLAGS = new Set(['root', 'record', 'by', 'words', 'file', 'json', 'help', 'version']);
// doubt names --asked only to refuse it with the ways a doubt is settled
const EXTRA_FLAGS = { _engine: ['parent', 'parent-pipe', 'via', 'url'], doubt: ['asked'] };
const FLAGS_OF = { edit: ['add'] };
const allowed = new Map();

export function flagsOf(command) {
  if (allowed.has(command)) return allowed.get(command);
  const names = new Set([...ALWAYS_FLAGS, ...(EXTRA_FLAGS[command] ?? [])]);
  for (const c of [command, ...(FLAGS_OF[command] ?? [])]) for (const m of COMMANDS[c].usage.matchAll(/--([a-z][a-z-]*)/g)) names.add(m[1]);
  allowed.set(command, names);
  return names;
}

const RENAMED = { series: 'tag', tags: 'tag', criterion: 'c', criteria: 'c' };

function meantBy(known, flag) {
  const mean = RENAMED[flag] && known.has(RENAMED[flag]) ? RENAMED[flag] : [...known].find((k) => k === `${flag}s` || `${k}s` === flag);
  return mean ?? null;
}

export function unknownFlag(command, given) {
  const known = flagsOf(command);
  const bad = Object.keys(given).filter((f) => !known.has(f));
  if (!bad.length) return null;
  const means = Object.fromEntries(bad.map((f) => [f, meantBy(known, f)]));
  return { flag: bad[0], mean: means[bad[0]], all: bad, means };
}

function helpCmd(ctx) {
  const name = ctx.args.pos[0];
  if (name === 'kinds') {
    for (const line of kindsTable()) ctx.out(line);
    return;
  }
  if (name && COMMANDS[name]) {
    ctx.out(`${ctx.m} ${COMMANDS[name].usage}`);
    return;
  }
  ctx.out(`${ctx.m} <command> [arguments] [--root <dir>] [--record <id>] [--by <name>] [--words "<owner's exact words>"] [--json]`);
  ctx.out('');
  for (const [, c] of Object.entries(COMMANDS)) if (!c.hidden) ctx.out(`  ${c.usage}`);
  ctx.out('');
  ctx.out(`${ctx.m} with no command prints the digest (next).`);
}
