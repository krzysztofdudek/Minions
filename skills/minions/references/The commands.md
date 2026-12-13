# Minions: The commands

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## The commands

Every command of the tool, with what it is for and whose act it is. `minions help <command>` prints one command's exact usage, with every flag. A refusal ends with `try:` and the corrected command, or with `do:` and what to do when no single command sets it right: run that, or do what it says. A refusal records nothing.

Who may run it:

- **anyone**: it only reads, or any session may run it (the console, a session beside the board, an agent where its brief sends it).
- **console**: the session that leads the board, or a session beside it where [A session that is not the console](<A session that is not the console.md>) allows it.
- **his words**: an act of the owner, run with `--words "<his exact words about this act>"`. An agent of the board is refused even with words.
- **worker**, **reviewer**, **lead**: the agent raised for that job, as its brief says.

Every command takes `--root <dir>` (the board's folder, when you run it from elsewhere), `--by <name>` (the name what you record carries), `--json` (what it prints, as JSON) and, for an act of his, `--words`.

### See the state

| Command | What it does | Who |
|---|---|---|
| `next [--check]` | The digest: the state and the moves, each with its command. Also what the tool prints with no command. Run it first, and again after a compaction | anyone |
| `show <label or tag> [--tree] [--doc]` | One card, batch (`B`), review (`V`), lead call (`L`), question (`Q`), decision (`D`), probe (`P`), agent (`A`), run (`R`), change (`C`), pruning (`X`) or tag; `--tree` what it came from and what came from it, `--doc` its document | anyone |
| `show ref <system>:<key>` · `show source <system>:<key>` | Where everything filed for one outside thing stands · a source's copy, line by line | anyone |
| `list [cards\|batches\|runs\|probes\|reviews\|decisions\|prunings\|changes\|questions\|agents\|tags\|areas\|refs\|sources]` | A list of one kind; `--column`, `--area`, `--tag`, `--family`, `--from <card>` and `--all` narrow or widen it | anyone |
| `board [--json]` | The board as text, or the JSON the board page reads | anyone |
| `plan [--by …] [--tag <t>] [--done]` · `plan --changes` | The cards in their whole order, grouped by release, request or area · what changed in the plan since the start of today | anyone |
| `rules <card>` · `rules tag:<t>` · `rules area:<a>` | Every rule that holds there, widest first | anyone |
| `filed [--words "…" \| --all \| --ref <system>:<key>]` | What was filed today, or from one sentence of his, or for one outside thing | anyone |
| `owner [--wait] [--period day\|week\|all]` | What waits on the owner, each with its name; `--wait` ends when something new waits (see Asking the owner in the core) | anyone |
| `health [<indicator>]` · `stats` | The drift indicators (side work, debt, red landings, stale work, protection changes, probes) · the counts of the board's work | anyone |
| `runs` · `log <R\|A> [--tail <n>] [--grep <p>] [--raw] [--all]` | The runs going and the last ten · the output of one run or agent | anyone |
| `probes` | Every standing probe, with its card and its last result | anyone |
| `config` | Every setting in force, with its value | anyone |
| `doctor` | Checks the machine and the record: node and git, the target checkout, stale locks, leftovers of ended batches, processes recorded as running that are gone | anyone |
| `help [<command>]` | The usage of every command, or of one | anyone |

### File and shape cards

| Command | What it does | Who |
|---|---|---|
| `add "<title>" --plain "…" …` · `add --file <path>` | Files a card (or a JSON list of cards): its why, criteria (`--c`), probe, class, difficulty, kind, area, tags, links, references, document. Lands in Ideas unless a rule lets it in; `--done` files a register entry as done | console |
| `edit <card> …` | Changes a card: the flags of `add`, plus `--add-c`, `--replace-c`, `--unref`, `--replace-ref`, `--unfrom`, `--unrelated`, `--title`, `--after none`. On an accepted card some changes need his words (What never bends) | console |
| `accept <cards\|all> [--select "…"]` | Takes cards into Ready; one act for the whole set | his words; the lead on an idea about work he commissioned, with `--note` and `--line` |
| `consider <cards> [--note "…"] [--back]` | Takes an idea or a Ready card into analysis, where nobody works it; `--back` returns it where it was | console |
| `defer <cards> --why "…"` · `drop <cards> --why "…"` · `reopen <cards> --why "…"` | Puts a card away for later · for good · brings it back | console; his words for an accepted card |
| `mark <cards> dropped\|deferred\|open --why "…"` | The same moves as one command | as above |
| `move <card> --top\|--bottom\|--before <card>\|--after <card>` | Moves a card in the whole order, which the engine works from the top | console |
| `tag [<tag>] …` | A tag's title and criteria (`--c`), parent (`--parent`, `--unparent`), and its state: `--close`, `--reopen`, `--park`, `--unpark`. Alone it lists tags | his words |
| `probe <card> "<command>"` · `probe <requirement> "<command>" --criterion <n>` · `probe <card> --test "<name>"` | Attaches a probe (a command that exits 1 while the defect exists), or a test that proves one criterion of a requirement. `probe move` changes a probe's script path, `probe retire` takes one off guard (his words, or a decision), `probe restore` puts one back, `probe exclusive` makes one run alone | console; `retire` his words |
| `exhibit <card> <file> [--caption "…"]` | Attaches a file, such as a screenshot, to a card | console |
| `pick <cards> --worker "…" --reviewer "…" --data <day>` · `pick <cards> --clear` | Writes which model works and reviews the card (What to start, in [Driving by hand](<Driving by hand.md>)) | console |
| `changelog <card> "<group>: <line>"` · `changelog <card> --none` | Writes or mends a card's changelog line, or says it has none | console |
| `cut <requirement> --finished --note "…"` · `--open --why "…"` | Says nothing more comes from a requirement, or opens it again | console |
| `home <card> [<requirement>]` · `home --all [--again]` | Where a card hangs in the requirement tree, or puts it there by hand · lets the decision model place every card with no place | console |
| `goal "<goal>"` | Changes the board's goal | his words |
| `repo add <name> <path>` | Names another repository the board's cards may work in (`add --repo <name>`), with its folder on this machine | console |
| `reach [<name>…] [--drop <name>]` | What this machine reaches, such as a test environment, for cards filed with `--needs <name>`; kept on this machine only | console |

### Decide and ask

| Command | What it does | Who |
|---|---|---|
| `decide "<text>" --scope <s>…` | Records a ruling and whom it reaches (`card:`, `area:`, `tag:`, `lead`, `worker`, `reviewer`, `all`, `once`); `--replaces`, `--over`, `--until`. With `--accepts "<selector>"` or `--boundary` it is his | console; his words for `--accepts`, `--boundary` and replacing a decision of his |
| `narrow <D> --scope <s>…` · `narrow <D> --back` | Narrows a rule's reach, never widens it · gives it back the reach he gave it | console · his words |
| `overturn <D> ["<what holds instead>"]` | Overturns a ruling; unlanded work built under it comes back | his words |
| `ask "<question>?" …` | A question to the owner in five parts (Asking the owner, in the core); `ask … --to lead\|outside` a question to the lead or to someone outside | anyone |
| `answer <Q> "<text>" [--pick <n>]` | Records an answer: his (with his words), the lead's, or someone outside's (`--who`); `--read keeps\|against` reads an answer the tool could not read | his words for a question to him |
| `later <Q\|B\|card\|X> [--until …\|--back]` | Puts something that waits on him off until a date, a card or a tag, or brings it back | his words |
| `lead <L> --made <D\|Q\|card\|B\|V> --note "…"` | Closes a lead call with what was decided | lead; the console on a call it takes |
| `change [list] [--all]` · `change apply <C>` · `change drop <C> --why "…"` | A change to an agreed requirement, a pruning or a rule with work under it, which waits: applied with his words, or with `--note` when it alters nothing he gets | console; his words to apply what he gets |
| `prune <card or tag> "<what is out>" --why "…"` | Puts a situation, or with `--branch` a whole branch, out of the requirements. Without his words it files a proposal `X<n>`; `prune <X>… --words`, `prune --group <name> --words` put it in force, `prune drop` drops it, `prune lift` takes it back | console proposes; his words put it in force |
| `branch <card or tag> [written\|decide\|ask]` | Who agrees a requirement in that branch: written only, the session decides, or ask him | his words |
| `requirements [<card or tag>]` · `--undelivered` · `export <folder>` · `import <folder> [--dry]` | The requirement tree · what is agreed and not delivered · one file per requirement · files what the edited files change (an agreed one as a change above, a new one into consideration) | anyone reads; console imports |
| `source <system>:<key> --file <path>` | Keeps a copy of an outside source's text, dated; `--overrides` and `--under` relate sources | console |
| `quote <card or X> <system>:<key>#<lines>` | Ties a requirement or a pruning to the lines of a source it rests on; `quote context` marks lines that ask for nothing | console |
| `sift <requirement>` · `sift <card>\|C<n>\|<system>:<key>` | Asks the decision model, when the project turned one on; its answers are never proof | console |
| `phrase [--all]` · `phrase "<sentence>" "<the same in his language>"` | The tool's sentences that wait for a phrase in the owner's language · writes one; until it is written he does not see the thing told in it | console; the lead on a `phrase` call |

### Work

| Command | What it does | Who |
|---|---|---|
| `dispatch <cards> [--model "…"] [--here\|--bring] [--carrier <thread>]` | Opens a batch and prints the prompt that raises its worker ([Driving by hand](<Driving by hand.md>)) | console while the engine is off |
| `brief <B\|V\|L> [--code <code>]` | Prints an agent's whole task; the first call in a checkout the platform made takes that checkout for the batch | the raised agent |
| `run <check> [--cmd "…" \| --test "<name>"…]` | Runs a check and records its output as proof | worker, reviewer |
| `report <B> [--file <path>]` · `report <B> --done all` | The worker hands its batch in; the tool lands it or sends it back | worker |
| `land <B>` · `land --here <cards>` | Lands a batch whose checks are green (the tool does it itself after a report) · records work done in this checkout outside a batch | console |
| `done <cards> --note "…"` | Declares done cards that need no commits | console |
| `carry <card> --carrier "…" --progress <path>` · `carry <card> --off --why "…"` | Shows a card worked outside a batch (such as by a child thread) as in work, with its progress file, until `done` | console |
| `takeover <B> [--hand] --why "…"` | Hands a batch to a fresh worker: the engine's, or with `--hand` one of yours | console |
| `cancel <B> --why "…"` | Closes a batch without landing; its cards go back to Ready, and a running engine may take them again at once | console |
| `revert <B> --why "…"` | Takes a landed batch back out of the target | console |
| `ended <B\|V\|L> --said "…"` | Records what a helper's platform printed when it ended without the tool's last line | console |
| `keep <B>` | Keeps a finished batch's branch, which the tool would otherwise remove | his words |
| `pr <B> <address>` · `pr <B> --seen …` · `--look` · `--wake` · `--closed` | Records a batch's pull request and what a look at it found (with `deliver pr`) | worker, visit |
| `visit <B> [--key <key>]` | Prints the brief of a short visit that looks after a batch's pull request | the visit agent |

### Review and proof

| Command | What it does | Who |
|---|---|---|
| `review <B>` · `review --debt [--area <a>]` | Opens a review of a batch, or of everything landed since the last review, and prints the reviewer's prompt with its one-time code | console while the engine is off |
| `verdict <V> --code <code> --file <path>` | The reviewer hands its verdict in | reviewer |
| `see <cards> --note "…"` | Someone who did not author the card records that they looked (`[see]` criteria) | anyone but the card's author |
| `confirm <cards> --note "…"` | Confirms that a card built to a requirement's earlier text holds to its text now | anyone but the card's author |
| `tick <card or tag> [<n>]` · `tick <set>` | Ticks an `[owner]` criterion, or a tag's; a set is one act | his words |
| `return <card>` | Sends a card back: his tick refused | his words |
| `fine <B\|P>` | He looked at a protection change (what a landed batch changed in a test, a probe or a protected file, or a probe retired or repaired), or at the conflict markers of a batch that came back, and it is fine: the flag clears, or the markers may land | his words |
| `gate [--tag <t>]` | Runs every check and probe a release needs; ends `ready` or `not ready: <reasons>` | console |
| `release <version> [--write]` | Prints the version's changelog section from the cards; `--write` writes it into `CHANGELOG.md` | console; `--write` his words |

### What is owed outside

| Command | What it does | Who |
|---|---|---|
| `owed` · `owed <system> <moment> "<text>"` · `--off` | His table of what a ticket is owed when its cards move (entering or leaving a column, done, back) | anyone reads; his words to change it |
| `duties [--all]` | What each outside reference is owed now | anyone |
| `duty done <n> --note "…"` · `duty skip <n> --why "…"` | Marks a duty done in the outside system, or skipped | whoever has access to that system |

### Run the board

| Command | What it does | Who |
|---|---|---|
| `engine on\|off` | Turns the engine on (his words) or off; off starts nothing new and lets running agents finish | his words for `on`; console for `off` |
| `serve [--port] [--host] [--allow-host]` · `serve --drive` · `--stop` · `--status` | Serves the board page; `--drive` also runs the engine ([Leaving it to the engine](<Leaving it to the engine.md>)) | console; `--drive` his words |
| `hub` · `hub --status\|--stop` · `hub find add\|remove\|list` · `hub agents [<n>\|none]` · `hub suites [<n>\|none]` | One page for every board on the machine, which drives each board whose engine is on; where it looks for boards; how many agents and test suites it runs at once | console, on his request |
| `runner preset <t3\|t3-workflow> [--role <role>]` · `runner test <role>` · `runner` | Chooses how the engine starts agents: each as a step of a T3 workflow, or as a thread on his T3 list · starts a trial agent · shows the runners | his words for `preset` |
| `stop --words "…"` · `stop --hard --words "…"` · `pause` | His soft stop (every agent ends at its next safe point) · his hard stop (at once); `pause` is the hard stop | his words |
| `start` · `resume` | After a stop, each stopped agent goes on in its own thread | his words |
| `stop <A>` | Stops one agent's processes; its batch goes to its next attempt | his words |
| `sync` | Carries a shared record: commits and fetches its line (pushes only with `sync.push`) | console |
| `tidy [--dry\|--check]` | Removes checkouts and branches of ended work; `--check` lists what is left and exits 1 | console |
| `hook session-start --platform <p>` | What the platform's session start runs to print the board's state; set up by the plugin, not run by hand | the platform |

### Hand cards to another board

| Command | What it does | Who |
|---|---|---|
| `send <cards> --to <file>` · `send --results <cards\|all> --to <file>` · `send --back <cards>` | Writes cards into a file for a board on another machine · writes their results back · takes cards back ([Driving by hand](<Driving by hand.md>)) | console; the file leaving the machine needs his word |
| `take <file>` | Reads such a file: the cards on the other board, their results here | console |

### Set up and close

| Command | What it does | Who |
|---|---|---|
| `init "<goal>" [--shared] [--target <branch>] [--intake <v>] [--mode <v>] [--check "<name>=<command>"]` | Makes a board; the first `--check` runs before every landing, the others before a release | his words |
| `set <key> <value>` | Changes a setting ([The settings](<The settings.md>)) | his words, except the six free keys |
| `mode <fast\|balanced\|strict>` | Sets the review policy for all three classes at once | his words |
| `renumber` · `renumber --take` | Gives a duplicate card number its next free one · makes this clone the one that numbers cards | console · his words |
| `import jarl <loop folder> [--dry] [--kind <jarl kind>=<card kind>]…` | Brings a Jarl loop's issues over as cards, or brings them up to date with the loop | `--dry` anyone; the import his words |
| `close [--summary "…"]` | Ends the board (refused while a batch is open) | his words |
