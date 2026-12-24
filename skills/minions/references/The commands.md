# Minions: The commands

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## The commands

Every command of the tool, each with whose act it is, what it does, its usage and every flag. A usage block shows the common forms, and the bullets under it explain every form and flag; `minions help <command>` prints the full usage line, then what the command is for. Look a command up here before you run one that neither the tool nor the skill printed for you.

**Who may run it.** Each command starts with one of these:

- **anyone**: it only reads, or any session may run it (the console, a session beside the board, an agent where its brief sends it).
- **console**: the session that leads the board, or a session beside it where [A session that is not the console](<A session that is not the console.md>) allows it.
- **his words**: an act of the owner; this holds for every entry and form so marked. Run it only with `--words "<his exact words about this very act>"`; never write them yourself. Without them, ask him (`ask … --blocks <cards>`, or an option with `--act`) and go on with the rest. An agent of the board is refused even with words: it asks him instead (`ask … --act`).
- **worker**, **reviewer**, **visit**: the agent raised for that job, as its brief says; **raised agent**: any of them.
- **lead**: the console. No agent is raised to decide one thing: what the forms below give "the lead" is yours.
- **anyone but the card's author**: neither the worker of its batch nor whoever declared it done. **whoever has access**: whoever can make the change in the outside system. **the platform**: the agent platform itself, never you.

An option a command does not use is refused and named, never dropped, also one that only another form of the command takes; `--words` is refused where nothing is recorded.

**Flags of every command that works on a board** (`help` and `hub` take none of `--root`, `--record` and `--by`, and only an act that records takes `--words`). `--root <dir>`: the board's folder, when you run from elsewhere. `--record <id>`: the board by its id, which the engine writes into an agent's prompt in place of `--root` when the board's path holds a character a prompt cannot carry; pass it on as the prompt gives it, never write one yourself. `--by <name>`: the name what you record carries (a session beside the board). `--json`: what it prints, as JSON. `--words "…"`: the owner's exact words, for an act of his. His words sign what he answered, whenever he said them.

**Labels.** A card is its number (`12`); a list is `12,14` or `12-15`. Other things are a letter and a number: batch `B3`, review `V2`, question `Q7`, decision `D5`, probe `P9`, agent `A6`, run `R12`, change `C1`, pruning `X2`, duty `O3`. A tag is its name (`release:0.5.0`), or `tag:<name>` where it could be read as a label.

**Environment.** `MINIONS_ROOT` names the board as `--root` does, `MINIONS_BY` the name as `--by` does, `MINIONS_REVIEW_CODE` a reviewer's code, `MINIONS_WORKTREES` where batch checkouts go, `MINIONS_HOME` the folder of the user's own Minions settings, else `~/.config/minions` (`$XDG_CONFIG_HOME/minions`; `%APPDATA%\minions` on Windows). In it, `settings.json` holds `hub.port` (written by hand) and what `hub find`, `hub agents`, `hub suites`, `hub resource` and `hub key` set (a file only the user reads once it holds a key), `resources.json` what `use` runs and what waits, and `suites.json` the same for full test suites; `hub.json` is the running hub's note of where it serves, which only the hub writes. `compared-keys.json` holds the digits compared with `people digits` on this computer, which only that command writes. `MINIONS_HUB_KEY` holds the hub's key over the settings file, which is how a container gets it. The engine sets `MINIONS_AGENT` for every agent it starts, and the tool refuses any act in the owner's name from a caller that carries it.

**When the tool refuses.** A refusal records nothing. It ends with `try:` and the corrected command, or with `do:` and what to do when no single command sets it right: run that, or do what it says. When it needs the owner's words, ask him (`minions ask … --blocks <cards>`) and go on with other work.

### See the state

#### `next`

Anyone. The digest of the board: the state, the health line, the rules for you, and numbered moves, each with its command. Also what `minions` prints with no command. Run it first, and again after a compaction. On a board with no lead thread it prints each new answer of the owner once, above the moves: go on with what it freed.

`minions next [--check]`

- `--check`: exits 0 when at least one move needs no owner, 3 when none.

#### `show`

Anyone. Prints everything about one entity, compact: a card, batch (`B`), review (`V`), question (`Q`), decision (`D`), probe (`P`), agent (`A`), run (`R`), change (`C`), pruning (`X`) or a tag. A tag that is written like a label needs the form `tag:<t>`. What has ended is read by its number too: an answered question, an ended rule, a dropped card.

A card that names criteria prints under `done when` each requirement it names, with its title and its line for the owner, and the criteria of it the card names; then who holds the card, then its links. A requirement's line for the owner is its second line, its document comes last.

```
minions show <label or tag> [--tree] [--doc]
minions show ref <system>:<key>
minions show source <system>:<key>
```

- `--tree`: follows `came from` and `came from it` to any depth, one card a line, indented by depth.
- `--doc`: prints the card's document alone, as it was filed; refused when the card has none.
- `show ref <system>:<key>`: every card that carries that outside reference, by column, under one line of where the whole stands (`nothing accepted`, `in work`, `all done`, `all dropped`, `no card carries it`).
- `show source <system>:<key>`: the kept copy of that source, line by line, with the state of each line. On a source `description:<path>`, the hand-written text of the product's description, a quoted line that no agreed requirement's document holds is marked `no requirement's document carries it`.

#### `list`

Anyone. Prints one line for each item of one kind. With no kind it lists cards.

`minions list [cards|findings|batches|runs|probes|reviews|decisions|prunings|changes|questions|agents|tags|areas|refs|sources] [<number> …] [--column <c>] [--area <a>] [--tag <t>] [--family <f>] [--from <card>] [--all]`

- `cards`: each card with its number, its priority when it has one, class, title and column, `(blocked)` when it waits on another, and for a requirement its stage (`proposed`, `agreed`, `stale`, `delivered` or `pruned`). Use it to find a card's number or what stands in a column.
- `findings`: the findings agents filed that wait in Ideas for the owner, in the board's order, each with its plain line. Use it at the release, to put them before him. One enters work by his `accept --words`, by a rule of his whose `--accepts` selects it.
- `batches`: each batch with its state (open, back with the reason, reported and what it waits for, landed at its commit, shown, recorded), its cards, its worker and its area. Use it to see which batches are open and what each waits for.
- `runs`: each run of a check or a probe with its result (green, RED with the exit code, running, not run, cut off, lost), its time and its commit. Use it to find the run whose output `log R<n>` shows.
- `probes`: every probe with its card, how it runs and its last result. A probe proves no criterion and leaves the record once it passes on what landed.
- `reviews`: each review with its batch (or `debt`), its round, its reviewer and its verdict, `open` while none is in. Use it to see which reviews still wait for a verdict.
- `decisions`: each decision in force that reaches someone, with its scope, and for one not his the line that overturns it; `--all` adds the ended ones and those that reach nobody. Use it before you decide, to find what already holds.
- `prunings`: each pruning in force or proposed, with whether it puts out a situation or a whole branch, the branch, what is out, its state and how many findings it closed; `--all` adds the lifted, dropped and ended ones. Use it before you prune, and to find a proposal that waits for his words.
- `changes`: each change above that waits, with what it touches; `--all` adds the applied and dropped ones.
- `questions`: each question with whom it went to, its text, and whether it is answered, withdrawn or running on its default. Use it to find a question's number.
- `agents`: each agent with its role, what it works and its state. Use it to see who is working now.
- `tags`: every tag with its state and how many of its cards stand in each column, under its family.
- `areas`: every area a card names, with its cards by column and its open batch.
- `refs`: every outside reference a card carries, with where the whole stands.
- `sources`: each source the record keeps, with the day of its newest copy and how many of its lines are quoted, pruned, proposed, context or not decomposed yet.
- `<number> …`: with `cards`, `batches` or `questions`, prints only the items with those numbers, such as `minions list cards 3 4`; a batch or a question may carry its letter (`list batches B12`). After another kind a number is refused.
- `--column <c>`: keeps the cards in that column: `ideas`, `ready`, `owner`, `doing`, `checking`, `done`, `agreed`, `delivered`, `parked` (put away) or `dropped`. Narrows `list cards` only.
- `--area <a>`: keeps the cards of that area. Narrows `list cards` only.
- `--tag <t>`: keeps the cards that carry that tag. Narrows `list cards` only.
- `--family <f>`: keeps one tag family. With `list tags`, its tags are listed flat, each ending in `· under <parent>` when it has one.
- `--from <card>`: keeps the cards that came from that card. Narrows `list cards` only.
- `--all`: widens the list to what is hidden by default, such as the lifted, dropped and ended prunings and changes, and rulings that reach nobody.

#### `today`

Anyone. Prints what changed on the board since the start of today: each card and requirement that is new, reworded, moved, put away or dropped, with the earlier value of what changed. A card going into work or landing is no such change. It records nothing. Read it before you answer the owner about the plan.

`minions today [--tag <tag>] [--json]`

- `--tag <tag>`: keeps the cards that carry the tag.
- `--json`: prints the same as data.

#### `rules`

Anyone. Prints the rules a brief would hold, each with its ground in brackets. For a card it prints the boundaries and the rules of its worker brief. For a tag or an area it prints the boundaries, the rules for the whole board and every rule that hangs on it or above it, each line naming its role. For a role it prints, whole, every boundary and rule that reaches it, without those hung on cards or recorded once; `minions rules lead` is how the session that leads reads its own. Use it before you answer him about a tag or an area, before you file a rule there, and before a tag closes.

```
minions rules <card>
minions rules tag:<t>
minions rules area:<a>
minions rules lead|worker|reviewer
```

- `--json`: prints the same rules as JSON.

- `<card>`: the rules of that card's worker brief.
- `tag:<t>`: the rules that hold for that tag and the tags above it.
- `area:<a>`: the rules that hold for that area.
- `lead`, `worker`, `reviewer`: the rules that reach that role.

#### `filed`

Anyone. Reads back from the record what a sentence of the owner put on the board, so you can tell him what went where. It records nothing.

`minions filed [--words "<start of a sentence>" | --all | --ref <system>:<key>…]`

- No flag: the sentence of his most recent act.
- `--words "<start of a sentence>"`: picks the most recent sentence that begins so, with case and runs of spaces set aside. Here `--words` only searches; it is no act of his.
- `--all`: every sentence recorded since the start of today, the oldest first, each with the cards, rules and changes it made, also when none of them is open any more.
- `--ref <system>:<key>…`: for each outside reference, the cards filed for it in any column (dropped included), or `none filed`. Use it before filing from outside, to avoid a second card.

#### `watch`

Console. The one watch of the board, run by the console in the background: it ends when something new stands and prints each once on this machine. The events: `owner` (each item that waits on him, as `owner` prints it), `answer` (an answer of his that the lead has not taken: go on with what it freed; with no lead thread, one that `next` has printed or whose question or cards you ran a command on does not come again), `stuck` (a card reported stuck, a batch with no sign of work for `stale` minutes, or a wait the engine cannot move by itself: a batch that used its tries, the daily budget used, a runner that cannot start, a pull request its last visit left as it found it; each only when `decide` does not send it, so a stop whose question went to the lead and a batch you are to decide about come once; the engine asks him nothing about those), `red` (a gate red on the target), `delivery` (the remote not answering, a push failed or refused, a CI red or that cannot be followed) and `decide` (a matter only the lead decides, which no agent is raised for: a question an agent asked the lead, a batch that used its tries or rounds or that was handed out by hand and went stale, a stalled review, a tick, conflict markers, references, a missing checkout, a wait nobody holds past `wait.limit`, a drift entry or a doubt of a review). The list is the same on every board, and the watch says nothing about whether to act or to tell: the owner's rules say that, and what they leave open you ask him. As a rule of thumb for what each event needs: on `owner`, relay the item; on `stuck`, the moves of Driving by hand (an answer to the stuck question, a takeover; for a wait of the engine, the line says what ends it); on `red`, read the run (`log R<n>`): the tool has filed the defect for it already (a fix for a check red on the target, in the core's model), so see that it is worked rather than filing another; on `delivery`, read `health push`, settle the remote (reachability, credentials) and retry only a push his words already cover (`deliver pr`, `push.branch`, `sync.push`), else tell him, and file a defect for a red CI; on `decide`, settle it within the owner's rules and run the command the line names (`answer`, `takeover`, `cancel`, `review`, `accept`, `defer`, `drop`, `fine`, `edit --ref`, `repo add`, `drift`, `doubt`, or an `ask` that puts to him what is his). Telling him: one message, as Asking the owner, in the core, says. One per machine: a newer watch replaces an older one, which ends saying so. In T3 Code, pass the background task's id to `t3_background_wait`.

```
minions watch [--for <minutes>]
minions watch events
minions watch thread here|<thread>|--off
```

- `--for <minutes>`: with nothing new for that long it ends and says how to start it again; the next run prints what came meanwhile. Default 25, below the half hour after which agent hosts stop a command left in the background.
- `events`: lists each event of the watch and what it covers.
- `thread here|<thread>`: the board's lead thread on this machine, the T3 thread the hub sends each event of the watch to, so the events reach the lead after its own watch ended with its session. `init` sets it to the thread of the session that runs it; a board with none set (one started outside T3, or before `init` set it) shows setting it as the first move of `next`. Set by the console. `here` names the thread this session runs in. Each event goes once, also across restarts of the hub; a send T3 refuses is tried again a minute later. Naming it sends nothing for what waited before: its answer says how many things wait. While the lead has run no command since the last message, new events wait for the next one, which goes once the lead has run a command, or once `lead.silent` minutes (60 by default) have passed since that message: then all that waits goes in one message. An answer of the owner waits for neither: it goes at once, and once it has arrived the record says which thread took it; until then `next` names it. An answer that came through another program names the person who gave it, else it reads as the owner's. On a shared board the hub syncs after it starts or its machine slept, and until the sync ends sends only the answers this computer already holds, so it does not say that a question waits which another computer answered; when the remote does not answer, the message says since when the record is unsynced. The thread is found by its title, so after the lead is rotated the new thread of that title gets the messages: the title it was named by is looked for first, then the one seen last, and a thread with an end date in its title is never the lead. With no open thread of either title the kept thread still gets them while it is open (it was renamed), else nothing is sent and the hub says why. A kept thread with no known title that T3 calls settled, archived or gone is asked about again only when something waits for the lead, at most every ten minutes. An answer the lead records from its own thread counts as in its hands. The board's state and the hub show since when the lead is silent and how many things wait for it. `--off` stops it; no argument says which thread is set.

#### `owner`

Anyone. Prints the owner's digest: what waits on him, in one numbered list, the most important first (questions, ticks of `[owner]` criteria, pull requests to merge, shown results, his own tasks, proposed requirements, the matters that wait for his yes, changes and prunings that wait on him, texts that are to go out), then, under `what you only read:`, what the console must still write up for him (`to be written up for you`), his words since the start of today and the rest that asks nothing of him. The counts in `next` and in the hub's line are counts of this list. What `next` lists for the console besides (an idea without a plain line or about work he commissioned, conflict markers, a missing reference or checkout, a stalled review) is the console's first.

`minions owner`

- `--json`: gives what waits on him and what he put off, for another program: of each thing exactly what he is shown (`shown`), what each option runs with the mark of the text it is about, and the print of it all (`print`), which changes when anything he is shown changes. What he only reads is not in it.

#### `health`

