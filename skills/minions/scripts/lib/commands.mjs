import { kindsTable } from './kinds.mjs';
import { FILE_FORM, limitsLine } from './question-form.mjs';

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

// a release without --write only previews the notes
export const records = (command, spec, args) => spec.root !== false && !isRead(spec, args) && !(command === 'release' && !args.bool('write'));

const B = './cmd-board.mjs';
const V = './views.mjs';
const W = './cmd-work.mjs';

const TAG_USAGE = 'tag [<tag>] [--title "…"] [--c "<criterion>"]… [--parent <tag>|--unparent] [--close|--reopen|--park [--why "…"]|--unpark] [--window <from>-<to>|none] [--words "…"]';
const TAG_BOOLEANS = ['close', 'reopen', 'park', 'unpark', 'unparent'];

export const COMMANDS = {
  init: { purpose: 'Makes a board in the current folder, with the goal its cards serve.', usage: 'init "<goal>" --words "…" [--shared|--local] [--target <branch>] [--mode <v>] [--check "<name>=<command>"]…', booleans: ['shared', 'local'], root: false, run: lazy(B, 'cmdInit') },
  set: { purpose: 'Changes one setting; the config command lists all settings and their values.', usage: 'set <key> <value>', run: lazy(B, 'cmdSet') },
  mode: { purpose: 'Sets the review policy for all three classes of work at once: fast, balanced or strict.', usage: 'mode <fast|balanced|strict>', run: lazy(B, 'cmdMode') },
  config: { purpose: 'Prints the settings in force with their values, and where a value comes from when the environment sets it.', usage: 'config', read: true, run: lazy(B, 'cmdConfig') },
  goal: { purpose: 'Changes the goal of the board: the sentence that briefs and session starts carry and that the cards serve.', usage: 'goal "<goal>" --words "…"', run: lazy(B, 'cmdGoal') },
  tag: { purpose: 'Gives a tag a title, criteria, a parent and a window, closes, reopens or parks it, and lists the tags when run alone.', usage: TAG_USAGE, booleans: TAG_BOOLEANS, run: lazy(B, 'cmdTag') },
  repo: { purpose: 'Names another repository that cards may work in, with its folder on this machine, or lists the repositories named.', usage: 'repo [list] | repo add <name> <path>', run: lazy(B, 'cmdRepo') },
  reach: { purpose: 'Says what this machine reaches, such as a test environment, for the cards that need it. The setting stays on this machine.', usage: 'reach [<name>…] [--drop <name>]', run: lazy(B, 'cmdReach') },
  engine: { purpose: 'Turns the engine of this clone on or off. On, the engine starts agents for ready cards by itself. Off, it starts nothing new, and running agents finish.', usage: 'engine on   or   engine off --why "<one line>"   (the owner\'s exact words as --words serve as the line)', run: lazy(B, 'cmdEngine') },
  add: { purpose: 'Files a card, or a list of cards. A card that changes the product names the requirement criteria it brings the code to and holds no text; a requirement and a matter have a title, a plain line for the owner and criteria. It lands in Ideas unless a rule lets it into Ready.', usage: 'add --under <requirement>.<n>… [--about "<item>"]… [--kind defect --test "<failing test>"|--probe "<command>"|--seen "<what was seen>"] [the other options but the text] (a card that changes the product, on a board that changes a product)   or   add "<title>" --plain "<for the owner>" [--why "…"] [--c "<criterion>"]… [--probe "<command>"] [--class <c>] [--difficulty mechanical|ordinary|hard|hardest] [--kind <k>] [--area <a>] [--tag <t>]… [--after <cards>] [--caused-by <cards>] [--from <cards and a label>] [--related <cards>] [--remark <address> --from <B>] [--doc <file>|-] [--repo <name>] [--ref <system>:<key>]… [--out <system>:<key>] [--for owner [--parts <file>|-]] [--needs <name>]… [--result merge|show|record] [--on <branch>] [--once] [--top] [--priority <n>] [--window <from>-<to>] [--done [--note "…"]] [--again] [--words "…" (one card: it is filed and accepted with those words in one step, as accept would)] [--with <cards>, with --kind requirement] [--in C<n>, with --kind requirement: a part of a change on its way]   or   add --file <path> | add -', booleans: ['top', 'done', 'again', 'once'], run: lazy(B, 'cmdAdd') },
  edit: { purpose: 'Changes a card, with the same options as add, or changes a requirement\'s text and the cards that bring it into force.', usage: 'edit <card> [the add flags] [--priority <n>|none] [--window <from>-<to>|none] [--add-c "<criterion>"]… [--replace-c "<criterion>"]… [--unref <system>:<key>]… [--replace-ref <system>:<key>]… [--parts <file>|- (a task of the owner\'s own)] [--unfrom <cards>] [--unrelated <cards>] [--title "…"] [--after none]   or   edit <requirement> [--title, --plain, --c, --add-c, --replace-c or --doc] --with <cards> [--onto C<n>]   or   edit <requirement> [the same] --in C<n> [--onto C<n>]   (a part of a change on its way; --onto writes it onto the text a change on its way to the same requirement leaves, and it comes into force after that one)', run: lazy(B, 'cmdEdit') },
  pick: { purpose: 'Records which model works a card and which one reviews it, with its effort and the reason for the choice.', usage: 'pick <cards> [--worker "<model> [provider=<p>] effort=<level>, because <why>"] [--reviewer "…"] --data <yyyy-mm-dd>   or   pick <cards> --clear', booleans: ['clear'], run: lazy(B, 'cmdPick') },
  accept: { purpose: 'Takes cards into Ready as one act for the whole set. An idea, a finding an agent filed, a matter or a requirement needs the owner\'s words.', usage: 'accept <cards|all> [--select "<selector>"] [--read <mark>] [--words "…"] (--read: the mark of the text he read, for one card; the owner\'s words, one act whatever the set, for an idea, a finding an agent filed, a requirement and a matter, which is the owner\'s own task or a card whose result is shown or recorded; a rule of his words that selects a matter stands for them; the console accepts any other card that is no finding without them; the session that leads the board, on an idea about work the owner commissioned: --note "…")', run: lazy(B, 'cmdAccept') },
  mark: { purpose: 'Sets cards to dropped, deferred or open, with a reason. It does what drop, defer and reopen do, in one command.', usage: 'mark <cards> dropped|deferred|open --why "…"   or, for a card of a change partly landed, the flags of drop: --narrow [--replace-c "<criterion>"]… [--plain "…"] [--title "…"] [--doc <file>|-] or --revert', booleans: ['narrow', 'revert'], run: lazy(B, 'cmdMark') },
  drop: { purpose: 'Puts cards away for good, with a reason. The reopen command brings a dropped card back.', usage: 'drop <cards> --why "…"   or, for a card of a change partly landed, with the owner\'s words,   drop <card> --why "…" --narrow [--replace-c "<criterion>"]… [--plain "…"] [--title "…"] [--doc <file>|-]   or   drop <card> --why "…" --revert', booleans: ['narrow', 'revert'], run: lazy(B, 'cmdMark', 'dropped') },
  defer: { purpose: 'Puts cards away for later, with a reason. A deferred card shows as parked, and no agent works it.', usage: 'defer <cards> --why "…"', run: lazy(B, 'cmdMark', 'deferred') },
  reopen: { purpose: 'Brings dropped or deferred cards back to open, with a reason.', usage: 'reopen <cards> --why "…"', run: lazy(B, 'cmdMark', 'open') },
  move: { purpose: 'Moves a card in the order the engine works through, or sets the priority of several cards.', usage: 'move <card> --top | --bottom | --before <card> | --after <card>   or   move <cards> --priority <n>|none', booleans: ['top', 'bottom'], run: lazy(B, 'cmdMove') },
  probe: { purpose: 'Attaches to a card or a requirement what shows or proves it: a command that exits 1 while a defect exists, or the results that prove a criterion. The same command retires probes.', usage: 'probe <card> "<command>" [--at <commit>]   or   probe <card>   (the first run of its probes that add filed in a dev container)   or   probe <card or requirement> --test "<test name>"… [--check <check>] [--criterion <n>] [--why "<why a result named on the earlier text still covers it>"]   or   probe <requirement> --test "<test name>"… --criterion <n> --in <C>   (a criterion a change on its way adds or rewords)   or   probe <requirement> --every [--check <check>] [--criterion <n>]   (every result of the check is one item of the scope the criterion holds over)   or   probe retire <P> --why "…"', booleans: ['every'], run: lazy(B, 'cmdProbe') },
  exhibit: { purpose: 'Attaches a file, such as a screenshot, to a card so the owner can look at it there.', usage: 'exhibit <card> <file> [--caption "…"]', run: lazy(B, 'cmdExhibit') },
  decide: { purpose: 'Records a decision of the board in the owner\'s words: a rule that holds for the cards, tags or areas in its scope.', usage: 'decide "<text>" --scope <s>… --words "…" [--replaces <D>] [--over <D>] [--accepts "<selector>"] [--until <card, tag or date>] [--boundary]   or   decide "<text>" --scope <s>… --replaces <D>   (without his words the replacement is only proposed)   or   decide "<text>" --scope <s>… --in C<n>   (with --in, a part of a change on its way: it holds when the change comes into force)', booleans: ['boundary'], run: lazy(B, 'cmdDecide') },
  prune: { purpose: 'Records that a situation, or a whole branch of the requirement tree, is out of scope. Without the owner\'s words it files a proposal.', usage: 'prune <card or tag> "<what is out>" [--branch] --why "…" [--group <name>] [--until <a date, a card, a tag or words>] [--words "…"]   (without his words it is filed as a proposal, X<n>, that prunes nothing until he puts it in force; with --in C<n> it is a part of a change on its way, in force when the change comes in)   or   prune <X>… --words "…"   or   prune --group <name> --words "…"   (a pruning filed with --group <name> belongs to that group; several put in force together are one act of the owner)   or   prune drop <X> --why "…" --words "…"   or   prune lift <X> [--why "…"] --words "…"', booleans: ['branch'], run: lazy('./requirements.mjs', 'cmdPrune') },
  change: { purpose: 'Lists and handles the changes that wait: shows one, agrees it, accounts for what it touches, applies it or drops it.', usage: 'change [list] [--all]   or   change show <C>   or   change apply <C> --words "…"   or, on a change that travels with cards,   change agree <C> --words "…"   or   change account <C> <requirement, D<n> or C<n>>… --as changed|narrowed|retired|untouched [--why "…"]   (what the change does to each candidate it touches; untouched takes --why, one reason may answer a group)   or   change drop <C> --why "…"', booleans: ['all'], run: lazy('./changes.mjs', 'cmdChange') },
  requirements: { purpose: 'Prints the requirement tree, lists what is agreed and not delivered, or moves requirements to and from files.', usage: 'requirements [<card or tag>]   or   requirements --undelivered [<card or tag>]   or   requirements --unreasoned [<card or tag>]   (--json: the tree, or the list)   or   requirements export <folder>   or   requirements import <folder> [--dry]   (files another board exported move here with --words "…")', booleans: ['undelivered', 'unreasoned', 'dry'], read: (args) => args.pos[0] !== 'import' || args.bool('dry'), run: lazy('./requirements.mjs', 'cmdRequirements') },
  source: { purpose: 'Keeps a dated copy of the text of an outside source, such as a ticket or a comment, and relates sources to each other.', usage: 'source <system>:<key> --file <path>|- [--day <YYYY-MM-DD>]   (show source <system>:<key> reads it back, line by line)   or   source <system>:<key>[#<lines>] --overrides <system>:<key>#<lines>…   (the lines of another source this one overrides; #none takes it off)   or   source <system>:<key> --under <system>:<key>   (a source under another, such as a comment under its ticket, with its own copy and day; --under none takes it off)', run: lazy('./sources.mjs', 'cmdSource') },
  outside: { purpose: 'Lists, per branch of the requirement tree, what no requirement holds. It takes such an entry into a requirement, or cuts it.', usage: 'outside [<branch>] [--repo <name>]   (what is not in the requirement tree, per branch: the sources\' lines and the owner\'s words not decided, tests no requirement names, surface no requirement names, files no requirement claims)   or   outside take <entry>… --by <requirement> [--repo <name>]   (a surface item or a file held by an agreed requirement)   or   outside cut <entry>… --why "…" [--on <requirement>] [--repo <name>] [--words "…"]   (without his words, one proposed cut per branch for him to answer)', read: (args) => !['cut', 'take'].includes(args.pos[0]), run: lazy('./outside.mjs', 'cmdOutside') },
  impact: { purpose: 'Shows what served a requirement, card, commit or file, and what a change would touch, read from the record, or which lines of today\'s code serve which requirement.', usage: 'impact <requirement | card | commit | C<n> | file> [--repo <name>]   (as it is: cards done, landings, commits, named tests, places; on its way: the changes, their cards, what their accounts name, the files their landed parts touched; commit:<sha> and file:<path> say which is meant)   or   impact <requirement | file> --lines   or   impact <file>:<line>[-<line>]   (read from git as the target stands now: the requirements each line comes from, or the files and lines that serve the requirement)', booleans: ['lines'], read: true, run: lazy('./impact.mjs', 'cmdImpact') },
  sift: { purpose: 'Reads a requirement against its places in the code, or asks the decision model to read a change or a source.', usage: 'sift <requirement>   (reads it against its places in code)   or   sift C<n> | <system>:<key>   (asks the decision model again)', run: lazy('./sift.mjs', 'cmdSift') },
  quote: { purpose: 'Ties a requirement, card, change, rule or pruning to the lines of a source it rests on.', usage: 'quote <card or X> <system>:<key>#<lines>…   or   quote <card>.<point> <system>:<key>#<lines>…   or   quote context <system>:<key>#<lines>…   (lines such as 3, 3-5 or 2,7-9; a context mark adds to the lines marked before, and #none takes the quote or every context mark of the source off)', run: lazy('./sources.mjs', 'cmdQuote') },
  overturn: { purpose: 'Ends a decision and records the ruling that takes its place, with the same scope.', usage: 'overturn <D> ["<what holds instead>"] --words "…"   (without his words the session only proposes it)   or   overturn <D> --in C<n> ["<what holds instead>"]   (a part of a change on its way)', run: lazy(B, 'cmdOverturn') },
  ask: { purpose: 'Files a question to the owner, to the lead or to someone outside, with the options it offers and what each one leads to.', usage: 'ask "<question>?" --context "<what he needs to know>" --option "<choice> => <what it leads to>"… --recommend <n> --because "<why>" (--blocks <cards or references> | --tag <tag> | --nothing-waits | --meanwhile <n> --allowed-by "<the owner\'s sentence>" [--blocks <cards or references>]) [--look <card>/<exhibit>|<http address>]… [--not-before <a date, a card or a tag>] [--act "<option> <act> <what it acts on>"]… [--scope <scope>]… [--remark <address> --from <B>]   or, in place of a question to the owner that waits, only with what changes,   ask --instead <Q> …   (with --at <moment> when it answers what he asked back in his own words)   or   ask "<question>" --to lead|outside [--who "<who outside>"] [--default "<what happens meanwhile>" | --meanwhile <n> --allowed-by "<the owner\'s sentence>"] [--option "<a choice>"]… [--blocks <cards or references>]   or, for the owner with every part,   ask --file <question.json> | -  (with the flags of what waits), the file being ' + FILE_FORM.replace(/'/g, "\\'") + '; ' + limitsLine(), booleans: ['nothing-waits'], run: lazy(B, 'cmdAsk') },
  answer: { purpose: 'Records the answer to a question: the option the owner picked, or his own words once a lead has recorded how they read, make a rule. Any other answer reaches the cards the question holds and makes none.', usage: 'answer <Q> --pick <n> --words "…" [--scope <s>]   or, when he answered in his own words,   answer <Q> --read <n>|rule --words "…" [--scope <s>] [--pick <n>|none]   (as one of the options, or as a rule in his exact words; what he asks back is asked anew)   or, for words of his on the record that no lead has read,   answer <Q|O|card> --read <n>|rule|anew --at <moment> [--pick <n>|none]   (anew: a text, a matter, a proposed requirement or a task of his that reads otherwise now is shown to him again)   or   answer <Q> "<text>" [--pick <n>|none] [--who "<who gave it>"] [--same-as <n>|none]   (an answer of the lead or from outside)   or, on an answer that left an act open, answer <Q> --pick <n>|none --words "…"', run: lazy('./reading.mjs', 'cmdAnswer') },
  say: { purpose: 'Records what the owner answered to a question, a text, a matter, a proposed requirement or a task of his list, for the program that showed it to him. An option he picked is one act with its rule and what it does; words of his wait until a lead has read them.', usage: 'say <Q|O|card> --print <the print it was shown with> --pick <n> [--words "…"] | --words "…" [--person "<who answered>" --at <the moment>] --json', forProgram: true, run: lazy('./say.mjs', 'cmdSay') },
  withdraw: { purpose: 'Withdraws an open question to the owner that needs no answer, with his words and a reason. It records no answer.', usage: 'withdraw <Q> --why "…" --words "…"', run: lazy(B, 'cmdWithdraw') },
  later: { purpose: 'Puts off an item that waits on the owner, such as a question, a pull request, a task or a change, until a date, a card or a tag, or brings it back.', usage: 'later <Q|B|card|X> [--until <a date, a card or a tag> | --back] --words "…"', booleans: ['back'], run: lazy(B, 'cmdLater') },
  done: { purpose: 'Declares cards done when they leave no commit in a repository; their criteria must hold.', usage: 'done <cards> --note "…"', run: lazy(B, 'cmdDone') },
  carry: { purpose: 'Shows a card worked outside a batch, such as by a child thread, so that no batch takes it until it is done or taken off.', usage: 'carry <card> --carrier "<thread or agent>" --progress <path>   or   carry <card> --off --why "…" [--words "…"]', booleans: ['off'], run: lazy(B, 'cmdCarry') },
  see: { purpose: 'Records that someone other than the card\'s author looked at its result, which accepts its criteria that need a look.', usage: 'see <cards> --note "<what you looked at>"', run: lazy(B, 'cmdSee') },
  form: { purpose: 'Marks a requirement as being about the form of the code, so that it gives no line in the release note, or takes the mark off. Only his words set or take it off.', usage: 'form <requirement> [--off] --words "…"', booleans: ['off'], run: lazy(B, 'cmdForm') },
  retire: { purpose: 'Retires an agreed requirement as part of a change that travels with cards. It then promises nothing and points at the change.', usage: 'retire <requirement> --in C<n> [--into <requirement>]… [--place <card>:<requirement>]…   (a part of a change on its way: the requirement is retired when the change comes into force, and points at it)', run: lazy('./changes.mjs', 'cmdRetire') },
  tick: { purpose: 'Records the owner\'s acceptance: ticks one of his criteria, or closes his own task. On a requirement it meets its [owner] criteria. It needs his words.', usage: 'tick <card or tag> [<n>] --words "…"   or   tick <card>,<card>…|<from>-<to> --words "…"   or   tick --select "<selector>" --words "…"   (a set is ticked as one act of the owner; a selector takes kind:, area:, tag:, by:, class:, ref: or state:agreed; state:agreed ticks only the requirements the owner agreed and lists the rest)', run: lazy(B, 'cmdTick') },
  people: { purpose: 'Shows the people whose answers count as signed and their keys, or adds a key, compares its digits on this computer, or ends it.', usage: 'people   or   people add --file <file>   or   people digits "<person>" "<the 20 digits>"   or   people end <key> --signed <file> | --words "…"   (with --json a refusal is { "code", "why" }; an id that begins with -- goes last, after a -- of its own)', read: (args) => !args.pos.length, codes: true, run: lazy('./people.mjs', 'cmdPeople') },
  return: { purpose: 'Sends a card back to the top of Ready when the owner says it is not what he wants, and keeps his words as a decision.', usage: 'return <card> --words "…"', run: lazy(B, 'cmdReturn') },
  renumber: { purpose: 'Gives a duplicate number the next free one when two copies of the board numbered things alike.', usage: 'renumber   or   renumber --take', booleans: ['take'], run: lazy(B, 'cmdRenumber') },
  sync: { purpose: 'Carries a shared board\'s record between the clones of its repository: fetches it, joins it with this clone\'s events and commits the result. Pushing needs the owner\'s permission.', usage: 'sync', run: lazy('./sync.mjs', 'cmdSync') },
  share: { purpose: 'Makes a local board shared, in place, so that its record travels between clones. It needs the owner\'s words.', usage: 'share --words "…"', run: lazy('./sync.mjs', 'cmdShare') },
  owed: { purpose: 'Shows or sets what an outside system is owed when its cards move, and in what words. The tool does not contact that system.', usage: 'owed   or   owed <system> enter:<column>|leave:<column>|done|back "<text with {ref} or {key}>" --words "…"   or   owed <system> <moment> --off --words "…"', booleans: ['off'], run: lazy('./owed.mjs', 'cmdOwed') },
  duties: { purpose: 'Lists the duties the board owes outside systems and the items that are to go out from its matters, the oldest first, one line each.', usage: 'duties [--all]', booleans: ['all'], read: true, run: lazy('./owed.mjs', 'cmdDuties') },
  duty: { purpose: 'Closes one duty to an outside system, or files, changes, agrees and closes an item that goes out from a matter. The tool sends nothing.', usage: 'duty done <n> --note "<what was done outside>"   or   duty skip <n> --why "…" [--read <mark>]   or, for what goes out from a matter, duty add <matter> "<the exact text>"|- --place "<where it goes>" --to "<whom it goes to>" [--parts <file>|-]   or   duty edit <n> ["<the new text>"|-] [--place "…"] [--to "…"] [--parts <file>|-]   or   duty agree <n> --read <mark> --words "…"   or   duty done <n> --where "<its link or place>" [--at "<yyyy-mm-dd hh:mm>"]', run: lazy('./owed.mjs', 'cmdDuty') },
  fine: { purpose: 'Marks a protection change of a batch as fine, so its flag clears and its conflict markers may land.', usage: 'fine <B|P>', run: lazy(B, 'cmdFine') },
  stop: { purpose: 'Stops one agent, or the whole board. Softly, each agent ends at its next safe point. Hard, the agents are stopped without waiting.', usage: 'stop <A>   or   stop [--soft]   (the board: every agent is asked to end at its next safe point)   or   stop --hard   (the board: every agent is stopped at once)', booleans: ['soft', 'hard'], run: lazy(W, 'cmdStop') },
  start: { purpose: 'Goes on after a stop: each stopped agent resumes in its own thread, and a batch whose thread is gone gets a new agent.', usage: 'start   (after a stop: each stopped agent goes on in its own T3 thread)', run: lazy(W, 'cmdStart') },
  next: { purpose: 'Prints the digest of the board: its state, its health, the rules that hold for the reader and the numbered moves, each with its command.', usage: 'next [--check]', booleans: ['check'], read: true, run: lazy(V, 'cmdNext') },
  show: { purpose: 'Prints everything about one card, batch, review, question, decision, probe, agent, run, change, pruning or tag, compactly.', usage: 'show <label or tag> [--tree] [--doc]   or   show ref <system>:<key>   or   show source <system>:<key>', booleans: ['tree', 'doc'], read: true, run: lazy(V, 'cmdShow') },
  rules: { purpose: 'Prints the rules a brief would hold for a card, a tag or an area, or all that reach a role, each with the ground it stands on.', usage: 'rules <card>   or   rules tag:<t>   or   rules area:<a>   or   rules lead|worker|reviewer   (--json: what it prints)', read: true, run: lazy('./briefs.mjs', 'cmdRules') },
  list: { purpose: 'Prints one line for each item of one kind, such as cards, batches or decisions. With no kind it lists cards. Cards, batches and questions print only the items whose numbers follow the kind: `list cards 3 4`.', usage: 'list [cards|findings|batches|runs|probes|reviews|decisions|prunings|changes|questions|agents|tags|areas|refs|sources] [<number> …] [--column <c>] [--area <a>] [--tag <t>] [--family <f>] [--from <card>] [--all]', booleans: ['all'], read: true, run: lazy(V, 'cmdList') },
  today: { purpose: 'Prints what changed on the board since the start of today: each card and requirement that is new, reworded, moved, put away or dropped, with the earlier value of what changed. It records nothing.', usage: 'today [--tag <tag>]   (--json: the same as data)', read: true, run: lazy(V, 'cmdToday') },
  watch: { purpose: 'Runs the board\'s one watch, which reports each new event once. It sets the thread that receives the events.', usage: 'watch [--for <minutes>]   (the one watch every lead of the board runs)   or   watch events   or   watch thread here|<thread>|--off   (the T3 thread the hub sends each event to)', booleans: ['off'], read: true, run: lazy('./watch.mjs', 'cmdWatch') },
  owner: { purpose: 'Prints the owner\'s digest: what waits on him, what the console has to write up for him, and what he is to read without answering.', usage: 'owner', read: true, run: lazy(V, 'cmdOwner') },
  filed: { purpose: 'Reads back from the record what a sentence of the owner put on the board, so the reader can say what went where. It records nothing.', usage: 'filed [--words "<start of a sentence>" | --all | --ref <system>:<key>…]', booleans: ['all'], wordsFilter: true, read: true, run: lazy('./filed.mjs', 'cmdFiled') },
  health: { purpose: 'Prints the drift indicators of the board, each with its number and the command that shows its detail.', usage: 'health [<indicator>]', read: true, run: lazy(V, 'cmdHealth') },
  stats: { purpose: 'Prints the counts and medians of the board\'s work: cards, batches, runs, landings, questions and agents by role and model, with tokens and cost where known.', usage: 'stats', read: true, run: lazy(V, 'cmdStats') },
  pace: { purpose: 'Prints how much is left on the board and how fast work goes: the open cards in each column, and the cards done or filed in the last 3, 12 and 24 hours.', usage: 'pace [--tag <tag>] [--json]', read: true, run: lazy(V, 'cmdPace') },
  release: { purpose: 'Prints the changelog section of a version, one line for each requirement its work added, changed, fixed or retired. When the owner has said so, it writes the section into the changelog.', usage: 'release <version> [--date <yyyy-mm-dd>] [--repo <name>] [--batch <B>] [--write --words "…"]', booleans: ['write'], readUnless: 'write', run: lazy('./changelog.mjs', 'cmdRelease') },
  gate: { purpose: 'Checks whether the board is ready for a release. It holds on open cards, a red or missing check run, debt, ticks, a blocking question, work not proven or half landed, and commits no card brought.', usage: 'gate [--tag <t>] [--over --words "…"]', booleans: ['over'], readUnless: 'over', run: lazy(V, 'cmdGate') },
  dispatch: { purpose: 'Opens a batch of ready cards and prints the prompt that raises its worker.', usage: 'dispatch <cards> [--worker <name>] [--model "<text>"] [--here | --bring] [--carrier <thread id or label>] [--force]', booleans: ['here', 'bring', 'force'], run: lazy(W, 'cmdDispatch') },
  brief: { purpose: 'Prints the whole task of one batch\'s worker or one review\'s reviewer. A raised agent runs it first.', usage: 'brief <B|V> [--code <code>] [--raised]', booleans: ['raised'], read: true, run: lazy(W, 'cmdBrief') },
  ended: { purpose: 'Records what a helper\'s platform printed when it ended without the tool\'s last line, so that a usage limit is not counted as an attempt.', usage: 'ended <B|V> --said "<what its platform printed last>"', run: lazy(W, 'cmdEnded') },
  takeover: { purpose: 'Hands a batch to a fresh worker, who continues in the same worktree, when the worker is stuck, gone or left conflict markers.', usage: 'takeover <B> [--worker <name>] [--model "<text>"] [--hand [--carrier <thread id or label>]] --why "…"', booleans: ['hand'], run: lazy(W, 'cmdTakeover') },
  cancel: { purpose: 'Closes a batch without landing it. Its cards go back to Ready, its worktree and branch are removed, and commits beyond the base are kept under a ref.', usage: 'cancel <B> --why "…"   or   cancel <card> --why "…" [--words "…"]', run: lazy(W, 'cmdCancel') },
  tidy: { purpose: 'Removes the checkouts and branches of finished batches. Run as a check, it removes nothing and lists the leftovers of ended work.', usage: 'tidy [--dry | --check]', booleans: ['dry', 'check'], run: lazy(W, 'cmdTidy') },
  run: { purpose: 'Runs a check in the current checkout through the shell and records its output as proof, printing green or red.', usage: 'run <check> [--cmd "<command>" | --test "<name>"…] [--detach] [--not-covered "<text>"]', booleans: ['detach'], run: lazy(W, 'cmdRun') },
  runs: { purpose: 'Prints the runs in progress and the last ten, to see whether a check has ended.', usage: 'runs', read: true, run: lazy(W, 'cmdRuns') },
  log: { purpose: 'Prints the output of one run or one agent, to read when a check is red or an agent ended without its last line.', usage: 'log <R|A> [--tail <n>] [--grep <pattern>] [--raw] [--all]', booleans: ['raw', 'all'], read: true, run: lazy(W, 'cmdLog') },
  report: { purpose: 'Hands a batch in to the board. A refusal records nothing and says what to fix.', usage: 'report <B> [-|--file <path>]   or   report <B> --done all [--note "…"]', run: lazy(W, 'cmdReport') },
  land: { purpose: 'Lands a batch whose checks are green: it merges the reported work into the target, runs the landing checks and moves the target.', usage: 'land <B> [--commit <commit>]   or   land --here <cards> [--since <commit>]', booleans: ['here'], run: lazy(W, 'cmdLand') },
  keep: { purpose: 'Keeps the branch of a finished batch that the tool would otherwise remove, such as the branch of a card filed with the show result.', usage: 'keep <B>', run: lazy(W, 'cmdKeep') },
  pr: { purpose: 'Records a batch\'s pull request and what a look at it found. A batch with a recorded pull request waits for its merge.', usage: 'pr <B> <address> [--base <branch>]   or   pr <B> --closed --why "…"   or   pr <B> --seen --gates green|red|pending [--remark <address>]… --mergeable yes|no [--note "…"]   or   pr <B> --look   or   pr <B> --wake [--why "…"]', booleans: ['closed', 'seen', 'look', 'wake'], run: lazy(W, 'cmdPr') },
  visit: { purpose: 'Prints the brief of a short visit that looks after a batch\'s pull request.', usage: 'visit <B> [--key <key>]', read: true, run: lazy(W, 'cmdVisit') },
  revert: { purpose: 'Takes a landed batch back out of the target: makes the revert commit, runs the landing checks on it and moves the target. Its cards go back to Ready.', usage: 'revert <B> --why "…" [--message "<the revert commit\'s message, by the repository\'s rules>"] [--commit <commit>]   or   revert <B> --closed --why "…"', booleans: ['closed'], run: lazy(W, 'cmdRevert') },
  review: { purpose: 'Opens a review of a batch, or of the board\'s debt, and prints the reviewer\'s prompt with its one-time code.', usage: 'review <B> [--reviewer <name>] [--model "<text>"]   or   review <B> --finding <V>.<n> [--why "<what may be wrong with it>"] [--reviewer <name>] [--model "<text>"]   or   review --debt [--area <a>] [--repo <name>]', booleans: ['debt'], run: lazy(W, 'cmdReview') },
  verdict: { purpose: 'Hands in a review\'s findings. The tool computes the verdict itself, and a blocking finding must carry a result or a command that fails now.', usage: 'verdict <V> --code <code> [-|--file <path>]', run: lazy(W, 'cmdVerdict') },
  finding: { purpose: 'Ends a confirmed finding that is itself wrong or wanted no more, with why, so that it holds no work any longer.', usage: 'finding <V>.<n> --end --note "<why>" [--words "<his exact words>"]   (the session that leads the board; his words when it breaks what he agreed; a review of the finding can end it too)', booleans: ['end'], run: lazy(W, 'cmdFinding') },
  drift: { purpose: 'Settles a drift entry of a review\'s verdict, which is work that went beyond what was asked: an agreed criterion asks for it, a card deals with it, the owner is asked, or his words keep it.', usage: 'drift <V> <entry> --criterion <requirement>.<n>|--card <n>|--asked <Q>|--words "<his exact words>" --note "<what you decided and why>"   (the session that leads the board, on a drift entry of a review)', run: lazy(W, 'cmdDrift') },
  doubt: { purpose: 'Settles a reviewer\'s doubt about a change to what protects, which the reviewer would not clear: kept, or restored by a card.', usage: 'doubt <V> <entry> --keep|--card <n> --note "<what you decided and why>"   (the session that leads the board, on a doubt of a review about a change to what protects: kept, or restored by a card; never handed to the owner)', booleans: ['keep'], run: lazy(W, 'cmdDoubt') },
  close: { purpose: 'Ends the board on the owner\'s words, once its work is landed or given up. A local board removes its record folder.', usage: 'close [--summary "…"] --words "…"', run: lazy(W, 'cmdClose') },
  doctor: { purpose: 'Checks the machine and the record for leftovers, stale locks, lost processes and unreadable lines. Run it when something misbehaves.', usage: 'doctor', read: true, run: lazy(W, 'cmdDoctor') },
  hub: { purpose: 'Runs the one program that drives the boards of this machine: each board whose engine is on, and the sync of each shared record.', usage: 'hub [--port <n>] [--host <h>] [--allow-host <name>]… [--sync-every <seconds>] [--door <host> [--door-port <n>]]   or   hub --status | --stop   or   hub find add|remove|list [<folder pattern>]   or   hub agents [<n>|none]   or   hub suites [<n>|none]   or   hub resource [<name> [--what "<what loads it>"] [--keeper <address>|none] [--unreachable run|wait] | <name> --drop]   or   hub key [--new | - | --drop]', booleans: ['stop', 'status', 'drop', 'new'], root: false, run: lazy('./hub.mjs', 'cmdHub') },
  runner: { purpose: 'Chooses how the engine starts agents, or tests a role\'s runner. Minions starts agents through T3 Code.', usage: 'runner preset t3-workflow [--role <role>]   or   runner test <role>   or   runner', run: lazy('./runners.mjs', 'cmdRunner') },
  _engine: { purpose: 'Runs the engine loop of a board, which the hub starts. Do not run it by hand.', usage: '_engine [--once]', booleans: ['once', 'carry', 'parent-pipe'], hidden: true, run: lazy('./engine.mjs', 'cmdEngineLoop') },
  use: { purpose: 'Runs one command that loads a resource the machine names, such as a GPU, and holds the resource while that command runs.', usage: 'use <resource> -- <command> [<argument>…]', root: false, run: lazy('./use.mjs', 'useMain') },
  hook: { purpose: 'Runs at each platform\'s session start to print the board\'s state, and when a platform announces a summary of its conversation, so that the next command prints it again. The plugin sets it up, so do not run it by hand.', usage: 'hook session-start|summary --platform <claude|codex|copilot|cursor|antigravity>', root: false, run: lazy('./hook.mjs', 'cmdHook') },
  help: { purpose: 'Lists the commands with what each takes, or, given a command, prints what that command is for and what it takes.', usage: 'help [<command>]', root: false, run: helpCmd },
};

export const ALWAYS_FLAGS = new Set(['root', 'record', 'by', 'words', 'file', 'json', 'help', 'version']);
// commands that act on the machine, not on a board, so no option that picks a board or names a caller acts in them
const NO_BOARD = new Set(['help', 'hub']);
// doubt names --asked only to refuse it with the ways a doubt is settled
const EXTRA_FLAGS = { _engine: ['carry', 'parent', 'parent-pipe', 'started', 'via', 'url'], doubt: ['asked'] };
const FLAGS_OF = { edit: ['add'] };
// options of add that editing a card does not read
const NOT_FLAGS = { edit: ['top', 'done', 'again', 'once', 'note', 'remark', 'seen'] };
const allowed = new Map();

export function flagsOf(command) {
  if (allowed.has(command)) return allowed.get(command);
  const names = new Set([...ALWAYS_FLAGS, ...(EXTRA_FLAGS[command] ?? [])]);
  for (const c of [command, ...(FLAGS_OF[command] ?? [])]) for (const m of COMMANDS[c].usage.matchAll(/--([a-z][a-z-]*)/g)) names.add(m[1]);
  for (const name of NOT_FLAGS[command] ?? []) names.delete(name);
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

// An option a command does not use is refused, never dropped. flagsOf() says what a command takes at all; this table says which of those only one form of it
// reads, each row: the options, whether this call is of that form, and what the option is for. A form the record decides is refused by its command.
const listed = (a) => a.has('file') || a.pos[0] === '-';
const first = (...at) => (a) => at.includes(a.pos[0]);
const flag = (name) => (a) => a.has(name);
const not = (when) => (a) => !when(a);
const none = (a) => a.pos.length === 0;
const TAG_CHANGES = ['close', 'reopen', 'park', 'unpark'];
const LISTS = ['undelivered', 'unreasoned'];
const noChange = (before) => (a) => !before.some((f) => a.bool(f));
const CARD_FIELDS = 'under about kind test seen probe plain why c class difficulty area tag after caused-by from related remark doc repo ref out for needs result on once top priority window done note';
const HUB_STARTS = (a) => none(a) && !a.bool('status') && !a.bool('stop');
export const FORMS = {
  engine: [['why', first('off'), 'engine off']],
  ask: [['at', flag('instead'), 'a new wording that answers his words']],
  add: [[CARD_FIELDS, not(listed), 'a card given on the command line: a list carries each card\'s own'], ['note', (a) => listed(a) || a.has('done'), '--done']],
  tag: [
    ['title c parent unparent close reopen park unpark why window', not(none), 'one tag, named first'],
    ['why', not(flag('window')), 'a call that sets no window'],
    ['words', (a) => ['title', 'c', 'parent', 'unparent', 'window', ...TAG_CHANGES].some((f) => a.has(f)), 'a change of a tag'],
    ['title c', noChange(TAG_CHANGES), 'declaring a tag, not closing, reopening or parking it'],
    ['why', (a) => a.bool('park') && noChange(['close', 'reopen'])(a), '--park'],
    ...TAG_CHANGES.map((f, i) => [f, noChange(TAG_CHANGES.slice(0, i)), 'one change of a tag at a time']),
  ],
  edit: [['onto', (a) => a.has('with') || a.has('in'), 'a change filed with --with or --in'], ['unfrom unrelated about test', (a) => !a.has('with') && !a.has('in'), 'an edit that files no change']],
  mark: [['narrow revert replace-c plain title doc', (a) => ['dropped', 'drop'].includes(a.pos.at(-1)), 'dropping a card'], ['replace-c plain title doc', flag('narrow'), '--narrow']],
  drop: [['replace-c plain title doc', flag('narrow'), '--narrow']],
  move: [['top', not(flag('priority')), 'a place'], ['bottom', not(flag('top')), 'one place at a time'], ['before', (a) => !a.has('top') && !a.has('bottom'), 'one place at a time'],
    ['after', (a) => !a.has('top') && !a.has('bottom') && !a.has('before'), 'one place at a time']],
  probe: [
    ['why', (a) => a.pos[0] === 'retire' || ['test', 'check', 'every'].some((f) => a.has(f)), 'retiring a probe or naming tests'],
    ['test check every in criterion', not(first('retire')), 'a criterion of a card'],
    ['at', not(first('retire')), 'a probe that is a command'],
  ],
  prune: [
    ['why', (a) => ['drop', 'lift'].includes(a.pos[0]) || (a.pos.length > 1 && !/^x\d+$/i.test(a.pos[0])), 'filing, dropping or lifting a pruning'],
    ['branch until in', (a) => a.pos.length > 1 && !['drop', 'lift'].includes(a.pos[0]) && !/^x\d+$/i.test(a.pos[0]), 'filing a pruning'],
    ['group', (a) => none(a) || (a.pos.length > 1 && !['drop', 'lift'].includes(a.pos[0]) && !/^x\d+$/i.test(a.pos[0])), 'filing a pruning, or putting a group in force'],
  ],
  change: [['all', (a) => none(a) || a.pos[0] === 'list', 'change list'], ['as', first('account'), 'change account'], ['why', first('account', 'drop'), 'change account and change drop'],
    ['words', not((a) => none(a) || ['list', 'show'].includes(a.pos[0])), 'a call that changes a change']],
  requirements: [['dry', (a) => a.pos[0] !== 'export', 'requirements import'],
    ...LISTS.map((f, i) => [f, (a) => !['export', 'import'].includes(a.pos[0]) && noChange(LISTS.slice(0, i))(a), 'one list of requirements at a time'])],
  source: [['day', flag('file'), 'a copy of a source, given with --file'], ['under overrides', not(first('words')), 'a source named by its reference']],
  outside: [['why on', first('cut'), 'outside cut']],
  carry: [['carrier progress', not(flag('off')), 'showing a card carried'], ['why', flag('off'), '--off']],
  list: [
    ['column area from', (a) => (a.pos[0] ?? 'cards') === 'cards', 'the list of cards'],
    ['tag', (a) => (a.pos[0] ?? 'cards') === 'cards', 'the list of cards'],
    ['family', first('tags'), 'the list of tags'],
    ['all', first('decisions', 'prunings', 'changes'), 'the lists of decisions, prunings and changes'],
  ],
  renumber: [['words', flag('take'), '--take']],
  duty: [['place to parts', first('add', 'edit'), 'duty add and duty edit'], ['note where at', first('done'), 'duty done'], ['why', first('skip'), 'duty skip'], ['read', first('skip', 'agree'), 'duty skip and duty agree']],
  people: [['file', first('add'), 'people add'], ['signed words', first('end'), 'people end']],
  owed: [['off words', (a) => a.pos.length > 1, 'a line of one moment']],
  watch: [['for', none, 'the watch itself'], ['off', first('thread'), 'watch thread']],
  filed: [['all', (a) => !a.has('ref') && !a.has('words'), 'the list of sentences'], ['words', not(flag('ref')), 'one sentence']],
  report: [['note', flag('done'), '--done all'], ['file', not(flag('done')), 'a report given as JSON']],
  land: [['since', flag('here'), '--here'], ['commit', not(flag('here')), 'a batch']],
  pr: [['look', not((a) => a.has('seen')), 'one mode of pr at a time'], ['wake', not((a) => a.has('seen') || a.has('look')), 'one mode of pr at a time'],
    ['closed', not((a) => a.has('seen') || a.has('look') || a.has('wake')), 'one mode of pr at a time'], ['gates remark mergeable note', flag('seen'), '--seen'], ['base', not((a) => a.has('seen') || a.has('look') || a.has('wake') || a.has('closed')), 'recording a pull request'],
    ['why', (a) => a.has('wake') || a.has('closed'), '--wake and --closed']],
  revert: [['commit message', not(flag('closed')), 'a revert the tool makes']],
  review: [['area repo', flag('debt'), '--debt'], ['why', (a) => a.has('finding') && !a.has('debt'), '--finding'], ['finding', not(flag('debt')), 'the review of a batch']],
  stop: [['soft hard', none, 'stopping the whole board'], ['hard', not(flag('soft')), 'one way to stop']],
  hub: [['port host allow-host sync-every door door-port', HUB_STARTS, 'starting the hub'], ['status stop', none, 'the hub itself'], ['stop', not(flag('status')), 'one of --status and --stop'],
    ['what keeper unreachable', first('resource'), 'hub resource'], ['drop', first('resource', 'key'), 'hub resource and hub key'], ['new', first('key'), 'hub key']],
  runner: [['role words', first('preset'), 'runner preset']],
  _engine: [['parent-pipe via url', not(flag('once')), 'the engine the hub starts']],
};

// what a call gives that its form of the command would drop, with what each is for; the first row that drops an option speaks for it
export function droppedFlags(command, args, reads) {
  const out = new Map();
  const drop = (name, what) => args.has(name) && !out.has(name) && out.set(name, what);
  drop('version', 'a call with no command');
  if (NO_BOARD.has(command)) for (const f of ['root', 'record', 'by']) drop(f, 'a command that works on a board');
  if (command === 'init') drop('record', 'a board that exists');
  if (!flagsOfForm(command).has('file')) drop('file', 'a command that reads a file');
  if (reads && command !== 'filed') drop('words', 'an act that is recorded');
  if (NO_BOARD.has(command) && command !== 'runner') drop('words', 'an act that is recorded');
  if (['hook', 'reach', '_engine', 'repo', 'tidy'].includes(command)) drop('words', 'an act that is recorded');
  for (const [names, ok, what] of FORMS[command] ?? []) if (!ok(args)) for (const f of names.split(' ')) drop(f, what);
  return [...out].map(([name, what]) => ({ name, what }));
}

const flagsOfForm = (command) => new Set([...COMMANDS[command].usage.matchAll(/--([a-z][a-z-]*)/g)].map((m) => m[1]));

function helpCmd(ctx) {
  const name = ctx.args.pos[0];
  if (name === 'kinds') {
    for (const line of kindsTable()) ctx.out(line);
    return;
  }
  if (name && COMMANDS[name]) {
    for (const line of commandHelp(name, ctx.m)) ctx.out(line);
    return;
  }
  ctx.out(`${ctx.m} <command> [arguments] [--root <dir>] [--record <id>] [--by <name>] [--words "<owner's exact words>"] [--json]`);
  ctx.out('');
  for (const [, c] of Object.entries(COMMANDS)) if (!c.hidden) ctx.out(`  ${c.usage}`);
  ctx.out('');
  ctx.out(`${ctx.m} with no command prints the digest (next).`);
}

export function commandHelp(name, m) {
  return [`${m} ${COMMANDS[name].usage}`, `  ${COMMANDS[name].purpose}`];
}