Anyone. Prints the drift indicators, each with its number and the move that shows the detail: `side-work` (commits on the target that are no landing), `let-in` (cards that reached Doing without his accept), `protection` (protection changes not cleared), `defaults` (questions running on a default), `debt` (landed work not reviewed), `probes` (the seconds the probes of a landing took), `landings` (red, conflict and reverted landings), `waits` (what waits with nobody holding it), `conflicts` and `conflict-loops` (landing conflicts, batches sent back for them twice or more), `stalled` (batches and reviews with no sign of work), `checkouts` (T3 checkouts with no batch), `words` (acts recorded as his since the start of today, by who passed them on), `damaged` (record lines that cannot be read and are skipped), `requirements` (agreed, in work and delivered, with a warning for agreed ones nothing was cut from), `findings` (each counted once: what broke what is written, what went beyond it, what argued with it), `prunings` (the prunings in force and how many findings each closed), and while they apply `seats` (agents against the machine's cap `hub agents`, and boards waiting for a seat) and `push` (the last push to `push.branch` and its CI).

`minions health [<indicator>]`

- `<indicator>`: prints the detail of one indicator, for example `health waits`, `health conflicts` or `health conflict-loops`.

#### `stats`

Anyone. Prints the counts and medians of the board's work: cards by column and kind, batches, runs by check, landings, probes, reviews, defects that escaped, questions, and agents by role and model, with tokens and cost where known. Use it to tune the process (batch size, review mode, models); `close` prints it too.

`minions stats`

#### `pace`

Anyone. Prints how much is left on the board and how fast work goes: the open cards in each column, and the cards done and filed in the last 3, 12 and 24 hours. A card counts as done at the moment it landed, or was declared done when it never landed.

`minions pace [--tag <tag>] [--json]`

- `--tag <tag>`: counts only the cards that carry that tag or a tag under it.
- `--json`: prints the figures and the line as JSON.

#### `runs`

Anyone. Prints the runs still going and the last ten; run it to see whether a detached or held check has ended.

`minions runs`

#### `log`

Anyone. Prints the output of one run or one agent. For a run it ends with the same lines `show` gives. Read it when a check is red or an agent ended without its last line.

`minions log <R|A> [--tail <n>] [--grep <pattern>] [--raw] [--all]`

- `<R|A>`: the run (`R12`) or agent (`A3`) to read.
- `--tail <n>`: prints only the last `n` lines.
- `--grep <pattern>`: prints only the lines that match the pattern.
- `--raw`: for an agent, prints the lines as they came.
- `--all`: for an agent, prints its messages together with the platform's own bookkeeping lines, which are left out by default.

#### `config`

Anyone. Prints every setting in force with its value, and where a value comes from when the environment sets it. Use it before you propose or set a setting.

`minions config`

#### `doctor`

Anyone. Checks the machine and the record: node and git, the target checkout, stale locks, leftovers of ended batches, processes recorded as running that are gone, and lines of the record that cannot be read. Run it when something behaves strangely.

`minions doctor`

#### `help`

Anyone. Prints the usage of every command, or of one with what that command is for. `help kinds` prints, for each kind and state, whether the engine works it and how it moves into work; the states are the ones of the core's model.

`minions help [<command>]`

- `<command>`: the command whose exact usage and flags to print.

### File and shape cards

#### `add`

Console, or a session beside the board. Files a card, or a list of cards. A card that changes the product names the criteria of a requirement it brings the code to and holds no text: it reads as they do. A requirement and a matter have a title, a plain line for the owner and, usually, criteria; so does every card on a board that changes no product. On a board that names no product every card with words of its own is a matter and stays one after a product is named; a requirement and a card with `--repo` are refused there with `minions set product <name>`. It lands in Ideas unless item 8 of [Shaping the board](<Shaping the board.md>) lets it into Ready, and its answer says what mends a card held for want of a requirement. The answer gives each card's number and column. `add` refuses a title that equals the title of a card that is neither done nor dropped, and names that card and the `edit` command that adds to it what you carried.

```
minions add --under <requirement>.<n>… [--about "<item>"]… [--kind defect --test "<failing test>"|--probe "<command>"|--seen "<what was seen>"] [the flags below but the text]
minions add "<title>" --plain "<for the owner>" [--why "…"] [--c "<criterion>"]… [--probe "<command>"] [--class <c>] [--difficulty mechanical|ordinary|hard|hardest] [--kind <k>] [--area <a>] [--tag <t>]… [--after <cards>] [--caused-by <cards>] [--from <cards and a label>] [--related <cards>] [--remark <address> --from <B>] [--doc <file>|-] [--repo <name>] [--ref <system>:<key>]… [--out <system>:<key>] [--for owner] [--needs <name>]… [--result merge|show|record] [--on <branch>] [--once] [--top] [--done [--note "…"]] [--again] [--words "…"]
minions add --file <path>
minions add -
```

- `--plain "…"`: one to three sentences for the owner, in his language: what goes wrong or what he gains. No file, function, setting, card or batch names, no backticks, at most 500 characters; a plain line that breaks this is refused. His own tasks filed with his words need none.
- `--why "…"`: the reason, for agents.
- `--under <requirement>.<n>`: a criterion of a requirement the card brings the code to; several as a list (`12.1,12.3`) or one flag for each. `--under 12` names the requirement alone, for a card that travels with a change that brings the criterion (`edit 12 --add-c "…" --with <card>`). With it the card takes no title, `--why`, `--plain`, `--c` or `--doc`, and on a board that changes a product no card that changes the product is filed without it. When no requirement says it yet, propose the requirement first.
- `--about "<item>"`: with `--under` a criterion that one check measures over a whole scope (`probe --every`), an item of that scope the card brings the code to, by the name the check gives it; once for each. The card is done once those items pass, however the rest of the scope stands. Without it the card is about every item. `edit <card> --about` sets other items, and `--about none` takes them off.
- `--kind defect --under <requirement>.<n>`: the criterion the defect breaks. It needs `--test "<test name>"`, a test that fails because of it, or `--probe`; one that passes is refused. A defect whose criteria are all `[see]` or `[owner]` ones takes `--seen "<what was seen>"` alone instead; such a criterion reads met again only by a look or his tick given after the repair landed, on the card of the defect. A test the last run does not list is taken, and the answer says that no run has shown it yet and names the likeliest results of that run: check the name. While such a defect is in work the criterion reads not met, also when its results pass, until what shows the defect passes on the target or the card is finished or put away. Filed by the session that leads the board under a requirement the owner agreed, the defect goes into Ready with no words of his: his agreement of the requirement is the authority. Filed by any agent of the board, or under a requirement that is not agreed, it waits in Ideas, and the answer says why.
- `--with <cards>`: with `--kind requirement`, files the new requirement as a change that travels with those cards, each card standing under it; when it comes into force: Changing what is agreed, in [Keeping the requirements](<Keeping the requirements.md>).
- `--in C<n>`: with `--kind requirement`, brings the new requirement into the change `C<n>` on its way, as one of its parts. It is agreed by the yes on that change, never by the words it was filed with. A change he agreed takes a part only with his words.
- `--c "<criterion>"`: one done-when line; give the flag once for each. A criterion may start with a marker such as `[run]`, `[see]` or `[owner]`; one that is empty, or whose whole text is `undefined` or `null`, is refused.
- `--probe "<command>"`: registers a probe with the card: a command that exits 1 while the defect exists.
- `--class <c>`: the risk, which chooses the review: `routine`, `standard` (the default) or `critical`.
- `--difficulty <d>`: how hard the work is, which chooses the agent: `mechanical`, `ordinary` (the default), `hard` or `hardest`.
- `--kind <k>`: `task` (the default), `defect`, `idea` or `requirement`. A requirement is agreed, never worked; tasks are cut from it with `--from`.
- `--area <a>`: the territory key, free text.
- `--tag <t>`: a tag; once for each. A tag the board does not have yet needs the owner's words.
- `--after <cards>`: cards that must be done first.
- `--caused-by <cards>`: for a defect, the cards whose work caused it.
- `--from <cards and a label>`: where the card comes from: any number of cards and at most one other label (a review, batch, run, question or decision). A card of another board is written `<board>#<number>`.
- `--related <cards>`: cards linked with no direction.
- `--remark <address> --from <B>`: files the card for a remark on a batch's pull request; needs `--from` a batch that has a pull request, and each remark is filed once. On a board with a requirement tree the remark takes one of two cards: a defect on the criterion it shows unmet (`--kind defect --under <requirement>.<n> --test "<failing test>"`, or `--probe "<command>"` in place of the test; a remark with neither is refused), or a proposed requirement (`--kind requirement` with `--plain` and a `--c` criterion), which waits on the list of findings. Either card is a finding: it waits on that list until his words or a rule of his that selects it (`from:remark`) take it in. A remark that is a question goes by `ask --remark`.
- `--doc <file>|-`: the document of a requirement or a matter, from a file or from standard input with `-`; at most 20 000 characters. An empty one removes it at `edit`.
- `--repo <name>`: the repository the card works in, as named with `repo add`; the default is the record's own.
- `--ref <system>:<key>`: an outside thing the card is about, such as `jira:ABC-12`; once for each.
- `--out <system>:<key>`: of several references, the one the card goes out under.
- `--words "…"`: the owner's exact words, for an act of his. His words sign what he answered, whenever he said them. With them `add` files the card and accepts it in one step, and refuses what `accept` refuses (a card with no agreed requirement behind it, a defect that names no criterion or whose probe passes already). An idea is the exception: it waits in Ideas whatever the words, and only `accept` takes it into Ready.
- `--for owner`: the card is the owner's own task, which nobody is sent to. `--parts <file>|-` (`add` and `edit`) gives what only you can write on it, one JSON file: `short`, `text`, `context`, `details`, `steps` (up to 20: `{"text", "copy", "link"}`, `copy` a command to copy, `link` an https address), `files` (`"<card>/<exhibit>"`), `links`, `weight`, `stands`, `stands_short`, `meanwhile`, `without`, `by`, `permanent`, `leads` (what follows his `Done`, at most 200). The limits are those of `ask`, with step text 600 and copy 2,000; all over are named in one refusal. Without his words it is a proposal that needs its plain line and what it is about (a why, a link or a reference). It is a matter (see `--result`).
- `--needs <name>`: what a machine must reach to work the card, such as a test environment (see `reach`); once for each.
- `--result merge|show|record`: where the result goes. `merge` (the default) lands the work on the target. `show` is work someone looks at, and merges nothing. `record` records only what the report hands in (a document, an exhibit, found cards) or what was written in the folder it was worked in, named in the proof. A card with `show` or `record`, and the owner's own task, is a matter: work that does not change the product. It has its own title, plain line and criteria, names no requirement in `--from`, `--related` or `--under`, and stands outside the requirement tree and the release note. It is worked in the board's folder with no copy of the product, and a change of the product it needs is filed as a proposal. Filed without his words it waits for his yes, unless a rule of his words (`decide --accepts`) selects it; the intake lets none in. It may have no criterion: after its report you read what it handed in and close it (`minions done <card> --note "…"`); no agent's `done`, `add --done` or look closes it.
- `--on <branch>`: with `record` only, the branch the record reads.
- `--once`: refuses the card when another card in any column has the same title and shares a reference with it; a pass that files from outside uses it.
- `--top`: files the card first in the whole order, which the engine works from the top.
- `--priority <n>`: a whole number from 1. The card starts before every card without a priority, and before the cards of a larger number, and it joins the back of the cards that share its number (`move --priority`). A requirement, or a card filed done, takes none.
- `--window <from>-<to>`: two times of the day, such as `23:00-07:00`, in the local time of the machine whose engine runs the board; the first is inside, the second outside, and a first time later than the second crosses midnight. Work on the card starts only inside it: the engine dispatches it, starts a worker on its batch that came back and a reviewer on it only then, and passes it over meanwhile; an agent already at work goes on. A card with a window never shares a batch with a card of another window or of none. `next` and `show` say when it opens. `dispatch` by hand goes past it and says so. Two equal times are refused, and a requirement or a card filed done takes none. It needs no words of his. The bulk form takes the key `window`.
- `--done [--note "…"]`: files the card as already done, an entry of the register; `--note` says why. Only his words or the session that leads the board file one, and an agent's `--done` is refused. A matter, with criteria or without, goes straight to Done. A card that names criteria of an agreed requirement is declared done and closes once they are proven; a card that changes the product and names none is refused. Only his words close an owner's own task.
- `--again`: files the card even when the board has it already. Without it, a card that names a criterion an unfinished card (neither done nor dropped) already names is refused, and so is a card with words of its own whose title an unfinished card has; the refusal names that card and prints the command that adds to it.
- A card names at most two criteria, across all the requirements it names. `add` and `edit --under` refuse more; split the work into cards by criteria.
- `--file <path>` or `-`: bulk. The input is a JSON array of cards, or `{ "defaults": {…}, "cards": [...] }`, with the flag names as keys; `-` reads standard input. One call files all or none and prints one line for each card.

#### `edit`

Console, or a session beside the board. Changes a card. It takes the flags of `add` except `--top`, `--done`, `--note`, `--again`, `--once` and `--remark`, plus the ones below. All of it is recorded, or none when a part is refused. On an accepted card these need the owner's words: lowering its class, changing its kind or tags, changing or removing a `[see]` or `[owner]` criterion, and making it wait after a card not accepted (`--after`). An agent's change to an agreed requirement waits as a change above (`C<n>`). `--kind requirement` without his words, on a card taken into work, makes it a requirement that waits for his yes, and needs its `--plain` line.

`minions edit <card> [the add flags] [--priority <n>|none] [--add-c "<criterion>"]… [--replace-c "<criterion>"]… [--unref <system>:<key>]… [--replace-ref <system>:<key>]… [--parts <file>|-] [--unfrom <cards>] [--unrelated <cards>] [--title "…"] [--after none]`

On a board that changes a product, a card that changes the product takes no `--title`, `--why`, `--plain`, criteria or `--doc`: name other criteria with `--under`, or change the requirement.

- `--c`: sets the criteria of a card that has none. On a card that has some it is refused and names the two flags below.
- `--add-c "<criterion>"`: adds one criterion to the list.
- `--replace-c "<criterion>"`: replaces the whole list; once for each new criterion.
- `--parts <file>|-`: replaces the parts of a task of the owner's own, its steps among them (see `--for owner` under `add`); refused on any other card.
- `--ref <system>:<key>`: adds a reference and keeps the others.
- `--unref <system>:<key>`: takes one reference away.
- `--replace-ref <system>:<key>`: sets the whole list; `--replace-ref ""` empties it.
- `--unfrom <cards>`: takes cards out of the card's `from` links.
- `--unrelated <cards>`: takes cards out of its `related` links.
- `edit <requirement> [--title, --plain, --c, --add-c, --replace-c or --doc] --in C<n>` (`--in C<n>`): adds a changed or narrowed text of an agreed requirement to the change `C<n>` on its way, as one of its parts. The earlier text holds until that change comes into force. A requirement takes one part of a change. Naming a change that is to be read again on that requirement writes it again on the text in force, which frees its held cards.
- `--title "…"`: changes the title.
- `--priority <n>|none`: gives the card a priority, a whole number from 1, or clears it with `none`, as `move --priority` does: the card joins the back of the cards that share its number. A requirement, a card in work, landed, done or dropped, and a fix the tool filed for a red check take no priority. A list of cards takes none here: `move <cards> --priority <n>` gives each card of a list its number.
- `--window <from>-<to>|none`: sets the card's window, as `add --window` does, or clears it with `none`. A requirement and a card landed, done or dropped take none. The answer names each tag's window that still reaches the card, since the card starts only while all of them are open.
- `--with <cards>`: on a requirement, files the change of its text given in the same edit (`--title`, `--plain`, the criteria or `--doc`, nothing else) as a change that travels with those cards (Changing what is agreed, in Keeping the requirements). With no text it puts the cards into the change on its way.
- `--onto C<n>`: with `--with` or `--in`, writes the change onto the text that the change `C<n>`, on its way to the same requirement, leaves; when it is needed and what happens if `C<n>` drops: Changing what is agreed, in [Keeping the requirements](<Keeping the requirements.md>).
- `--after none`: takes every wait off the card.
- `--for agents`: hands an owner's task that an agent filed back to the agents, where it waits for him as a matter. Without his words only the agent that filed it may, until he takes or ticks it; after he took it only his words do.
- `--plain "…"`: anyone may set the plain line alone on an existing card, except the worker of its open batch, which edits none of its cards.

#### `accept`

His words for an idea of a new feature, a finding an agent filed and a requirement; the console accepts any other card that is neither a finding nor a matter without them, within the owner's rules, asking him where they do not settle it. Takes cards into Ready as one act, however many cards the call names; a requirement goes to agreed instead of Ready. Run his with `--words "<his exact words>"`. The console may accept an idea about work the owner commissioned, with `--note` instead of words. A card from a remark on a pull request is a finding, so it waits for his words or a rule of his (`from:remark`). Only his words agree a requirement: the console, a session beside the board, a worker and a reviewer only propose one, and their `accept` of it is refused. `accept` on a requirement changed since agreed agrees it again, with his words. A refusal names its cause and the move: words missing (quote him, or ask him with `--blocks`), a card with no criterion or probe (shape it with `edit`), a card filed without his words that has no plain line (`edit <card> --plain`).

`minions accept <cards|all> [--select "<selector>"] [--read <mark>] --words "…"`

- `<cards|all>`: the cards to accept; `all` takes every idea, so use it only when his words take them all.
- `--select "<selector>"`: accepts every card the selector covers as one act. Selectors are terms joined by spaces, which mean "and": `kind:<k>` (the kind), `area:<a>`, `tag:<t>` (also tags under it), `by:<name or prefix*>` (who filed it: an agent under the name the tool gave it, or `lead`; a name a caller gives itself with `--by` or `MINIONS_BY` matches no `by:`), `class:<c>`, `ref:<system>` or `ref:<system>:<key>` (a card that carries such a reference), `state:agreed` (agreed requirements), `from:remark` (a card filed from a remark on a pull request), `from:review` (a reviewer's remark, filed from its review). A term that means nothing, such as `colour:red`, is refused. `tick --select` takes the same terms; `decide --accepts` takes them all but `state:agreed`. Example: `minions accept --select "kind:requirement area:billing" --words "billing is agreed"`.
- `--note "…"`: the lead's reason for taking an idea in.
- `--read <mark>`: the mark of the text he read, as `owner` prints it, for one card. When the card reads otherwise now, nothing is recorded: show it to him again. A yes to a requirement holds for the text it was given to: when another one stands after a sync, the requirement waits for his yes again and `next` says so.

**A matter waits for him.** `accept` without his words of his own task or of a card with `--result show` or `record` is refused, unless a rule of his words selects it.

**No work without an agreed requirement behind it.** On a board that changes a product, `accept` of a card that needs one and has none (Behind work, in [Keeping the requirements](<Keeping the requirements.md>), says which cards and how to mend it) is refused, his words included, records nothing, and prints what the decision model (`sift`, below) offers; once a requirement or change is filed with it, his one yes takes both in. In a set the backed cards go in and the others are named. The lead's acceptance of an idea (`--note`) never agrees a requirement or a change. An accepted idea becomes a task.

<a id="who-puts-a-card-away"></a>**Who puts a card away or brings it back** (`defer`, `drop`, `reopen`, `mark`). One rule says it for every command, by what the thing is:

| The thing | Put away | Drop | Bring back |
|---|---|---|---|
| an agreed requirement, a matter he ordered (any card he ordered that names no criterion), a task of his own, what he filed himself | his words | his words | the console |
| a change he agreed, and a pruning in it or in force | | his words | |
| any other accepted card (one that names criteria) | his words | the console | the console |
| a finding, a matter or a proposal (a requirement, a change or a pruning) that waits for him | his words, or whoever filed it | his words, or whoever filed it | the console |
| any other card not yet taken in | the console, or whoever filed it | the console, or whoever filed it | the console |
| a tag, by itself | the console | | the console |
| anything his words put away or dropped | | his words | his words |

Where the table says the console, it acts within the owner's rules, and asks him where they do not settle it. The rule of the table is asked of what an act does, whichever command does it: `drop`, `defer`, `reopen` and `mark`, `change drop`, `prune drop`, a `tag` put away, brought back, reopened, closed or moved under another, and `edit --tag`, `accept` or anything else that moves a card under or out of a tag that is put away. One thing refused refuses the whole act. Whose a thing is comes from how it was filed and taken in: no later edit and no `done` changes it. Who put a thing away first stays, until he says the same with his words: then it is his. Dropping the last card of a change he agreed drops the change too, so it takes his words. The console is the session that leads the board; no other agent does what only it may. What his words put away or dropped moves again only with his words, whatever it is, and nothing comes back into a closed tag. Putting away or dropping a card takes `--why`, with his words too. A card in an open batch is refused until `cancel`. An idea with a plain line that is not about work he commissioned is his to decide: leave it to him. A card dropped with a reason leaves the criteria it named not met.

#### `defer`

Console; his words where [Who puts a card away](#who-puts-a-card-away) says. Puts a card away for later: it is put away (shown as parked) and nobody works it.

`minions defer <cards> --why "…"`

- `--why "…"`: the reason.

#### `drop`

Console; his words where [Who puts a card away](#who-puts-a-card-away) says. Puts a card away for good.

```
minions drop <cards> --why "…"
minions drop <card> --why "…" --words "…" --narrow [--replace-c "<criterion>"]… [--plain "…"] [--title "…"] [--doc <file>|-]
minions drop <card> --why "…" --words "…" --revert
```

- `--why "…"`: the reason.
- A card still open of a change that travels with cards and is partly landed is refused unless his words choose one of two ways: `--narrow` narrows the promise to what landed, with the text as it reads then (`--replace-c "<criterion>"` once for each criterion, `--plain "…"`, `--title "…"`, `--doc <file>|-`), and it comes into force once the cards left have landed; `--revert` keeps the earlier text, and the change drops once what landed of it is reverted (`revert <B>`). Dropping the last card of a change none of whose cards landed drops the change with it.

#### `reopen`

Console; his words where [Who puts a card away](#who-puts-a-card-away) says. Brings a dropped or deferred card back.

`minions reopen <cards> --why "…"`

- `--why "…"`: the reason.

#### `mark`

Console; his words where [Who puts a card away](#who-puts-a-card-away) says. The same moves as `drop`, `defer` and `reopen`, as one command; use it where a script sets a card's column from a value.

`minions mark <cards> dropped|deferred|open --why "…"`

- `dropped`: as `drop`.
- `deferred`: as `defer`.
- `open`: as `reopen`.
- `--why "…"`: the reason.
- `--narrow`, `--replace-c "<criterion>"`, `--plain "…"`, `--title "…"`, `--doc <file>|-` and `--revert`: as for `drop`, on a card of a change partly landed.

#### `move`

Console. Moves a card in the whole order, which the engine works from the top. The two cards may stand in different columns. A card in work, landed, done, dropped or a delivered requirement is refused. The answer gives the card's new place. Use it when he says which work comes first; it needs no words of his.

`minions move <card> --top | --bottom | --before <card> | --after <card>`

- `--top`: before the first other card of its own column (unlike `add --top`, which puts a new card first in the whole order).
- `--bottom`: after the last other card of its own column.
- `--before <card>`: right before that card.
- `--after <card>`: right after that card.
- `--priority <n>|none`: gives each card named in `<cards>` a priority, a whole number from 1, or clears it with `none`. A card joins the back of the cards that share its number; its place among them is set by `--top`, `--bottom`, `--before` or `--after`, which refuse two cards of different priority, and the answer then names the move that gives the card the same number. A requirement, a card in work, landed, done or dropped, and a fix the tool filed for a red check take no priority. This form takes no place flag.

#### `tag`

Console; the reading forms are anyone's. Gives a tag a title and criteria, sets its parent and its window, and closes, reopens or puts away the whole tag. A new tag is the console's too: it starts with the first card that carries it. Alone it lists the tags that have a title, criteria or a state; with only a tag it prints what `show <tag>` prints.

`minions tag [<tag>] [--title "…"] [--c "<criterion>"]… [--parent <tag>|--unparent] [--close|--reopen|--park [--why "…"]|--unpark] [--window <from>-<to>|none] [--words "…"]`

- `--title "…"`: the tag's title.
- `--c "<criterion>"`: a criterion of the tag; once for each. While the tag is open it has a progress line in the digest.
- `--parent <tag>`: puts the tag under another. Refused when the new parent is closed or under a closed tag while a card of the moved tag is neither done nor dropped, and when the tag would become its own ancestor. Under an open parent it always moves.
- `--unparent`: takes the tag out of the tree.
- `--close`: closes the tag; refused while a card of it, or of a tag under it, is neither done nor dropped, and the refusal names those cards. What closing ends and what to do first: step 5 of [Cutting a release](<Cutting a release.md>), which holds for every tag.
- `--reopen`: reopens a closed tag and brings its rules back.
- `--park`: puts the whole tag away: its cards that are not done show as parked and nobody works them. `--why "…"` says why.
- `--unpark`: brings it back.
- `--window <from>-<to>|none`: the hours of the day in which work starts on every card under the tag and under the tags below it, as `add --window` sets them on one card; `none` clears them. It is his: it needs his words, and it goes alone, so with another flag of this command it is refused. A card starts only while every window that reaches it is open, its own and those of the tags above it, and a card filed later is reached too. `show tag:<t>` prints the window.

#### `probe`

Console. Attaches a probe to a card, a command that exits 1 while the defect exists, or names the results that prove one `[run]` criterion. A command proves no requirement and is refused on one: the script that proves lies in the product, as a check or a test of one. A probe that exits with another code is refused: fix the command until it exits 1 on the defect, then attach it again.

```
minions probe <card> "<command>" [--at <commit>]
minions probe <card>
minions probe <card or requirement> --test "<test name>"… [--check <check>] [--criterion <n>] [--why "<why it still covers the changed text>"]
minions probe <requirement> --test "<test name>"… --criterion <n> --in <C>
minions probe <requirement> --every [--check <check>] [--criterion <n>]
minions probe retire <P> --why "…"
```

- `probe <card> "<command>"`: registers the command as the card's probe. The command stands whole, as text, and names only files of the checkout it runs in, from its top or as `{dir}/<file>`; a longer check is a program written inside it (`node -e "…"`), with no file beside it. `{dir}` in it becomes the path of the checkout, inside a program too, and `{root}` names no place for it. One that names a file outside its checkout or in the board's folder, or that records on this board, is refused with nothing recorded, here, in `add`, in a report and in a verdict. In a run of a check or a probe the tool refuses every command that records on the board of that run, however the call is written; a proof that needs a board makes its own. `--at <commit>` runs its first check at that commit, in a checkout the tool makes there: use it when the defect is already fixed on the target, so the probe shows red at a commit before the fix. It is refused when the probe passes at that commit too.
- `probe <card>` (no command): runs now the first run of the probe `add` filed for the card without running it, which `add` does in a checkout with a dev container (the project's container for builds and tests); without this form `dispatch` makes that first run before any work. A first run that does not exit 1 (fix the probe until it fails on the defect, then run it again) is refused.
- `--test "<test name>"`: names a result that proves a `[run]` criterion; once for each. It is a test, by the name the check's run lists, or the name of a check for its own result (passed when a whole run ends with exit 0), given alone. It is settled from that check's runs. `--criterion <n>` says which criterion, by its number among all of them; without it, the only `[run]` criterion, or of several the one with no result yet, and when that leaves more than one it is refused and asks for the number. `--check <check>` names the check; without it, the check the criterion names, else the check the name itself is, else the first check (the landing check).
- `--in <C>` with `--test`, on a requirement a change is on its way to: `--criterion <n>` is a `[run]` criterion that change adds or rewords, by its number in the text it leaves (`show C<n>`). Use it for a criterion the code meets already and no card names: the change does not wait for a card then.
- `--why "<…>"` with a result that was named on the earlier text of a criterion (a test, a check itself or `--every`): why it still covers the text as it reads now. Without it naming the same result again is refused.
- `--every`: the criterion holds over a whole scope, such as every read-only command, and one check measures it: each result a whole run of the check lists is one item of the scope. It is met when there is at least one item and every one passes, and `requirements` shows how many do. The check needs `checks.<name>.outcomes`. Nothing runs now: `run <check>` takes the first measure.
- `probe retire <P> --why "…"`: takes a probe off its card, with no words: a probe of a done card guards nothing.
- `--why "…"`: the reason, required on `retire` and `exclusive`.

#### `exhibit`

Console, or a session beside the board. Attaches a file, such as a screenshot, to a card. The file is copied into the record's local folder under its own name, which is the exhibit's name: `ask … --look 12/screen.png` shows the file `screen.png` attached to card 12. Use it for what he should see on the card, or what a question's `--look` shows him.

`minions exhibit <card> <file> [--caption "…"]`

- `--caption "…"`: a line that describes the file.

#### `pick`

Console. Writes which model works and which reviews a card. A pick needs a model, an effort and a why, and the day of the model data it was taken from; otherwise it is refused. A pick for one role keeps the other. A requirement and the owner's own task take none. Use it when a card reaches Ready, as What to start, in [Driving by hand](<Driving by hand.md>), says.

```
minions pick <cards> [--worker "<model> [provider=<p>] effort=<level>, because <why>"] [--reviewer "…"] --data <yyyy-mm-dd>
minions pick <cards> --clear
```

- `--worker "…"`: the worker's model, effort, provider (left out where the host has only one), and one line of why.
- `--reviewer "…"`: the same for the reviewer.
- `--data <yyyy-mm-dd>`: the day of the model data the pick was taken from.
- `--clear`: takes the pick away.

#### `outside`

Anyone reads it; `outside take` is the console's or the lead's, and `outside cut` takes his words to cut at once. Lists, per branch of the requirement tree, what is not in the tree: what the sources ask that no requirement holds (lines of a source not decided, lines of the owner's own words not decided) and what the application does that no requirement holds (the tests of the target's last whole run no criterion names, the surface items the project prints that no requirement's text names, and the files no requirement has among its places). Each count and entry is a lookup; the decision model reads none of it. The release gate shows them too.

```
minions outside [<branch>] [--repo <name>]
minions outside take <entry>… --by <requirement> [--repo <name>]
minions outside cut <entry>… --why "…" [--on <requirement>] [--repo <name>] [--words "…"]
```

- `outside`: the counts of each branch, and its entries, each with its two ways out. A surface reads `not measured` when the board names no command that prints it (`surface.cmd`); tests read `not measured` with no whole run of a check that reads each test's outcome. The files read `not measured`, with the reason, while git cannot read the places of some requirement or the files of the target; those listed may then be held by a requirement.
- `<branch>`: shows every entry of that branch, not the first eight.
- `--repo <name>`: the repository whose application is listed; the sources' list goes with the repository the record lives in.
- `take <entry>… --by <requirement>`: here `--by` names the requirement that takes the entry, not who records it (a session beside the board names itself with `MINIONS_BY`).  a surface item (`surface:<item>`) or a file (`code:<file>`) is held by a requirement the owner agreed. A test goes into the tree named on a criterion (`probe <requirement> --test "<name>" --criterion <n>`), and a source line quoted by a requirement, a change or a rule, or marked context (`quote`); `take` refuses both and names that command.
- `cut <entry>… --why "…"`: the cut is his. With `--words` it holds at once. Without them the entries of one branch go into one proposed pruning of that branch (`X<n>`), which waits on him as one item; more entries of the same branch join it. A source line cut is quoted onto the pruning.
- `--why "…"`: the reason of a cut, kept with it and shown to him; a cut without one is refused.
- `--on <requirement>`: the branch a cut hangs on, for an entry that stands in no branch.

#### `impact`

Anyone. Answers what served a thing and what a change would touch, from the record alone: nothing is read from a commit's subject.

`minions impact <requirement | card | commit | C<n> | file> [--repo <name>]`

- `<requirement | card | commit | C<n> | file>`: a number names a card or a requirement, `C<n>` a change (one not agreed yet too), then a commit of the repository, then a file. `commit:<sha>` and `file:<path>` say which is meant.
- As it is: the cards done, the landings and the commits each landing says it brought, the tests named on criteria, and the places (the files those commits changed). A commit gives its cards and the requirements they served; a file the requirements that have it among their places. Places git cannot read (a commit that is gone, a shallow clone, no checkout here, a git that was stopped) are said to be `unread` with the reason, here and in `show`; that is never the same as `none`. `places may be incomplete` names a commit that reached the target before any report, so the record does not say which card it is for.
- On its way: each change on its way, with what it alters, its cards and how far each went, what its account names, and the files its landed parts touched.
- `--repo <name>`: the repository a commit or a file belongs to.

`minions impact <requirement | file> --lines [--repo <name>]`, or `minions impact <file>:<line>[-<line>]`: which lines of the target's code, as it stands now, serve which requirement.

- `--lines`: gives this answer in place of the record's. It is read from git when it is asked for, and it only shows: nothing is refused or changed because of it. A file with a line after it (`<file>:<line>`) gives it without the flag.
- A file, or some of its lines: the requirements each line comes from, through the landing that brought it and the cards of that landing. A line with none says why: written before the board, brought by a card that named no requirement, or brought by a commit that came with no landing. Lines are `unread`, with the reason, when git cannot read the history they come from.
- A requirement: the files and the lines that serve it or a requirement under it, also where later work moved them. One with many cards takes longer, as every file that may hold a line of them is read.
- A requirement retired with nothing in its place: `show` of it lists the files and the lines that served only it, as a proposal to look through. Nothing is removed, and showing it records nothing.
- A line that a card about the form of the code (`form`) touched or moved still belongs to the requirement it served; the requirement of the rewrite stands beside it.

#### `goal`

His words. Changes the board's goal, the sentence every brief and the session start carry and that the cards serve. Run it when he says the board now aims at something else, not to add work (that is a card), with `--words "<his exact words>"`; the cards stay as they are.

`minions goal "<goal>" --words "…"`

- `"<goal>"`: the new goal.

#### `repo`

Console. Names another repository the board's cards may work in (`add --repo <name>`), with its folder on this machine. A name is letters, digits, dots, dashes and underscores. A recorded folder that is gone counts as no checkout; run `repo add` again with the new folder. The answer says who merges that repository's pull requests.

```
minions repo [list]
minions repo add <name> <path>
```

- `repo` or `repo list`: prints each repository recorded on this machine with its folder, and `(folder gone)` for a folder that is no longer there.
- `add <name> <path>`: records the folder of the repository under that name, on this machine only. The name `remote` is refused. When the repository has no branch named as its target, the answer gives the `set target.<name>` line to run with his words.

#### `reach`

Console. Says what this machine reaches, such as a test environment, for cards filed with `--needs <name>`. It is kept on this machine only. `dispatch` refuses a card whose needs this machine lacks.

`minions reach [<name>…] [--drop <name>]`

- `<name>…`: adds what the machine reaches; a name is one word of letters, digits, `.`, `-` and `_`.
- `--drop <name>`: removes one. A resource the machine names with `hub resource` stays reached, because every board on the machine reaches it; the answer says so.
- No argument: lists what the machine reaches.

### Decide and ask

#### `decide`

His words. Records a rule and says whom it reaches, then prints the rules in force over the same ground. Without his words it is refused to anyone, the console included, and nothing is recorded; with `--replaces` it is filed as a change that waits for his yes. Every decision needs at least one `--scope`; without one the call is refused, names the scopes, areas and open tags to choose from, and records nothing.

```
minions decide "<text>" --scope <s>… --words "…" [--replaces <D>] [--over <D>] [--accepts "<selector>"] [--until <card, tag or date>] [--boundary]
minions decide "<text>" --scope <s>… --replaces <D>
minions decide "<text>" --scope <s>… --in C<n>
```

- `--scope <s>`: whom the rule reaches. Repeat the flag for more than one scope. The scopes are:
  - `card:<cards>`: the card and every card that came from it, at any depth.
  - `area:<a>`: the cards in that area.
  - `tag:<t>`: every card that carries the tag or a tag under it, at any depth. The tree is read when a brief is written, so a card filed later is reached, and a tag moved under another parent takes the new branch's rules.
  - `lead`: the console: `next` prints it among the rules for you.
  - `worker`, `reviewer`: the briefs of that role.
  - `all`: every role.
  - `once`: the text is recorded and reaches nobody. Use it to end a rule or to note a ruling.
- Several scopes of one kind (roles, areas, tags, cards) mean "or". Scopes of different kinds mean "and", and one and the same card of a brief must meet them all. `--scope tag:a --scope tag:b --scope area:api --scope reviewer` reaches the reviewer of a card in area `api` that carries `a` or `b`.
- `--replaces <D>`: the new rule takes the place of decision `<D>`. Work built under the old one is kept. Without his words, whoever runs it only proposes: the change `C<n>` waits for his yes, and the old rule holds meanwhile.
- `--over <D>`: the new rule holds over `<D>` where the two contradict each other. Briefs print it below the other. `<D>` must be in force, must be a rule and not a boundary, and must meet this one on a role and a card.
- `--accepts "<selector>"`: lets the cards the selector covers into Ready. It never agrees a requirement: only his words on that requirement do. A rule recorded with his words also lets in the findings it selects as they are filed (`by:r* tag:release:0.6.0`: what reviewers find in the work of that release; `from:review`: every reviewer's remark, such as those on an aspect a rule of his with `--scope reviewer` asks reviewers to look at), counting the release and engine tags of the work each was found in. Beside his own accept, only such a rule lets in a finding or a matter an agent or you filed, and only those its selector matches.
- `--until <card, tag or date>`: the rule ends when that card is done, when that tag is closed, or at the start of that day (`YYYY-MM-DD`, later than today). A tag written like a date or a card is named `tag:<t>`.
- `--boundary`: marks a "do not" that every brief and the session digest print first.
- `--in C<n>`: files the rule as a part of the change `C<n>` on its way, with or without `--replaces`, and without his words now. It holds nothing, and ends nothing it replaces, until that change comes into force. Until then every other card reads the rules as they stand, and only the brief of a card that builds the change shows the rule as it will be. The yes on the change covers it.

#### `overturn`

His words; without them the console only proposes it, and an agent is refused with nothing recorded. Ends a decision and records the ruling in its place, with the same scope. Use it when he says a rule no longer holds. Without a second argument, the ruling only says `D<n> no longer holds`: nothing takes the rule's place, so no rule is in force from it.

```
minions overturn <D> ["<what holds instead>"] --words "…"
minions overturn <D> ["<what holds instead>"]
minions overturn <D> --in C<n> ["<what holds instead>"]
```

- `<D>`: the decision to end.
- `--in C<n>`: ends the rule as a part of the change `C<n>` on its way, without his words now: the yes on the change covers it. The rule holds as written until that change comes into force.
- `"<what holds instead>"`: the text of his new ruling, which briefs carry from then on.
- A batch built under the old rule that has landed is listed, with the command to file a defect for what must be undone. A batch that is open or reported is held and sent back with a `ruling` failure (a failure whose cause is the overturned rule) that its brief prints: its worker changes what it built under the old rule, or says in its report why nothing depends on it. A report of the same tip is refused until the worker changes what depended on the old rule, or says in the report why nothing does.
- Without his words, from the console, it is filed as a change `C<n>` that waits for his yes, and the rule holds meanwhile.

#### `ask`

Anyone. Files a question to the owner, to the lead, or to someone outside. A question to the owner has the five parts the core's model names, one flag each. Write it for a person who knows only the product: say what each thing is and what each option gives or costs him, and name no card, batch, file or command. A call that lacks a part is refused, records nothing, and prints the command to complete.

A bigger matter has more parts than a command line holds. They come as one JSON file (`ask --file <path>`) or on standard input (`ask -`), with the flags of what waits (`--blocks`, `--nothing-waits`, `--meanwhile`, `--scope` and the others) beside it:

```
{"short": "the matter for the list", "text": "the question?", "context": "what he needs to know", "details": "what an architect would be told",
 "options": [{"choice": "one way", "leads": "what follows", "recommended": "why you advise it", "preview": [["left", "right"]]}, {"choice": "another", "leads": "what follows"}],
 "files": ["<card>/<exhibit>"], "links": ["https://…"], "weight": 1, "stands": "what stands still", "stands_short": "the same, short",
 "meanwhile": "what is done until he answers", "without": "what happens without an answer", "by": "2030-01-31T10:00+01:00", "permanent": false}
```

`weight` is 0 (nothing stands still), 1 or 2 (something waits) or 3 (work stands), and `stands_short` goes only with 1 to 3. `by` is a moment still to come, with its hour. `recommended` stands on one option. `details` may name concepts and tools; every other part is written as the context is. A part given in the file and on the command line is refused, and so is a part the form does not have. `show`, `owner` and `owner --json` give each part as written; `list questions` shows the short name. The limits, in characters as a person counts them (a letter with its mark and an emoji are one): short 45, the question 300, context 12,000, details 6,000 and 15 to 400 words, 2 to 4 options, a choice 120, what it leads to 400, the advice 400, up to 12 pictures, up to 6 pairs of preview with texts of 79, stands 400, stands_short 25, meanwhile 200, without 400. Every part over its limit is named in one refusal, and nothing is recorded. The limits hold for a question to the owner alone.

```
minions ask "<question>?" --context "<what he needs to know>" --option "<choice> => <what it leads to>"… --recommend <n> --because "<why>" (--blocks <cards or references> | --tag <tag> | --nothing-waits | --meanwhile <n> --allowed-by "<the owner's sentence>" [--blocks <cards or references>]) [--look <card>/<exhibit>|<http address>]… [--not-before <a date, a card or a tag>] [--act "<option> <act> <what it acts on>"]… [--scope <scope>]… [--remark <address> --from <B>]
minions ask "<question>" --to lead|outside [--who "<who outside>"] [--default "<what happens meanwhile>" | --meanwhile <n> --allowed-by "<the owner's sentence>"] [--option "<a choice>"]… [--blocks <cards or references>]
minions ask --file <question.json> | -   (to the owner with every part, the flags of what waits beside it)
minions ask --instead <Q> … [--at <moment>]   (in place of a question to the owner that waits, only with what changes)
```

- `"<question>?"`: ends with one question mark and holds no other.
- `--instead <Q>`: puts a new wording in the place of a question to the owner that waits; give only the parts that change. The new one holds the rest of the old: its cards, the questions joined to it, the work built on its default, his put-off and its scope. An option kept word for word keeps its act and the advice for it; if the advised one is gone, say `--recommend` and `--because` anew. The old one ends in the same act, and `answer` and `say` on it name the new one. Use it when he asks back, when an option is missing or when the question was written badly; a different matter is a new question. Only whoever asked may, and not once it is answered, unless he answered in words no lead has read yet: `--at <moment>`, the moment of those words as `next` prints it, then reads them as a question back to him. `--at` is refused where no such words stand.
- `--context`: what he needs to know to answer.
- `--file <question.json>`, or `-` for standard input: a question to the owner with every part, in the form shown above; only the flags of what waits stand beside it.
- `--option "<choice> => <what it leads to>"`: one choice and where it leads. Give two to four.
- `--recommend <n>`: the number of the option you recommend. `--because` gives the reason.
- `--meanwhile <n> --allowed-by "<his sentence>"`: work goes on with option `<n>` until he answers, and no card waits. It takes a sentence of his that lets such work go on, word for word; without one `ask` refuses it. The sentence stands with the question. The option's choice is the question's default, and an answer against it sends work back.
- `--allowed-by "<his sentence>"`: the sentence of his that lets work go on, given only together with `--meanwhile`.
- `--blocks <cards or references>`: the cards the question is about, and the cards that carry those references. They are neither started nor merged until it is answered, unless `--meanwhile` lets the work go on. A token with a colon is a reference, except `tag:<t>`, which means the cards of that tag and the tags under it. A card that comes to carry the reference or the tag later waits too, and so does a card cut from any of these. Finished work cannot wait, so a question about it is refused here: ask it with neither `--blocks` nor `--nothing-waits` and name its cards in `--scope card:<cards>`, as the refusal prints. It holds nothing and stands until he answers.
- `--nothing-waits`: the question is about no card. It is refused when the question is given a card, a tag or a reference, or names one in its own words, in a `--look`, in an option's act or in its `--scope`.
- `--look <card>/<exhibit>|<http address>`: something for him to look at; repeat it. It holds nothing by itself: say with `--blocks` what the question is about. `--look plan:<tag>` opens that tag's cards in place on the question, and `--look plan-changes` what changed in the plan since the start of today (how they are used: Shaping a plan with him, in [Shaping the board](<Shaping the board.md>)). `show <Q>` and `owner` then say where an exhibit's file lies on this machine: give him that file with the question.
- `--not-before <a date, a card or a tag>`: hides the question from him until that date, until that card is done or dropped, or until every card of that tag is. It still holds what it holds and its default is in force meanwhile.
- `--act "<option> <act> <what it acts on>"`: gives an option an act of his that the board does when he picks it, for example `--act "1 accept 12 13"` or `--act "2 return 12"`. Once per option at most; nothing is recorded until he picks it. The cards and tags an act works on wait for the answer without `--blocks`. Acts are `accept`, `tick`, `return`, `put away` (`defer`, or `tag --park` for `tag:<t>`), `bring back` (`reopen`, or `tag --unpark`), `drop`, `fine`, `retire` (`probe retire`), `overturn`, `rule <scope>` (records the option's choice as a rule reaching that scope) and `done`. Each changes the board and nothing else: what does something to a computer, such as turning the engine on, is an option with no act, and you do it after his answer. One option accepts requirements or other work, never both. The call is refused when an act is not one of these or what it names does not exist.
- `--tag <tag>`: the tag with criteria of its own that the question is about. Its cards wait for the answer, and a question about its tick settles when he ticks it. A tag without criteria is refused.
- `--scope <scope>`: whom and what the rule made of his answer will hold for, written as in `decide`; only on a question to him. A question that names no card, tag or reference needs it: without it the question is refused, the scopes, areas and open tags are named and nothing is recorded. Open cards named here beside `--blocks` wait for the answer too; alone it does not say what waits, except about finished work. The scope stands with the question in `owner` and `show`.
- `--remark <address> --from <B>`: files the question for one remark on the pull request of batch `<B>` (`--from` names the batch). A remark is filed once, and a pull request holds one question to him at a time: while one filed from its remarks waits for his answer, another is refused.
- `--to lead|outside`: asks the lead, or someone outside the board. The five-part check does not apply. Only the console or a session beside the board carries a question to someone outside and records the reply; an agent never contacts anyone. Ask the lead about a matter the board, the code or a rule of the owner settles: a session beside the board does, and a worker's stuck card becomes one by itself. The watch sends each such question to the lead's thread as `decide`, and the console answers it with `answer`. The cards named in `--blocks` wait until then, unless `--meanwhile` lets them go. `--option "<a choice>"` here is a plain choice, with no `=> …` part. `--to outside` needs `--who`, which goes only with `outside`; its cards wait as with any question, and one that holds no card needs `--default` or `--nothing-waits`.
- `--default "<what happens meanwhile>"`: the default of a question to the lead or outside, as text: what the work that does not wait goes on with. It does not go with `--meanwhile`.

#### `answer`

His words for a question to him: then every form runs with `--words "<his exact words>"`, except where it reads words that are on the record already (`--at`). The console answers a question to the lead, and anyone records a reply from someone outside, without words; a worker or a reviewer never answers. Closes a question with the option picked and who answered. The owner's answer, given with his words, also records a rule: it reaches the scope `--scope` names, else the scope the question was asked with, and beside it everything the question was about that this scope does not reach: its cards, its tags and its references, each kind in a rule of its own, whether they waited or their work went on. With nothing named it is recorded `once`. Any other answer records no rule: the next brief of each of those cards, and `show` of the card and of the question, print the question with the answer.

```
minions answer <Q> --pick <n> --words "…" [--scope <s>]
minions answer <Q> --read <n>|rule --words "…" [--scope <s>] [--pick <n>|none]
minions answer <Q|O|card> --read <n>|rule|anew --at <moment> [--scope <s>] [--pick <n>|none]
minions answer <Q> "<text>" [--pick <n>|none] [--who "<who gave it>"]
minions answer <Q> "asked the owner: Q<m>" [--same-as <n>|none]
minions answer <Q> --pick <n>|none --words "…"
```

- `--read <n>|rule|anew`: how his own words read ([Recording his answers](<Recording his answers.md>) says when to take which). `<n>`: as that option, with its rule and its act. `rule`: as a rule in his exact words, on a question only; no act of an option is done. `anew`: on a text, a matter, a proposed requirement or a task of his that reads otherwise since he answered, which is then shown to him again. His words given with no option and no reading are only recorded: no rule, no act, and the cards go on waiting. On a question marked permanent and on a text that goes out his words are never read as an option or a rule, with `--at` or with `--words`: the refusal prints how to record his pick and how to ask him anew. Only words he wrote beside an option he picked are read there, as that option.
- `--at <moment>`: the moment of the words that are on the record, as `next` prints it. The reading takes the words from there, so it goes without `--words`. Another moment, or words that somebody has read already, is refused.
- `--pick <n>|none`: the option picked, or none of them. `none` with words of his goes beside `--read rule`; `--read <n>` names the option already. Beside `--read rule` on words he wrote with an option, any other option is refused; on words he wrote alone, the option you name is yours and stands in no rule of his. A question whose work went on (it had a default) takes no answer without it, from anyone; a default with no options is option 1. Any pick but the one the work went on with prints the command to file what must be undone and holds the batches built under it. His pick of option `<n>`: The text may then be left out and is the option's choice. If that option carries an act, the tool does the act with his words and says what it did and what it could not do; a refused act leaves the answer recorded: settle what the refusal names, then run `answer <Q> --pick <n> --words "…"` again with the same words, or run the act itself with them.
- `--who "<who gave it>"`: who answered a question to someone outside. It is required there and refused elsewhere.
- `--scope <s>`: whom the recorded rule reaches, written as in `decide`. Only on the owner's answer; refused on any other.
- `<Q> "asked the owner: Q<m>"`: the literal text `asked the owner:` and the number of an open question to him, such as `answer Q7 "asked the owner: Q9"`. On a question to the lead it passes the matter to him: nothing is answered yet, the cards wait on `Q<m>`, and work that went on with a choice of yours goes on until he answers `Q<m>`. Ask him first with `ask … --blocks <cards>`. When work went on, name with `--same-as` which of his options is that choice. The pass is refused when `Q<m>` is not an open question to him, or is put off until a card that would then wait for it. On a question about a doubted change to what protects it is refused: settle it with `doubt`, keeping the change or filing the card that restores what protected, and where his rules do not settle it, ask him a question of its own.
- `--same-as <n>|none`: only when passing a question on, and required then when work went on under it: which option of `Q<m>` means the same as the choice that work went on with, or `none`. Read what the two questions ask, not the words of the options: "yes" to one can be "no" to the other. His pick of that option keeps the work; anything else he says sends it back. The answer prints the two side by side: check them.
- `<Q> --pick <n>|none --words "…"`: on a question already answered whose answer left an act open (the tool said so when it recorded it), does the act of option `<n>`, or records that none is done. When no act is left, `<Q> --pick none` without words says that nothing else is left to do about the answer: nothing is missing for the tick, or nothing has to be undone. `next` stops asking for it. On an open question `--pick <n>` is the answer itself.

#### `say`

Whoever runs the program that shows the owner his list (`owner --json`) and brings his answer back; the console records an answer with `answer`. Records what he answered: the option he picked on a question (the rule it makes and what the option does), on a text to agree (`O3`: approve or drop it), on a matter or a proposed requirement (the card's number: take or approve it, put it away, drop it) or on a task of his own (done, not mine, take it), as one act: all of it stands, or nothing. On a shared record it is done once the remote has taken it, so `sync.push` has to be on. An agent of the board never calls it.

`minions say <Q|O|card> --print <print> [--pick <n>] [--words "…"] [--person "<who answered>" --at <moment>] --json`

- `--print <print>`: the `print` the thing had in `owner --json` when he saw it. When it reads otherwise now, nothing is recorded.
- `--pick <n>`: the option, counted from 1. Files and a signature are not taken yet.
- `--words "<his exact words>"`: what he said in his own words, beside the option or without one. They are recorded and nothing else is done: `read` in the answer is null until a lead has recorded how they read (`answer --read`), then the number of the option or the rules made of them. One of `--pick` and `--words` is there.
- `--person "<who answered>"` and `--at <moment>`: who answered and when, both or neither, such as `--at 2030-01-31T10:00:00Z`. Without them it is the git name of this clone and this moment. A moment that has not come yet is refused.
- Prints one line of JSON, whatever happens. Exit code 0 and `said`, the whole answer, when it is recorded. `said.ends`, on every kind of answer, is false when the thing still waits after it: a task he took, a card put away. Else `code`, `said` and `why`: `answered` (the answer that stands is in `said`, also when the shared record cannot travel now), `gone` (`instead`: the question that took its place), `changed` (`waits`: how it reads now), `no-network` (nothing is recorded, call again later), `unsure` (call again: it says what stands), `stopped` (nothing is recorded and calling again does not help, as when the host lets this clone read and not push: read `why`) or `bad-call`.

#### `people`

Anyone looks at the list. Adding a key, comparing its digits and ending it are for whoever runs the program that people sign with, and for the console on the person's word; an agent of the board is refused. The list is `.minions/people.json`, a file of the repository the board lies in and no part of the record. It is read as it is committed on the branch that repository takes changes on.

`minions people` · `minions people add --file <file>` · `minions people digits "<person>" "<the 20 digits>"` · `minions people end <key> --signed <file> | --words "…"`

- Without more: it first brings the newest list, waiting 5 s at most and asking nobody for a password (with `--json`, `fetched_at` says when it was last brought), then shows each person with their keys, whether each counts on this computer, and why not: `waits-for-digits`, `ended`, or the word of the check. When the list cannot be brought it shows the last one this computer knows and says so in a line (`fetched` false and `why` with `--json`). Where the history of the list is not all there, as in a clone cut short or after a move to another repository or folder, a key vouched for by one that has ended reads `unknown-key`, and `people` names the way out.
- `--file <file>`, with `add`: the file holds `{ "person", "entry" }`, the entry as the page made it. One that carries `vouched` counts at once when a key of that person that counts here signed it. Any other is a first key and waits for its digits on each computer. A new address is the same entry added again.
- `digits "<person>" "<the 20 digits>"`: the digits the person reads from their own page, never ones you worked out or took from the list. The key they fit counts on this computer from then on. `digits-differ`: nothing changes.
- `--signed <file>`, with `end`: the end the person signed with a key that counts. The last key that counts does not end so (`last-key`).
- `--words "…"`, with `end`: the person's exact words, when there is no finger for it, as with a lost phone. This also ends the last key. An ended key never comes back; a new one is made. When a revert or a change by hand put one back or took it out of the file, it stays ended and `people` says so: tell the person, and look who did it.
- An id that begins with `--` goes last, after a `--` of its own.
- The answer says how the change goes in: straight to the branch, or on a branch of its own where the repository takes pull requests. Open that pull request; until it is taken in, a new key does not count and an ended one goes on counting.
- A repository that anybody can read is refused, for the list holds a person's words, addresses and the names of computers.
- `--json`: what it prints, as one line. A refusal is exit code 1 with `code`, the one word, and `why`; nothing is written then. `no-network`: call again later. `unsure`: the change was sent and no answer came, so call again. `stopped`: calling again does not help, read `why`.

#### `withdraw`

His words. Withdraws an open question to the owner that he says nothing needs any more, with the reason: it leaves his list, the cards it held are free of it and a later answer is refused. Nothing is answered and no decision of his is recorded. The session that leads the board records it; no agent of the board does, and the engine does not either: a question about open work stays on his list even when its cards stand under an agreed requirement or an earlier decision of his is close to it.

`minions withdraw <Q> --why "<why nothing needs his answer>" --words "…"`

- `--why`: the reason, in words a stranger can read on `show`. Required.
- A question that is answered, already withdrawn, or asked to the lead or to someone outside is refused.
- A withdrawal stays: reopening a card it held does not bring the question back.

#### `later`

His words (`--words "<his exact words>"`). Puts off an item that waits on him (a tick or an idea has no later and stays listed): a question, a pull request waiting for his merge (`B<n>`), a task of his own (its card number), a proposed pruning (`X<n>`) or, though the usage line leaves it out, a change that waits on him (`C<n>`: the lift of a pruning, or another change of what he gets). The item leaves what waits on him, but what it holds stays held. The latest word on an item wins.

`minions later <Q|B|card|X|C> [--until <a date, a card or a tag> | --back] --words "…"`

- `--until <a date, a card or a tag>`: the item stays away until that date, until that card is done or dropped, or until every card of that tag is. With nothing named, it is back the next day.
- `--back`: brings the item back at once.
- It is refused for an item that waits on him with nothing, and for a condition that waits for the item's own card (such as `later 12 --until 12`).

#### `finding`

Console. Ends a confirmed finding that is itself wrong, or wanted no more, so that it holds no work any longer: on every batch it stands on and on its card. The console ends one within the owner's rules, the board's and the general ones of the person it runs for; where they do not settle whether it is wrong or still wanted, or two settle it differently, it asks him. The command that showed it is retired when it was filed for this finding alone. The end stays on the finding with who and why (`show V<n>`). A finding that has ended already is refused. When you are not sure, open a review of it instead: `review <B> --finding <V>.<n>`.

```
minions finding <V>.<n> --end --note "<why>" [--words "<his exact words>"]
```

- `<V>.<n>`: the review and the place of the finding in its verdict, as the answer that sent the batch back names it (`V12.1`).
- `--end`: ends it.
- `--note "<why>"`: one line, kept on the finding, and said in the answer of the landing, in `show` of the batch and the card, and on the list he reads at the release.
- `--words "<his exact words>"`: needed when the finding says the work breaks his own words: a boundary or a rule of his, or a criterion he agreed. Without them it is refused there.

#### `drift`

Console. Settles a drift entry of a review's verdict: work that went beyond what was asked. It ends in one of the four ways below, and none of them leaves the work as it is on the lead's own say. No agent is raised for it: the watch sends it to the lead's thread as `decide`, with this command and a question in the reviewer's words for when it is his. A refusal records nothing.

```
minions drift <V> <entry> --criterion <requirement>.<n>|--card <n>|--asked <Q>|--words "<his exact words>" --note "<what you decided and why>"
```

- `<V> <entry>`: the review and the number of its drift entry, as `show V<n>` and the watch name it (`V12 drift 1`).
- `--note "<what you decided and why>"`: one line.
- `--criterion <requirement>.<n>`: the agreed criterion that asks for the work.
- `--words "<his exact words>"`: his words that keep it.
- `--card <n>`: the card filed for the fix after the verdict.
- `--asked <Q>`: the question you put to the owner, when the drift goes against his words or no rule of his settles it. A question to anyone else is refused.

#### `doubt`

Console, with no words of his. Settles a reviewer's doubt about a change to what protects, which the reviewer would not clear. No agent is raised for it: the watch sends it to the lead's thread as `decide`, with this command. The lead settles it within the owner's rules. The entry itself is never handed to him: where his rules do not settle it, ask him a question of its own (`ask`) and settle by his answer. The flag stays open until it is settled. A refusal records nothing.

```
minions doubt <V> <entry> --keep|--card <n> --note "<what you decided and why>"
```

- `<V> <entry>`: the review and the number of its doubt among its flags (`V12 doubt 2`).
- `--note "<what you decided and why>"`: one line.
- `--keep`: the change stays, and the flag clears for what the reviewer doubted.
- `--card <n>`: the card filed after the verdict that restores what protected; the flag clears the same way.
- `--asked <Q>` is refused.

#### `change`

Console; his words to apply a change that alters what he gets. In the forms below, "the session" is the console or a session beside the board that filed the change. What a change is: Change and pruning, in the core's model. Use `change` to list, show, agree, account for, apply or drop the changes that wait.

```
minions change [list] [--all]
minions change show <C>
minions change apply <C> --words "…"
minions change agree <C> --words "…"
minions change drop <C> --why "…"
```

- `change` and `change list`: list the changes that wait, each with its counts of what it touches: requirements, cards in work, checks and other things. `--all` adds the applied and dropped ones. A change, as it is proposed and in `show C<n>`, lists its candidates found with no model: the agreed requirements under the text it changes, those naming the same commands, settings or screens, the changes on their way to the same criterion and the owner's rules that reach it. With a decision model on, each gets one pick: the same, contradicts, narrows or unrelated. None of this links or applies anything.
- `change show <C>`: reads one change back, whether it waits, is applied or is dropped. It prints the text the change proposes as a difference from the text in force (a change already in force is read against the text it stood on), the words it came from, every card it touches by number and title, and, for each card under the requirement it edits, whether the change touches it. `--json` gives the same parts as fields. It changes nothing.
- `change account <C> <requirement, D<n> or C<n>>… --as changed|narrowed|retired|untouched [--why "…"]`: answers what the change does to each candidate, `--as` naming what: `changed`, `narrowed` or `retired` only where another change does that to it, `untouched` with `--why`, and one reason may answer a group. Nothing is agreed while a candidate stands unanswered: `change agree`, `change apply` and `accept` of a requirement the change brings are refused. A change filed with his words while its account is open is agreed by the write that answers its last candidate. `show <C>` lists the account.
- `change apply <C> --words "…"`: applies it with his words; without them it is refused to anyone. The answer names what it touched and each requirement it made stale.
- `change agree <C> --words "…"`: his yes to a change that travels with cards; it comes into force by itself, as Changing what is agreed, in [Keeping the requirements](<Keeping the requirements.md>), says, which also covers its parts (`--in C<n>`), `--onto` and dropping its cards.
- `change drop <C> --why "…"`: his words drop it, or the one who proposed it while he has not agreed it, and the earlier text holds. `--why` is not needed with his words.
- He sees each change as one item: what the product promises today, what it will promise, what else the change alters, and the cards under it.
- A worker or a reviewer proposes changes and never applies one. An edit whose requirement changed since it was proposed is refused: drop it and propose it again on the current text. An applied or dropped change is refused either way.

#### `form`

His words. Marks a requirement as being about the form of the code, so that it gives no line in the release note, or takes the mark off. A release names the requirements it left out, so he sees what the mark holds back; `show` of a marked requirement says it gets no line.

```
minions form <requirement> [--off] --words "…"
```

- `--off`: takes the mark off, so the requirement gives its line again.
- An agent of the board and the console are refused it: nothing is recorded without his words.

#### `retire`

Console, or anyone who files a change; the yes on the change agrees it. Retires an agreed requirement as a part of a change that travels with cards. When the change comes into force the requirement promises nothing, nobody judges work against it, and it stays in the record pointing at the change that retired it and at the requirements that replace it.

`minions retire <requirement> --in C<n> [--into <requirement>]… [--place <card>:<requirement>]…`

- `--in C<n>`: the change on its way that retires it. A change he agreed takes the part only with his words.
- `--into <requirement>`: a requirement that carries it on. Two or more make a split; several requirements retired into one make a merge. Each is agreed already or brought by the same change.
- `--place <card>:<requirement>`: puts a card still to land under the old requirement under one that replaces it, when the change comes into force. With one requirement in `--into`, every such card goes under it. With two or more, or with none, the call is refused while a card still to land has no place, and so is `change agree`. Calling `retire` again on the same requirement adds places.
- The tests named on a criterion of the old requirement go with the criterion to the requirement that carries it word for word. The answer says which tests go where, and which stay with the old requirement because nothing carries their criterion.

#### `prune`

Console proposes; his words put a pruning in force. The requirement tree and its branches are in [Keeping the requirements](<Keeping the requirements.md>). A pruning is a recorded statement that something is out of a branch, either one situation or the whole branch. Without his words `prune` files a proposal `X<n>` that prunes nothing and waits on him.

```
minions prune <card or tag> "<what is out>" [--branch] --why "…" [--group <name>] [--until <a date, a card, a tag or words>] [--words "…"]
minions prune <card or tag> "<what is out>" [--branch] --why "…" [--until <a date, a card, a tag or words>] --in C<n>
minions prune <X>… --words "…"
minions prune --group <name> --words "…"
minions prune drop <X> --why "…" [--words "…"]
minions prune lift <X> [--why "…"] --words "…"
```

- `<card or tag> "<what is out>"`: the branch and the sentence that says what is out. The pruning reaches that card or tag and everything under it, including cards filed under it later.
- Without `--branch`, one situation is out: the branch stays agreed and at work, the sentence goes into the brief of every worker and reviewer it reaches, and a finding that names it closes under it and is counted.
- `--branch`: the whole branch is out. Its requirements are `pruned`, its cards not in work are held, and a proposed requirement under it is closed there.
- `--why "…"`: the reason. Required.
- `--group <name>`: files the proposal into a group, so that one act of his puts every proposal of the group in force.
- `--until <a date, a card, a tag or words>`: the pruning ends on that date, when that card is done, or when that tag closes. Words that name none of these are only shown, and only his words end the pruning.
- `--words "…"` on the filing form: his words put it in force at once, instead of a proposal.
- `--in C<n>` on the filing form: files the pruning as a part of the change `C<n>` on its way. It prunes nothing until that change comes into force, and it is never put in force alone: `prune <X> --words "…"` is refused for it. Dropping the change drops it.
- `prune <X>… --words "…"`: puts the named proposals in force as one act of his. Nothing else may be put in the call.
- `prune --group <name> --words "…"`: puts every proposal of the group in force as one act. It is refused for an empty group or an unknown name.
- `prune drop <X> --why "…" [--words "…"]`: drops a proposal. His words drop it, or the one that proposed it; anyone else is refused, the session that leads the board too.
- `prune lift <X> [--why "…"] --words "…"`: lifts a pruning in force. His words only. Without his words a lift is a change that waits for him, or is refused when nothing stands under the branch.

#### `requirements`

Anyone reads; the console imports. Prints the requirement tree, lists what is agreed and not delivered, or moves the requirements to and from files. A requirement is `proposed`, `agreed`, `stale` (Stale, in the core's model), `delivered` or `pruned`. A matter is no requirement: the tree does not count it, and it stands outside.

```
minions requirements [<card or tag>]
minions requirements --undelivered [<card or tag>]
minions requirements --unreasoned [<card or tag>]
minions requirements export <folder>
minions requirements import <folder> [--dry] [--words "…"]
```

- `[<card or tag>]`: with no argument, the whole tree; with one, that card or tag and what hangs under it. A proposed requirement reads `proposed, waits for the owner`. Below the tree, the proposed requirements are listed by branch (the requirement right under the top of their line), each branch with the one `accept … --words "…"` that agrees all of it with his one answer. `--json` gives the tree, and the branches under `waiting`.
- `--undelivered`: lists each agreed or stale requirement that is not delivered, where it hangs, and the cards cut from it with their columns, or that none is cut yet. Proposed, delivered and pruned ones are left out. `--json` gives the list.
- `--unreasoned`: lists, for the lead, each agreed requirement with nothing behind its yes in the record: no source line it quotes, no sentence of the owner's, no question he answered with that yes, and not written by the session from what the product already does. It reads "no reason recorded" in `show`; the lead's brief says how the reason is looked for, and the owner is asked nothing. `--json` gives the list.
- `export <folder>`: writes one Markdown file per requirement that is not dropped, named `<number> <title>.md`, and the open cards that hang under them into a folder `Open cards` inside it. Each file names the board it came from. The file of a card that names the criteria it brings the code to holds them as `brings` and no text. A file of the folder that names a requirement or card under another name is removed.
- `import <folder> [--dry]`: reads the files of this board's own export and files what differs from the board through the commands that file it by hand. A changed agreed requirement becomes a change that waits for him. A new file becomes a proposed requirement in Ideas. It agrees nothing and drops nothing, and `--words` is refused. A file it cannot settle is named with its line, and nothing is recorded.
- `import <folder> [--dry] --words "…"`: when the files are another board's export, moves its requirements and open cards here, under this board's numbers with the links between them, in the stage they had there: agreed stays agreed and a card in Ready or in work comes into Ready, a proposed one stays proposed, an idea stays an idea, a parked one stays parked, and his own task stays his. A requirement whose text waited for a change, or that was pruned there, arrives proposed; the pruning stays on the old board. The move needs his words; `--dry` lists what would move and needs none. Files from more than one board are refused, and files moved before are left as they are. The quotes come along, but this board tells of a changed source line only once it has its own copy (`source`).
- `--dry`: lists what the import would file and records nothing.

#### `source`

Console, or a session beside the board. Keeps a dated copy of the text of a source from outside, such as a ticket or a comment, and relates sources to each other. The tool reads no outside system; the session brings the text. A source is named `<system>:<key>`, such as `jira:ABC-12`.

```
minions source <system>:<key> --file <path>|- [--day <YYYY-MM-DD>]
minions source <system>:<key>[#<lines>] --overrides <system>:<key>#<lines>…
minions source <system>:<key> --under <system>:<key>
minions source words --file <path>|- [--day <YYYY-MM-DD>]
```

- `--file <path>|-`: reads the text from the file, or from standard input with `-`. The answer gives the line counts and names each requirement the new copy makes stale.
- `--day <YYYY-MM-DD>`: the day the text was copied. Today by default; a later day is refused.
- `words`: keeps a message of the owner that asks for something as a source of its own, `words:<day>.<n>`. Each of its lines then ends as a change or a requirement, a rule, a pruning or context, by `quote`, and sorting them so asks him nothing unless a line can be read two ways. A bare yes, a pick or a "go on" is context: it makes no entry and records nothing.
- `--overrides <system>:<key>#<lines>`: the lines of this source override those lines of another. It makes no copy. Naming a pair again replaces it. A source cannot override itself, and the other source must have a copy. `#none` takes the overrides off.
- `--under <system>:<key>`: stands the source under another, such as a comment under its ticket, with its own copy and day. `--under none` takes it off. A source never stands under itself.
- To read a copy back, line by line with the state of each line, use `minions show source <system>:<key>`.

#### `quote`

Console, or a session beside the board. Ties a requirement, a card, a change, a rule or a pruning to the lines of the newest copy of a source it rests on. Lines are written as `3`, `3-5` or `2,7-9`. Quoting the same source again replaces the quote. Lines past the copy, lines without words and a source with no copy are refused. A quote whose line the newest copy no longer holds makes the requirement stale.

```
minions quote <card or X> <system>:<key>#<lines>…
minions quote <card>.<point> <system>:<key>#<lines>…
minions quote context <system>:<key>#<lines>…
```

- `<card or X> <system>:<key>#<lines>…`: quotes lines for a whole card, requirement, change (`C<n>`), rule (`D<n>`) or pruning (`X<n>`). `#none` takes the quote off. A change or a rule not in force yet leaves the line proposed.
- `<card>.<point> <system>:<key>#<lines>…`: quotes lines for one numbered criterion of a card, such as `minions quote 12.2 jira:ABC-12#5`. It replaces what that point quoted of the source. `#none` takes it off. A point past the card's criteria, and a point of a pruning, are refused.
- `context <system>:<key>#<lines>…`: marks lines that ask for nothing. They count neither as quoted nor as not decomposed yet. A new mark adds to the lines already marked, `#none` takes every mark of the source off, and a quoted line is refused.

#### `sift`

Console, or a session beside the board. Asks the decision model, when the owner turned it on. On a question to him it reads by itself how the question is written, as a stranger reads it. Its other answers are never proof: they create, close, move and change nothing, and the lead or the owner acts on them with the commands they already have. With the model off the command is refused and prints how to turn it on.

```
minions sift <requirement>
minions sift C<n> | <system>:<key>
```

- `sift <requirement>`: reads each file of the requirement's places in code against its criteria, whoever proposed it. For each criterion it says where it may be broken, or in how many of the files read it is held. The whole command runs within `sift.timeout`; when that runs out the answer says it read only in part, how many files it read and how many it did not for lack of time.
- A card that is no requirement is refused: the refusal names the requirements the card brings the code to and the command that reads the first.
- `sift C<n>`: asks again, for each of the likeliest criteria and rules of the owner the change may meet, whether it says the same, contradicts, narrows or is unrelated.
- `sift <system>:<key>`: asks under which requirement each line of the source that is not decomposed yet belongs.

### Work

#### `dispatch`

Console. Opens a batch of ready cards and prints the prompt that raises its worker. The tool does not refuse it while the engine is on, but then the engine dispatches by itself: dispatch by hand only while it is off, or with `--carrier` for a batch your own helper carries (the engine leaves it to that helper).

`minions dispatch <cards> [--worker <name>] [--model "<text>"] [--here | --bring] [--carrier <thread id or label>] [--force]`

- `<cards>`: the cards of the batch. All must be ready, shaped (with at least one criterion or probe), not blocked and of one repository. Blocked means waiting: on an `--after` card not done, on an open question that holds it (`--blocks`), on a requirement it came from that changed or is stale, on a pruning that covers it, on the release (a probe reads `CHANGELOG.md`), on an agreed requirement behind it on a board that changes a product (`no agreed requirement behind it`, whoever accepted it), or, with the decision model on, on that model's reading of it as promising beyond or against its requirement. A card in Ready that has no reading for its texts as they stand is read at dispatch, one call; the engine's hand-out reads it the same way and passes over a card it holds. A card outside the engine's tags is dispatched all the same, and the answer says so.
- `--worker <name>`: the worker's name. Default `w<no>`.
- `--model "<text>"`: the model to record for the worker. Without it the output says which table line gives it, or that the choice is yours.
- `--here`: no branch and no worktree; the work happens in the target checkout, from its current HEAD. The prompt raises a separate agent, as without it: the console carries no card itself.
- `--bring`: no branch and no worktree of the tool's. The worker works in a checkout its platform made (such as a T3 thread) and the first `minions brief` there adopts it.
- `--carrier <thread id or label>`: who carries the batch by hand. The engine leaves the batch to that carrier.
- `--force`: opens the batch although an open batch already holds the area, and past `wip`, `pr.depth` and the review debt limit (an area's debt over twice `checkpoint.cards` or `checkpoint.lines`). Use it only when you know the two batches touch different files; never only to get past a limit: wait, or raise `wip` yourself (a free setting), or ask him to change `pr.depth` or the checkpoint settings.

Common refusals and the next move:

- A card is still an idea: it must be accepted first (the refusal names the move; accepting is his words).
- A card is blocked: finish the `--after` card, have the question answered, wait for the change to come into force, have the stale requirement agreed again, rewritten or pruned (Pruned and stale, in Keeping the requirements), ask him to lift the pruning, or wait for the release.
- An open batch holds the area: wait for it, or use `--force`.
- `no checkout of <name> here`: run `minions repo add <name> <its folder>`. The card stays in Ready.
- `card <n> waits for the release`: a probe reads `CHANGELOG.md`, so a batch may not edit it. Wait for `minions release`.
- `card <n> has no agreed requirement behind it`: put it under the requirement it builds or keeps (`edit <card> --from <requirement>`), or bring the requirement or change it needs with it for his one yes. The card stays in Ready.
- `card <n> promises what requirement <r> does not, as the decision model reads it`: edit the card so it promises only what the requirement says (the edit asks the model again), or bring the change the requirement needs with it (`edit <requirement> --add-c "…" --with <card>`) for his one yes. With no answer from the model the card waits, and the next dispatch or round asks again.
- `<name> keeps its landings on one machine (deliver local)`: the machines of a shared board would not get the work. Ask him which way it goes, and set it with his words: `set deliver.<name> push` or `set deliver.<name> pr`. The card stays in Ready.
- `<remote>/<branch> … does not hold <n> landed cards` (`deliver push` or `pr`): cards landed that the branch at the remote does not have, so nothing starts from it. Run the command the refusal prints; when it says that commits no card brought go along, ask whoever made them first. For a card that landed on another machine, the push is made there. `set deliver` prints the same at once.
- `<remote> answers and has no branch <branch>`: run the printed push, which makes it, or have him name another target.
- `<checkout> holds <n> commits <remote>/<branch> lacks` with `--here` and `deliver push`: the landing would push them. Work in a checkout of its own, or keep them on a branch apart as the refusal says.
- `git could not fetch <branch> from <remote>` on a shared board: make the remote reachable, then dispatch again.
- With `deliver pr`, cards of more than one request (cards under different outside references): dispatch them apart, as the refusal's `do:` line says.
- A stack (batches whose pull requests each stand on the one below) deeper than `pr.depth`: wait for the pull request below to land.

A probe that already passes, or fails for another reason than its fault, is reported but does not refuse the dispatch.

#### `brief`

Raised agent. Prints the whole task of one batch's worker or one review's reviewer. Run it first, as the spawn prompt says.

`minions brief <B|V> [--code <code>] [--raised]`

- `<B|V>`: the batch or review.
- `--code <code>`: the reviewer's one-time code from the review's prompt. Without it, `MINIONS_REVIEW_CODE` is read.
- `--raised`: the engine puts it in the prompt of an agent it starts in another program's session (`runner.<role>.session remote`); it marks that checkout as an agent's. Never add it yourself.

The first `brief` run inside a checkout the platform made takes that checkout for a batch opened with `--bring`. A checkout that does not fit is refused with the reason.

#### `run`

Worker, reviewer. Runs a check in the current checkout through the shell and records its output as proof. It prints `R12 fast green` or `R12 fast RED (exit 1)`, then the tail on red.

`minions run <check> [--cmd "<command>" | --test "<name>"…] [--detach] [--not-covered "<text>"]`

- `<check>`: the name of a configured check. Run on the target, it runs in a folder of its own at the commit checked out there: uncommitted files and installed packages are no part of it, and it leaves nothing in the checkout. A check that `checks.<name>.ci` marks runs on the CI after a landing: an agent's run of it executes nothing and prints its last result and the CI's last state; only the console runs it here.
- `--cmd "<command>"`: runs the given command under that name. The name must not be a configured check. The run is ad hoc: recorded, but it satisfies no criterion.
- `--test "<name>"`: runs only the named tests through the check's `only` command. Give it once per test. It is not a run of the whole check, so it meets no criterion that asks for the check and files no defect when red. A check without an `only` command refuses it.
- `--detach`: starts the command in the background and returns at once. A later command records its end. A detached run whose process is gone is recorded as lost.
- `--not-covered "<text>"`: keeps what the run does not show on the run's record.

#### `use`

Anyone, from any folder: a worker or a reviewer whose card needs a resource, the owner in his own terminal, a script. Runs one command that loads a resource the machine names (`hub resource`), such as a GPU, and holds the resource only while that command runs. It records nothing on a board and needs none.

`minions use <resource> -- <command> [<argument>…]`

- `<resource>`: a resource of this machine. A name the machine does not have is refused, and nothing runs. Every machine has `suites`, the line of full test suites (`hub suites`).
- `-- <command> [<argument>…]`: the command, with its own arguments and flags, run with the caller's input, output and folder. `use` ends with its exit code.
- While another command uses the resource, it waits and says once, on standard error, what uses it and how many commands wait ahead. Waiting commands run one at a time, in the order they came, from any board of the machine or from none. The resource is free again when the command ends, also when the process of `use` is killed: the next waiting command then starts at its next look.
- Each waiting or running `use` writes a beat into the machine's table every 10 seconds. An entry whose beat stood still for 60 seconds, counted only while the looker itself ran, is taken over, as after a restart of the machine. A waiting `use` never ends because other commands keep the table busy: it looks again.
- Inside itself: the command inherits `MINIONS_RESOURCE`, the names of the resources it holds, with commas between them. A command under a use that calls `use` of the same resource again runs at once, as part of that use; `use` of another resource inside it is refused, since two commands that take two resources in opposite order would wait for each other for good. A full test suite holds `suites`: started under a `use` of another resource it still takes its place among the suites, and a `use` of a resource not held yet is refused inside it.
- Told to stop (Ctrl+C, SIGTERM), it ends its command and what the command started, then frees the resource.
- Run in a batch's checkout, it names the board and the batch in the table; elsewhere, the folder. `hub resource` alone shows what uses each resource and what waits. The table is `resources.json` in the user's own Minions folder.
- In a checkout with a dev container, it wraps the command that enters the container: `minions use gpu -- devcontainer exec --workspace-folder <checkout> <command>`.
- A resource that names a keeper (`hub resource <name> --keeper`) is queued at that machine's hub: `use` asks it every 2 seconds while it waits and every 10 while its command runs, and names the machine of whatever uses the resource there. When the keeper does not answer, refuses the key, or names no such resource, `use` says so in one line that names the cause, and then the resource's setting decides: `run` takes its place in this machine's own queue and runs the command, `wait` waits until the keeper lets it in. A keeper that stops answering while the command runs changes nothing for it; one that answers that the place went to the next command is told once, and the command goes on.

#### `report`

Worker, or the visit of a batch under a pull request after it fixed a red gate. Hands the batch in. A refusal records nothing and names its cause and the fix (uncommitted changes, a field missing or malformed, a test not accounted for, a `[run]` criterion whose tests are not named): fix the report or the checkout and report again. Then it runs the probes of the batch's cards and answers one of three ways (After a worker's report, in Driving by hand). A `stuck` card turns into a question to the lead, and the batch waits for the answer (Driving by hand).

`minions report <B> [-|--file <path>]`
`minions report <B> --done all [--note "…"]`

- `<B>`: the batch. The report is taken only from the batch's worktree.
- `-`: reads the report JSON from standard input.
- `--file <path>`: reads the report JSON from that file. With neither, it is read from the inbox, the file the brief names (`.minions/local/inbox/<B>.json`), which is removed once read.
- `--done all`: the short form. Every card of the batch is reported done.
- `--note "…"`: with `--done all`, a note on the report.

The JSON, which the worker's brief describes in full: `cards` (each `done` with its `proof`, or `stuck` with the question; a `changelog` line for a card is refused), `landing_message` (the message of the commit that lands the work, by the repository's own rules), `not_covered` (what the proof does not show), `test_rewrites` (tests rewritten because a card changed what they assert), `probe_twins` and `withdraw_twins` (probes brought in place of probes the cards change, or taken back), `disputes` (confirmed findings that are themselves wrong, each with why), `found` (what the worker found outside its cards: on a board with a requirement tree each entry names an agreed criterion the code breaks, `under`, with one of `test` (a result that fails), `cmd` (a command that fails now) or `seen` (what was seen, on a [see] criterion), or proposes a requirement with `title`, `plain` and `criteria`) and `exhibits` (files to attach). A `notes` field is not read, and the report says so. A refused report records nothing.

#### `land`

Console. Lands a batch whose checks are green. The tool does it itself after a report when `land.auto` is on, so by hand it is for a batch that waits. It merges the batch's reported tip into the target in the batch's worktree, runs there the landing checks, the probes of its cards and the named results that showed the findings it was sent back for, and moves the target only when all are green. A conflict or a red check sends the batch back to its worker; conflict markers send it back and hold it for the console (`takeover`, or his `fine`). One landing runs in a repository at a time: asked for while another runs, it ends at once with `lands next`, and the running one lands it, together with every other batch asked for meanwhile under one check, one at a time when that check is red. The landing a report or a verdict starts goes the same way. With `deliver push` it checks on the fetched target and pushes the landing onto its branch, never by force; when other machines move the branch three times meanwhile, the batch waits for the next round. A batch whose landing would push commits that are not its work goes back with those commits named and the commands that keep them on a branch apart. With `deliver pr` it moves nothing: before a pull request is recorded it runs the landing check against the fetched target, which gives the reported tip the green check `pr` needs; after the merge it finds the batch's work in the fetched target and records the landing.

`minions land <B> [--commit <commit>]`
`minions land --here <cards> [--since <commit>]`

- `<B>`: the batch to land. It is refused when it is not reported or a required review has not passed; the refusal names the move.
- `--commit <commit>`: with `deliver pr`, names the commit that brought the work after a squash or a rebase. It must hold the batch's change.
- `--here <cards>`: attaches work that already sits on the target to these cards, records that its commits serve them, and lands it at once.
- `--since <commit>`: with `--here`, the base of that work. Default: the newest commit the board knows, the last landing or else the `init` commit. With `deliver push` it is needed when the checkout holds more than one commit the remote lacks, so that nobody's own commits are pushed; `<remote>/<branch>` says all of them are this work.

#### `done`

Console, or the carrier of a carried card. Declares cards done when they leave no commit in a repository. The card still follows its criteria: `[run]` criteria need a run and `[see]` criteria need someone else's `see`. A matter with no criterion closes this way after its report: read what it handed in first. No agent closes one.

`minions done <cards> --note "…"`

- `<cards>`: the cards to close.
- `--note "…"`: what was done and why no commit holds it.

#### `carry`

Console. Shows a card in Ready worked outside a batch, such as by a child thread, as in work. The card stands in Doing, no batch takes it, and `dispatch` refuses it until `done` or `--off`. A card not in Ready, in a batch, a requirement (cut a task from it and carry that) or his own task is refused.

`minions carry <card> --carrier "<thread or agent>" --progress <path>`
`minions carry <card> --off --why "…" [--words "…"]`

- `--carrier "<thread or agent>"`: who works the card. Carrying again names a new carrier or file.
- `--progress <path>`: the file where the carrier writes its progress, kept as an absolute path.
- `--off`: puts the card back in Ready. A card carried on another machine takes his words too (see `cancel`).
- `--why "…"`: the reason for `--off`.

#### `takeover`

Console. Hands a batch to a fresh worker, who continues in the same worktree. Use it when a worker is stuck, gone, or left conflict markers, or when `rounds` are used up. It prints a spawn prompt when the engine is off or `--hand` is given; with the engine on and no `--hand`, the engine starts the worker on its next round.

`minions takeover <B> [--worker <name>] [--model "<text>"] [--hand [--carrier <thread id or label>]] --why "…"`

- `<B>`: the batch.
- `--worker <name>`: the new worker's name.
- `--model "<text>"`: the model to record for the new worker.
- `--hand`: a helper this session raises carries the batch, and the tool prints its prompt, even with the engine on; the engine starts no worker on it.
- `--carrier <thread id or label>`: with `--hand`, who carries it.
- `--why "…"`: the reason. Required. `show <B>` prints it beside the new worker's name, every takeover in order.

After `takeovers` takeovers (default 2) it is refused, also with `--hand`, and prints the question to ask him: drop the cards, or allow more tries, which is `minions set takeovers <n> --words "<his words>"` and then `takeover` again. Meanwhile `cancel` is the other way out.

#### `cancel`

Console. Closes a batch without landing it. Its cards go back to Ready and a running engine may take them again at once. The worktree and branch are removed, and commits beyond the base are kept under a ref the answer names. A worktree with uncommitted changes stays, named in the answer: look at what it holds, then remove it yourself or file what is worth keeping. An agent whose thread still works is not stopped (Minions cannot stop a T3 thread): stop the thread in T3, then run `minions tidy`.

`minions cancel <B> --why "…"`
`minions cancel <card> --why "…" [--words "…"]`

- `<B>`: the batch.
- `<card>`: a card in work, which names its batch. On a shared board a card that another machine holds is named only so, and freeing it takes his words: the refusal says who holds it on which machine and since when. The whole batch is freed, and the work on that machine is not used: the next batch starts from the target. When that work had reached the target before, its landing is recorded all the same and finishes the card. Ask for the words only when a person ordered it, never because a card has stood for long. `drop`, `defer`, `done` and `carry --off` of such a card take his words the same way and free it in the same act.
- `--why "…"`: the reason. Required. `show <B>` prints it, also after the batch is gone from the lists.

#### `revert`

Console. Takes a landed batch back out of the target. It makes the revert commit, runs the landing checks and probes on it, then moves the target, with `deliver push` on the remote; when that push gets no answer, run the same `revert <B>` again: it looks whether it went in first. The batch's cards go back to Ready. A batch that brought no commit is reverted in the record only. With `deliver pr` it moves nothing: the revert waits on a branch for a pull request.

`minions revert <B> --why "…" [--message "…"] [--commit <commit>]`
`minions revert <B> --closed --why "…"`

- `<B>`: the batch.
- `--why "…"`: the reason, kept in the record. Required.
- `--message "…"`: the revert commit's message, written by the repository's own rules. Without it the commit gets git's own message for a revert.
- `--commit <commit>`: with `deliver pr`, after a squash or a rebase, names the commit that brought the revert into the target.
- `--closed`: with `deliver pr`, the revert's pull request was closed. It forgets the waiting revert and deletes its branch.

A revert whose landing checks are red is refused and moves nothing: read the run (`minions log R<n>`) and file what must be fixed first. A held check is one that did not run (its command could not start, or it hit its time limit twice): settle that, then run the revert again.

#### `ended`

Console. Records what a helper's platform printed when it ended without the tool's last line. If the text is a credit or usage-limit message, the tool records a limit end that counts as no attempt, and you raise no new agent until the next try is due. Anything else is recorded nowhere: leave the batch to `next`, which offers a takeover once it is stale (while the engine is off, `takeover` it at once).

`minions ended <B|V> --said "<what its platform printed last>"`

- `<B|V>`: the batch or review the helper worked.
- `--said "<…>"`: the last text the platform printed, verbatim.

#### `keep`

Console. Keeps the branch of a finished batch that the tool would otherwise remove, such as the branch of a show (a card filed with `--result show`) after its cards are done or dropped. Use it when he wants that branch kept to look at or build on.

`minions keep <B>`

- `<B>`: the batch whose branch is kept.

#### `pr`

Worker, visit; the console too for `--closed`, `--look` and `--wake`. With `deliver pr`, records a batch's pull request and what a look at it found. A batch with a recorded pull request waits for its merge, not for a living agent.

```
minions pr <B> <address> [--base <branch>]
minions pr <B> --closed --why "…"
minions pr <B> --seen --gates green|red|pending [--remark <address>]… --mergeable yes|no [--note "…"]
minions pr <B> --look
minions pr <B> --wake [--why "…"]
```

- `<address> [--base <branch>]`: records the pull request, one word kept as given. `--base` is the branch it goes into: the target, or the branch of the batch it stands on. Any other base is refused. It is refused on a batch with no green check at its reported tip: the worker reports first, and its report runs the check (the console may run it again with `minions land B<n>`); then record the pull request.
- `--closed --why "…"`: the pull request was closed. The batch goes back to its worker and spends an attempt, and the address is forgotten. Record a new one once the batch is green again.
- `--seen`: records what a visit saw. It is refused for a batch with no pull request waiting.
- `--gates green|red|pending`: the state of the pull request's checks.
- `--remark <address>`: one remark not resolved yet, by its address. Give it once per remark.
- `--mergeable yes|no`: whether the forge says it can be merged.
- `--note "…"`: a note on the look.
- `--look`: runs the `pr.status` command by hand and records what it prints. Without `pr.status` it is refused: a visit then looks with its own means and records with `--seen`, or ask him to set `pr.status`.
- `--wake`: asks for a visit now, such as after a platform event.
- `--why "…"`: the reason, with `--closed` (required) or `--wake`.

#### `visit`

The visit agent. Prints the brief of a short visit that looks after a batch's pull request (what a visit does and how to raise one: Delivery through pull requests, in [Driving by hand](<Driving by hand.md>)).

`minions visit <B> [--key <key>]`

- `<B>`: the batch.
- `--key <key>`: the key the engine put in the visit's prompt. In another checkout of the repository, only the right key records that checkout as the visit's; without it nothing is recorded.

### Review and proof

#### `review`

Console. With the engine on, the engine opens reviews, debt reviews included, and raises their reviewers; the tool does not refuse a review opened by hand then. A debt review opened by hand with no code printed, because the engine starts its reviewer, gets one from the engine; one whose opener was given a code is that opener's, and the engine starts nobody on it and keeps the code, also when it was opened while the engine was off. Opens a review and prints the reviewer's prompt with its one-time code. The reviewer's name must differ from the worker's, and a worker does not open a review of its own work.

```
minions review <B> [--reviewer <name>] [--model "<text>"]
minions review <B> --finding <V>.<n> [--why "<what may be wrong with it>"] [--reviewer <name>] [--model "<text>"]
minions review --debt [--area <a>] [--repo <name>]
```

- `<B>`: reviews that batch before it lands. A second review of the same batch judges only what came after the previous one.
- `--finding <V>.<n>`: reviews that one confirmed finding, and whether it holds itself, in whatever state the batch is, also while what shows it still fails. It spends no round and says nothing of the rest of the work. The verdict is `wrong`, `mended` or `stands`, with why; the first two end the finding.
- `--why "<what may be wrong with it>"`: with `--finding`, what the reviewer is to look at. Not needed when the worker's last report says it under `disputes`.
- `--reviewer <name>`: the reviewer's name. Default `r<no>`.
- `--model "<text>"`: the model to record for the reviewer.
- `--debt`: reviews the debt: the batches that landed since the last debt review and still need one, and cards outside them that wait for a look. It can open for the cards alone. With the engine on and a reviewer runner set, the engine starts the reviewer and no prompt is printed; while no hub drives the engine, the command says so and names `hub`.
- `--area <a>`, `--repo <name>`: with `--debt`, narrow it to one area or one repository.

A review that did not approve spends a round. The rounds are counted since the batch's last takeover. A review beyond `rounds` is refused: hand the batch to another worker with `minions takeover` or ask the owner. A review of new commits after an approval, or after what showed each finding has passed, spends none, whatever it says. A merge of the target with no conflict resolved by hand is no new commit: the batch needs no review for it.

#### `verdict`

Reviewer. Hands in the review's findings. The reviewer chooses no verdict word: the tool computes it. A finding that blocks carries what shows it: `test`, a named result that fails now, or `probe`, one command that exits 1 now and names only files the judged commit holds. The tool looks at it in the review's checkout, and a failure confirms the finding. One that shows nothing (it passes, is not listed, names a file that is not there, fails with another code) refuses the verdict with nothing recorded. A finding with neither is confirmed only when the review is of one batch that holds a critical card or replaces a probe of its own card.

`minions verdict <V> --code <code> [-|--file <path>]`

- `<V>`: the review.
- `--code <code>`: the review's one-time code. Refused without it; `MINIONS_REVIEW_CODE` is read when it is not given.
- `-`: reads the verdict JSON from standard input.
- `--file <path>`: reads it from that file. With neither, it is read from the inbox, the file the brief names (`.minions/local/inbox/<V>.json`).

The JSON, which the reviewer's brief describes in full: `findings` (each with its `title`, `plain` line, `why`, `where`, whether it `blocks`, the `test` or `probe` that shows it, the card it is `about`, its `kind` and `difficulty`, and what it breaks (a criterion, a requirement, the owner's words, or a test by its name), or `beyond` when it goes past what is written, or `argues` when it says what is written is wrong), `covered` and `not_covered` (what the review looked at and did not), `drift` (work beyond what was asked, which goes to the lead) and, when the board asks, `flags` (its judgement of each protection change). `findings` has to be there (`[]` when there is none), and each finding has to give `title` and `blocks`. Whatever the tool does not understand in a verdict (a field missing, misspelt, unknown, given twice or of another type) refuses it before anything runs, and nothing is recorded: fix what the refusal names and hand it in again with the same code.

The outcomes:

- `changes`: a batch review with at least one confirmed finding. A finding sends the batch back only for an unmet criterion of a card in the batch or of an agreed requirement the batch stands under, a test the change broke, or a boundary of the owner; a blocking finding that names anything else is refused with nothing recorded, and given `"blocks": false` it waits in Ideas as the reviewer's remark (it comes `from` the review, which the selector `from:review` selects). The batch goes back to its worker, the commands attach to the card in `about` as its probes, and the worker reads each finding with what shows it, ready to run, in `show` of the batch, in its brief and in the prompt that raises the next worker. When every confirmed finding has a result or a command that shows it and all of them pass at a later report, the batch needs no further review. One that still fails sends the batch back; one that did not run has not passed either, the answer says so, and nothing lands on it. A finding belongs to the work on the branch: leaving its card out of the report, putting it away or giving it to another batch does not end it, and neither does taking its commits back: what shows it is run on every new tip, and it holds the batch while it fails there. One the target fails too goes to the list of findings, once. A review of the finding or `finding --end` ends one that is itself wrong. The card takes it along to its next batch. A confirmed finding that is only described always needs a delta round: a review that reads only what changed since and the open findings.
- `approve`: a batch review with no confirmed finding. The answer starts `V2 approve: B3`. The batch lands now if `land.auto` is on. If the landing is refused, the verdict stands, the exit is 0 and the answer says `B3 approved, not landed: …` with the next move.
- `findings`: a debt review, or a review whose batch landed before the verdict came: that batch stays landed and counts as looked at, and its confirmed findings are filed the same way. Nothing goes back, and the covered batches leave the debt.

Every finding that is not a confirmed blocker of a batch and adds to no card becomes a card, and that card is a finding: it waits in Ideas, with no release or engine tag, on the list the owner reads at the release (`list findings`), a confirmed blocker of a debt review included, which holds there the release of the card it is about or breaks, and with neither named, of every card its review covered. It is a defect, or a task when it is `beyond` or `argues`, also when it names the kind `requirement`: an agent files no requirement. Each finding that becomes a card carries a `[run]` or `[see]` line in `done`, or a probe when it names what it breaks; a verdict with one that does not is refused. Each `drift` entry goes to the lead, not the owner.

#### `see`

Anyone but the card's author. Records that you looked at the card's result, which accepts its `[see]` criteria. You must be neither the worker of the card's batch nor the one who declared it done; for a requirement's `[see]` criterion, you must have worked no card cut from it.

`minions see <cards> --note "<what you looked at>"`

- `<cards>`: the cards you looked at.
- `--note "<…>"`: what you looked at.

#### `tick`

His words. Ticks an `[owner]` criterion, or a tag's, and closes his own task (a card `--for owner`): it records his acceptance when an agent proposed it, the tick of its criteria and that it is done. On a requirement without `<n>` it meets the requirement's `[owner]` criteria and no other; that is refused on a requirement with none, and while the requirement waits for his agreement or changed since agreed. A set is ticked as one act of his.

```
minions tick <card or tag> [<n>] --words "…"
minions tick <card>,<card>…|<from>-<to> --words "…"
minions tick --select "<selector>" --words "…"
```

- `<card or tag> [<n>]`: one card or tag. With `<n>`, only that criterion. Without it, every `[owner]` criterion.
- `<card>,<card>…` or `<from>-<to>`: a list or a range of cards, ticked as one act. Nothing is recorded when one cannot be ticked. A criterion number is refused with a list.
- `--select "<selector>"`: ticks every requirement the selector covers, as one act. Terms are those of `accept --select`. A term that means nothing is refused. One requirement that waits for agreement refuses the whole selector.
- `state:agreed`: ticks only the agreed requirements and lists the others as left out.

#### `return`

His words. He says "not this": the card goes back to Ready at the top, and his words become a decision scoped to that card. Its work stays in the code; until it lands again every criterion it names reads not met. A requirement goes back only when it is delivered: it returns to agreed and its tick is taken back. It also lifts a hold made by `send`.

`minions return <card> --words "…"`

- `<card>`: the card to send back.

#### `fine`

Console. The protection change is fine. The flag clears. The tool takes it from the console without words; whoever leads the board gives it only where the owner's rules, the board's and the general ones of the person it runs for, say so, and otherwise asks him (`ask … --act "1 fine B<n>"`). On a batch that came back for conflict markers, the markers may land.

`minions fine <B|P>`

- `<B|P>`: the batch whose protection change he looked at, or the probe that was retired.

#### `gate`

Console; `--over` his words. Checks release readiness, and holds only on proof: open cards and a blocker waiting in ideas, a check red or with no run at the tip, debt, his ticks waiting, and an open question that blocks an open card. A check with no run at the tip runs then, unless a green run of the push branch's CI at the tip counts for it: the gate never starts a check that reads CI. It ends with `ready` or `not ready: <reasons>`, and exits 0 or 1.

It counts the release's requirements waiting for work, in work and delivered, and names those waiting for work and those in work with nothing in the product. Beside them it prints, holding nothing: the requirements not delivered that hold nothing, a delivered one no longer proven at the tip (one with work in the product is also held as built and not proven), what is not in the tree (`outside`), work landed with no requirement behind it, each card of the release the decision model reads as promising beyond its requirement (with the model on, every card of the tag that went into work and is not released is read, one call for each card with no reading for its texts as they stand), and the questions that block no card. A probe of a done card runs at no gate.

It also holds the release for these, each until it is settled or his words release over it (`--over`):
- a change partly landed: some of its cards are in the product and its text is not in force yet, counting only landings made after the rule that work stands under a requirement took hold. Each change stands with the cards of it already in the product; the ways out are to finish it, to narrow its text to what landed, to revert what landed, or his words, after which the earlier text stays in force with its mark `being changed, k of n` and `gate` lists the landed parts;
- a requirement with work in the product (a landed batch not reverted, whatever became of its card; a card finished with no commit of its own counts while it reads finished) and a criterion not proven, each such criterion named with what it lacks: the open card that names it, or the proof (a named result, a look, his tick);
- commits on the target that no card brought, since that rule took hold (`not integrated`); `minions land --here <card> --since <commit>` adopts them.

`minions gate [--tag <t>] [--over --words "…"]`

- `--tag <t>`: checks only the release of that tag. A question put off until that tag is listed as waiting after the release and does not hold it.
- `--over`: his words release over everything of those three kinds as the record stands, as one item. The landed cards and ticks of a requirement his words release over hold nothing more. The board keeps the list of the gaps he was shown, each as he saw it: a card's work with the landing that brought it, a card still open, a criterion with its text, its tests and what it lacks, where each open defect on it and what its results lack are gaps of their own. The gate holds on every gap that is not on the list exactly so, and a gap leaves the list for good once it closes. What holds the release again, whatever a card reads as since:
  - another gap, also of a criterion he let out: its text or the tests named on it changed (also when they were changed back), its result fails and did not before, a defect on it that he was not shown, or it was met in between; an open card dropped and brought back; a commit no card brought;
  - any landing or revert of a card of the same requirement, also when that card is gone since;
  - a later word of his against the same work: a card or the requirement returned, a landed card dropped with his words, a card of a change half landed dropped with `--revert`, a rule of his whose scope names the requirement or one of its cards. A rule with a wider scope ends nothing, and neither does a card the lead tidies away;
  - the next release of the repository the work is in. A release of another one ends nothing.

#### `release`

Console; `--write` his words. Prints the version's changelog section, with what `CHANGELOG.md` already holds under `Unreleased`. The section has one line for each lowest requirement of the tree that a card landed since the last version brought (the last version being the newest one below the version written, among the releases in the record and the version tags of the repository): under `Added` when it is new, `Changed` when its agreed text changed, `Fixed` when a defect was repaired under it; and one under `Removed` for each one retired since. Each line is the requirement's title. A requirement whose work came in since then and whose text was edited so that the new text is not proven yet is named too, with the title proven last, or, when none was ever proven, the title the work was built to; once the new text is proven, its title stands there. Below it come the requirements that give a line, each with its group and cards, and the rules that end with the tag `release:<version>`, which writing closes. Without `--write` it writes nothing, so a title can be mended first.

`minions release <version> [--date <yyyy-mm-dd>] [--repo <name>] [--batch <B>] [--write --words "…"]`

- `<version>`: the version named in the section heading.
- `--date <yyyy-mm-dd>`: the date in the heading. Default today.
- `--repo <name>`: only the requirements that cards of that repository brought go into the section, and that repository's `CHANGELOG.md` is the one written.
- `--batch <B>`: works in the checkout of that open batch, which lands the change; use it where `CHANGELOG.md` may change only through a batch (`deliver pr`). Run it from the board's main checkout, never from a batch's checkout.
- `--write`: writes `CHANGELOG.md` and records the release. It runs the probes of the cards that wait for the release on the written section. With the setting `description`, it also writes the product's description from the texts in force of the requirement tree (each requirement's title, document and criteria, in the tree's order), once that file's hand-written text is decomposed; until then, or while a text in force holds a number of the board, it says why, names each line or text to mend, and leaves the file as it is.
- `--words "…"`: his yes, needed with `--write`.

### What is owed outside

#### `owed`

Anyone reads; his words change it (`--words "<his exact words>"`). The owed table says what an outside system is owed when cards that carry its reference move, and in what words. The tool never contacts the system: it records each owed change as a duty (see `duties`). A system has one line for each moment, and setting it again replaces the text.

```
minions owed
minions owed <system> enter:<column>|leave:<column>|done|back "<text with {ref} or {key}>" --words "…"
minions owed <system> <moment> --off --words "…"
```

- With no argument: prints the table.
- `enter:<column>`: owed when the first card that carries a reference enters that column while none of its cards was in it.
- `leave:<column>`: owed when the last card that carries it leaves that column.
- `done`: owed when every card that carries it is done. Dropped cards are set aside.
- `back`: owed when a card that carries it goes back, by `return` or by a `revert` of its batch.
- `"<text>"`: the words of the duty. `{ref}`, `{key}` and `{system}` are replaced with the reference, its key and its system.
- `--off`: takes the line of that moment off. An open duty stays open.
- A new line does not reach back: a reference already in that state owes nothing until it leaves the state and reaches it again.

#### `duties`

Anyone. Lists the duties the board owes outside systems and the items that are to go out from its matters, the oldest first, one line each, such as `O3 jira:ABC-12: "Move ABC-12 to In Progress" · the first card entered doing · since <time> · cards 12 14`. A reference holds at most one open duty: a new one replaces the open one. Those duties never wait on the owner; an item waits for his yes first, and its line says so.

`minions duties [--all]`

- `--all`: adds the closed duties, with who closed them, and the items that are out or turned down.

#### `duty`

Whoever has access to the outside system, with no words; `agree`, and `skip` of an item he agreed, his words. Closes one duty after the work outside is done or given up. The tool closes a duty by itself only to replace or withdraw it.

It also keeps the items of a matter: each thing that goes out from it to people or to another system, with its exact text, the place and whom it goes to. An item waits for his yes, is agreed and not out, or is out. The tool sends nothing. A matter with items closes by itself once all of them are out, and never before.

```
minions duty done <n> --note "<what was done outside>"
minions duty skip <n> --why "…" [--read <mark>]
minions duty add <matter> "<the exact text>"|- --place "<where it goes>" --to "<whom it goes to>" [--parts <file>|-]
minions duty edit <n> ["<the new text>"|-] [--place "…"] [--to "…"] [--parts <file>|-]
minions duty agree <n> --read <mark> --words "…"
minions duty done <n> --where "<its link or place>" [--at "<yyyy-mm-dd hh:mm>"]
```

- `done <n>`: marks duty `O<n>` done, given by its number (`minions duty done 3` for `O3`); `--note "…"` records what was done outside.
- `skip <n>`: marks it skipped; `--why "…"` records why. An item that is skipped is turned down and no longer goes out. `--read <mark>` refuses it when the item reads otherwise than the mark says.
- `add <matter>`: files an item and prints its number. `--place "…"` is where it goes, such as a channel or a ticket, and `--to "…"` whom it goes to. `-` reads the text from standard input, and every line and space of it is kept. A card that changes the product is refused, and so is a matter that is done or dropped.
- `--parts <file>|-` (`add`, `edit`): the context, the technical details, the files and the rest, as for a task of his own (see `--for owner`), but with no `steps`. A file is `"<card>/<exhibit>"`, only to look at, or `{"file": "<card>/<exhibit>", "goes_out": true}`, which leaves with the text. `edit` replaces them whole.
- `edit <n>`: changes the text, the place, whom it goes to or the parts. A change of the text, the place, whom it goes to or a file that goes out takes his yes back.
- `agree <n>`: his yes, for exactly the text he read and the files that go with it. `--read <mark>` names that text: `show O<n>` prints the item with the command that holds its mark. A mark of an earlier text is refused, with the text as it reads now.
- `done <n>` on an item: records an agreed one as out. `--where "…"` is its link or place, and `--at "…"` when it went out; without it, now.

### Run the board

#### `engine`

Console, with no words. Turns the engine of this clone on or off; the hub drives a board whose engine is on (`hub`). Off starts nothing new and lets running agents finish. On is refused without a worker runner.

`minions engine on`   or   `minions engine off --why "<one line>"`

- `on`: turns it on. On a shared board each machine turns its own engine on and off, and takes only the cards under its own `engine.tags`. On a board that changes a product, the first start records the moment the rule holds from (The first start, in [Keeping the requirements](<Keeping the requirements.md>)).
- `off`: turns it off. It takes one line of why, `--why`; with his words, `--words` serve as the line. Without either, or with a `--why` of more than one line, it is refused and the engine stays as it was. `next` and the session start then say since when, who and why. On an engine already off it says so and changes neither.

#### `hub`

Console, on his request; no form needs his words, but `agents`, `suites` and `resource` change the whole machine, so set them only as he asked. The one program that drives the boards of the machine: each board whose engine is on, in a process of its own, and the sync of each shared record it holds.

```
minions hub [--port <n>] [--host <h>] [--allow-host <name>]… [--sync-every <seconds>] [--door <host> [--door-port <n>]]
minions hub --status | --stop
minions hub find add|remove|list [<folder pattern>]
minions hub agents [<n>|none]
minions hub suites [<n>|none]
minions hub resource [<name> [--what "<what loads it>"] [--keeper <address>|none] [--unreachable run|wait] | <name> --drop]
minions hub key [--new | - | --drop]
```

- `--port <n>`: the port. Default the `hub.port` of the user's own Minions settings file (Environment, above), else 4516; no command sets it: it is written there by hand as `{"hub": {"port": 4516}}`.
- `--host <h>`: the address to listen on. Default `127.0.0.1`. On it the hub answers one question, whether it runs, for `--status`, `--stop` and a second `hub`.
- `--allow-host <name>`: another name the hub may be reached by. Give it once per name.
- `--sync-every <seconds>`: how often shared records are synced. Default 60; 0 turns it off.
- `--door <host>`: opens the door for other machines on that address, such as `0.0.0.0`, on a port of its own, `--door-port <n>` (default 4517). It opens no board and no act of the hub: it answers only the requests hubs make to each other, under `/peer/v1/`, each with the machine's key in the header `x-minions-key`. Without a key it refuses every request. `hello` answers the machine's name, the tool's version and the resources it keeps; `resources/<name>/take` puts another machine's command in the line of a resource this machine names, or of `suites`, in the same table as its own commands, and answers `granted`, `waiting` with the number ahead, or `lost` for an entry that says it holds and is no longer there; `resources/<name>/free` ends it. An entry whose takes stopped is dropped after 60 seconds, counted only while the hub ran. A request of another version is refused with the versions the hub speaks; a resource the machine does not name, or one it hands on to a keeper of its own, is refused with that reason. On a network others can read, put the hub behind TLS.
- `--status`: prints the URL, the door's address when it is open, the boards it holds and drives, stale work, and since when a look at the boards has not come back when it takes over a minute: until it does, no lead hears of anything. `--stop` ends it and returns once it and every engine it started are gone: an engine first ends the step it is in, and the stop names the engine and the step. Ctrl-C then ends only the wait: the hub is stopped already, and the engine ends by itself. Each board's engine stays on in its record.
- `find add|remove|list [<folder pattern>]`: changes or shows the folder patterns where the hub looks for boards, kept in the user's own Minions settings. A pattern is a path where `~` is the home folder, `*` and `?` match within one folder name and `**` any depth, such as `~/repos/**`. `list` gives the number of boards each finds.
- `agents <n>`: at most that many agents run at once on the machine; a board past the limit waits for a seat (`health seats`). There is no limit until one is set, and `none` removes it. Alone, it prints the limit, the agents running and the boards waiting.
- `suites <n>`: at most that many full-suite check runs at once on this machine, across every board. Each run of a configured check (`checks.<name>.cmd`) counts, at a landing, a gate, a release or a worker's proof; a probe does not, nor does a check that `queues` (The settings). Whatever the number, the checks that do not queue run one at a time on the machine. A run past the limit waits for a place and says what it waits for, and a landing's, a gate's or a release's run goes ahead of a worker's. Default 1. `none` removes the limit. Alone, it prints the limit and what runs and waits now. Raise it when he asks, for a machine with room for several suites at once. The places belong to the resource `suites`, which every machine has without naming it. `hub resource suites --keeper <address>` hands the line to another machine's hub: the limit set there then holds for every machine that names it, and `hub suites` there names the machine of each run. `--what` and `--drop` are refused for `suites`.
- `resource [<name> [--what "<what loads it>"] [--keeper <address>|none] [--unreachable run|wait] | <name> --drop]`: names a resource that the machine shares, such as a GPU, which heavy work loads. `--what` takes one sentence that says which commands load it, and `--drop` takes the resource away. Every board on the machine then reaches it with no `reach` of its own, so a card filed with `--needs <name>` is dispatched on any of them. With no name it lists each resource with its sentence and, under it, what uses it and what waits for it (`use`): the machine, the board and batch or the folder, the command, and since when; with a name it shows that one. The resources are kept in the user's own Minions settings, under `hub.resources`.
  - `--keeper <address>`: the door of the hub of another machine that keeps this resource's queue, such as `http://host.internal:4517`; a `use` of the resource then stands in that machine's line, with the commands of every machine that names the same keeper. `--keeper none` brings the queue back to this machine. A resource can be named with `--keeper` alone.
  - `--unreachable run|wait`: what a command does when the keeper does not answer, refuses this machine's key, or names no such resource. `run`, the default, takes its place in this machine's own queue and runs; `wait` waits until the keeper lets it in.
  - With no name, a resource that names a keeper shows the keeper, whether it answers now, and this machine's own commands that hold or wait there.
- `key [--new | - | --drop]`: the key other machines carry to stand in this machine's queues, and the one this machine sends. `--new` makes one, `-` reads one from standard input, `--drop` removes it; alone, it says only whether one is set. The tool never prints the key and never takes it as an argument: carry it from the settings file to each machine that shares the hub. It is kept as `hub.key`.

**Several machines on one host.** Virtual machines or containers that share one GPU queue their heavy commands at the host's hub, which keeps the line for all of them:

```
# on the host, once
minions hub key --new
minions hub resource gpu --what "loading or running a model"
minions hub --door 0.0.0.0

# on each machine that shares the host, once
minions hub key -                                       (the host's key, on standard input)
minions hub resource gpu --keeper http://host.internal:4517
```

Then `minions use gpu -- <command>` on any of them, or on the host, runs one command at a time across all of them. When the host does not answer, each machine runs its commands in its own queue, unless `--unreachable wait` says to wait for it. `minions hub resource suites --keeper http://host.internal:4517` on each machine does the same for full test suites; the host needs to name nothing for it.

#### `runner`

His words to choose a preset; anyone runs `runner test`. Chooses how the engine starts agents; Minions starts agents only through T3 Code.

```
minions runner preset t3-workflow [--role <role>]
minions runner test <role>
minions runner
```

- `preset t3-workflow`: starts each agent as a step of a T3 workflow, off his thread list. It is refused when T3's workflows are off, and it says how to turn them on.
- `--role <role>`: sets only that role's runner.
- `test <role>`: starts that runner with the prompt `Reply with the single word: ready` and prints what came back.
- No arguments: shows the runners.

#### `stop`

Console. Stops one agent, or the whole board.

```
minions stop <A>
minions stop [--soft]
minions stop --hard
```

- `<A>`: stops that agent's processes. Its commits stay and its batch goes to its next attempt, which a new agent takes; unlike the board's stops, this spends the attempt.
- `--soft` (the default for the board): every agent is asked to end at its next safe point. The engine starts and lands nothing.
- `--hard`: every agent is stopped at once, as far as its platform allows; checkouts and work stay.

An agent ended by the board's stop (`--soft` or `--hard`) uses up no attempt. The stop holds across a restart until `start`. The stop is the board's: on a shared board no engine of any machine starts anything once it has synced. After `--hard` every other clone stops its own agents and checks at its next sync, and after `start` resumes them at its next sync; `--soft` asks the agents of this machine only.

#### `start`

Console. After a stop, each stopped agent goes on in its own T3 thread. A batch whose thread is gone gets a new agent, whose brief says where the last one stopped.

`minions start`

#### `sync`

Console. Carries a shared record between clones of its git repository: it fetches the record's branch (its own git branch, `minions-record/…`), joins it with this clone's events, and commits the result. It pushes only when `sync.push` is on (his words). It is refused for a local record and for a repository with no remote. It never touches the working copy.

`minions sync`

It prints one line saying what it committed, took in and pushed. If it stops, `next` shows `record unsynced since <time>` until a sync goes through. While the record is local, never synced on this machine, or holds record commits the remote does not, `next` and `health` (the `record` line) say so with the command that changes it. When it stops:

- no remote: add one (`git remote add origin <address>`); a local record is refused (`share` makes it shared);
- fetching failed: settle what git says, then `sync` again;
- the remote holds no record branch yet: the clone that started the board pushes it first;
- commits wait to be pushed while `sync.push` is off: pushing is his word (`set sync.push true`);
- another clone pushed first five times in a row, or a push failed: run `sync` again, or settle what git says;
- two clones wrote the same file differently: two clones share one writer id (`.minions/local/writer`, random per clone; one clone was copied with that folder). No command settles it: tell him, and sync neither clone until he says which one keeps the id.

#### `share`

His words. Makes a local board shared, in place: every card, event and number stays as it was, and the record then travels between clones as a board made with `init --shared` does. It is refused for a record already shared, for a folder in no git repository, for a repository with no remote, and for a repository the board works on (`repo add`). Nothing is written when it is refused.

`minions share --words "…"`

Then, as after `init --shared`: commit `.minions` in that repository once, allow the push (`set sync.push true`, his words) and run `sync`. The clone that shared the board goes on numbering its cards.

#### `tidy`

Console. Removes the checkouts and branches of finished batches; commits of a branch that stand nowhere else are kept under a ref of the record, which it names. Run it when `doctor` or `health checkouts` shows leftovers; the engine tidies by itself while it runs.

`minions tidy [--dry | --check]`

- `--dry`: shows what it would remove, without removing it.
- `--check`: removes nothing, lists what ended work left on this machine, and exits 1 while any remains.

#### `hook`

The platform. What a platform's session start runs to print the board's state, and what it runs when it announces a summary of its conversation. The plugin sets it up; do not run it by hand. It never fails a session, and prints nothing when there is no board.

`minions hook session-start|summary --platform <claude|codex|copilot|cursor|antigravity>`

- `session-start`: reads the platform's JSON on standard input and prints that platform's JSON.
- `summary`: prints nothing and marks the board's console as summarised, so its next command prints the state first.
- `--platform <…>`: the platform whose envelope it prints.

### Set up and close

#### `init`

His words. Makes a board in the current folder, which may be a repository, a folder under one, or a folder in none.

`minions init "<goal>" --words "…" [--shared|--local] [--target <branch>] [--mode <v>] [--check "<name>=<command>"]…`

- `"<goal>"`: the board's goal. At the top of a repository `init` names that repository as the board's product. Such a board works only from its requirement tree: cards with no agreed requirement behind them wait in Ideas, and no command lifts this. `init` and `next` say in one line whether the board changes a product, and while none of its requirements is agreed, the command that files the first. Anywhere else the board names no product and holds matters until you name one (`repo add`, then `set product`).
- `--shared`: a shared record that clones carry with `sync`. It is the default in a folder below the top of a git repository that has a remote, and `init` says so. At the top of a repository the default is local: a board there works on that repository, a board never becomes shared inside a code repository, and `init` says that a shared board lies in the Workspace topic of its product; `--shared` there is refused when the repository has a remote, and nothing is written.
- `--local`: a local record, kept out of git on this machine alone. It is the default in a folder of a repository with no remote, or of none. A local board can be shared later with `share`.
- `--target <branch>`: the branch work lands on. Default the branch checked out in the repository, else `main`.
- `--mode <v>`: the review policy: `fast`, `balanced` (default) or `strict`.
- `--check "<name>=<command>"`: a check. Give it once per check. The first runs before every landing, the others before a release. Without one it says that work lands unverified by a machine.

In a linked worktree whose main checkout holds a record, `init` is refused. Make a throwaway board in a repository of its own with `--root`.

#### `set`

His words for every key but the pace of work and `product`, which anyone sets ([The settings](<The settings.md>) names them). Changes one setting; use it when he changes one, or for a pace setting when the work needs it. `minions config` lists every setting in force.

`minions set <key> <value>`

- `<key>`: the setting's name.
- `<value>`: its new value.

#### `mode`

His words. Sets the review policy for all three classes at once.

`minions mode <fast|balanced|strict>`

- `fast`: `review.routine none`, `review.standard none`, `review.critical before`.
- `balanced`: `review.routine none`, `review.standard checkpoint`, `review.critical before`.
- `strict`: `review.routine checkpoint`, `review.standard before`, `review.critical before`.

`none` lands with no review, `checkpoint` lands and joins the review debt, `before` is reviewed before it lands.

An explicit `review.<class>` key overrides the preset.

#### `renumber`

Console. Gives a duplicate number the next free one when two clones numbered things alike. It never renumbers a card.

```
minions renumber
minions renumber --take
```

- No flags: renumbers what clashes.
- `--take`: makes this clone the one that numbers cards.

#### `close`

His words. Ends the board, when he says its line of work is over: what he wanted is landed (and released, if it was to be), or he gives the work up. It is refused while a batch is open: wait for its report and landing, or `cancel` it. A local board prints the final `stats` and removes `.minions/`, all but `people.json`, which is a file of the repository. A shared board records the close, and every later write is refused.

`minions close [--summary "…"] --words "…"`

- `--summary "…"`: a closing summary, kept in the record of a shared board. A local board removes its record, so it refuses the option.
