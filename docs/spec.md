# Minions: build specification

This file is the contract the tool is built and tested against. It describes behaviour, the record format and the texts the tool prints. Where the code and this file disagree, one of them has a defect.

## 1. What Minions is

A board of cards that an owner and agents shape together, and a program that runs a crew of agents over that board for days without drifting from what the owner asked.

Jarl, its predecessor, fuses three things in one agent session: the conversation with the owner, the control of the flow, and judgement. Minions separates them:

| Part | Who does it |
|---|---|
| Conversation with the owner | any agent session on any platform, and the board page: the **console** |
| Control of the flow | the **engine**: a program, not an agent. It dispatches batches, starts agents as processes, lands work, runs checks, keeps limits and budgets |
| Judgement | a **lead** agent raised for one decision, with a brief about that one situation |

An agent session can still drive the board by hand (attended mode): it makes the same moves through the same commands and raises helpers with its platform's own means.

Seven ideas carry the design:

1. **Work moves in batches.** A card is a short record. Neighbouring cards go to one worker on one branch and are checked together. One fact is recorded once.
2. **The tool observes the proof.** Checks and probes run through the tool, which records the command, the commit, the exit code and the tail of the output. Agents do not type evidence.
3. **The tool lands the work.** Merge, check on the merged result, record. A red result is undone.
4. **The probe is the currency of verification.** A probe is one command that fails while a thing is wrong. Someone other than the author writes it, the tool sees it red before the change and green after, and it stays on guard for every later landing.
5. **Only accepted cards are worked.** The owner's word, directly or through a standing rule, lets a card into Ready. The goal, the intake and anything that loosens a protection change only with the owner's quoted words.
6. **Every loop has a bound in the tool:** review rounds, attempts, budget, and the board itself, which ends when its cards are done.
7. **The record is the only state.** Any process can die at any time; starting again is the ordinary start.

Roles: **owner** (the person), **lead** (judgement), **worker** (carries one batch), **reviewer** (judges work it did not write).

### 1.1 Mechanism and policy

Minions is a mechanism. It does four things:

1. **It records what was asked and on whose word.** Cards, their links, decisions, questions and answers, each with who made it and, when it is the owner's, his quoted words.
2. **It records the proof the tool saw.** Runs of checks and probes, landings, verdicts. What an agent says it saw is recorded as said.
3. **It keeps the gates.** Nothing is worked that is not accepted. Nothing lands before the landing check has passed on the merged result, where the board has one; a board without one lands unchecked and says so (7.1, 7.7). What protects changes only with the owner's words.
4. **It shows the state.** The views, the board page and the session digest.

What decides which things go on the board, when, and what is done outside the machine is policy. Policy is the owner's. It lives in his sessions, his schedules and his skills, and they call the tool's commands as any caller does. These stay outside the tool:

- **Reading or writing a tracker, a forge's issues or any other outside system.** The tool never contacts one.
- **Reading meetings, mail or chat** and turning them into cards.
- **Deciding what is analysed, by whom, and whether the result enters Ready by itself.** The tool gives the means: a decision of the owner that accepts cards by a selector (6.2). Whether to make one is his.
- **What a status table says:** what a project's states are called and when an outside ticket changes state.
- **The rules of a pull request's text.** The repository's own rules say how a title and a description are written.
- **The choice of model.** The tool keeps a table and starts what the table names. Who fills it, and from what knowledge, is the user's.

**The test for a new wish.** Does the tool need it to record what was asked, to record a proof it saw, to keep a gate, or to show the state? Then it is mechanism. Does it choose what to file, whom to ask, or what to do outside? Then it is policy, and the tool gives it at most a command to call.

| Wish | Mechanism, in the tool | Policy, outside it |
|---|---|---|
| File a card for every new ticket of the tracker, each day | a card says which outside thing it is about, and the board answers whether it holds one already | the pass over the tracker: a schedule of the owner's that has access to it |
| Let analysed items into Ready without the owner | a decision of the owner that accepts cards by a selector, recorded with his words (6.2) | which cards, from which agent, and when he takes the decision back |
| Move the ticket when the work starts | the board keeps what is owed outside when cards move, until a caller that has access marks it done | what the states are called, and the agent that does the move |

The first row's mechanism is the reference of 6.7. The third row's is the table of what is owed outside, 6.8: the owner's table says when a ticket changes state and with what text, the board records the duty, and the caller that has access does it and marks it.

## 2. Repository layout

```
bin/minions                               sh shim: exec node <repo>/skills/minions/scripts/minions.mjs "$@"
bin/minions.cmd                           the same for Windows: @node "%~dp0..\skills\minions\scripts\minions.mjs" %*
skills/minions/SKILL.md                   the console's skill (written by the designer, not generated)
skills/minions/scripts/minions.mjs        CLI entry
skills/minions/scripts/lib/*.mjs          modules
skills/minions/scripts/page/              the board page (one HTML file with inline CSS and JS)
skills/minions/scripts/tests/*.test.mjs   node:test suites
docs/spec.md                              this file
.devcontainer/                            Dockerfile + devcontainer.json (node 22, git)
scripts/test.sh                           runs the suite inside the dev container
```

The plugin's files for the four platforms sit beside this: `plugin.json` (Codex and Copilot CLI), `.claude-plugin/`, `.codex-plugin/`, `.cursor-plugin/`, `.agents/plugins/` and `.github/plugin/` (marketplace files), `hooks/` (one hook file per platform, none named `hooks.json`, because two platforms would read that name by default with the wrong platform argument), `agents/` and `com.github.copilot/` (the three role definitions and Copilot's hook). `docs/platforms.md` says how each platform installs and loads the plugin and what was checked there.

`README.md` and `CHANGELOG.md` are separate work items.

Constraints: Node.js 20 or newer, ESM (`.mjs`), no dependencies, no build step. git 2.30 or newer.

### 2.1 Three systems

Minions works on Windows, Linux and macOS: the same commands, the same record, the same texts. This is a requirement of the owner, and these rules follow from it:

1. **No shell of one system.** The tool's own code never calls `sh`, `bash`, `cmd` or a Unix utility. Files are handled with Node's own functions. git is started as a program with an argument list.
2. **Commands a person configured** (checks, probes) are run through the system's shell by Node (`spawn` with `shell: true`: `/bin/sh` on Linux and macOS, `cmd.exe` on Windows), or through the shell named in the configuration key `shell`.
3. **Structured input needs no quoting.** Every brief names an inbox file. `report <B>`, `verdict <V>` and `add` read JSON from a file; nothing asks an agent for a here-document.
4. **Placeholders, not shell variables,** in every command the tool stores or prints for later: `{probes}`, `{dir}`, `{root}`. The tool substitutes them before it runs the command. The environment variables `MINIONS_PROBES`, `MINIONS_DIR` and `MINIONS_ROOT` are set as well.
5. **Paths** are built with `path.join` and compared after `path.resolve`, without regard to case where the file system has none. What git prints with forward slashes is normalised before it is compared or shown.
6. **Line endings.** The tool writes `\n` and reads `\n` and `\r\n`. `init` writes `.minions/.gitattributes` with `* -text`, so git converts nothing in the record and a probe file has the same hash on every system.
7. **Processes.** A detached run and an agent are started by Node as a child `node minions.mjs _exec <id>`, which runs the command and writes the result file; no shell wrapper carries the exit code. Stopping one stops its whole tree (`taskkill /T /F` on Windows, the process group elsewhere).
8. **Texts handed to another program.** A spawn prompt for a runner holds only letters, digits, spaces and `. , : - _ /`, so it needs no quoting in sh, cmd or PowerShell. A hook command is one `node` call of the script with its arguments; it may hold double quotes around the path and the platform's own variable for the plugin's root, or a relative path where the platform runs hooks from the plugin's folder, and nothing else that belongs to one shell.
9. **The suite runs on all three.** Tests use Node's functions for files and `node -e` or small node scripts as check and probe commands. `.github/workflows/ci.yml` runs the suite on Ubuntu, macOS and Windows with Node 20 and 22.

Code comments follow the repository owner's rule: none, unless the comment says what the code cannot (a constraint from outside, a trap someone would "fix", where a value comes from).

Suggested modules: `store` (events, lock, fold order), `state` (the fold into a board), `ids` (labels and resolution), `config`, `git`, `runs`, `probes`, `batches` (dispatch, report, land), `reviews`, `briefs`, `views` (next, show, list, owner, health, stats, gate, board), `hook`, `server` (HTTP, SSE, actions), `engine`, `runners`, `cli` (argument parsing, refusals).

## 3. The record

### 3.1 Files

```
.minions/
  .gitignore            local mode: "*"      shared mode: "local/"
  events/<writer>.jsonl append-only event log of one clone
  probes/<folder>/      probe files; a review's folder is V<n>-<writer> (6.4)
  local/                never committed
    writer              this clone's writer id (8 lowercase base36 chars, random)
    lock/               directory lock for appends
    runs/<R>.log        full output of each run
    agents/<A>.log      output of each agent the engine started
    exhibits/<card>/    files shown to the owner
    inbox/<label>.json  where an agent writes its report or verdict before it hands it in
    repos.json          { "<name>": "<absolute path>" } for repositories other than the record's own
    server.json         { "pid", "port", "url", "started" } while a server runs
    sync.json           { "at", "since", "why", "file" }: the last sync of a shared record; "since" while it stands unsynced (7.12)
    shared/events/      the other clones' event files, as sync took them from the record's line (7.12)
    engine.round.json   { "at", "busy", "gap" }: when the engine last made a round and the last gap in its rounds (11.4)
```

`init` creates the directory in **local** mode (out of git) unless `--shared` is given. The mode is read back from `.gitignore`. A repository may hold several records in different directories; each is its own loop.

### 3.2 Events

One JSON object per line. Common fields:

| Field | Meaning |
|---|---|
| `id` | `"<writer>.<seq>"`, unique; `seq` counts from 1 per writer |
| `n` | logical clock: 1 + the highest `n` in any event file at the time of writing |
| `at` | UTC time, ISO 8601, seconds precision |
| `by` | who acted: `owner`, `lead`, `engine`, a worker name, a reviewer name |
| `via` | only for `by: "owner"`: who relayed it (`board`, `lead`, a name) |
| `words` | only for `by: "owner"`: the owner's exact words |
| `do` | event type |

The state of the board is the fold of all events of all files in `events/`, ordered by (`n`, `id`). Nothing else is state. Unknown event types and unknown fields are ignored by the fold, so a newer writer never breaks an older reader.

Appends take the directory lock `local/lock` (mkdir; retry with backoff up to 10 s; a lock older than 60 s is stale and is taken over by renaming it away, so two takers cannot both win; a taker never removes a lock it did not make, and one that finds it moved a fresh lock puts it back or gives up). The owner line goes into the lock whole (written aside, then renamed into it). The landing lock, the engine lock and the lock of an `exclusive` check are stale when their process is gone, and also when they name no owner for more than 10 s: a process stopped between making the lock and naming itself left it, and nobody holds it. The append computes `n` and `seq` under the lock. When a file's last byte is not a line end, the append writes one first. A line that does not parse is skipped by the fold and named by `doctor`; it never stops a command.

### 3.3 Entities and numbers

Every entity is identified inside events by the `id` of the event that created it. People and agents use short labels: cards `12`, batches `B3`, runs `R7`, probes `P4`, reviews `V2`, decisions `D4`, questions `Q1`, agents `A9`, lead calls `L2`, duties owed outside `O3`.

The creating event carries the proposed number (`no`): the highest number of that kind in the fold plus one. The CLI resolves labels to event ids when it writes, so events never reference labels.

Two clones can propose the same number. The fold keeps the number for the entity that comes first in fold order and marks the other as a duplicate. While a duplicate exists every command prints one warning line, a label resolves to the first entity, and `minions renumber` appends `renumber` events that give each later entity the next free number.

Card numbers on a shared record (3.1) come from one clone only, the one that drives the board: the writer of the last `engine` event that names a machine, else the writer of `init`. Any other clone files a card under a label of its own, its machine's name and a sequence (`gaia-3`: the name in lower case, every run of other characters one `-`, `m-` in front when it does not start with a letter). That label is the card's `no` in `card.add`. The driving clone gives each such card the next free number with a `number` event (`target`, `no`) the next time it syncs or the engine makes a round; the label stays a valid alias of the card for ever, and a card that has a number never gets another. Two clones of one machine that have not synced can give one label twice; it then resolves to the first card, and the other is reached by its number once it has one. Wherever a card is named, by a person or in a report, an exhibit, a reviewer's finding, a link to a card of another board (`<board>#gaia-3`) or the board page, its label works as its number does; a tag or series that looks like a label (`phase-2`) stays a tag while no card carries that label. Two batches opened on one card, in two clones that had not seen each other, are a conflict to settle: `batch.open` keeps, for each card, the batch the opener knew the card in (`prior`), and two batches neither of which knew the other stay a conflict while one of them is open, also when the other landed before the records met. The card follows the first, or the one that landed. `next` shows `card 12 is in B3 and B4 at once, opened in two places: neither lands until one is cancelled → minions cancel B4 --why "…"`, or, when one landed, `…: B3 brought it to the target already, so B4 cannot land: cancel it`. Landing the open one is refused and its report ends `B4 reported, held: …`; cancelling it settles the conflict.

### 3.4 Event types

Payload fields beyond the common ones. Fields named `card`, `batch`, `review` and the like hold event ids.

| `do` | Payload |
|---|---|
| `init` | `goal`, `target`, `mode` (`local`/`shared`), `loop` (6 lowercase base36 chars, random: the loop's id in branch and worktree names), `commit` (HEAD of the repository at that moment) |
| `goal` | `goal` (owner only) |
| `series` | `tag`, `title`, `criteria[]`, `state` (`open`, `closed`, `parked`) (declaring, closing, parking a series) |
| `card.add` | `no`, `title`, `why`, `plain`, `criteria[]` (`{text, by, check?}`), `class`, `difficulty`, `kind`, `area`, `tags[]`, `after[]`, `caused_by[]`, `from`, `from_cards[]` (the cards it came from), `related[]` (cards linked with no direction), `far_from[]`, `far_related[]` (the same two links to a card of another board: `board` (its id), `name` (its folder), `no`; absent on older records, read as none), `repo`, `rank`, `doc` (the card's document, markdown), `refs[]` (`"<system>:<key>"`, 6.7; absent on older records, read as none), `remark` (`{batch, url}`: the remark on a batch's pull request the card came from, 7.7.1 item 12), `out` (the one of `refs` the card goes out under, 6.7; absent on older records), `for` (`owner`), `needs[]`, `result` (`show`, `record`; absent is `merge`), `on` (the branch a record is made from), `origin{}` (a card taken from another board, 7.10: `board`, `name`, `card` (its id there), `no`, `linked[]`, `without[]`), `imported` (where a card brought over from a Jarl loop came from, 7.11) |
| `card.edit` | `card`, `set{}` (any `card.add` field) |
| `card.accept` | `cards[]` |
| `card.consider` | `cards[]`, `note`, `back` (`true` takes the cards out of consideration) |
| `card.mark` | `cards[]`, `state` (`dropped`, `deferred`, `open`), `why` |
| `card.rank` | `card`, `rank` |
| `card.done` | `cards[]`, `note` (declared done, for work with no commits) |
| `card.see` | `cards[]`, `note` (someone other than the author accepts the `see` criteria) |
| `card.return` | `card`, `why` (the owner says "not this": the card goes back to Ready with his words) |
| `tick` | `card` or `series`, `index` (criterion index, or null for all `owner` criteria) |
| `exhibit` | `card`, `file` (path under `local/exhibits/`), `caption`, `batch`; for one taken from another board `board` (its id) and `sha` (sha256 of the file) (7.10) |
| `card.origin` | `card`, `origin{board, name, card, no}`: another board sent back a card this board had given it (7.10) |
| `card.said` | `card`, `board`, `name`, `state`, `proof`, `note`, `done_when[]`, `at_n` (that board's logical clock when it wrote the file), `digest`: what another board says about the card (7.10) |
| `probe.add` | `no`, `card`, `cmd`, `files[]` (`{path, sha256}`), `run` |
| `probe.retire` | `probe`, `why` (owner only) |
| `batch.open` | `no`, `cards[]`, `prior` (for each card the batch the opener knew it in, or null, 3.3), `worker`, `model`, `repo`, `branch`, `base`, `worktree`, `here`, `bring` (the batch waits for its worker's checkout, 7.4.1), `built` (`decisions[]`: the decisions in force in its worker's brief; `defaults[]`: the open questions whose default it was built under), `result` (`show`, `record`; absent is `merge`), `copy_of` (the branch a record's copy is made from, the card's `on`), `on` (the batch whose pull request it stands on, 7.7.1) |
| `batch.report` | `batch`, `tip`, `cards{<card id>: {state, note, proof}}`, `not_covered`, `notes{<area>: text}`, `links[]` (addresses to look at) |
| `batch.green` | `batch`, `commit` (the checked merge `M`), `target` (the remote target's tip it was merged into), `tip` (the reported tip), `run` (7.7.1) |
| `batch.pr` | `batch`, `url` (the address of the batch's pull request, as given, 7.7.1), `base` |
| `pr.seen` | `batch`, `gates` (`green`, `red`, `pending`), `remarks[]` (the addresses of the remarks not resolved), `mergeable` (the forge lets it be merged now), `note`, `tool` (`true` when the tool ran `pr.status` and read the answer; otherwise it is what the agent `by` said) (7.7.1 item 10) |
| `pr.wake` | `batch`, `why` (a platform says something changed on the batch's pull request, 7.7.1 item 10) |
| `batch.join` | `batch`, `cards[]` (cards filed from a remark on its pull request that join it, 7.7.1 item 12) |
| `batch.fail` | `batch`, `kind` (`conflict`, `markers`, `red`, `busy`, `waits`, `probe`, `guard`, `closed`, `ruling`: a decision or a default it was built under no longer holds), `detail`, `run`, `commit` (the kept merge commit for `busy`; the target's tip for `conflict` and `waits`), `card` (the defect a `waits` holds landings for), `files` (every file with markers, for `markers`) |
| `batch.land` | `batch`, `commit`, `checked` (with `deliver pr`: the merge `M` the landing check ran on, whose runs count as proof), `run`, `auto`, `protect[]`, `lines`, `result` and `kept` (a batch whose result is `show` or `record`: no commit, the kept branch of a show) and `tip` |
| `batch.keep` | `batch` (owner only: the kept branch of a show stays when its cards are done or dropped) |
| `batch.sweep` | `batch`, `branch` (the kept branch of a show was removed because its cards are done or dropped) |
| `batch.reverting` | `batch`, `commit` (the revert, made and checked on the fetched target), `branch` (where it waits for its pull request), `why`, `run` (7.7.1, item 7) |
| `batch.revert` | `batch`, `commit`, `checked` (with `deliver pr`: the revert commit the checks ran on, when the target holds it in another commit), `why` |
| `batch.adopt` | `batch`, `worktree`, `branch` (a checkout the platform made becomes the batch's, 7.4.1) |
| `batch.takeover` | `batch`, `worker`, `model`, `why` |
| `batch.cancel` | `batch`, `why` |
| `run` | `no`, `check`, `cmd`, `repo`, `where` (`batch`, `target`, `review`, `other`), `batch`, `review`, `probe`, `commit`, `dirty`, `state` (`done`, `running`), `exit`, `secs`, `tail`, `not_covered`, `pid`, `expect` (`pass`, `fail`), `flaky`, `tampered` |
| `run.end` | `run`, `state` (`done`, `lost`, `gap`: cut off by a gap in the engine's rounds, 11.4), `exit`, `secs`, `tail` |
| `review.open` | `no`, `kind` (`batch`, `debt`), `batch`, `repo`, `from`, `to`, `area`, `reviewer`, `model`, `worktree`, `round`, `code` (sha256 of the one-time code), `borrowed` (a debt review in the caller's own checkout, which the tool does not remove) |
| `review.code` | `review`, `code` (a new hash, when the engine starts a reviewer again) |
| `review.verdict` | `review`, `verdict` (`approve`, `changes`, `findings`), `findings[]` (`{title, why, plain, where, blocks, confirmed, probe, about, kind, difficulty, card}`), `covered`, `not_covered`, `drift[]` |
| `decision` | `no`, `text`, `scope[]`, `replaces[]`, `accepts`, `until`, `boundary`, `answers`, `overturns` (the decision the owner overturned with it), `imported` (where a decision brought over from a Jarl loop came from, 7.11) |
| `question` | `no`, `text`, `default`, `options[]`, `blocks[]`, `refs[]` (references it holds, 6.7; absent on older records, read as none), `to` (`owner`, `lead`, `outside`), `who` (`outside`: who is asked), `card`, `review` (the review whose drift line it is), `about` and `detail` (a question the engine writes itself: the batch or review it is about, and the cause in agents' words), `remark` (`{batch, url}`: a remark on a pull request that is the owner's to answer, 7.7.1 item 12) |
| `answer` | `question`, `text`, `scope[]`, `who` (an answer to a question to someone outside: who gave it) |
| `config` | `key`, `value` |
| `note` | `area`, `text` |
| `renumber` | `target`, `no` |
| `number` | `target`, `no` (the number the driving clone gives a card filed under a label, 3.3) |
| `seen` | (the owner looked at the board) |
| `fine` | `label` (the owner looked at a protection change and it is fine) |
| `engine` | `on`, `machine` (the name of the machine that turned it on, 10.1.1) |
| `agent.start` | `no`, `role` (`worker`, `reviewer`, `lead`, or `visit`: a caretaking visit of a batch's pull request, 7.7.1 item 10), `ref` (batch, review or lead call), `runner`, `model`, `pid`, `attempt` |
| `agent.end` | `agent`, `state` (`done`, `failed`, `lost`, `timeout`, `limit`, `gap`, `remote`), `exit`, `secs`, `usage` (`{input, output, cost}` when the runner reports it), `limit` (with `limit`: what the platform printed, from the match on), `gap` (with `gap`: `{from, to}`, 11.4) |
| `remote.down` | `repo`, `remote`, `said` (git's first line), `batch` (the batch whose landing it stopped) (11.4) |
| `remote.up` | `repo` (a fetch succeeded again) |
| `batch.retry` | `batch` (the engine tries a landing that the remote stopped) |
| `lead.open` | `no`, `situation` (`stuck`, `escalated`, `stalled`, `shape`), `ref` |
| `lead.close` | `lead`, `note` |
| `owed.line` | `system`, `moment` (`enter:<column>`, `leave:<column>`, `done`, `back`), `text` (`null` takes the line off) (owner only, 6.8) |
| `ref.state` | `ref`, `columns[]` (the columns its cards stood in), `done` (where a reference stood when the tool last compared, 6.8; the tool writes it) |
| `duty` | `no`, `system`, `moment`, `ref`, `text` (with the reference filled in), `line` (the `owed.line` it comes from), `cards[]` (the cards that carried the reference) |
| `duty.done` | `duty`, `note` (what was done outside) |
| `duty.skip` | `duty`, `why` |
| `close` | `summary` |

## 4. Configuration

Configuration is the fold of `config` events over these defaults. `minions config` prints the effective values; for `worktrees` it prints the value in force, and when `MINIONS_WORKTREES` set it, it says so (`config --json` then carries `worktrees.from`).

| Key | Default | Meaning |
|---|---|---|
| `target` | branch checked out at `init` | branch that work lands on |
| `intake` | `guarded` | who may put cards into Ready: `open`, `guarded`, `closed` (6.2) |
| `mode` | `balanced` | review policy preset: `fast`, `balanced`, `strict` (6.6) |
| `review.routine`, `review.standard`, `review.critical` | from `mode` | `none`, `checkpoint`, `before`; an explicit key overrides the preset |
| `checks.<name>.cmd` | none | shell command of a named check |
| `checks.<name>.heavy` | `false` | a heavy check is never repeated by a reviewer and may run detached |
| `checks.<name>.exclusive` | `false` | the check runs alone on this machine: the tool takes a machine-wide lock for it |
| `checks.<name>.retries` | `0` | reruns after a red result; red then green on one commit marks the run flaky |
| `checks.<name>.timeout` | `1800` | seconds |
| `land.check` | the first check the board was given, whatever its name | check run on the merged result |
| `land.probes` | `all` | probes run on the merged result: `all` standing probes, or `batch` (only the batch's own) |
| `land.auto` | `true` | land at report time when the gate allows |
| `land.size` | `1048576` | bytes; a landing that adds or changes a file larger than this is flagged as a protection change (9) |
| `deliver` | `local` | how work reaches the target: `local` (the tool moves the target after the landing check, 7.7) or `pr` (through pull requests into the target on the remote, 7.7.1) |
| `deliver.remote` | `origin` | the remote whose target branch a board with `deliver pr` fetches and looks in |
| `sync.push` | `false` | the owner's: `sync` pushes a shared record's line (7.12); off, it commits and fetches only |
| `pr.depth` | `2` | with `deliver pr`, the most batches in one stack of pull requests, each standing on the one below (7.7.1, item 8); `1` stacks nothing |
| `pr.open` | `3` | with `deliver pr`, the most batches that wait for their pull request at once (green at the reported tip, recorded or not); while that many wait, nothing new is dispatched (7.7.1, item 10) |
| `pr.visit` | `30` | minutes between two caretaking visits of one pull request, and between two looks of `pr.status` (7.7.1, item 10) |
| `pr.status` | none | a command of the owner's that answers a pull request's state, run by the shell with `MINIONS_PR_URL`, `MINIONS_PR_BRANCH` and `MINIONS_PR_BASE` set; it prints one JSON object `{"gates": "green|red|pending", "remarks": ["<address>", …], "mergeable": true|false}` (7.7.1, item 10) |
| `merge.by` | `owner` | who merges the pull requests of the record's own repository: `owner` or `worker`, the worker that stays with the pull request (7.7.1, item 11); `merge.by.<name>` says it for the repository `repo add` named so, `owner` by default as well |
| `checkpoint.cards` | `15` | review debt threshold in cards |
| `checkpoint.lines` | `2000` | review debt threshold in changed lines |
| `checkpoint.check` | `full` when `checks.full` exists | check expected green at the tip for the release gate |
| `rounds` | `2` | most review rounds on one batch |
| `attempts` | `3` | most times one batch comes back to its worker before the lead is called; a landing conflict with a tip of the target the batch has not met before is not counted |
| `takeovers` | `2` | most times one batch is taken over; after that the engine asks the owner |
| `batch.max` | `8` | most cards the tool proposes for one batch |
| `wip` | `3` | most open batches at once; a batch held by a target that is red by itself (7.7) does not count, nor one green at its reported tip that waits for its pull request, which counts against `pr.open` instead (7.7.1) |
| `stale` | `30` | minutes without a commit, an uncommitted change or an event before a batch with no known process shows as stale |
| `worktrees` | `<repo parent>/<repo name>.minions/{name}` | pattern for worktree paths; `{repo}` and `{name}` are substituted and a leading `~` is the user's home folder; the environment variable `MINIONS_WORKTREES` overrides it |
| `dispatch.bring` | `false` | batches are opened for a checkout the platform makes (7.4.1) |
| `agents.<role>.<difficulty>` | none; `runner preset` writes them | what to start for a role at a difficulty: a model and `name=value` options, `provider=<id>` among them (11.2) |
| `models.<role>.<class>` | none | the older way, still read where no `agents` line answers: text passed to runners as `{model}` and printed with spawn prompts |
| `runner.<role>.cmd` | none | command the engine starts an agent with (11.2); roles `worker`, `reviewer`, `lead` |
| `runner.<role>.usage` | `none` | how usage is read from the agent's output: `claude-json`, `codex-jsonl`, `copilot-file`, `none` |
| `runner.<role>.output` | `text` | how the agent's output is read for people: `claude-stream`, `codex-jsonl`, `copilot-jsonl`, `t3-json`, `text` (11.2) |
| `runner.<role>.timeout` | `7200` | seconds |
| `runner.<role>.session` | `local` | where the runner starts its agent: `local` (a child of the engine, with its environment) or `remote` (in another program's session, which does not inherit the engine's environment; 11.2) |
| `runner.<role>.limit` | the platform's, else none | a regular expression for what the platform prints when credit or a usage limit ran out (11.3) |
| `credit.pause` | `30` | minutes the engine waits after an agent ended on a credit or usage limit before it tries one agent again (11.3) |
| `remote.pause` | `5` | minutes between the engine's tries of a remote that cannot be reached (11.4) |
| `remote.timeout` | `60` | seconds a fetch, `ls-remote` or push may wait for a remote; one that has not answered by then cannot be reached (11.4); `0` sets no limit |
| `engine.gap` | `5` | minutes without a round of the engine that count as a gap in its rounds; `0` counts none (11.4) |
| `budget.agents.day`, `budget.tokens.day`, `budget.usd.day` | none | ceilings per calendar day; the engine stops starting agents at the first one reached |
| `shell` | the system's | shell that runs checks and probes, when the system's own is not wanted (for example a path to bash on Windows) |

### 4.1 What only the owner changes

An act of the owner is a command with `--words "<his exact words>"`, or an act on the board page. The words must hold at least one letter or digit. `--by owner` and `MINIONS_BY=owner` do not make an act his: without words they are refused.

Agents cannot change what protects. These always need the owner's words:

- `init` and the goal;
- every configuration key except `wip`, `batch.max`, `stale`, `pr.open` and `pr.visit`. That covers the intake, the review mode and its keys, every key of a check (defining one, changing its command, its retries, its timeout), the landing keys, the checkpoint keys, `rounds`, `attempts`, `takeovers`, the models, the runners, the budgets, the shell, `pr.status` and `merge.by` with every `merge.by.<name>`;
- turning the engine on;
- a decision with `--accepts` or `--boundary`, and one that replaces or ends a decision of the owner;
- accepting a card; dropping, putting away or reopening an accepted card; declaring, closing, reopening, putting away or bringing back a series;
- on an accepted card: lowering its class, changing its kind, changing or removing a `[see]` or `[owner]` criterion, removing any criterion, changing its tags (a tag can put a card away), and making it wait `after` a card that is not accepted;
- a new series: giving a card a tag that no series has yet (6.5);
- the table of what is owed outside (6.8): setting, changing or taking off a line;
- retiring a probe; `stop`; `fine`; `close`.

`seen` is not a command: only the board page records it, when the owner presses "I have seen these". The list of what was recorded in his name ends at the last `seen` that came from the board, so an agent cannot hide an invented act behind an invented `seen`.

The worker of an open batch cannot edit the cards of that batch at all: it reports, and the report is the record.

An agent that needs one of these asks: `minions ask "<question>" --blocks <cards>`. Work that does not depend on the answer goes on.

Nothing here proves who is typing: agents and the owner are the same user of the machine. A program of that user can read the page's token and the reviewer's code and can post to the board's own route. What the tool guarantees is narrower and checkable: nothing of the owner's is recorded without words, every act says how it arrived, and the board lists everything recorded in his name since his last visit, so an invented quote is seen. The name `owner` is refused as the name of a worker or a reviewer.

## 5. Calling the tool

```
minions <command> [arguments] [--root <dir>] [--by <name>] [--words "<owner's exact words>"] [--json]
```

- **Root.** The record is found, in order: `--root`; `MINIONS_ROOT`; the file `minions-root` in the git directory of the current checkout (`git rev-parse --git-dir`), which `dispatch` and `review` write into the worktrees they create; `.minions/` in the current directory or a parent; `.minions/` at the top of the main checkout when the current directory is a linked worktree. A record found inside a linked worktree is the copy git made of a shared record, never the record: the tool then uses the record at the same place in the main checkout. Inside a check or a probe (`MINIONS_DIR` is set) `MINIONS_ROOT` moves to the end: a record found from the current directory wins, so a board the check builds for itself is the one it writes to, and `MINIONS_ROOT` serves only where nothing else is found. When none is found and records exist below the current directory (searched four levels deep), the refusal lists them.
- **Who.** `--words` with at least one letter or digit marks the act as the owner's (`by: "owner"`, `via` the caller). Otherwise `--by`, else `MINIONS_BY`, else the worker of the batch whose worktree the call runs in, else `lead`; the name `owner` is refused there. `verdict` is by the reviewer named in the review and needs the review's code (7.6).
- **Structured input.** Commands that take JSON read it from `--file <path>`, from stdin when the argument `-` is given, and otherwise from the inbox: `report B3` reads `<root>/.minions/local/inbox/B3.json`, `verdict V2` reads `…/inbox/V2.json`. When the inbox path holds a space, a brief names instead a file of the same label in the system's temporary directory (`minions-inbox-<hash of the root>-B3.json`), whose path holds none, and `report` and `verdict` then read that file and no other: an agent that splits a path at spaces still writes where the tool reads, and a file that someone left in the record's own inbox is never taken for the one the brief asked for. The tool never reads stdin without `-`. A read inbox file is removed after the command succeeded.
- **Loose input.** Card lists accept `12`, `#12`, `12,13`, `12 13`, `12-15`, `tag:<t>`, `all`. Labels are case-insensitive. A criterion without a marker is accepted (6.3). When the tool had to interpret something it prints one line starting `read as:`.
- **Refusals.** The tool refuses for meaning, never for form. A refusal prints `minions: <what is wrong>` and a line `try: <the corrected command with the caller's values filled in>`, on stderr. The `try:` line is a command that works as printed from where the caller stands, so it carries `--root` when the caller gave one. When no single command sets it right, the line starts with `do:` and says what to do in words. Exit codes: 0 done, 1 refused, 2 unknown command or missing argument. `run` also exits 1 when the check it ran was red, and `gate` when the board is not ready.
- **Output.** Short. A command that changes the board prints one line of what happened and, where there is an obvious next move, a line `next: <command>`. `--json` prints the result as one JSON object for the read commands.
- **Own name.** When the tool prints a command for an agent to run, it prints `minions …` if a `minions` on `PATH` resolves to this installation, and `node "<absolute path>/minions.mjs" …` otherwise. An output of several lines (a digest, a brief, `owner`, `health`) says the long form once, in a first line `minions below is: node "<absolute path>/minions.mjs"`, and writes `minions` in the rest.
- **Small things.** Counts are worded in the singular and the plural (`1 card`, `2 cards`). A part that would read `0 of 0` is left out.

## 6. The board

### 6.1 Cards

Fields: `title`, `why`, `plain`, `criteria`, `class` (`routine`, `standard`, `critical`; default `standard`), `difficulty` (`mechanical`, `ordinary`, `hard`, `hardest`; default `ordinary`; how hard the work is, which chooses the agent to start (11.2), while `class` is the risk, which chooses the review), `kind` (`task`, `defect`, `idea`, `requirement`; default `task`), `area` (free text, the territory key), `tags` (the series it belongs to), `after` (cards that must be done first), `caused_by` (cards whose work caused this defect), `from` (the decision, review, batch, run or question it comes from), `from_cards` (the cards it came from: an analysis from the idea it analyses, a task from a meeting item), `related` (cards linked with no direction: an issue from a meeting hung on a task), `repo` (name; default the record's own repository), `rank` (order inside a column; lower is earlier), `refs` (the things outside the card is about, 6.7), `for` (`owner`: the owner's own task, below), `needs` (names of what a machine must reach to work the card, below), `doc` (a document in markdown, at most 20 000 characters: what an analysed item says beyond its title, its why and its criteria, such as the examples that make a requirement checkable).

`plain` is the line for the owner; `title` and `why` are for agents. It is one to three sentences in the language of the owner's own words on this board: what goes wrong or what he gains, when he would meet it, and what he loses if it is not done; no file, function or setting names, no card or batch numbers, none of the tool's own terms. A card filed without the owner's words needs one (`add --plain`, key `plain` in a list), and so does every `found` entry of a report (7.5) and every finding of a verdict (7.6), since any of them can become a card. Without it, or with one that holds what the owner does not read (a backtick, a card or batch number, a label such as `B12`, a file name, a command flag, a function call), or longer than 500 characters, the call is refused, records nothing, and prints the corrected command or what to add to the file. The owner's own cards need none. Anybody may set `--plain` alone on a card that exists, without the owner's words, even the worker of the card's open batch. The cards the tool files by itself (a flaky check, a target red by itself) carry a plain line the tool writes. A card without one is shown as before.

A question to the owner is read by him too. When `ask` to the owner comes without his words, its text, its default and each option are checked the same way (a missing default or no options are fine), and so is every `drift` line of a verdict (7.6). The refusal names the part and records nothing. A question to the lead or to someone outside is not checked.

The tool's own questions to the owner follow the same rule: a reached daily budget, a runner that cannot start, a lead call that no lead decides (no lead runner, or `attempts` leads ended without a decision), and the takeover limit (the engine asks it, and `takeover` prints it for `ask`). Each is a fixed sentence in Polish or in English that says what he decides, and quotes the plain line of one of its cards (its title when it has none and the title passes the check; nothing when neither passes). It is Polish when the owner's latest words, the ones `His words` quotes, hold a Polish letter or two common Polish words, and English otherwise; the English budget question is `the daily budget of <x> is used: raise it or wait for tomorrow`. The default of a drift question is in that language too (`zostawić jak jest`, `leave it`). Labels, card numbers and a runner's error stay out of the text: the question keeps them as `detail`, which `show Q<n>` prints as `for agents: …` and the engine's log shows. The engine asks once for each runner failure (its batch or review and its error) and once for each takeover limit reached, whatever the words of the question.

The worker's, the reviewer's and the lead's briefs say how to write it and quote the owner's latest words of four words or more (`His words: "…"`, cut to 140 characters; words that did not come from the page's buttons first), so the agent sees his language; with no such words the quote is left out.

Column of a card, derived:

| Column | When |
|---|---|
| `ideas` | not accepted, and not in consideration |
| `considering` | not accepted, and taken into consideration with `consider`, or a card that came from it (`from_cards`) is in Doing. An idea is taken in to be analysed before the owner lets it in; it holds nothing and nobody works it |
| `ready` | accepted, in no open batch, not landed, not declared done. It is **blocked** while a card in `after` is not done or an open question names it in `blocks`. It is **unshaped** while it has no criterion and no probe |
| `doing` | in an open batch that has not landed |
| `checking` | landed or declared done, and something is still missing: a criterion, a probe, or a review the policy requires before the card counts |
| `done` | landed or declared done, and every criterion and probe is satisfied |
| `owner` | the owner's own task (`for: owner`), not done: proposed while not accepted, his once accepted |
| `agreed` | a requirement (below) that is accepted and not delivered |
| `delivered` | a requirement that is accepted, not changed since agreed, and either ticked by the owner since it was last agreed, or cut to the end (`cut --finished`) with every card that came from it (`from_cards`) and is not dropped done and its own `[run]` and `[see]` criteria proven on the target (below) |
| `parked` | marked deferred, or in a parked series |
| `dropped` | marked so |

A **requirement** (`--kind requirement`) is something to agree on, never work for a worker: the tasks cut from it are (`add "<task>" --from <requirement>`). It moves through `ideas` and `considering` as an idea does; accepting it, by the same means that let a card into Ready (the owner's words, or a decision whose `accepts` matches it), puts it in `agreed` instead of Ready. It is never in a batch: `dispatch` and `land --here` refuse it with `card 12 is a requirement: it is agreed, never worked; the cards cut from it are worked` and the move `add "<a task cut from it>" --from 12`; `done` refuses it (`it is delivered when cutting it is finished and its own criteria are proven on the target, or by the owner's tick`, with the move `cut 12 --finished --note "…"`); no proposal of `next` holds it, so the engine never takes it. A card that waits `after` a requirement waits until it is delivered; a delivered requirement counts as done in a series.

Agreeing a requirement **pins its text**: the record keeps what it was agreed on, which is its title, its plain line, its criteria (with the check of each `[run]` one) and its document. Any of them may change later (`edit 12 --title`, `--plain`, `--c`, `--doc`); a change by an agent makes the requirement **changed since agreed**: its line says so, `show` prints `changed since agreed: its cards not started wait until the owner agrees it again (minions accept 12 --words "…")` and under it the difference, line by line (`- ` the agreed line, `+ ` the line now, each part as `title: …`, `for the owner: …`, `criterion: [run:fast] …` and the lines of the document after `document:`, 40 lines at most, then `minions show 12 --doc`), and the board state carries `changed` and `diff`. While it is changed, every card cut from it that is not in a batch, landed or done is held (`blocked by: requirement 12, changed since agreed`): `dispatch` and `land --here` refuse it, as they refuse a card that waits for an answer. Every card cut from it that was in a batch, landed or done when the text changed is **built to the earlier text** (`show 14`: `built to the earlier text of requirement 12: someone confirms it holds to the text as it reads now (minions confirm 14 --note "…")`) until someone who did not work it confirms it (`confirm 14 --note "<what you compared>"`); a card that comes back to Ready loses the mark, since it is built again: returned by the owner, its batch cancelled, reported stuck or missing, left out of a merged pull request, or its landing reverted. Every change of the agreed text also takes back the mark that cutting it is finished, since that mark was given for the earlier text. `accept 12 --words "…"` on a changed requirement agrees it again: the text as it reads now becomes the agreed text and its held cards are free; its line names `cut 12 --finished` when the mark is gone. A change the owner makes himself (`edit 12 … --words "…"`) is agreed at once, and only that change: the parts he set (title, plain line, criteria or document) become agreed as he set them, while a change an agent made to another part still waits, shown with its difference, until he agrees it (`accept`). His change still marks the started cards built to the earlier text and takes back the cut mark. `next` shows a changed requirement (`requirement 12 changed since agreed: …`, the owner's move) and each card built to an earlier text (`card 14 was built to the earlier text of requirement 12: …`, `confirm 14`), also once the owner's tick delivered the requirement; the engine takes neither.

A requirement is **delivered** only on its own proof, never by a count of the cards cut from it. It is delivered when the owner ticks it (`tick 12 --words "…"`, after it was last agreed), or when all of these hold: cutting it is marked finished (`cut 12 --finished --note "<why nothing more is cut from it>"`; `cut 12 --open --why "…"` takes the mark back), every card cut from it that is not dropped is done and none is built to the earlier text, and each of its own criteria is proven after the last of these moments (its agreement, the mark, the landing or `done` of each card cut from it, the owner's return of it): a `[run]` criterion by a green run of its check on the target, a `[see]` criterion by a `see` of the requirement by someone who worked or declared done no card cut from it, an `[owner]` criterion by his tick. A requirement with no `[run]` or `[see]` criterion of its own is delivered only by the owner's tick. A change since agreed takes delivered away until it is agreed again. Its line in `add`, `accept`, `show` (`requirement: agreed · …`), `list cards` and `board` gives, in this order: `changed since agreed` when it is; how it was delivered (`by the owner's tick` or `its own criteria proven on the target`); beside it, never instead, how many cards came from it, how many of them are done and how many have a proof the tool saw (a green run of a `[run]` criterion or a green probe): `2 cards came from it: 1 done, 1 with a proof the tool saw`, `nothing cut from it yet`, or `2 cards came from it, all done`; how many are built to the earlier text; and, while it is agreed and not changed, what it still lacks: `cutting not finished`, `its own criteria not proven on the target`, or `no [run] or [see] criterion of its own: only the owner's tick delivers it`. `show` gives its own criteria under `done when:` with what proves each, and `cutting finished: <who>: <note>`; the board state carries `delivered_by` (`proof`, `tick`), `cut_finished`, and for each card cut from it `earlier`.

The **owner's own task** (`--for owner`) is work only he can do (only he reaches production) or an action an agent proposes to him. It is never dispatched (`card 12 is the owner's own task: he does it himself, and nobody is sent to it`, with the move `tick 12 --words "…"`) and no proposal holds it, so the engine never takes it. Filed with his words it is his at once. An agent may file one without his words: it carries its plain line (6.1) and what it is about (its `why`, a card in `from` or `related`, or a reference), otherwise it is refused and nothing is recorded; it is then **proposed** and waits in the column `owner` until he takes it (`accept`) or drops it (`drop … --words`; dropping or putting away an owner's task is his, accepted or not). No rule of 6.2 but his words or `accept` lets it in. `tick 12 --words "…"` closes it: it records his acceptance when it was proposed, the tick of its `[owner]` criteria when it has any, and `card.done`; `done 12` closes it only with his words. A card that waits `after` it is held until it is closed. `owner` lists these under `what you do yourself:`, apart from the questions and the ideas, one line each with the cards it holds and the move (`take it: … accept 12 · not yours: … drop 12` while proposed, `when it is done: … tick 12` once his), and under it its plain line; `next` counts them in `on the owner` (`2 tasks of your own`); the board state carries them as `own`.

A card **needs** what a machine must reach to work it (`--needs <name>`, several; a name is one word of letters, digits, `.`, `-` and `_`): the test environment that only one virtual machine reaches. What a machine reaches is said on that machine and kept in its own `local/reach.json` (`{ "reach": ["test-vm"] }`), never in the record, since a shared record is read on machines that reach different things: `reach <name>…` adds, `reach --drop <name>` removes, `reach` lists. `dispatch` refuses a card whose needs this machine lacks (`this machine cannot reach test-vm: card 21 stays in Ready`, with the move `reach test-vm` for a machine that does), proposals keep cards with different needs apart, the engine skips such a proposal, `next` names what is missing (`card 21 stays in Ready: it needs test-vm, which this machine cannot reach → minions reach test-vm`; a batch that came back after this machine stopped reaching its need: `B4 came back: …; it waits for a machine that reaches test-vm`, a move the engine does not take), the engine's plan shows it waiting for `a machine that reaches test-vm`, and `show` marks each need this machine cannot reach. Such a card does not hold its area: proposals set it apart before they keep one group per area, so the other cards of that area are still offered and dispatched. `takeover` refuses a batch whose cards need what this machine does not reach, or hold a card no worker may carry (a requirement, the owner's own task), and the engine starts no worker again on such a batch; its plan shows that worker waiting for `a machine that reaches test-vm`. A card in an open batch becomes a requirement or the owner's own task, changes what it needs, or changes where its result goes only after the batch is cancelled: `edit` refuses it with the `cancel` move. `land --here` refuses a card whose needs this machine lacks, as `dispatch` does. An agent does not file the owner's own task as done (`add --done`): only his words close it.

A `found` entry of a report (7.5), and a finding of a verdict (7.6), carries `kind`, `for`, `needs`, `result` and `on` as a card does (a confirmed blocker of a debt review stays a defect); a value a card would refuse refuses the report, and nothing is recorded. An owner's task found this way comes from the batch, which says what it is about, and is proposed.

A card says where its **result** goes (`--result`): `merge` (the default: the work lands on the target, 7.7), `show` (the work is kept on a branch for someone to look at, and nothing is merged) or `record` (only what the report hands in is recorded: a document, an exhibit, a found card). A batch never mixes them: `dispatch` refuses cards whose results differ, and proposals keep them apart. A record is made from a copy of the target as it stands, or of the branch `--on <branch>` names (`--on` goes only with `record`; all cards of one batch name the same). Changing where an accepted card's result goes, what it needs, or whether it is the owner's own task is the owner's, as changing its kind is. Neither `show` nor `record` is worked in place (`--here`) or attached with `land --here`.

- **show.** The batch works on a branch of its own as a merging one does. Its report is refused when it hands in no exhibit that is a file in its worktree and no address in `links` (`B3 is shown, not merged, and its report gives nothing to look at`), and nothing is recorded. When it would land, the tool keeps the reported tip under the branch `minions/<loop>/show-B<no>-<slug>`, removes the worktree and the batch's own branch as a landing does, merges nothing, runs no landing check, and answers `B3 shown: its work is kept on the branch <name>, to look at: <links>; nothing was merged into main · 21 checking`. `show` of the card names the branch. Its cards wait in Checking until someone who is not their author looks (`see` by another, or a review of the batch that found no confirmed blocker about the card), and for the owner's tick where a criterion is his; a `[run]` criterion is satisfied by a green run of its check in the batch at the reported tip. When every card of the batch is done or dropped, the next command that writes removes the kept branch and records `batch.sweep`, unless the owner said `keep B3 --words "…"` first.
- **record.** The batch's worktree is a detached copy of the target's tip, or of the `--on` branch; a worker who brings its own checkout (7.4.1) makes its branch from that branch. Its report is taken with uncommitted files, since nothing of it lands, and is refused when it holds no document, no exhibit and no found card. A card's entry in the report may carry `doc` (markdown, the same limits as 6.1), which the tool records as the card's document; a report of a batch with another result that carries one is refused. When it would land, the tool merges nothing, runs no landing check, removes the copy (it leaves a checkout that holds commits beyond its base, and says so) and answers `B3 recorded: nothing was merged into main · 21 checking`.
- With `deliver pr`, a show or a record whose cards wait on a card in an open pull request stands on that batch as a merging one does (7.7.1): the show's branch and the record's copy start from that pull request's branch, and the brief and `dispatch` say it makes no pull request of its own. A record that names `--on` and also waits on an open pull request is refused, since one copy cannot be both.
- The landing check does not run for either, and neither moves the target, whatever any check says. Reviews follow the card's class as for any batch (6.6): `before` holds the batch until a review of its branch passes; neither joins the review debt, since nothing of them reaches the target, so a `[see]` criterion of theirs needs a `see` or a review of the batch.

### 6.2 Acceptance: what lets a card into Ready

A card is accepted at `card.add` when one of these holds:

1. the owner filed it (`--words`, or the board page);
2. its kind is `defect`, it names where it was found in work the owner asked for, and the tool saw it: it carries a probe that failed when it was registered. Where it was found is one of: `from` a review that has handed in its verdict; `from` a batch that holds an accepted card and has reported; `from` a red run of a configured check or of a standing probe on the target (that run is then what the tool saw, and no probe is needed); or `caused_by` a card that is accepted and has landed. The work must be work the owner let in himself: the card the defect is charged to (`caused_by`) was accepted under rule 1, 3 or 4 or by `accept`, not under this rule, and a defect charged to no card needs that of every card in the scope of the review or batch it comes `from`. So a defect found in the fix of a defect waits in `ideas`, however well it is shown: work the owner did not ask for makes no more work by itself. A red run of a configured check or of a standing probe on the target is exempt, because that is the owner's own guard failing. A defect that nobody could show with a failing command waits in `ideas` like any other proposal: a reviewer or a worker can always find one more thing, and only the owner decides whether it is worked;
3. a decision in force has an `accepts` selector that matches it (selectors: `kind:<k>`, `area:<a>`, `tag:<t>`, `by:<name or prefix*>`, `class:<c>`, `ref:<system>` (a card that carries a reference of that system, 6.7; `ref:<system>:<key>` names one), `from:remark` (a card filed from a remark on a pull request, 7.7.1 item 12), joined by spaces meaning "and");
4. intake is `open` and its kind is not `idea` or `requirement`.

Otherwise it waits in `ideas` until `minions accept`. A card in `considering` waits the same way: it leaves by `accept`, `defer` or `drop`, exactly as an idea does. Under `closed` intake rules 2 and 3 do not apply either; a confirmed blocker of a debt review then waits in `ideas` too, first in what waits on the owner, marked as holding the release.

Acceptance is decided when the card is filed. A later `edit` of its kind, `from` or `caused_by` does not accept it.

A defect accepted under rule 2 and filed with no class is `routine`: the probe or the check that showed it decides whether it is fixed, so below `strict` its landing is not reviewed again (6.6). It is `critical` when a card it is charged to is critical.

### 6.3 Criteria

A criterion is one line with a marker that says who or what proves it:

| Marker | Proved by | Satisfied when |
|---|---|---|
| `[run]`, `[run:<check>]` (aliases `[test]`, `[check]`) | an observed run | a run of that check (the landing check when none is named) with exit 0, `expect: pass`, on a clean tree, at the landing commit of the card or at a later commit of the target that contains it. A tree is clean when no tracked file has an uncommitted change; files git does not track do not count. A run with no commit proves nothing |
| `[see]` (aliases `[read]`, `[review]`) | judgement by someone who is not the author | a review whose scope contains the card's landing ended with no confirmed blocking finding about the card, or a `card.see` by someone other than the worker of its batch |
| `[owner]` | the owner | a `tick` |

A line with no marker reads as `[run]` when a landing check is configured and as `[see]` otherwise, and the tool says so (`read as:`).

`[run:<check>]` names a configured check. On a card declared done with `done`, which has no landing commit, `[run]` is satisfied by a green run of that check on a clean tree at the tip of the target of the card's repository, made after the declaration.

### 6.4 Probes

A probe is one shell command that exits non-zero while the thing its card describes is wrong.

- `probe <card> "<command>"` registers one. The tool runs it at once in the target checkout (or in the current checkout when the call runs inside a checkout of the card's repository) and requires a non-zero exit. A probe that passes is refused: `the probe passes already: it shows nothing`. Timeout 300 s.
- The worker of the open batch that holds the card cannot register a probe for it.
- A probe command names its files with the placeholder `{probes}` (`node {probes}/V2-k3f9a0qz/back-pin.mjs`), which the tool replaces with the record's `probes` directory on the machine that runs it. Those files are hashed (sha256) at registration. A file the command names there must exist at registration; a missing one is refused. Before every run the tool compares the hashes; a changed file makes the run `tampered`, which counts as red and names the file.
- A review keeps its probe files in `probes/V<n>-<writer>/`: its number, then the writer id of the clone that opened it, taken from the id of its `review.open` event. Two clones of a shared record can each open a review V2 before their records meet; their folders differ, so neither writes over the other's files. The reviewer brief names the folder.
- A card with a probe is satisfied on that probe when a run of it with exit 0 exists at the card's landing commit or a later commit of the target that contains it.
- A probe of a done card is **standing**. Standing probes run at every landing (`land.probes: all`). A standing probe that turns red makes the landing red and the answer names the card it guards: `P7 (card 41: <title>) fails after this change`.
- `probe retire <P> --why "…" --words "…"` takes one off guard. Owner only.
- `add … --probe "<command>"` files a card and registers its probe in one call. Finders of defects (testers, reviewers) are expected to file that way.

### 6.5 Series

A series is a tag. It exists when it is declared or when a card carries it. A card can carry any number of the series that exist.

A new series is the owner's. `add`, bulk `add`, `edit` and the `found` entries of a report refuse a tag that no series has yet unless the call carries his words. The refusal lists the series that exist and says to ask him. A refused list or report records nothing. With his words a new tag starts a series and needs no declaration. The tags the tool sets itself, `blocker` (7.6) and `flaky` (7.5), need nobody's words.

- `series <tag> [--title "…"] [--c "<criterion>"]… --words "…"` declares a series the owner cares about as a whole: it gets a title, criteria of its own, a progress line on the board, and it is closed by the owner (`series <tag> --close --words "…"`). Agents cannot close one.
- `series <tag> --park [--why "…"]` puts the whole series away: its cards that are not done show as parked and nobody works them. `--unpark` brings it back.
- A decision can be scoped to a series (`--scope tag:<t>`): it reaches every brief that holds a card of the series.
- A card can be filed as already done, as a register entry: `add "<title>" --done [--note "…"] --tag <t>`.

### 6.6 Review policy

| Mode | routine | standard | critical |
|---|---|---|---|
| `fast` | none | none | before |
| `balanced` | none | checkpoint | before |
| `strict` | checkpoint | before | before |

- `before`: the batch does not land until a review of it has ended with no confirmed blocking finding, or every blocking finding had a probe and every probe now passes.
- `checkpoint`: the batch lands at once and joins the **review debt**. A debt review (7.6) pays the debt.
- `none`: no review. A `[see]` criterion on such a card still needs a `card.see` or a review, so a landed batch that holds an unsatisfied `[see]` criterion is in the debt too.

A batch takes the strictest requirement among its cards. While the debt of an area is over twice a threshold, no new batch is proposed or dispatched in that area.

### 6.7 References to things outside

A card can say which things outside the board it is about: a ticket of a tracker, a meeting, a mail. A reference is a name and a key, `<system>:<key>`, such as `jira:ABC-12` or `meet:2026-12-01-planning`. The tool never contacts the system (1.1): it records the reference, answers what the board holds for it, and keeps nothing else about the thing outside.

- The system is one word that starts with a letter (letters, digits, `.`, `-`, `_`), recorded in lower case; the key is everything after the first `:`, spaces at its ends set aside. A reference with no system or no key is refused, and the call records nothing.
- A card carries any number of references, and one reference is carried by any number of cards: one ticket gives many cards, and one card can come from several tickets.
- `add --ref`, the key `refs` (or `ref`) of a card in a list and of a `found` entry of a report (7.5), set them at filing. `edit <card> --ref …` sets the card's whole list; `--ref ""` empties it. A reference is not a gate: changing one needs nobody's words, and the worker of the card's open batch still does not edit its cards (7.2).
- Where the whole of one thing outside stands, from the cards that carry it, dropped cards set aside: `nothing accepted` while none of them is accepted, `all done` when every one is done, `in work` otherwise; `all dropped` when only dropped cards carry it, `no card carries it` when none does.
- A pass that feeds the board from outside (a schedule of the owner's, 1.1) asks the board before it files: `filed --ref` (7.3) names the cards already filed for a reference, in any column, dropped included. `add --once` refuses a card that has the same title (6.1's comparison of titles) and shares a reference with a card in any column, dropped and done included; a list that holds one such card, or two such cards, files nothing.
- A card goes out under one reference. With one reference, it is that one. With several, `--out` of `add` or `edit` (the key `out` of a card in a list) names one of them; naming any other is refused, and a choice that is no longer among the card's references counts for nothing. Once any card that is not dropped carries a reference, the cards in `ready` and `doing` whose result is merged and that would go out under none, or under one of two or more with none chosen, are one item for the owner in `owner`, `next`, the session start, `board --json` and the page. The item stops no work.
- A question holds references as it holds cards: `ask --blocks <system>:<key>` holds every card that carries the reference, those that come to carry it later included, until it is answered.
- A held card is neither started nor merged; a result that is only shown or recorded is not a merge. A batch with a card that an open question holds does not land: `land` and the automatic landing refuse and name the question, and with `deliver pr` the tool makes no check for a pull request. A batch that stands on a held one (7.7.1, item 8) is held with it. Work the remote target holds already is recorded as landed.

### 6.8 What is owed outside

When cards move, a system outside may owe a change that the tool does not make (1.1): a ticket moved to In Progress, closed, opened again. The owner's table says when such a change is owed and in what words; the board records it as a duty and keeps it until a caller that has access to that system marks it.

- A line of the table names a system, a moment and a text: `owed <system> <moment> "<text>" --words "…"`. The moments: `enter:<column>`, the first card that carries a reference enters the column while none of its cards was in it; `leave:<column>`, the last one leaves it; `done`, every card that carries it is done, dropped cards set aside (the stand `all done` of 6.7); `back`, a card that carries it goes back, by `return` or by a `revert` of its batch. A system has one line for each moment; setting it again replaces the text, `--off` takes it off. In the text `{ref}`, `{key}` and `{system}` are replaced with the reference, its key and its system. The table is a protection: every change of it needs the owner's words (4.1). `owed` alone prints it.
- After every command that records something, after every act on the board page and at every pass of the engine, the tool compares where each reference of a system in the table stands, the columns its cards occupy and whether all of them are done, with where it stood at the last comparison, and and works out what the system should be in now. A reference holds one open duty at most, never a queue: when a moment comes, its duty replaces the open one, which the tool closes as skipped; a duty with the same text as the open one is not recorded again. When several moments come at once, `done` wins over `back`, `back` over `enter:`, `enter:` over `leave:`, and of two columns the further one (`ideas`, `considering`, `ready`, `doing`, `checking`, `done`). A line for entering or leaving a column owes nothing while cards still stand in a further column that has an `enter:` line. An open duty of a `done` line is withdrawn when the cards are no longer all done. A change of which cards carry a reference (`edit --ref`) records no duty: the tool only notes where the reference stands afterwards. A line owes again only after its state was left and reached again: a reference whose cards go back to `ready` and enter `doing` again owes the move again, once its earlier duty is closed or replaced. A reference that no card carries any more owes nothing for leaving.
- A new line does not reach back: a reference that stands in the line's state when it is set owes nothing until it leaves that state and reaches it again, and the command names those references. A reference filed later starts from nothing, so its first card entering a column is that column's moment.
- `duties [--all]` lists the open duties, the oldest first, one line each: `O3 jira:ABC-12: "Move ABC-12 to In Progress" · the first card entered doing · since <time> · cards 12 14`; `--all` adds the closed ones with who closed them. `duty done <n> --note "<what was done outside>"` and `duty skip <n> --why "…"` close one; anybody may, with no words, since the one who has access does it. The tool closes a duty by itself only to replace or withdraw it, as above, and never contacts the system. An open duty stays open when its line is taken off.
- An open duty never waits on the owner: `next`, `owner`, the session start, `board --json` and the page show the duties apart from what waits on him (7.3, 10.2, 10.3, 12).

## 7. Commands

### 7.1 Setting up

- `init "<goal>" [--shared] [--target <branch>] [--intake <v>] [--mode <v>] [--check "<name>=<command>"]…`
  Creates the record, in any folder: the top of a repository, a folder under it, or a folder in no repository. The target is `--target`, else the branch checked out in the folder's repository; a folder in no repository gets `main`, the branch its named repositories land on, and `init` says so. Prints the effective configuration in four lines, where the list of checks marks the landing check with `(landing)`: the first `--check`, unless `land.check` is set. When no landing check exists it says: `no landing check: work will land unverified by a machine (minions set checks.fast.cmd "<command>")`.
- `series …` (6.5); `set <key> <value>`; `mode <fast|balanced|strict>`; `config`.
- `repo add <name> <path>`: records the path in `local/repos.json`. A recorded path whose folder is gone counts as no checkout of that repository here (7.4); `repo add` again with its new folder brings it back. Its answer says who merges that repository's pull requests (`repository <name> at <path> · its pull requests are merged by the owner (merge.by.<name>; the owner's words change it)`, 7.7.1 item 11).

### 7.2 Filing and shaping

- `add "<title>" --plain "<for the owner>" [--why "…"] [--c "<criterion>"]… [--probe "<command>"] [--class <c>] [--difficulty <d>] [--kind <k>] [--area <a>] [--tag <t>]… [--after <cards>] [--caused-by <cards>] [--from <cards and a label>] [--related <cards>] [--remark <address> --from <B>] [--doc <file>|-] [--repo <name>] [--ref <system>:<key>]… [--out <system>:<key>] [--once] [--top] [--done [--note "…"]] [--again]`
  `--doc` reads the card's document from a file, or from standard input with `-`; `edit --doc` replaces it, and an empty one removes it. Line ends are read as `\n` and trailing space is dropped. A document longer than 20 000 characters is refused with its size, and nothing is recorded.
- `add -` or `add --file <path>`: bulk. The input is a JSON array of cards, or an object `{ "defaults": {…}, "cards": [...] }`. Card keys are the flag names (`title`, `plain`, `why`, `c` or `criteria` as an array of strings, `probe`, `class`, `difficulty`, `kind`, `area`, `tags`, `after`, `caused_by`, `from`, `related`, `doc` as one string of markdown, `repo`, `refs` or `ref`, `once`, `done`, `note`). A `doc` that is not one string, or longer than 20 000 characters, is refused and the list files nothing. One call files any number of cards and prints one line per card: number, column, and why it is in that column (`12 ready (owner)`, `13 ideas (waits for the owner: minions accept 13 --words "…")`). After the lines of the cards one line names their classes, the cards of one class together, with `(default)` when nobody gave one: `class standard (default): 12 14 · class critical: 13`.
  `add` refuses a card whose title is on the board already: with case, spaces and punctuation set aside (signs such as `+` or `$` still count) it equals the title of a card that is neither done nor dropped. The refusal names that card and its column, and ends with the `edit` command that adds to it what the refused call carried: its why, its plain line when the card has none, its done-when lines after the ones the card has, its probe and its series (on an accepted card the series only with the owner's words). A call that carried none of these gets the line `--c "<criterion>"` to fill in. A list that holds one such card, or one title twice, files nothing. `--again` files anyway.
  `--from` takes any number of cards and at most one other label (a review, batch, run, question or decision), as one list (`--from 12,13,D4`) or flag by flag; `--related` takes cards. A link names a card on the board: a card that does not exist is refused with the command that leaves it out, and a card does not link to itself. A list (`from` and `related` as one string or a list of strings or numbers) checks every card's links before it files any. A dropped card keeps its links, and both ends still show them.
  Both flags also take a card of another board the hub finds (10.1.1), written `<board>#<number>`: `<board>` is the board's folder name, its `key` in the hub, or that key without its hash. A name with spaces is written as it is, between commas (`--related "2026.12.01 - Meetings app#3"`); a name one of whose words reads as a number or a label is written as its key. A board the hub does not find, a name two boards share and a card that board does not have are refused. The record keeps only the other board's id, its name and the card's number, and the other record is not written. `show` prints these links as `<name>#<number>`. In the hub, the card's page on either board shows each as a link with the other card's title and column, computed from the records as they are then; served by `serve`, or when the hub does not find the other board, it is the plain text `<name>#<number>`. `send` leaves them out.
- `edit <card> [the add flags] [--title "…"] [--after none]`: `--after none` takes every wait off the card and takes no card beside it. `--ref` sets the card's whole list of references and `--out` the one it goes out under (6.7). All of it or none: when one part is refused, nothing is recorded. 4.1 says which edits are the owner's. `--from` and `--related` add links to the ones the card has; a label that is not a card replaces the card's `from`.
- `owed`; `owed <system> enter:<column>|leave:<column>|done|back "<text>" --words "…"`; `owed <system> <moment> --off --words "…"`: the table of what is owed outside (6.8).
- `duties [--all]`; `duty done <n> --note "…"`; `duty skip <n> --why "…"` (6.8).
- `consider <cards|all> [--note "…"] [--back]`: takes ideas into consideration; `--back` returns them to `ideas`. Any caller may do it, since it lets nothing into work. It refuses a card that is accepted, put away, dropped or in consideration already, and `--back` refuses a card that only shows as considered because a card that came from it is in work (`card 12 is in consideration while card 20 is in work, and nobody moved it there: it goes back to ideas when card 20 leaves Doing`). `accept all` takes the cards in consideration as well as the ideas.
- `accept <cards|all> --words "…"`: its line names the class of every accepted card, as `add` does (`accepted 12 13 14: ready · class standard (default): 12 14 · class critical: 13`). On a requirement changed since agreed it agrees it again (`agreed again 12: …`, 6.1).
- `mark <cards> dropped|deferred|open --why "…"` (also `drop`, `defer`, `reopen`)
- `move <card> --top | --bottom | --before <card> | --after <card>`
- `probe <card> "<command>"`; `probe retire <P> …`; `probes` (lists them with their last result)
- `exhibit <card> <file> [--caption "…"]`: copies the file into `local/exhibits/<card>/` and records it.
- `send <cards> --to <file>`; `send --results <cards|all> --to <file>`; `take <file>` (7.10).
- `decide "<text>" [--scope <s>]… [--replaces <D>] [--accepts "<selector>"] [--until <card or tag>] [--boundary]`
  Scopes: `lead` (the owner's default), `all`, `worker`, `reviewer`, `once` (recorded, reaches nobody), `area:<a>`, `tag:<t>`, `card:<cards>`. Several scopes mean "and". `card:<cards>` reaches a card and every card that came from it (`from_cards`), at any depth. An agent's decision without `--scope` is refused with the scopes to choose from, the areas and open series of the board named, and nothing is recorded; `--scope once` is a scope. A decision with `--until` ends when that card is done or that series is closed. `--boundary` marks a "do not" that every brief and the session digest print first. The tool prints which roles the decision now reaches, then, under `in force over the same ground:`, every decision in force that reaches a role it reaches and a card it reaches (or that one of the two reaches with no card filter). With `--replaces`, the batches built under a replaced decision are handled as `overturn` does.
- `overturn <D> --words "…" ["<what holds instead>"]`: the owner's only. It ends the decision and records his ruling in its place, with the same scope and `overturns` naming it: the text he gives, or `D<n> no longer holds: <its text>`. Briefs from then on carry the new decision and not the old one. Each batch whose `built` names the old decision is listed: one that has landed with `file what must be undone (minions add … --kind defect --from B<n>)`; one open or reported is held, sent back with a `batch.fail` of kind `ruling` that its brief prints under `What came back`; one already back is named as such. The page offers it as `{"do": "overturn", "rule": "D4", "text": "…"}`.
- `ask "<question>" [--default "<what happens meanwhile>"] [--option "<a choice>"]… [--blocks <cards or references>] [--to owner|lead|outside] [--who "<who outside>"] [--card <card>] [--remark <address> --from <B>]`
  The options are the choices the asker sees; the board offers them as buttons and the owner may still answer in his own words.
  A question with a default does not hold anything. A question holds exactly the cards in `--blocks` and the cards that carry a reference in `--blocks` (6.7): they are neither started nor merged.
  A question to the owner that comes without his words is written for him (6.1).
  A question `--to outside` names who is asked (`--who`) and has a default: both are required, and `--who` goes with `outside` only. The work goes on with the default. Such a question is never counted as waiting on the owner (7.3).
- `answer <Q> "<text>" [--who "<who gave it>"] [--scope <s>]`: closes the question and records the answer as a decision (scope `once` unless given). Anyone may record the answer to a question to someone outside; `--who` says who gave it, is required there and is refused for any other question. The decision reads `<question> Answer from <who>: <text>`. When the question had a default and the answer does not start with yes, ok or tak, the tool prints: `the default was in force since <time>: file what must be undone (minions add … --kind defect --from <Q>)`, then lists and holds the batches built under that default as `overturn` does. A batch is built under the default of every open question with a default that names one of its cards or a card they came from (`--card`, or `--blocks`), and of every one that names no card.

### 7.3 Views

- `next` (also the bare `minions`): the digest, at most about 30 lines before the rules:

```
Minions · <goal, cut to 90 characters>
<mode> · intake <intake> · target <branch> · landing check <name or "none"> · engine <on|off>
cards: 4 ideas · 12 ready (2 blocked, 1 unshaped) · 6 doing in 2 batches · 3 checking · 41 done · 6 parked
series: 1.0.0-alpha.1 151/188 · ux-fixes 22/28
review open: V3 of the debt · covers B2 B3 · cards 14 15 18 · reviewer r3
on the owner: 2 questions (1 running on its default) · 1 tick · 4 ideas · 2 pull requests to merge, holding 1 area     → minions owner
health: side work 0 commits · debt 9 cards, 1240 lines · red landings 1 · stale 0 · protection changes 0 · probes 63 standing

moves:
1. B4 came back: landing check red (R31)                → minions show B4
2. B5 is reported and needs a review before it lands    → minions review B5
3. 3 ready cards in area ui/board                       → minions dispatch 21 22 25
4. review debt is over the threshold                    → minions review --debt
boundaries and rules for you:
- D2 (owner: "do not wait for me"): …
```

  With `deliver pr` the `on the owner` line counts the batches whose pull request is recorded and that the owner merges (`merge.by`, 7.7.1 item 11), and the areas they hold (`2 pull requests to merge, holding 1 area`); `owner` lists them under that line, one each with its cards, area, address, the branch it goes into when that is not the target, and the batch it stands on, and under it whether it can be merged now or is still in care, with its last look (`can be merged now: said by w3 12 minutes ago: gates green · no remark · can be merged`; `seen by the tool (pr.status) …` when the tool ran the owner's command), and `owner --json` and `board --json` carry them as `merges` (10.2), each with `can`, `look` and `joined`. One that waits only on his merge (the last look, taken after the last report, says the gates are green and the forge lets it be merged, every remark is filed, no card joined it since the last report) is also an item of what waits on him, kind `merge`: `B3 (cards 21 22) can be merged: <address> · <the last look>`, with the move `merge it on the forge; the tool lands it when it finds the work` (`…: minions land B3` while the engine is off); the hub puts it in `himself` and the page shows it in Your turn with the address. `next` offers it as a move that says who looked and when: `B3 can be merged, said by w3 12 minutes ago: <address>; the owner merges it` (`seen by the tool (pr.status) …` when the tool looked), never as a bare fact. A question filed for a remark (7.7.1 item 12) says so in its line: `· the remark <address> on the pull request of B3: you answer it there`. A board waits on them, not on an agent: the engine's state says so when nothing else moves (`waits on the owner: 2 pull requests to merge`).
  When any card is in consideration, the `cards:` line names them after the ideas (`4 ideas · 2 considering · …`) and the `on the owner` line counts them (`2 in consideration`); with none, both read as before.
  The questions to someone outside come after the owner's line, in a block of their own: `waiting outside: <n> questions, meanwhile the work runs on its default`, then one line each with who it waits on, its default and since when, and the command that records the answer. They are never in `on the owner`, and no move is offered for them.
  The open duties owed outside (6.8) follow, in a block of their own: `owed outside: <n> duties, for a caller with access to that system → minions duties`, then one line each as `duties` prints it, at most five, and `… <n> more` after them. They are never in `on the owner`, and no move is offered for them.
  Every open review (no verdict yet, and its batch, if it has one, still open) has a `review open:` line that says what it covers: the batch or the debt's batches, and the cards.
  Moves, in this order: answers of the owner not yet acted on; batches that came back (conflict, red, probe still failing, escalated); reported batches that wait for a review or a manual landing; finished detached runs; stale batches (`minions takeover …`); debt over a threshold; unshaped cards in Ready; ready cards grouped into proposed batches; duplicates to renumber. Proposed batches: ready, unblocked, shaped cards grouped by (`repo`, `area`), in rank order, at most `batch.max` each, critical cards apart from the others, no group for an area that an open batch already holds, at most `wip` minus open batches groups. With `deliver pr` cards are grouped by their request too (one series and one reference, 7.7.1 item 8), a card that waits only after cards in an open pull request is offered, standing on it, and an area whose open batches all wait in pull requests is offered again, standing on the top one, while the stack is under `pr.depth`. Cards with no area form one group and the line says `no area: collisions are not checked`.
  A batch that came back is offered to `takeover` only when it has used its `attempts`, counted as the engine counts them (11.1, step 4): every worker started since the last takeover, except the first one after a landing conflict with a tip of the target the batch has not met before; while such a conflict is the latest return and no worker has started after it, one fewer is counted. When no worker of the batch was started by the engine, each return since the last takeover stands for one worker, and a conflict with a new tip is free unless it is the last return. After `takeovers` takeovers the move is the owner's: `cancel`.
  When no batch is open, no card can be dispatched (ready, shaped and not blocked) and the debt holds a card, the debt review is proposed even under the threshold, so a board can finish and work that waits on the owner holds nothing else; the engine does the same.
  With the engine on, the digest says so and lists only the moves the engine does not make itself.
  Every rule in force for the console is printed, one line each: the boundaries first, then the other rules, the newest first in each group.
  Exit code of `next --check`: 0 when at least one move needs no owner, 3 when none. It prints nothing.
- `show <label> [--tree] [--doc]`: everything about one entity, compact. A card's document comes last, under `document (<n> characters):`, each line indented by two spaces; `show <card> --doc` prints the document alone, as it was filed, and refuses a card that has none. A card in consideration says who took it in, when and with what note (`considered: by lead at <time>: <note>`), or which card in work holds it there (`considered: while card 20 (<title>) is in work, with nobody moving it`). A card's links follow its other lines: `came from: <cards>`, `came from it: <cards>` (the cards whose `from` names it) and `related: <cards>`, each card as `<no> <title> (<column>)`. With `--tree` the first two follow the links to any depth, one card a line, indented by depth; a card met again on the way is marked `(shown above)` and not followed. A card with a plain line shows it first (`for the owner: …`) and its why under it as `why, for agents: …`; a card without one shows `why: …` as before. A reported batch that a target red by itself holds (7.7) is not `reported, ready to land` but `reported, waits: main is red by itself; card 40 fixes it`; `list batches` and the batch's line in the Doing column of the page say the same.
- `show ref <system>:<key>`: every card that carries the reference, by column, under one line of where the whole stands (6.7) with how many of its cards stand in each column: `jira:ABC-12 · in work · 3 cards: 1 ideas · 1 ready · 1 done`. `--json` gives `{ ref, system, key, stand, columns, cards: [{ no, title, column, kind, class, refs }] }`. A card's own `show` prints its references as `refs: …`.
- `list [cards|batches|runs|probes|reviews|decisions|questions|agents|series|areas|refs] [--column <c>] [--area <a>] [--tag <t>] [--from <card>]`: one line each. `list refs` prints every reference a card carries, in the form of the first line of `show ref`; `--json` gives `{ refs: [{ ref, system, key, stand, columns, cards: [<no>…] }] }`. A card's line names its class, with `(default)` when nobody gave one. The filters narrow `list cards` only; `--from` keeps the cards that came from that card.
  `reach [<name>…] [--drop <name>]`: what this machine reaches (6.1), kept in `local/reach.json`.
  `list series` prints every series, declared or only carried as a tag, by name: its title, its state (`open`, `put away`, `closed`), how many of its cards stand in each column, and under it each rule in force that is scoped to it. `--json` gives the state as the record holds it (`open`, `parked`, `closed`).
  `list areas` prints every area a card names, once for each repository: how many of its cards stand in each column, and the open batch in it or `no batch open`. A batch is in the area of its first card.
- `owner`: the owner's digest: what waits on him, ordered by how many cards each item holds (questions with defaults and since when, ticks with their exhibits, ideas, each with its plain line on a line of its own under the ideas line (`   12 <title>: <plain line>`; an idea without one stays only in the ideas line), the cards in consideration as one item of their own, each with its plain line and under it its exhibits and who considers it or which card in work holds it there, the cards that would go out under no reference or under two as one item (6.7), and each batch that came back for conflict markers and waits for his word (7.7), with `fine` for markers that are meant to be there and `takeover` for leftovers, `cancel` once no takeover is left), the decisions agents made since the last `seen` and that are still in force, under `decided without asking since <time>:`, each with who made it, whom it reaches and `minions overturn D<n> --words "…" ["<what holds instead>"]`, what was recorded in his name since the last `seen` with the quoted words (acts that follow one another under the same words, through the same way, are one line with a count: `24 settings via lead: "trial setup"`), what landed since the last `seen`, Health. The questions to someone outside follow the cards that wait on him, under `waiting outside:`, one line each with who it waits on and its default; they are never counted as waiting on him. The open duties owed outside follow in the block that `next` prints, with every duty; they are never counted as waiting on him either. The open reviews, with what they cover, follow those lines.
- `filed --ref <system>:<key>…`: for a pass that feeds the board (6.7), for each reference given: `jira:ABC-12: filed as 12 (ready) "<title>", 14 (dropped) "<title>"`, or `jira:ABC-12: none filed`. `--json` gives `{ refs: [{ ref, cards: [{ no, title, column }] }] }`. It records nothing.
- `filed [--words "<start of a sentence>" | --all]`: reads back from the record what a sentence of the owner put on the board, so that the console can tell him what went where. A sentence is the words under which acts of his were recorded; every act with the same words belongs to it. Without a flag: the sentence of his most recent act. `--words` picks the most recent sentence that begins so, with case and runs of spaces set aside; here it only picks, and records nothing in his name. `--all`: every sentence recorded since he last pressed seen, the oldest first, each with what was recorded since then. For each: the words, how the last of them arrived and when; each card filed, with its number, title, kind, class, series, area, column and proof lines, as the card stands now; each rule, with its label, text, scope and what it replaces; each change to a card that existed before the sentence; and under `also:` every other act (a setting, a series, an answer). Runs, agents and `seen` are not part of a sentence. `--json` gives `{ "sentences": [{ words, via, at, cards, rules, changes, also }] }`.
- `health`: the drift indicators (9). `stats`: the numbers (9).
- `gate [--tag <t>]`: release readiness: open cards (blockers first; a confirmed blocker that waits in `ideas` counts and is named), requirements (a line `requirements: 1 agreed with nothing cut from them · 2 in work · 3 delivered`, and every agreed requirement that is not delivered is a reason: `2 requirements not delivered`), debt, the checkpoint check at the tip, standing probes at the tip, ticks, questions (those to the owner or the lead hold the release; one to someone outside is listed and holds nothing); with `deliver pr`, a target that does not hold the fetched `<remote>/<target>` (7.7.1). Ends with `ready` or `not ready: <reasons>`. Exit code 0 or 1.
- `board [--json]`: the board as text, or the JSON the page reads (10.2). The text shows a `CONSIDERING` column between `IDEAS` and `READY` when any card is in consideration, and, when any requirement is agreed or delivered, a `REQUIREMENTS` lane last: each requirement with its line, and under it each card that came from it with its column.

### 7.4 Dispatching

`dispatch <cards> [--worker <name>] [--model "<text>"] [--here | --bring] [--force]`

1. Every card must be `ready`, shaped and not blocked, all in one repository. A card in `ideas` is refused with the acceptance move. An area that an open batch already holds is refused unless `--force`. With `deliver pr` a batch is one pull request: its cards are of one request, a card that waits only after cards in an open pull request is not blocked, and an area held by a batch in an open pull request may take a batch that stands on it (7.7.1, item 8). A card of a named repository that has no checkout on this machine (no `repo add` here: the record is shared and the repository lives on another machine; or the folder `repo add` recorded is gone, removed or moved) is refused with any flag: `no checkout of <name> here: card 21 stays in Ready`, with the move `repo add <name> <its folder>`. The card stays in Ready; `show`, `board` and `next` say `no checkout of <name> here`, and `owner` lists it with that move. The board page shows these cards in Your turn, one item per repository, with the same command.
2. Without `--here`: creates branch `minions/<loop>/B<no>-<slug>` from the target's tip (for a batch that stands on another, from that batch's reported tip, 7.7.1 item 8) and a worktree at the configured path (`{name}` is `<loop>-B<no>-<slug>`), and writes `minions-root` into the worktree's git directory. `dispatch` and `review` also make sure the directory `local/inbox/` exists, because the brief sends the agent there. With `--here`: no branch; the base is the current HEAD of the target checkout; the work happens in that checkout.
3. Runs every probe of the cards in the new worktree and records the runs (`expect: fail`). A probe that passes here is reported: `P4 passes before any work: card 21 may be done already`.
4. Default worker name: `w<no>`.
5. Prints:

```
B3 open: cards 21 22 25 · worker w3 · <worktree path>
model: <the model of --model, or what the table names and from which line (11.2), or "your choice; record it with --model">
Raise a fresh agent with exactly this prompt:
You are a Minions worker. Go to <worktree path> and run: minions brief B3. Do what it prints. End with the one line the tool gives you.
```

A runner (11.2) gets the same prompt without the path, because it starts the agent in that directory: `You are a Minions worker. Run: minions brief B3. Do what it prints. End with the one line the tool gives you.`

`brief <B|V|L>` prints the brief of that batch's worker, that review's reviewer or that lead call (8).

`keep <B> --words "…"`: the owner keeps the branch of a show (6.1) after its cards are done or dropped.

`takeover <B> --worker <name> [--model "<text>"] --why "…"`: a new worker continues in the same worktree; prints a spawn prompt. `cancel <B> --why "…"`: cards return to Ready; the worktree and the branch are removed when they hold no commit beyond the base, else the tool names them and leaves them; a record's worktree also stays, and is named, while it holds uncommitted changes, since a record's work need not be committed.

### 7.4.1 A checkout the platform made

Some platforms give every agent a checkout of its own: a new worktree on a new branch (a T3 thread, a subagent with its own isolation). They cannot be sent into a worktree the tool made. A batch can live in theirs.

- `dispatch <cards> --bring` opens the batch with no branch and no worktree of the tool's. The spawn prompt reads: `You are a Minions worker. In your own checkout of <repository>, on a branch of your own from <target>, run: minions brief B3. Do what it prints. End with the one line the tool gives you.` When the record is not at the top of that repository's main checkout, the command in the prompt carries `--root <root>`.
- The first `brief B3` that runs inside a checkout of the batch's repository **adopts** it, when that checkout is a linked worktree, is on a branch other than the target, and its HEAD contains the batch's base. The tool records `batch.adopt` with the worktree and the branch and writes `minions-root` into its git directory. From then on that checkout is the batch's worktree in every sense of this specification: runs, the report, the review, the landing, and its removal with the branch after the landing.
- A checkout that does not fit is refused with what is wrong (`this checkout is on <target> itself`, `this checkout does not contain the batch's base <commit>`). A batch that already has a worktree is not adopted again: `brief` from another checkout prints the brief and says where the batch lives.
- The configuration key `dispatch.bring` (default `false`; the owner's, like every key) makes `--bring` the default, for a board whose agents are always started that way. The engine then dispatches with it.
- A reviewer of such a batch may work in a checkout of its own as well: `brief V2` and `verdict V2` are accepted from any checkout of the repository whose HEAD is the commit under review, and the reviewer's probes are registered and run there. A debt review's own detached worktree is still made by the tool unless the caller already stands in a checkout at the reviewed commit.
- Runner templates gain three placeholders for platforms that make the checkout: `{repo}` (the main checkout of the batch's repository; with `dispatch.bring` the agent is started there, not in a worktree), `{ref}` (the ref the agent's checkout starts from: the target for a worker, `<remote>/<target>` with `deliver pr` (7.7.1), the branch of the batch it stands on for a stacked batch, the batch's branch for its reviewer, the reviewed commit for a debt review) and `{title}` (`B3 · worker w3`, with only the characters section 2.1 allows).
- `runner preset t3` writes the template for T3 Code's command line, which starts a thread in a new worktree and waits for it: `t3 thread start {repo} - --provider {provider:claudeAgent} --model {model} --option {options} --worktree {ref} --title {title} --wait --json` (the `-` makes T3 read the message from standard input, so the prompt and a reviewer's code are in no command line), with `dispatch.bring` on, no usage reader, an output reader that takes the reply from the one JSON object it prints, and `runner.<role>.session` set to `remote` for the roles it writes. A T3 thread does not inherit the engine's environment, so its reviewer gets the review's code and the record's root in the prompt (7.6), and the thread finds `minions` on its own PATH. An exit code other than 0 is a failed attempt like any other, unless the output names a usage limit (11.3); the thread stays in T3 for the owner to look at.

### 7.5 Running checks and reporting

- `run <check> [--cmd "<command>"] [--detach] [--not-covered "<text>"]`
  Runs the named check (or the given command under that name) through the system's shell (2.1) in the current checkout, after replacing `{dir}`, `{root}` and `{probes}`. Environment: `MINIONS_DIR` (that checkout), `MINIONS_ROOT`, `MINIONS_PROBES` (`<root>/.minions/probes`); every other variable the check inherits from the command that runs it. The file the check is started from, under `local/runs/`, holds only those three variables, never the inherited environment with its tokens, and the tool creates it and its folder readable by their owner alone where the system has such a mode. An older version wrote the whole environment into these files and could leave one behind: every command that works on a record first removes each such file it finds under `local/runs/`. Records one `run` event: the commit (`HEAD`), `dirty` (uncommitted changes existed), exit code, seconds, the last 40 lines of output cut to 3000 characters. The full output goes to `local/runs/<R>.log`.
  An `exclusive` check waits for the machine-wide lock (a lock directory in the system temporary directory) and says while it waits. A check with `retries` reruns after red; red then green on one commit records `flaky: true` and files one defect card with the tag `flaky` for that check, unless one is open. A red result of a check that ran across a gap in the engine's rounds is not one: the check runs again (11.4).
  With `--cmd` the name must not be the name of a configured check: such a run is ad hoc, it is recorded and it satisfies no criterion.
  In a batch's worktree the tool removes the untracked files that its own check and probe runs made there (it compares the list before and after), so a run never leaves the worktree unfit for the next report. It never removes anything in a checkout the owner works in.
  Prints `R12 fast green · 41 s · abc1234` or `R12 fast RED (exit 1) · 41 s · abc1234`, then the tail on red and `full output: minions log R12`.
  `--detach` starts the command in the background and returns at once; any later command notices the end and records `run.end`. A detached run whose process is gone without a result is recorded as `lost`. A detached run records the commit at its start and at its end; when they differ it proves nothing.
- `runs`: the runs still going and the last ten. `log <R|A> [--tail <n>] [--grep <pattern>] [--raw] [--all]`.
- `report <B> [-|--file <path>]` (the inbox when neither is given) with

```json
{ "cards": { "21": { "state": "done", "proof": "tests/board.test.js: 'pin survives Back'" },
             "22": "done",
             "25": { "state": "stuck", "note": "needs a decision: which price the bundle shows, the list or the discount?" } },
  "not_covered": "what the proof does not show",
  "found": [ { "title": "…", "plain": "<for the owner>", "why": "…", "kind": "defect", "area": "ui/board", "probe": "<command>", "refs": ["<system>:<key>"], "requirement": 12 },
             { "title": "…", "plain": "<for the owner>", "why": "…", "adds_to": 17 } ],
  "exhibits": [ { "card": 21, "path": "shots/pin.png", "caption": "the pin after Back" } ],
  "notes": { "ui/board": "3 to 5 lines for the next worker in this area" } }
```

  Short form: `report <B> --done all [--note "…"]`.
  A report is taken only from where the batch lives: any folder of the checkout that is its worktree, whether the tool made it or the batch adopted it. A batch opened with `--here` is reported from its place, the target checkout, or the record's folder when that is a plain folder. From anywhere else `report` is refused, `--root` or not, with where the batch lives (`B3 lives in <worktree>, on branch <branch>: its report is taken only from there`), and nothing is recorded.
  The tool: refuses when the worktree has uncommitted changes (`try:` names them); refuses when `found` is not a list or one of its entries is not well formed: each is an object with a `title` and a `plain` line (6.1); `why`, `plain`, `area` and `probe` are one string each; `class`, `kind` and `difficulty` are values a card takes (6.1); `tags` is one string, read as one tag, or a list of strings; each line of `criteria` is a string; `refs` (or `ref`) is one reference or a list of them, each `<system>:<key>` (6.7); `from` and `related` name cards, as one string or a list (the entry comes from the batch already, so `from` takes no other label), and every card they name exists; `doc` is one string of markdown of at most 20 000 characters; `requirement` names a card that is a requirement; `adds_to` names a card that exists, is not dropped, is not landed, declared done or delivered (its work is finished and nobody works it again, so the entry is a card of its own) and is not a card of this batch, and goes with no `probe` (a defect one command shows is a card of its own); refuses when a `found` entry carries a series that does not exist (6.5); refuses a `stuck` card whose note is missing or holds fewer than three words, since that note becomes the question to the lead. A refused report records nothing. Then it records the report; adds each `found` entry with `adds_to` to that card instead of filing one (`added to 17: <title>`; `show 17` gives `added by a finding of B3 (w3): <title>: <why>`, the brief of a worker or a reviewer of card 17 gives `added by a finding of B3: <title>: <why>` under its head line, the board state carries it in the card's `findings` and the page's card shows it under `Added by findings`); files every other `found` entry as a card `from` this batch (with its probe, when given and red), with the `area` it names and no area when it names none, never the area of the batch's cards, and cut from the requirement it names (`from_cards`, 6.1), so the requirement is not delivered while the finding is open; copies each exhibit; stores each note (a note replaces the older note of that area; at most 600 characters, longer text is cut and the tool says so); returns `stuck` and missing cards to Ready with their note, and turns each `stuck` note into a question `--to lead` that blocks that card. A report that leaves the batch with no card ends the batch as `cancel` would, so its area and its slot are free. Then:
  - runs every probe of the batch's cards in the worktree; a probe that still fails sends the batch back: `B3 back to you: P4 still fails` and the tail;
  - when a review before landing is required and none has passed: `B3 reported: waits for a review. Your part is done.` The console sees the review among its moves; the worker is not told how to open one;
  - otherwise, when `land.auto` is on, lands (7.7) and prints the result;
  - otherwise `B3 reported: ready to land (minions land B3)`.

### 7.6 Reviews

`review <B> [--reviewer <name>] [--model "<text>"]` reviews one batch before it lands. A batch of a repository with no checkout here (7.4) is refused, also when its review is open already (`no checkout of <name> here: B2 cannot be reviewed on this machine`, with the move `repo add <name> <its folder>`), and `next` offers that move instead of the review. `review --debt [--area <a>] [--repo <name>] …` reviews the debt: the batches that landed since the last debt review of that repository (and area) and still need a review (6.6).

- The reviewer's name must differ from the worker of every batch in scope. Default `r<no>`. `review` is refused when the call comes from the worktree of a batch in scope, or from a caller that is the worker of one: a worker does not open the review of its own work, by batch or by debt.
- Batch scope: `from` the batch base, `to` the reported tip, in the batch worktree. A second or later review of the same batch starts where the previous one ended: `from` is the tip the previous review judged, or the tip that passed on probes alone (below). After `changes` it is a **delta round**; after an `approve` or a pass on probes it is a full review of the new commits (below).
- When the batch has merged the target since `from` (the move a conflict asks for), the scope leaves out what the target brought, so the reviewer judges only this batch's change. When `from` is the base, it becomes the target commit the batch merged last. Otherwise the tool lets git merge that target commit into `from`, keeps the conflicted files with their markers, and records that merge as `from`, kept under the ref `refs/minions/<loop>/V<no>-from` until the batch lands or is cancelled: the diff then shows how the worker resolved the conflict and what it committed after. The brief says which target commit the scope leaves out. A reported tip that the target already contains (a batch worked in place commits on the target itself) merged nothing in: its scope stays as it is.
- Debt scope: `from` the `to` of the last debt review (else the commit the first batch started from), `to` the target's tip (with `deliver pr` the fetched `<remote>/<target>`, 7.7.1). The tool creates a detached worktree at `to` for the reviewer and removes it after the verdict.
- Only a review that did not approve spends a round: an open one and one that asked for changes. A review beyond `rounds` spent rounds on one batch is refused: `B3 has had 2 rounds: hand it to another worker (minions takeover B3 …) or ask the owner`. A review of new commits after a pass on probes (below) is not refused for it. A review's number of round is the rounds spent before it, plus one.
- Prints a spawn prompt in the same form as `dispatch`, with a one-time code of twelve characters: `… run: minions brief V2 --code k3f9qa7m2x1d. …`. The record keeps only a hash of the code, salted with the review's id. The brief prints the verdict command with the code, and `verdict` is refused without it. A worker shares the worktree and can read the record; the code is what keeps it from handing in the verdict on its own work.
- The engine hands the code to the process that starts the reviewer, never to a file of the record: the agent's file under `local/agents/` holds the prompt with a stand-in where the code goes, and that process puts the code in when it starts the agent. It also passes it in the environment variable `MINIONS_REVIEW_CODE`, which `brief` and `verdict` read when no `--code` is given. With the default `runner.reviewer.session` (`local`) the prompt carries neither `--code` nor `--root`: the code then appears in no file of the record, in no stored command line and in no log. The engine makes a new code only when it starts a reviewer process, and it never replaces the code of a review that was opened by hand.
- The code keeps a worker from handing in the verdict on its own work in the ordinary course. It is not a defence against sabotage: agents and the owner are one user of the machine, and a worker that plants code to read a reviewer's environment, the process list or a shared temporary directory can get it. The tool keeps the code out of the record's files and out of the commands it runs itself, and goes no further.
- With `runner.reviewer.session` set to `remote` the reviewer runs in another program's session and gets none of the engine's environment. The prompt then carries the code and, when the record's path holds only the characters 2.1 allows in a prompt, the record's root: `You are a Minions reviewer. Run: minions brief V2 --code k3f9qa7m2x1d --root /home/me/repo. …`, and the brief prints the verdict command with both. When the path holds another character (a space, an apostrophe) the prompt carries no `--root`; the reviewer then finds the record from its checkout, which works when the record is the main checkout of the repository the reviewer starts in. When it is not, the engine does not start the reviewer and asks the owner. A remote prompt carries the code: the platform that runs the session keeps that prompt, and a template that hands the prompt on standard input (11.1, as `runner preset t3` does) keeps the code out of every command line too. The code is still in no file of the record.
- With the engine on and no reviewer runner, a review the policy needs is not opened by the engine: it stays among the console's moves.

`verdict <V> [-|--file <path>]` (the inbox when neither is given) with

```json
{ "findings": [ { "title": "Back loses the pin", "plain": "Going back to a part shows another part as chosen, so you work on the wrong one without noticing.",
                  "why": "a user who goes back sees the wrong part selected",
                  "where": "src/board/history.js:88", "blocks": true,
                  "probe": "node {probes}/V2-k3f9a0qz/back-pin.mjs", "about": 21, "kind": "defect", "difficulty": "hard" } ],
  "covered": "what was read and probed", "not_covered": "what was not looked at", "drift": [] }
```

Every finding with a title carries `plain` (6.1): any finding can become a card. A verdict with a finding without one is refused before any probe runs, and records nothing. A finding's `difficulty`, when given, is one a card takes (`mechanical`, `ordinary`, `hard` or `hardest`); another value is refused the same way.

The reviewer does not choose a verdict word. The tool computes it:

1. For each finding with `blocks: true` and a probe, the tool registers the probe (6.4) in the review worktree. A failing probe confirms the finding. A passing probe turns it into an ordinary finding and the answer says so.
2. A finding with `blocks: true` and no probe is confirmed only when the scope is one batch that holds a critical card. Elsewhere it becomes an ordinary finding and the answer says so.
3. Batch scope: confirmed findings → verdict `changes`: the batch goes back to its worker, the probes attach to the card in `about` (the first card of the batch when none is named), and the worker's brief lists the findings. No confirmed finding → `approve`: the answer starts `V2 approve: B3`, and the batch lands if `land.auto` is on. When the landing is refused, the verdict still stands and exits 0: the answer says why, as `report` does (`B3 approved, not landed: main is red by itself (R12); landings in this repository wait until card 40 is fixed`, then `next: minions show 40`). With `land.auto` off, a batch that waits on a red target is answered `B3 waits: main is red by itself; card 40 fixes it (minions show 40)` instead of `ready to land`.
4. Debt scope: verdict `findings`. Nothing goes back. The covered batches leave the debt.
5. Every finding that is not a confirmed blocker of a batch becomes a card (under `closed` intake it waits in `ideas`, 6.2). A finding may carry its own `done` lines (criteria); one that carries neither such a line nor a probe gets the criterion `[see] resolved: <the finding's title>`, so the card is shaped and can be worked without anyone shaping it first. The same holds for the `found` entries of a worker's report. The card is filed like this: `kind` as given (`defect` by default, `idea` for suggestions), `difficulty` as given (`ordinary` by default), `from` this review, `caused_by` the card in `about`, in that card's area, so that it is batched with its neighbours and collisions are checked. A `found` entry of a report that names no area takes the area the batch's cards share. A confirmed blocking finding of a debt review becomes a defect card with the tag `blocker`, at the top of Ready, carrying its probe. `about` names a card in the review's scope; a finding that names a card outside it is filed as charged to none. A blocker that 6.2 does not let in (the intake is closed, or it is charged to a card that was itself let in as a defect) waits in `ideas`, first in what waits on the owner, marked as holding the release.
6. Each entry of `drift` becomes a question to the owner with the default "leave it" (in his language, 6.1). The entry is the whole text of the question, so it is written for him (6.1): a verdict with a drift line that is not is refused before any probe runs, and records nothing. `show` and `list questions` name the review it came from.
7. `[see]` criteria of the cards in scope are satisfied, except on cards that a confirmed blocking finding is about. Such a card's `[see]` criteria are satisfied when the batch lands after every confirmed finding about it had a probe and those probes pass, or after a delta round with no confirmed finding. After a debt review, they are satisfied when the blocker card filed for that finding is done.

After `changes`, the worker fixes and reports again (7.5). When every confirmed finding had a probe and every probe passes, the batch needs no further review: it passes on its probes at the tip of the first report after the verdict that its probes did not send back. A confirmed finding without a probe needs a delta round.

A pass on probes, like an `approve` below, covers that tip and nothing after it. When the batch comes back after it (a red landing, a conflict) and its worker reports again with new commits, it waits for a full review of the commits since that tip, also on a batch that has spent its `rounds`. The brief says `V1 asked for changes, every confirmed finding had a probe, and the batch passed them at <commit>; it came back and its worker committed again. Judge the commits since <commit> in full: anything in them may block.` A report again on the same tip keeps the pass.

An `approve` covers the tip it judged, and nothing after it. When the batch comes back after an approval (a red landing, a conflict) and its worker reports again with new commits, the approval no longer holds: the batch waits for a review of those commits before it lands. That review spends no round, so a batch that keeps coming back for conflicts while the target moves is never stuck behind `rounds`. It is not a delta round either, since no finding is open: its brief says `V2 approved this batch at <commit>; it came back and its worker committed again. Judge the commits since <commit> in full: anything in them may block.` and keeps rules 1 to 5 (8.2). A report again on the same tip keeps the approval.

### 7.7 Landing

`land <B> [--commit <commit>]`; `land --here <cards> [--since <commit>]`; `revert <B> --why "…" [--commit <commit>]`; `pr <B> <address>`; `pr <B> --closed --why "…"`.

A batch that has a worktree lands in that worktree, so the target is never touched by work that has not passed:

1. Refused when the batch is not reported, or a required review has not passed on the reported tip (7.6); the refusal names the move.
2. Takes the landing lock of the repository: a lock directory `minions-land.lock` in its common git directory, so loops that share a repository land one at a time.
3. In the batch's worktree: refused, with nothing recorded, while it holds uncommitted changes (a tracked file changed, or a file git neither tracks nor ignores), since they would be checked with the work and lost with the worktree: `B3 not landed: its worktree <folder> has uncommitted changes in <files>, and the landing is checked there on a clean tree`. Then it checks out the target's tip detached and merges the batch's reported tip into it (the commit its last report recorded, not whatever the branch holds now) with `git merge --no-ff -m "Land B3: <card numbers and titles, cut to 72 characters>"` and the trailers `Minions-Batch: B3` and `Minions-Loop: <loop>`. The result is the merge commit `M`; the target's branch has not moved. On a conflict the merge is abandoned, the worktree goes back to the batch's branch, a `batch.fail` of kind `conflict` names the files and the target's tip, and the answer is `B3 back to you: conflict with <target> in <files>: merge <target> into your branch, resolve, commit, report again`. When `M` adds lines that `git diff --check` calls leftover conflict markers, it goes back the same way with kind `markers`, before any check runs. A `<<<<<<<` or `>>>>>>>` line always counts; a `=======` line counts only between the two, so a title underlined with seven `=` signs is not a marker: `B3 back to you: conflict markers in <file:line, …>: resolve them, commit, report again; <target> was not touched`, and a second line says that when the markers are meant to be there (a test fixture of a merge tool, a document that shows a whole conflict), the owner decides: `minions fine B3 --words "…"` lets them land. While the batch waits that way, its markers count as a protection change (9), the engine starts no worker for it (11.1), and it is one of the things that wait on the owner: in the `on the owner` line of `next`, in `owner` and in Your turn. When the markers are leftovers, `takeover` sends the batch to a fresh worker, whose brief says which markers to remove. Once the owner has cleared them, the next landing takes markers in the files he cleared as they are and records them among the landing's protection changes as `conflict markers the owner cleared: <file:line, …>`, which needs no second `fine`; markers in any other file still send the batch back.
4. Runs the landing check, when one is configured, and the probes (`land.probes`) there, on `M`, and records the runs. The tree is clean by construction, so what they prove is exact. These runs are recorded with `where: landing` and count as proof only once the batch has landed at that commit. Any red: the worktree goes back to the batch's branch (what the check changed in tracked files is discarded), a `batch.fail` of kind `red` (the check), `probe` (a probe of the batch's own cards) or `guard` (a standing probe) is recorded, and the answer carries the tail. Nothing has to be undone on the target.

   When the landing check is red on `M` and the batch's reported tip is not already in the target, the tool runs the check once more, on the target's own tip, recorded with `where: target`. Green there: the batch broke it, and it goes back as above. Red there too: the target is broken by itself, and the batch is charged nothing. No `batch.fail` of kind `red` is recorded, so the batch does not come back and uses no attempt. The tool files a defect card `from` that red run (the intake lets it into Ready, 6.2), records a `batch.fail` of kind `waits` that names the card, leaves the batch reported and answers `B3 not charged: fast is red on main by itself (R12); filed 40 …; landings in this repository wait until card 40 is fixed, then: minions land B3`. From then on, `land` in that repository refuses every batch except the one that carries that card, until the card has landed, is done, dropped or put away. A batch held this way keeps its area but gives up its `wip` slot, and `next` shows it as waiting on that card.
5. Green: the target moves to `M`. Where the target's branch is checked out, by `git merge --ff-only M` in that checkout; that leaves the owner's uncommitted work alone and fails only when it overlaps the landing. Then the batch stays reported with kind `busy`, `M` is kept under the ref `refs/minions/<loop>/<B>`, the worktree goes back to the batch's branch, `land` exits 1, and the next `land` repeats only this step when the target has not moved. Where the branch is checked out nowhere, the tool moves it.
6. Records `batch.land` with `M`, the changed-line count and the protection changes (9). Removes the worktree and the branch. When the branch holds commits made after the report, they did not land: the worktree and the branch stay, and the answer says so, also when the landing is recorded after a stop (below) (`2 commits on <branch> came after the report and did not land; the branch and <worktree> stay`). A landing that ran nothing in the worktree (a busy landing finished, one recorded after a stop, one found in a pull request's target on the tree that was checked) can meet uncommitted changes there: the worktree and the branch stay, and the answer says so (`uncommitted changes in <worktree> did not land (<files>); the branch and the worktree stay`). Prints `B3 landed at abc1234 · fast green in 41 s (R14) · probes 63/63 · cards 21 22 done, 25 back in Ready`.
7. When the debt is now over a threshold, adds `debt 16 cards, 2300 lines: review due (minions review --debt)`.

A stop at any point leaves the target either before the landing, or at `M` with green runs recorded. Every command that takes the landing lock first looks at the target's tip for a merge commit with this loop's trailers and no `batch.land`, and records it. A merge commit of another loop is that loop's to record.

A batch opened with `--here` has no worktree: it lands by recording the range from its base to the current HEAD and running the landing check and the probes in place. The tracked files must have no uncommitted change; otherwise the batch stays reported with kind `busy`. Conflict markers in the range send it back with kind `markers`, unless the owner has cleared them as above. A red result is recorded and nothing is reset.

`land --here <cards> [--since <commit>]` attaches work that already sits on the target to cards in one move: it opens a batch in place whose base is `--since` (default: the newest commit the board already knows: the last landing, else the commit of `init`) and lands it at once. It refuses a card that an open question holds.

When the folder of a batch's worktree is gone and its branch is intact, `land` makes the worktree again.

`revert <B>` is built the same way as a landing, in a detached worktree the tool makes for it and removes after: the revert commit (`git revert -m 1` for a merge), the landing check and the probes on it, then the target moves to it as in step 5. It records `batch.revert` and returns the cards to Ready. The owner's staged and unstaged work is never part of it. With `deliver pr` the revert moves nothing: it waits on a branch of its own for a pull request, and the cards go back to Ready only once the fetched target holds it (7.7.1, item 7).

### 7.7.1 Delivery through pull requests

With `deliver pr` (the owner's words, 4.1) the work reaches the target through pull requests on the remote, and the tool does not move the target. The tool never pushes work and never calls a forge (the one push it makes is a shared record's own, 7.12): the worker's agent pushes its branch and opens the pull request with its own means, and tells the tool the address. What the tool keeps is the proof: a batch lands only when the tool, after fetching the target, finds the batch's work in it. Batches opened with `--here` and boards without a repository land as above.

In this mode the target is `<remote>/<target>` as the tool fetches it (`git fetch <remote> +refs/heads/<target>:refs/remotes/<remote>/<target>`, `<remote>` from `deliver.remote`), not the local branch `<target>`: the tool neither reads nor moves that branch here, except for a batch opened with `--here`, which works on the branch checked out where it is. Every move that starts from the target or looks at what it holds fetches first and takes the fetched tip:
- a new batch (`dispatch`, `--bring` too) starts from it, and its worker is told to branch from `origin/main`, by the brief, by the prompt and by a runner's `{ref}`;
- the scope of a batch review leaves out what `origin/main` brought when the worker merged it in (7.6);
- a debt review opens on it: its `to` and the reviewer's worktree are the fetched tip, so the work that landed through pull requests is in the range and in the checkout;
- a landing looks for the batch's work in it (item 4), and a revert is made on it (item 7).
When the fetch fails, `dispatch` and `review --debt` go on from the copy fetched before and say so (`git could not fetch main from origin (…): B5 starts from origin/main as fetched before, at abc1234`), and are refused when there is none; `land` and `revert` are refused, since what they decide rests on what the remote holds now. A remote that does not answer at all is also a hold (11.4). Checks the owner runs in the checkout of `<target>` (`run`, the checkpoint check and the standing probes at the tip, side work in `health`) read that checkout's branch: they are runs made there, and the owner pulls it. So `gate` fetches too and is not ready while `<target>` does not hold the fetched `<remote>/<target>`: `main at abc1234 does not hold origin/main at def5678, where the work lands: pull it in the checkout of main, then minions run full there`, with the reason `main behind origin/main`. When the fetch fails it judges against the copy fetched before and says so.

1. On a report (or `land`, when `land.auto` is off) the tool fetches the target from `deliver.remote` (`git fetch <remote> +refs/heads/<target>:refs/remotes/<remote>/<target>`) and does steps 1 to 4 above in the batch's worktree against that fetched tip: the merge `M`, the markers, the landing check and the probes, the target red by itself. A conflict and a red result send the batch back as above, with the remote target named (`B3 back to you: conflict with origin/main in …: merge origin/main into your branch, resolve, commit, report again`).
   When the fetched target holds the reported tip already at that first check (the pull request was merged before it, or `land <B> --commit <commit>` names a commit that brought it), nothing waits for a pull request: the tool goes on as in item 4, and since `M` was never made, it runs the landing check and the probes on the commit found, in the batch's worktree (refused while that holds uncommitted changes, 7.7 step 3): `origin/main held its work before the tool checked it: checked on abc1234, where its work is`. Red sends the batch back as in item 4; green lands it on those runs.
2. Green moves nothing. The tool records `batch.green` with `M`, keeps `M` under `refs/minions/<loop>/<B>`, puts the worktree back on the batch's branch and answers `B3 green on origin/main at abc1234 · fast green in 41 s (R14) · probes 63/63 · nothing moved: it lands when the tool finds its work in origin/main`, then `it waits for its pull request: open one into main and record it: minions pr B3 <address>`. The batch stays reported and waits for its pull request: it gives up its `wip` slot and counts against `pr.open` (item 10); `next` shows it with the move `minions pr B3 <address>`, and with the engine on a caretaking visit opens it (item 10).
3. `pr <B> <address> [--base <branch>]` records `batch.pr` with the branch the pull request goes into. It is refused on a board with `deliver local`, and on a batch with no green check at its reported tip. The address is one word, kept as given. The base is the target unless given; for a batch that stands on another that has not landed, it is that batch's branch unless given. Any other base is refused and records nothing (`B4 not recorded: its pull request goes into develop, and work lands only in main …`), with the move to point the pull request at the right branch. A batch whose pull request is recorded waits for its merge, not for a living agent: the record holds its state and caretaking visits look after it (item 10); who merges it is its repository's `merge.by` (item 11), and with `owner` the views count it as a merge that waits on him (7.3). From then on the batch and its cards show as in a pull request, with the address: in `next` (the move is `minions land B3`), in `show`, in `board --json` (`pr` on the batch and on each of its cards) and on the page.
4. `land <B>` fetches the target again and looks for the batch's work in it:
   - by ancestry: the reported tip is in the fetched target. The landing is recorded at the first commit of the target's first-parent line that holds it (the merge commit, or the tip itself after a fast-forward);
   - after a squash or a rebase: `land <B> --commit <commit>` names the commit that brought the work. It counts when that commit is in the fetched target, when merging the reported tip into it changes nothing (it holds the batch's change to the batch's files) and when merging the reported tip into its first parent would change something (the commit brought it, not an earlier one). Anything else is refused and records nothing: `B3 not landed: abc1234 does not bring B3's change to page.txt, style.txt: what it holds there is not what was reported and checked at def5678`.
   What reached the target must be what was checked, so three more things are looked at before anything is recorded:
   - Commits after the report. The tool takes the head of the batch's branch, and the head of the branch of the same name on `deliver.remote` when there is one (fetched into a ref it removes after). When such a head carries more than `M` and the fetched target holds its change, by ancestry or as rebased copies, the landing is refused, whichever way the forge merged (a merge commit, a fast-forward, a rebase, a squash): `B3 not landed: the pull request carries 1 commit made after the report, and origin/main holds them; the landing check never ran on what origin/main holds`. The worker brings those commits into its branch and reports again; the new tip is checked and then lands. Commits after the report that the target does not hold stop nothing, and the answer says they did not land. A merge after the report that brings only the target into the branch (two parents, one of them a commit of the fetched target that does not hold the reported tip, and git's own merge of the two gives its tree: the forge's Update branch, or the worker merging the target in) is not counted, nor are the target's commits it brings: what it brings reaches the target anyway, and the two checks below look at the commit found.
   - The commit found brings exactly the reported tip's change: merging the reported tip into its first parent gives its tree (the reported tip itself passes as it is). A merge commit with a different resolution, or a squash with more in it, is refused the same way.
   - The target that moved. When the commit found has another tree than `M` (the pull request was merged onto a newer target), the tool runs the landing check and the probes again on that commit, in the batch's worktree, refused while it holds uncommitted changes as in step 3. Red: `B3 back to you: origin/main holds its work at abc1234, on a target that moved since the check, and there landing check fast RED (R15): fix it on your branch, commit, report again`, a `batch.fail` as in step 4. Green: the landing rests on those runs.
   A stack merged from the top down: when the pull request of a batch that stands on this one (item 8) was merged into this batch's branch and this branch then into the target, the commits of that batch (landed, or reported and green at its reported tip; never one that was cancelled, reverted or sent back), and the forge's clean merge of them are not counted as made after the report, and the commit found may bring this batch's change together with that batch's.
   What the tool cannot see: a commit added on the forge to a branch of another name, or to one deleted after the merge, that the forge fast-forwards or rebases into the target after the batch's own commits. In the target it looks like any later work, and the tool does not tell them apart without the forge.
   - The target still holds it. When a later commit on the target's first-parent line left a file of the landing as it was before it, and no commit after that one brought the landing's files back as they were (after a squash or a rebase, merging the reported tip into the fetched target counts as bringing them back when it changes nothing), the landing is refused and records nothing: `B3 not landed: abc1234 brought its work into origin/main, and def5678 took it out again (page.txt): origin/main does not hold it`. Later commits that change those files further stop nothing.
   Found: the tool records `batch.land` with that commit and `checked` set to `M` (left out when the landing rests on the runs on the commit itself), and goes on as in steps 6 and 7. The changed lines and the protection changes are those of `M` over the target it was made on; when that target held the work already, or `M` was never made, those of the commit found over its first parent (the batch's change, as the check above proved), and after a fast-forward those of the reported tip over the batch's base. The runs on `M` count as the landing's proof. Not found: `B3 not landed: origin/main at abc1234 does not hold its work yet (<address>)` with the moves for a merge and for a squash or a rebase; nothing is recorded.
5. `pr <B> --closed --why "…"` records a `batch.fail` of kind `closed`: the batch goes back to its worker as any return does and spends an attempt, and its pull request is forgotten. Once it is green again, a new address is recorded.
6. A target that moved is the worker's to merge in, and it is not an attempt: the worker merges the fetched target into its branch, commits and reports again. A batch that is green and waits for its pull request takes a report again when its worktree holds a new tip; the tool checks it as in item 1, and a recorded pull request stays recorded. A report again on the same tip is refused.
7. `revert <B>` of a batch that landed through a pull request moves nothing either: the tool never pushes, so a revert, like the work, reaches the target through a pull request, and the record follows what the tool finds in the fetched target.
   - Made: the tool fetches the target and, in a worktree it removes after, on a new branch `minions/<loop>/<B>-revert` from the fetched tip, takes back the batch's own change with git's three-way merge, commits it with the trailers of a landing, and runs the landing check and the probes on it. The batch's own change is what the tool's own merge brought when the batch landed by itself (before the board went to `deliver pr`: from that merge's first parent to it); otherwise from where the reported tip meets the target it was checked on, to that tip; and when the reported tip is gone from the repository, from the first parent of the merge commit it landed at to that commit. Green: records `batch.reverting` with the commit and the branch, keeps the branch and answers `B3 revert made at abc1234 on branch minions/<loop>/B3-revert, on origin/main at def5678 · fast green (R9) · nothing moved: cards 21 22 stay landed until origin/main holds the revert`, then `it waits for its pull request: push minions/<loop>/B3-revert and open one into main; when it is merged: minions revert B3; after a squash or a rebase, name the commit that brought it: minions revert B3 --commit <commit>`. The batch stays landed and its cards stay where they are, so nothing is handed out again on top of the work still in the target; `show` and `next` name the waiting revert with the move `minions revert B3`. Refused, with nothing recorded and no branch kept: a red result, a conflict, a fetched target that no longer holds the landing, and a branch of that name already there.
   - Found: `revert <B>` again fetches and looks for the revert as `land` looks for work: by ancestry (recorded at the first commit of the target's first-parent line that holds it), or `--commit <commit>` names a commit of the fetched target that holds it (merging the revert into it changes nothing). Then it records `batch.revert` with that commit and `checked` set to the revert commit when they differ, the cards go back to Ready, the local branch is deleted, and the answer is `B3 reverted at abc1234 · found in origin/main: the revert def5678 is in origin/main · cards 21 22 back in Ready`. Not found: `B3 not reverted yet: origin/main at abc1234 does not hold its revert def5678 (branch …)` with the moves; nothing is recorded.

8. **One request, and pull requests that stand on one another.** A pull request serves one request: the owner's rules put the ticket's key first in its title. So with `deliver pr` a batch holds cards of one request: every card carries the same series (its tags, `blocker` and `flaky` set aside, 6.5) and the same outside reference it goes out under (6.7; a card with several and none chosen counts them all). `dispatch` of a mix is refused with the split it proposes, and records nothing: `with deliver pr a batch is one pull request, and a pull request serves one request: these cards are of 2 (cards 1 2: series auth, reference jira:A-1; card 3: series reports)`, then `do: dispatch them apart: minions dispatch 1 2, then minions dispatch 3`. `next` and the engine never propose a mix. A batch opened with `--here` lands by itself and is not held to this.
   The work goes in small portions, so a pull request may stand on another that is open. A batch is in an open pull request when it is reported, green at its reported tip and its pull request is recorded. A new batch stands on such a batch, `B3`, when its cards wait `after` cards of `B3` and on nothing else, or when its area is held only by batches in open pull requests and `B3` is the top of their stack (no open batch stands on it). It never stands on two: cards that would stand on two stacks are refused with that said. The stack, `B3` and every open batch below it, plus the new one, holds at most `pr.depth` batches; one more is refused (`area pages waits on B3's pull request <address>, and a batch on it would make a stack of 3: pr.depth is 2`). When the stack comes from a card's `after`, the refusal names it (`card 2 waits after card 1, in B3's pull request <address>, …`). An area whose top batch is still at work, or green without a recorded pull request, stays held as before. `--force` past either refusal never drops what the cards wait on: the new batch still stands on the pull request that holds it, past `pr.depth` when it must.
   The batch that stands on `B3` records `on: B3` in `batch.open`. It starts from `B3`'s reported tip: its worktree is made there, or, with `--bring`, its worker branches from `B3`'s branch, which the prompt, the brief and a runner's `{ref}` name. `dispatch` says so (`B4 stands on B3, which waits in its pull request <address>: it starts from <branch> at abc1234, and its own pull request goes into <branch>`), and its brief has a section `What it stands on` with `B3`'s cards and pull request, that this batch's pull request goes into `B3`'s branch and is recorded with `--base <branch>`, and that `B3`'s pull request is merged first. Its report is checked as any other: the tool merges its reported tip, which holds `B3`'s work, into the fetched target. Its review starts from its base, so it judges only its own commits. When it lands, its changed lines and protection changes are those of its own change: from its base to its reported tip, when the target it was checked on did not hold `B3`'s work.
   When `B3` lands, the tool says what each batch on it must now merge in, in the landing's answer and in that batch's brief: `B4 stood on B3, which landed at abc1234: merge origin/main into <branch> (git fetch origin, then git merge origin/main), commit, report again; its pull request now goes into main`, and, when its pull request is recorded, how to record it again with `--base main` if the forge did not point it there by itself. After a squash of `B3` that merge is the worker's to resolve.
   When `B3` is cancelled, or reverted after it landed, the batch on it still holds `B3`'s work, which nobody will review or count. Such a batch is not taken: its `report`, `pr` and `land` are refused and record nothing (`B4 not taken: it stands on B3, which was cancelled, so its branch holds B3's work, which nobody will review or count and which would reach origin/main with it; cancel it, and its cards go back to Ready to start again from origin/main`), with the move `cancel B4 --why "…"`. `cancel B3` names every batch on it with that move, `next` offers it to the console, its brief tells its worker to stop, and the engine starts no worker or reviewer on it.
9. **The engine finds merged pull requests.** On every tick with the engine on (11.1, step 2), for each batch in an open pull request, the engine fetches the target of its repository (at most once per 15 s for a repository) and looks for the batch's work, as `land` does (item 4): by ancestry, or, after a squash or a rebase, among the commits of the target's first-parent line since the target the batch was checked on, oldest first, for the first that holds the reported tip's change and whose first parent does not; that commit is then named to the landing as `--commit` would name it, so the same tests apply to it, the exact change among them. Found, it lands the batch (`auto` in `batch.land`) and says what the landing said; a landing that is refused (more than the reported change, commits after the report) is said once for each tip of the target and records nothing. Not found, it records and says nothing. A landing lock held by another command is left for the next tick.
10. **Caretaking visits.** Nobody holds a pull request's state in a living agent: the record does. A batch that waits for its pull request (reported, green at its reported tip, its pull request recorded or not) holds no `wip` slot and no worker; it counts against `pr.open`, and while `pr.open` batches wait, `next` proposes and the engine dispatches nothing new. With the engine on, the engine starts a short **visit** for such a batch: an agent of role `visit`, started by the worker runner in the batch's worktree under the batch's worker name, with the prompt `You look after the pull request of a Minions batch. Run: minions visit B3. Do what it prints. End with the one line the tool gives you.` (with `--root` as for a worker). `visit <B>` prints its brief (8.6). A visit looks once, acts, records what it saw and ends. It is never an attempt (it is not a worker), it holds no slot, and a batch that waits for its pull request is never stale. The engine starts one when no agent runs on the batch and:
    - a card joined the batch from a remark since the last report and since the last visit started (item 12), or a platform woke it since the last visit started (`pr <B> --wake [--why "…"]`, recorded as `pr.wake`); otherwise
    - `pr.visit` minutes have passed since the last visit started (or none started yet), and: its pull request is not recorded yet (the visit opens it); or a card that joined it is not reported yet; or, with `pr.status` set, the tool's last look is newer than the last visit and found a gate red, a remark not filed yet, or, when its worker merges it, that it can be merged; or, without `pr.status`, the pull request does not wait only on the owner's merge (7.3).
    A pull request that waits only on the owner's merge needs no visit: it is listed under what he does himself (7.3), and only a wake brings a visit to it.
    What a visit saw it records last: `pr <B> --seen --gates green|red|pending [--remark <address>]… --mergeable yes|no [--note "…"]`, one `--remark` for each remark not resolved, as `pr.seen` with the time; the answer repeats the look, names the remarks not filed yet and says who merges it. `--seen` is refused for a batch that does not wait for its pull request or has none recorded. Without `pr.status` what a visit recorded is shown as said by the agent, with its age (`said by w3 12 minutes ago: gates green · 1 remark · cannot be merged yet`).
    `pr.status`, when the owner set it, is a command that answers a pull request's state. On every round the engine runs it for each batch whose pull request is recorded, when the tool has not looked within `pr.visit` minutes or a wake came after its last look, in the repository's checkout, by the shell, with `MINIONS_PR_URL`, `MINIONS_PR_BRANCH` and `MINIONS_PR_BASE` set. It must print one JSON object `{"gates": "green|red|pending", "remarks": ["<address>", …], "mergeable": true|false}`; the tool records it as `pr.seen` with `tool: true`, shown as `seen by the tool (pr.status)`, and a visit then starts only for what that look asks for. An exit code other than 0, or an answer it does not read, records nothing and is said once. `pr <B> --look` runs it by hand.
    Without the engine a session makes the same visits by hand with `visit <B>` and any helper; the visits do not need T3. A platform that can watch a pull request (T3 Code's watch, a webhook of the forge) adds only the wake: `docs/platforms.md` says how.
11. **Who merges.** Each repository of the board says who merges its pull requests: `merge.by` for the record's own repository and `merge.by.<name>` for one `repo add` named, `owner` (the default) or `worker`. It is a protection (4.1): only the owner's words change it. `repo add`, `config`, `show <B>`, the visit's brief and `board --json` (`mergeBy` on the batch) show it. The tool still never calls the forge.
    - With `worker`, the visit's brief says: merge only when the forge reports that the pull request can be merged (every required check green, every required approval given, no conflict), by the forge's own merge with the method the repository requires; never bypass a rule of the forge; then `land <B>` (with `--commit` after a squash or a rebase), which lands the batch only when the tool finds the work in the fetched target, as in item 4. A pull request that goes into the branch of a batch it stands on (item 8) is never merged before that batch has landed: its brief says so instead, and with `pr.status` no visit starts for its being mergeable.
    - With `owner`, the visit's brief says: never merge it; when the forge reports that it can be merged, record that with `--seen … --mergeable yes` and stop. The owner's digest and the page then list it under what he does himself, with the address (7.3), and the engine finds the merge as in item 9.
12. **Remarks.** A visit never writes under the pull request: no comment, reply, review, resolved or closed thread, and no closing of the pull request; the owner answers people. For each remark not filed yet it files, once and with the remark's address, either a proposed fix, `add "<title>" --plain "…" --c "…" --from <B> --remark <address>` (a card with `remark`), or a task of the owner's, `ask "<what the person asks, and the answer it proposes>" --from <B> --remark <address>` (a question to the owner with `remark`). `--remark` is refused without a batch in `--from`, or when that batch has no pull request (it lands by itself, or is not open). A remark counts as filed once a card or a question carries its address; the brief lists the ones filed already.
    A card that came from a remark joins the batch of that pull request when the owner lets it in: by `accept`, or by a decision of his that accepts it (`--accepts "from:remark"`, 6.2), or at filing under the rules of 6.2. The tool records `batch.join` while that batch is open, and answers `card 23 joins B3, in its pull request <address>: it came from the remark <address>; its worker commits the fix and reports again`. The card is then in the batch: it is in Doing, it is listed under that pull request in `show <B>`, `owner`, `board --json` (`joined`) and on the page, and the next visit starts at once: it fixes the card, commits, pushes and reports again with every card, and the pull request stays recorded (item 6). No other batch is opened for it, so the fix never waits for the landing of the batch that needs it. When the pull request is merged before the card was reported, the batch lands without it: the card goes back to Ready (`it joined the pull request after the last report, and the pull request was merged without it`).

### 7.8 Closing work that has no commits

- `done <cards> --note "…"`: declares cards done. For work that leaves no commit in a repository. The card then follows 6.1: its `[run]` criteria still need a run and its `[see]` criteria still need someone else's `see`.
- `see <cards> --note "<what you looked at>"`: the caller, who must be neither the worker of the card's batch nor the one who declared the card done, accepts the `[see]` criteria. On a requirement the caller must not have worked or declared done any card cut from it (`w1 built card 14 of requirement 12: someone else looks`).
- `tick <card or tag> [<n>] --words "…"`: the owner's tick, on criterion `n` or on every `[owner]` criterion. On a requirement without `n` it delivers it (6.1); it is refused while the requirement waits for his agreement or changed since agreed.
- `cut <requirement> --finished --note "…"` / `cut <requirement> --open --why "…"`: marks cutting an agreed requirement finished, or takes the mark back (6.1).
- `confirm <cards> --note "<what you compared>"`: someone who did not work the card confirms that a card built to the earlier text of a requirement holds to the text as it reads now (6.1).
- `show <card>` prints, under `decisions about it:`, every decision scoped to that card or to a card it came from, the ones in force first, each with who made it, the owner's words when it is his, and `ended by D<n>` once ended. `show B<n>` prints `built under:` with the decisions and questions of its `built`; `show D<n>` and `show Q<n>` print the batches built under them.
- `return <card> --words "…"`: the owner says "not this": the card goes back to Ready, at the top, with his words as a decision scoped to that card. A requirement he returns only when it is delivered: it goes back to agreed, his tick and the mark that cutting it is finished are taken back, and its own criteria are proven again after the return (`12 not delivered: back in agreed, …`).

### 7.9 Housekeeping

`renumber`, `stop <A>` (stops one agent's process tree; its commits stay and the batch goes to its next attempt), `fine <label>` (the owner looked at a protection change of that batch or key and it is fine; the flag clears; on a batch that came back for conflict markers, those markers may land), `close [--summary "…"]` (refused while a batch is open; in local mode it prints the final `stats` and removes `.minions/`; in shared mode it appends `close` and every later write is refused), `doctor` (node and git versions, the record's mode, the writer id, the target checkout, stale locks, worktrees and branches of batches that no longer exist, a server or agents recorded as running whose process is gone), `help [<command>]`, `--version`.

### 7.10 Handing cards to another board

Two boards that cannot reach each other hand work over in one file that a person or a script carries. The tool writes the file and reads it; it opens no connection.

- `send <cards> --to <file>`: writes the cards into one JSON file: their title, why, plain line, done-when lines, class, difficulty, kind, area, series, repository name, references, document, whether it is the owner's own task (`for`), what it needs (`needs`), where its result goes (`result`, `merge` when it says nothing, and `on`), links (`after`, `caused_by`, `from_cards`, `related`) and exhibits, each file inside as base64. A linked card that is not sent is named by number and title. Probes stay: a probe is a command, and the tool runs no command that arrived in a file. The file also holds this board's id and its goal, which the other board shows as its name. `send` records nothing, and the same cards give the same bytes. A file that exists is written over only when it is a handover file. An exhibit that is not on this machine is named and left out.
- `take <file>` reads `for`, `needs`, `result` and `on` with the limits a card has (6.1) and refuses the file, recording nothing, when one is out of them; it files them as they came, so the owner's own task taken without his words is proposed there, and a card that needs what that machine does not reach waits there. The cards a file of results brings back as found carry them the same way. A file written before these keys reads as a merging card for a worker.
- `take <file>` on the other board files each card with `origin` (its board and its id there), by `board:<id>` unless the call carries the owner's words. A card taken is a new card like any other: it waits in `ideas`, or this board's own rules let it in (6.2; `--accepts "by:board*"` lets in what other boards send). It keeps no series that this board lacks (without the owner's words) and no repository that this board does not know, and the card says what it arrived without. Links among the cards sent, and to cards taken earlier, are made here. A card that this board already holds is left as it is; exhibits it has not seen are added.
- `send --results <cards|all> --to <file>` on the board that took them: for each card the id it has on the sending board, its column here, its proof and note, its done-when lines with where each stands, and the exhibits attached here. With them go the cards found while working them: a card that came from one of them or was caused by one of them, and, when it is charged to no card, one that came from a batch, a review or a run that held one of them. `all` means every card that came from another board. One file answers one board.
- `take <file>` on the board that sent the cards: for each card it records `card.said` and adds the exhibits. What the other board says is **recorded as said**: it shows on the card (`show`, the page), and it satisfies no criterion, moves no card and counts in no review. A found card is filed like a taken one, linked to the cards it was found on, and this board's rules decide whether it is let in. A file written before the one already recorded (`at_n`) changes no state.
- **The label that matches cards** is the board's id (`init.loop`) with the id of the event that created the card (3.3), never the card's number, so `renumber` on either side changes nothing.
- A card that comes back to the board it started on is recognised and not filed twice. When the other board gets back a card it had found and sent, it records `card.origin`, and that card's results can go to the sender.
- `take` refuses a file the board wrote itself, a results file that answers another board, and a file that is not in the format (version 1); a refused file records nothing. Taking the same file twice records nothing the second time.

### 7.11 Bringing a Jarl loop over

`import jarl <loop folder> [--dry] [--kind <jarl kind>=<card kind>]… [--ref <system>=<pattern>]… --words "…"`

It reads a Jarl loop of record format 4 (the line `Format: 4` in `.jarl/goal.md`, written by Jarl 6.3 and 6.4) from the folder that holds `.jarl/`, or from `.jarl/` itself. It never writes into the loop. A loop of another format is refused, and so is a folder with no loop. The import is the owner's act and needs his words; `--dry` needs none, records nothing and prints in numbers what a run would file.

- **Issues become cards.** An issue's status is read from the loop's log, which Jarl keeps as the record, and from its header when the log has no move of it. A status that closes the record (`done`) makes the card done, with the reason of its last move as the note. A finished status that settles the issues after it (`dropped`) drops the card; a finished one that does not (`deferred`) puts it away. Every other status, `in-progress` too, leaves the card open.
- **Agreed or an idea.** An open card is accepted under the import's words only when the loop holds the owner's agreement to the issue: he filed it, he ticked one of its lines and did not take the tick back, or a ruling of his waives its review. A ruling of his that only settles it is no agreement, because it may as well turn the issue down, and the import does not read a yes or a no from its text. Every other card comes in as an idea, whatever the intake and the decisions that accept cards say.
- **The owner's sign-off lines.** Each acceptance line marked `[owner]` becomes an `[owner]` criterion of the card, with its material and its check, so the card is not done without his tick. They are read under `## Acceptance`, or under the heading the loop's profile names for it. A done card gets none. A tick the loop holds on such a line is not carried over: the board asks for his own. The other acceptance lines stay in the card's document only.
- **Kind.** `--kind` maps a kind of the loop to a kind of card, one pair per flag or several separated by commas: `--kind gap=requirement,research=idea`. Without a pair, `bug` becomes `defect` and every other kind `task`. The output names the mapping used.
- **The rest of the card.** The title is the issue's title, the why its Why section, and the document the whole issue file after its title, cut at 20 000 characters with a line that says where the whole text is. The tier sets the difficulty (light mechanical, standard ordinary, strong hard). Priority orders the new cards. `After` becomes the card's wait and `Parent` the card it came from, when those issues are in the loop.
- **Tags and references.** `--ref <system>=<pattern>` turns each tag that matches the pattern (a regular expression) into a reference `<system>:<key>`, the key being the first group of the match, or the whole match without one. A tag that becomes a reference is not kept as a tag. The other tags stay tags, and a new one starts a series under the import's words.
- **Rulings become decisions,** in the order of the loop's `decisions.md`. A decision keeps who ruled. A ruling of the owner carries his words when the loop kept them, and the import's words otherwise. A ruling the loop marks as superseded is replaced by the decision of the ruling that superseded it, unless the loop took that supersession back.
- **Scope.** `loop` becomes `all`. A role becomes a role: `worker` and `reviewer` as they are, every other role `lead`; roles joined by `or` reach each of them. `tag <t>` becomes `tag:<t>`, and `issue <n>` the card of that issue, also several joined by `or`; `until issue <n> closes` ends the decision with that card. Everything else has no scope on the board: `history`, a ruling with no scope, `slice`, `moment`, `kind`, `tier`, `files`, `repo`, and `or` between other selectors. Such a ruling is filed with the scope `once`, its text ending with the scope it had in the loop, and the output lists it at the end as reaching nobody, with why. A ruling that ends on a date still to come, or today (in UTC, as Jarl counts the day), is filed in force, and the output says so. One whose date has passed ended in the loop: it is filed with the scope `once` and listed as reaching nobody.
- **A second run** files only what is new. Each card and decision keeps where it came from (`imported`: the issue's key, the ruling's date and slug), and what the board holds already is left as it is, whatever changed in the loop since.
- **The table.** Every run writes `.minions/Jarl import.md`: each issue of the loop with its key, title, card, column and references, and each ruling with its decision and scope.

### 7.12 Carrying a shared record

`sync` carries a shared record (3.1) between clones of the git repository its folder is in. It is refused for a local record and for a repository with no remote. The remote is the one the checked-out branch follows, else `origin`, else the only one.

The record travels on a line of its own: the branch `minions-record/<loop>` on the remote, `refs/minions-record/<loop>` in each clone. The line holds `events/<writer>.jsonl` of every clone and nothing else. Sync never touches the working copy of the repository, its index or its branches: no checkout, no pull, no rebase there.

1. It fetches the remote's line and joins it with this clone's: the union of the files. Each clone writes only its own file, so a file on both sides is the same file with more lines on one side, and the join takes the longer one. When neither side holds the other, two clones wrote one file: sync stops loudly with `sync stopped: two clones wrote events/<writer>.jsonl differently; the working copy of <repository> is untouched`.
2. It adds this clone's own events to its file on the line, event by event: an event the line holds already is left as it is, a new one goes after the others. The file in the folder may have lost events since (another session's `git stash`, `git restore` or `git reset` takes it back to its committed state); the line keeps them. Only an event whose id the line holds with other content means two clones wrote one file. It commits the result onto the line with git's plumbing, a merge commit when both sides moved.
3. It writes every file of the line, this clone's own included, into `local/shared/events/`, each by a rename, so a reader never sees a file shrink. That folder is outside git, so no git command of another session reaches it. The record the tool reads is the folder's `events/` and that copy together, every event once by its id, so a new event takes an id after every one the clone has written, wherever it is kept.
4. When two clones gave one number to two things other than cards, it renumbers as `renumber` does and commits that too, so both clones read the same numbers once their lines meet. In the clone that drives the board it gives a number to every card filed elsewhere under a label (3.3) and prints `numbered: gaia-1 → 12`; it never renumbers a card.
5. It pushes the line only when the owner allowed it for this record with `set sync.push true --words "…"`. Without that it says what waits: `1 record commit on minions-record/<loop> waits to be pushed to origin: pushing the record is the owner's (minions set sync.push true --words "…")`. When the push is refused and the remote's line has moved since the fetch, another clone pushed first: it fetches, joins and pushes again, up to five times. A refusal with the line where it was is a failure.
6. When it stops (two clones wrote one file, the fetch or the push fails, any other git command fails), `local/sync.json` keeps since when the record stands unsynced. While it does, `next` shows `record unsynced since <time>: <why>     → minions sync`, `owner` shows `the record stands unsynced since <time>: <why>`, and the board page shows `Record unsynced since <time>` under the engine. The next sync that goes through clears it.

It prints one line: `sync: record committed on minions-record/<loop> at abc1234 · took in 2 commits from origin · pushed to origin`. The folder of the record itself, with its `.gitignore`, is committed to the repository once, by whoever starts the board, so that other clones know the board. Sync runs git in the C locale and tells a missing line from a failure by `git ls-remote --exit-code`, so a git that speaks another language behaves the same. Its fetch does not write `FETCH_HEAD`, which another session's `git pull` reads between its fetch and its merge. One sync runs at a time in a clone (`local/sync.lock`): a second one waits for the first and then runs.

The hub runs `sync` for each shared record it holds every `--sync-every` seconds (60 by default; 0 turns it off), in a process of its own, one at a time for each record, so a slow remote never holds its pages. A sync that stops shows on that board as above. Without the hub, the owner's own timer calls it, for example a cron line `*/5 * * * * cd "<the board's folder>" && minions sync`.

## 8. Briefs

A brief is everything its reader needs. It is built from the record at the moment it is printed. Static text is fixed below; the builder must not paraphrase it. Lists that are empty are left out with their heading.

### 8.1 Worker

```
# Worker brief · batch B3
You carry batch B3 on the board "<goal, cut to 120 characters>". Work only in <worktree>, on branch <branch>. Do what the cards say and nothing else.

## Boundaries
- D1 (owner: "<words>"): <text>

## Cards
21 · <title>   [<class> · area <area> · <tags>]
   why: <why>
   document:                               (only when the card has one)
   <the card's document, each line indented by three spaces>
   done when:
   1. [run:fast] <text>
   2. [see] <text>
   3. probe P4 passes: `<command>` (fails now; you cannot change it)

## What came back                       (only when the batch came back, also after a takeover)
- landing check red (R31): <tail, cut to 600 characters>
- V2 finding: <title>: <why> (<where>). Its probe P9 must pass.

## What it stands on                     (only for a batch that stands on another's pull request, 7.7.1 item 8)
B3 (cards 18 19) waits in its pull request <address>, not merged yet. This batch starts from its branch <branch> at <commit>: …

## Rules in force for you
- D4 (owner: "<words>"): <text>

## What earlier workers left about this area
ui/board: <note>

## Known already                         (only when there is one)
17 · <title>   [ready · area ui/board]

## Already done here                    (only when commits exist on the branch)
<git log --oneline base..HEAD, at most 20 lines>

## Checks
fast: <command>
full: <command> (heavy: do not run it)

## How you work
1. Commit as you go. Start each commit message with the card number: "21: <what changed>". The number goes in the commit subject only, never into a file you commit: there it outlives its card. Never use `git stash`: every worktree shares one list, so you can apply another worker's entry. To set work aside, commit it.
2. Prove through the tool. `minions run fast` runs the check and records what it printed. A red run is information: fix the cause. Never weaken, skip or delete a test or a check to get green. If a test is wrong, leave it and say so in the report.
3. For a criterion marked [see], give one `proof` line in the report: what to look at and where. When the card is about something a person looks at, attach it as an exhibit: a screenshot or an HTML page.
4. Something outside your cards, a defect or an idea, goes into `found`. Do not fix it. A defect you can show with one failing command gets that command as its `probe` and goes straight to Ready; anything else waits for the owner's word.
   Each found entry carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool. His words: "<the owner's latest words>". Give each found entry a difficulty, how hard the work is: mechanical (one obvious way), ordinary (usual work), hard (the worker has to design or find a cause), hardest (a miss costs the most to find).
   Do not file again what stands under Known already: to add to one of those cards, give the entry "adds_to": <its number> instead. An entry about a requirement names it: "requirement": <its number>.      (only when there is something under Known already, or a card came from a requirement; each sentence only then)
5. Stuck, or a card needs a decision that is not yours (the goal, a protection, anything that leaves this machine)? Stop. Report that card as "stuck" with the question. Do not work around it.
6. When everything is committed, write your report as JSON into this file, with your file tool and not through the shell:
<inbox path>/B3.json

{"cards": {"21": {"state": "done", "proof": "…"}, "22": "done"},
 "not_covered": "what your proof does not show",
 "found": [{"title": "…", "plain": "…", "why": "…", "kind": "defect", "difficulty": "…"}],
 "exhibits": [{"card": 21, "path": "…", "caption": "…"}],
 "notes": {"<area>": "3 to 5 lines for the next worker here: where things are, traps, how to test"}}

Then run: minions report B3

7. The tool answers what happened: landed, back to you with the reason, or waiting for a review. If it came back, fix and report again. Your last message is the tool's last answer line and nothing else.
```

`Known already` in a worker's brief lists what a reviewer's brief lists under that name (8.2), the open defects among them, with each card's column and area. When it is there, rule 4 gains the sentence `Do not file again what stands under Known already: to add to one of those cards, give the entry "adds_to": <its number> instead.`; when a card of the brief came from a requirement, it gains `An entry about a requirement names it: "requirement": <its number>.` Findings of agents that test the whole filed the same remark again under other titles. Both sentences stand only when they apply, so the brief's fixed text stays within its budget (8.5).

Under a card that came from a requirement, after its document, stand for each such requirement its number and title (`came from the requirement 12 · <title>`), then its document (`its document:`). The rules scoped to the requirement reach the brief under `Rules in force for you`, as every rule about a card a card came from does. A requirement shared by two cards of the brief is given once, and the second card says `(above)`. Its document takes from the documents' budget; when it does not fit in what is left, its line reads `came from the requirement 12 · <title>: its document does not fit here: minions show 12`.

The documents of the cards in one brief share a budget of 8000 characters, taken in the order of the cards. A document that fits in what is left is given whole. One that does not is given as `document, its first part:` with its first 600 characters, cut at a line end where one falls in the second half, and then the line `… <n> more characters: minions show 21 --doc`. The reviewer's brief gives the documents of its cards the same way, under each card's head line.

For a batch opened with `--here`, the second sentence of the first paragraph reads: `Work in <checkout>, on the branch that is checked out.` The rest of the paragraph stays. For a record in a copy the tool made it reads `Work only in <worktree>, a copy of <branch> as it stands.`

A batch whose result is not `merge` (6.1) has a line under the first paragraph that says which it is and what to hand in: `Result: show, not merged: commit your work; the tool keeps it on the branch <name> for someone who is not you to look at, and merges nothing into <target>. Hand in at least one exhibit, or an address to look at in "links".`, with `"links": ["<an address to look at>"],` in the report's example; or `Result: record only: nothing you commit lands, and no commit is expected. Hand in a document ("doc" of a card in the report, markdown), an exhibit or a found card.`, with `"doc": "…"` in the example's first card. A merging batch's brief has no such line: its rule 7 says the work lands.

### 8.2 Reviewer, batch scope

```
# Reviewer brief · review V2 of batch B3
You judge work you did not write. Scope: <from, 7 characters>..<to, 7 characters> in <worktree> (`git diff <from>..<to>`). Change no file there.

## Boundaries
## Cards in scope
21 · <title>   [<class> · area <area>]
   done when:
   1. [run:fast] <text>          seen: R12 fast green at <commit>
   2. [see] <text>               said: "<worker's proof line>"
   3. probe P4                   seen: red before, green at <commit>

## What the tool saw
R12 fast green · 41 s · <commit>
Not covered, as the worker said: <text>

## Known already                         (only when there is one)
7 · Negative half cents round up   [ideas]

## Rules in force for you
## How you review
1. Do not repeat a run the tool recorded green on this commit, and never start a check marked heavy. `minions log R12` shows its output.
2. Look first at what was only said: the proof lines and the [see] criteria.
3. Hunt for what the criteria do not name. Write small probes of your own and run them. A probe is one command that exits non-zero while the defect exists. Keep probe files under <probes path>/V2-k3f9a0qz/ and name them in the command as {probes}/V2-k3f9a0qz/<file>, so the fix is checked by running them again on any machine.
4. A finding blocks only when a real user of the result would hit it, and only with a probe that fails now. The tool runs your probe; if it passes, the finding becomes an ordinary card.
5. Everything else you notice is a card, never a reason to send the work back: give it "blocks": false. With a probe that fails now it goes straight to Ready; without one it waits for the owner's word.
6. Every finding, since any can become a card, carries "plain": 1 to 3 sentences for the owner, in the language of his own words here: what goes wrong or what he gains, when he meets it, what he loses without it; no file, function or setting names, no card or batch numbers, no terms of the tool. His words: "<the owner's latest words>". "title" and "why" are for agents. Give each finding a difficulty, how hard the work is: mechanical (one obvious way), ordinary (usual work), hard (the worker has to design or find a cause), hardest (a miss costs the most to find).
7. One pass. Write your verdict as JSON into this file, with your file tool and not through the shell:
<inbox path>/V2.json

{"findings": [{"title": "…", "plain": "…", "why": "what a user hits", "where": "file:line", "blocks": true,
               "probe": "<command>", "about": 21, "kind": "defect", "difficulty": "…"}],
 "covered": "what you read and probed", "not_covered": "what you did not look at"}

Then run: minions verdict V2

8. Your last message is the tool's answer line and nothing else.
```

The probe folder in rule 3 is the review's number and the writer id of the clone that opened it, `V<n>-<writer>` (6.4), so two clones that each open a review V2 keep their probe files apart.

When the batch holds a critical card, rule 4 gains one sentence: `This batch holds a critical card: a blocking finding that no command can show (a design or security argument) may come without a probe; say exactly what breaks and for whom.`

`Known already` lists the cards that are not done, not dropped and not in scope, and that are defects, came from a review, from a worker's report or are charged to a card in scope, the last filed first, 30 at most, each with its column. When the section is there, rule 5 gains one sentence: `Do not report again what stands under Known already.` A delta round gains the same sentence at its end. Two reviews of the fourth trial filed the same remark as two cards.

When the scope leaves out a merge of the target (7.6), a line follows the scope line, naming `<remote>/<target>` with `deliver pr`: `The batch merged <target> at <commit>. The scope leaves out what <target> brought: it starts from the judged work with that commit merged in by git, conflicts left as markers, so the diff shows how the worker resolved them.` (`it starts from that commit.` when `from` is that commit itself).

A delta round (the review after one that asked for changes, unless the batch passed on its probes and came back, 7.6) replaces rules 1 to 5 with: `Round <n> of <rounds>. Read only the changes since <commit> and the open findings below. Judge only whether each open finding is resolved. Anything new is a card with "blocks": false.` and lists the open findings.

### 8.3 Reviewer, debt scope

The same as 8.2 with these differences: the title is `# Reviewer brief · review V4 of everything landed since <from>`; the cards are listed by batch, and their `seen:` lines name the runs on the commit each batch was checked on (its landing, or with `deliver pr` the merge `M` the landing check ran on, 7.7.1); after rule 5 comes: `6. Drift: does every change serve a card named in this brief, and every card what the owner asked for in his words? List what does not under "drift", one line each.`; the JSON example has `"drift": ["…"]`; nothing is sent back, so rule 4 ends: `A confirmed blocking finding becomes the first card in Ready and holds the release.` Batches that landed inside the range and are not in the debt (reviewed before they landed, or needing no review) are listed after the cards under `## Also in this range, not yours to judge`, one line each with their cards (`B3, landed at 0a585a5: 4 Invoice numbers never repeat`), so that their changes are not reported as drift. The rule about `plain` ends with: `Each drift line goes to the owner as a question: write it the same way.`

### 8.4 Lead

```
# Lead brief · L4
You decide one thing on the board "<goal, cut to 120 characters>" and then stop. You write no code.

## Boundaries
## Situation
<one paragraph, by kind>

## What you may do                      (make the moves this needs, then finish)
- <move>: <command>
A card you file carries "plain": <the same rule and the owner's words as in 8.1> (--plain). A question to him, its default and its options are written without those names, numbers and terms too. A card without one may get it: minions edit <card> --plain "…".

## Rules in force for you
## Finish
minions lead L4 --note "<what you decided and why, one line>"
Your last message is the tool's answer line and nothing else.
```

Situations and their moves:

| Kind | Situation text | Moves offered |
|---|---|---|
| `stuck` | `Worker <w> of batch <B> stopped on card <n>: "<question>".` | answer it yourself when it is yours to decide (`minions answer <Q> "…"`); pass it to the owner when it is his (`minions ask "…" --default "…" --blocks <n>`, then `minions answer <Q> "asked the owner: <Q2>"`) |
| `escalated` | `Batch <B> (cards …) has come back <k> times. Last: <reason and tail>.` or `… has used its <rounds> review rounds.` | hand it to a fresh worker with a changed approach (`minions takeover <B> --why "…"`, refused once the batch has been taken over `takeovers` times); propose smaller cards and ask the owner to swap them in (`minions add … --plain "…" --kind idea --from <card>`, then `minions ask "<the swap you propose, in plain words>?" --default "keep it as it is" --blocks <n>`); ask the owner |
| `stalled` | `Review <V> of batch <B> (cards …) is stalled: its reviewer ended <k> times without a verdict (last: <how it ended>, <A>). The engine starts it no more; nothing lands meanwhile.` (`of the debt` for a debt review) | read what the last reviewer printed (`minions log <A>`); have a fresh reviewer finish it by hand (`minions review <B>`, or `review --debt` for a debt review, gives the review a new code and prints the reviewer's prompt; the engine starts it no more); ask the owner, with what was found: raise `attempts`, so the engine starts the reviewer again; change the reviewer runner; or cancel the batch |
| `shape` | `<k> accepted cards have no criterion: <numbers and titles>.` | give each card criteria, a class, a difficulty and an area (`minions edit <n> --c "…" --class … --difficulty … --area …`). The difficulty is how hard the work is: mechanical (one obvious way), ordinary (usual work), hard (the worker has to design or find a cause), hardest (a miss costs the most to find); ask the owner where his intent is not clear from his words |

What is the owner's and never the lead's: the goal, a protection, the intake, anything that leaves the machine, money.

### 8.5 Budgets

The static text of a brief stays under 2750 characters; the cards' documents are not static text and have their own budget (8.1). A test asserts it. The digest of `next` for a board of 200 cards stays under 3000 characters. A test asserts it.

### 8.6 Caretaking visit

`visit <B>` prints the brief of a visit of the batch's pull request (7.7.1, item 10). It is refused for a batch that does not wait for its pull request.

```
# Visit brief · the pull request of batch B3
You look after the pull request of batch B3 on the board "<goal, cut to 120 characters>" once: look, act, record what you saw, and stop. Work only in <worktree>, on branch <branch>. A visit is no attempt and nobody waits on you: what you leave undone, the next visit takes.

## Boundaries
## The pull request
<address> into <base>                   (or: not open yet: it goes into <base>)
cards: 21 <title>; 22 <title>
the owner merges it (merge.by)          (or: its worker merges it (merge.by.<name>))
last look: <said by w3 | seen by the tool (pr.status)> <age>: gates <g> · <n> remarks · <can be merged | cannot be merged yet>
joined since the last report: 23 <title> (from the remark <address>): its criteria are in minions show 23
remarks filed already, never again: <address> …

## Rules in force for you
## Checks
## How you visit
1. Look once, with your own means on the forge: the required gates, the remarks not resolved, and whether the forge lets it be merged now.
2. Not open yet: push <branch>, open the pull request into <base>, its title and description written by the repository's own rules (its guide, its templates, the rules of this machine), and record it: minions pr B3 <address>
3. A gate red, or a card joined since the last report: fix it here, commit (the message starts with the card number), push, and report again with every card of the batch, as minions brief B3 says in its rules 6 and 7.
4. Each remark not filed yet, once, with its address: a change it asks for that you would make goes on the board, where it joins this pull request when the owner lets it in: minions add "<title>" --plain "…" --c "…" --from B3 --remark <address>; anything else is his to answer: minions ask "<what the person asks, and the answer you propose>" --from B3 --remark <address>
5. Never write under the pull request: no comment, reply, review, resolved or closed thread, and no closing of the pull request. The owner answers people.
6. (merge.by worker) Merge it only when the forge reports that it can be merged: every required check green, every required approval given, no conflict. Use the forge's own merge with the method the repository requires; never bypass a rule of the forge. Then: minions land B3 (after a squash or a rebase: minions land B3 --commit <commit>); the tool lands it only when it finds the work in origin/main.
6. (merge.by owner) Never merge it: the owner merges it. When the forge reports that it can be merged, record that (step 7) and stop.
7. Last, record what you saw: minions pr B3 --seen --gates green|red|pending --remark <address>… --mergeable yes|no, one --remark for each remark not resolved. Your last message is the tool's answer line and nothing else.
```

The lines `last look` (only once the pull request is recorded), `joined since the last report` and `remarks filed already` are left out when there is nothing to say. The budget of 8.5 holds for it.

## 9. Health and stats

`health` prints, each with its number and the move that shows the detail:

| Indicator | How it is computed |
|---|---|
| side work | first-parent commits of the target since the commit of `init` that are neither landings of any loop (trailer `Minions-Batch`) nor inside a `--here` batch range |
| cards let in without the owner | cards that reached Doing without an owner accept, counted per rule of 6.2 |
| protection changes | at each landing, from `git diff --numstat` and the diff text: files whose path matches `test`, `spec`, `__tests__`, `.github/workflows` or `e2e` with more deleted than added lines; added lines that match `.skip(`, `xit(`, `xdescribe(`, `@pytest.mark.skip`, `t.Skip(`, `#[ignore]`; a file added or changed that is larger than `land.size` (`large file: <path> (<size>)`); a new binary file (`new binary file: <path> (<size>)`); retired probes; conflict markers that sent an open batch back (7.7), which the owner clears before the landing. Each stays flagged until the owner clears it with `fine`; the list under the count on the board page holds the same items, each with its own `fine` |
| defaults in force | questions with a default that the owner or the lead has not answered; the questions to someone outside are listed on their own (7.3), not here |
| review debt | cards and changed lines landed and not yet covered by a review the policy requires |
| standing probes | their number and how many are green at the target's tip |
| red landings, conflicts, reverts | counts |
| stalled | open batches with no live agent process, no commit on their branch, no uncommitted change in their own worktree and no event for `stale` minutes; and open reviews the engine opened whose reviewer has ended `attempts` times without a verdict, with none running (11.1). `next` and `owner` mark such a review among the open reviews (`stalled: its reviewer ended 3 times without a verdict (last: failed, A7)`), and `next` adds a move for it that the engine does not make. The board page shows each stalled review in Your turn and marks it among the open reviews on Live |
| owner's words | acts recorded as the owner's since the last `seen`, by `via` |
| requirements | only while a requirement is agreed or delivered: how many are agreed with nothing cut from them, in work (cards came from them, not all done) and delivered (`1 agreed with nothing cut from them · 2 in work · 3 delivered`), with the numbers of those nothing was cut from |

`stats` prints counts and medians from the events: cards by column and kind; batches (cards per batch, time from open to report and from report to landing, times it came back); runs by check (green, red, flaky, seconds); landings (auto, manual, red, guard, conflict, reverted); probes (registered, red then green, standing); reviews by scope (findings, confirmed blockers, rounds); cards filed with `caused_by` (defects that escaped); questions (answered, running on a default); agents by role and model (count, seconds, tokens and cost where known); writes per role and writes per done card.

## 10. The board page and its server

### 10.1 Server

`serve [--port <n>] [--host <h>] [--drive]` starts one process for this record: the HTTP server, and the engine when `--drive` is given or the `engine` event says on. Default host `127.0.0.1`, default port the first free one from 4517. It writes `local/server.json`, prints the URL, and runs until stopped. `serve --stop` stops it and records the engine as off (`stopped the server at <url>; the engine is off`), also when no server runs, so a later plain `serve`, which a console runs to show the board, starts no agent; only `serve --drive` or `engine on` with the owner's words turns it on again. `serve --status` prints the URL or `not running`. A second `serve` for the same record prints the running one's URL and exits. With `--drive` it first turns the engine on, under the same conditions as for the first, and says so after the URL (`; the engine is on now`, or `; the engine was on already`): the running server's engine picks it up.

Nothing runs in the background unless someone starts `serve`.

| Route | Answer |
|---|---|
| `GET /` | the page |
| `GET /icon.svg` | the page's icon, `image/svg+xml` |
| `GET /state` | the JSON of 10.2 |
| `GET /events` | a server-sent event stream; one `change` event whenever the record's event files or a run's or agent's log change (file watching with a 2 s polling fallback), carrying the highest `n` |
| `GET /log/<R or A>?tail=<n>` | the tail of a run's or an agent's output as text |
| `GET /log/<A>?as=messages&after=<line>` | an agent's output as messages, from the line after `after`: `{ "next": <last line read>, "items": [ { "line", "kind", "title", "text", "raw", "service" } ] }` (11.2) |
| `GET /exhibit/<card>/<file>` | an exhibit file; the JSON gives its address relative to the page, `exhibit/<card>/<file>` |
| `POST /act` | one owner action as JSON `{ "do": "<action>", … }`; the answer is `{ "ok": true, "said": "<the tool's answer line>" }` or `{ "ok": false, "said": "<refusal>" }` |

Actions, each recorded `by: "owner"`, `via: "board"`, with `words` the text the owner typed, or the label of the button when he typed none: `answer` (`q`, `text`), `keep` (`q`: the default stays), `tick` (`card`, `index`), `return` (`card`, `text`), `accept` (`cards`), `drop` (`cards`, `text`), `park` and `unpark` (`cards` or `tag`), `move` (`card`, `before` or `top`), `add` (the card fields), `decide` (`text`, `scope`), `engine` (`on`), `stop` (`agent`), `fine` (`label`), `seen`, `series` (`tag`, `state`: `closed`, `open`), and what else the page's builder adds for the design's acts.

The server acts for the owner, so it makes sure a request comes from its own page:

- It binds to the loopback address unless told otherwise, and answers only requests whose `Host` header names the loopback (`127.0.0.1`, `localhost`, `[::1]`) or a name given with `--allow-host <name>` (for a share under another name). Others get 403. This also stops a foreign site that points its own name at the loopback address.
- The server makes a token at start and writes it into the page it serves. `POST /act` needs the token in the header `X-Minions-Token`, a JSON content type, and, when the browser sends an `Origin`, an origin whose host is the request's `Host`. The server sends no CORS headers, so a page of another site can neither read the token nor send the header.
- An exhibit is served with `Content-Security-Policy: sandbox allow-scripts` and `X-Content-Type-Options: nosniff`: a page an agent attached runs apart from the board and cannot act on it. The page shows exhibits in a sandboxed frame.
- The `add` action takes no probe. Probes are registered from the command line.
- Every answer but an exhibit carries `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'`, so no other site can put the board in a frame and steer the owner's clicks. An exhibit carries `frame-ancestors 'self'` beside its sandbox.
- A name or address given with `--host` is allowed as a `Host` too, so the address `serve` prints always answers.
- `serve --stop` ends the server and the engine it started, on every system, and returns only when both are gone, so the record's folder can be removed right after.
- `serve --status` and `serve --stop` do not trust a recorded process number alone: `server.json` also holds a random id that `GET /ping` returns, and they ask it first.

### 10.1.1 One page for every board of the machine

`hub [--port <n>] [--host <h>] [--allow-host <name>]… [--sync-every <seconds>]` starts one process that serves every board it finds, with the same code and page as `serve`, and drives every one of them whose record says the engine is on, and carries every shared record it holds with `sync` (7.12). It finds boards under folder patterns kept in the user's own settings, `settings.json` in `$MINIONS_HOME`, else `$XDG_CONFIG_HOME/minions` or `~/.config/minions` (`%APPDATA%\minions` on Windows), under `hub.find`. `hub find add <pattern>`, `hub find remove <pattern>` and `hub find list` change and show them; `list` gives the number of boards each finds. A pattern names folders: `~` is the home folder, `*` and `?` match within one folder name, `**` any depth up to eight (never into `.git`, `node_modules` or a hidden folder). A matched folder that holds a record is a board; a worktree's copy of a record counts as its main checkout's. The hub looks again every 5 seconds, so a record made after it started appears. It listens on one fixed port: `--port`, else `hub.port` in the settings, else 4516; when that port is taken it refuses, and names the hub there when it is one (`another hub runs on port 4516: <url> (pid <n>)`). It writes `hub.json` beside the settings (`pid`, `port`, `url`, `started`, `id`), prints the URL, and runs until stopped. It keeps no state of its own: the settings and the records are all it reads, so it fits a user service (the guide gives the lines for Linux and macOS; the tool installs none). `hub --status` prints the URL, the number of boards it holds and drives, the machine's line of what the work stands on, one line per board (`- <name>: <who drives it> · stands on <line>`) and the stale work with its moves, or `not running`; `hub --stop` ends it and every engine it started, and records nothing: each board's engine stays on in its record, and the next `hub` goes on from there. A second `hub` with the same settings prints the running one's URL.

**Driving.** At every look (every 5 seconds) the hub starts, for each board whose last `engine` event says on, an engine process of its own (`_engine --root <board> --parent <hub pid> --via hub --url <board's address in the hub>`), the same engine `serve` starts (11), so a board whose tick is slow never delays another. Each line an engine prints goes to the hub's output after the board's folder name. When a board's engine is turned off, its record is no longer found, or it is driven on another machine, the hub stops that board's engine. While an agent or a run that this record started is still open, a board turned off or moved keeps its engine, or gets one, until their ends are recorded; such an engine starts no work. An engine that ends before 30 seconds is started again after a pause that doubles from 2 seconds up to a minute.

**One driver per board.** An engine holds `local/engine.lock` while it runs and writes there `holder.json` (`pid`, `via`: `hub` or `serve`, `url`, `parent`, `machine`, `started`). The hub starts no engine for a board whose lock a live process holds. `serve` on a board whose engine another live process holds prints `<the hub at <address> | a server at <address>> (pid <n>) drives this board; nothing more is started` and starts nothing; with `--drive` it still turns the engine on first. An engine that cannot take the lock because a live process holds it prints who holds it and ends. A lock that names no live holder (one being taken, or left by a process stopped while it took it) is waited for, up to 15 s, and then taken.

**The machine that drives a shared board.** `engine on` and `serve --drive` record the machine's name in the `engine` event (`machine`): `machine` in the settings, else the host name. On a board started with `--shared`, an engine on a machine of another name makes no move, not even the reconciling of agents and runs, and prints `the engine of this shared board runs on <machine>: this machine does not drive it; the owner's words move it here (engine on --words "…")`; the engine's `why` is `it runs on <machine>` and `lead` is `the engine on <machine>`. An engine on a shared board whose record names no machine writes its own name there. Such a claim by the engine counts only while the board is on and names no machine, so it never outranks the owner's own move, whatever order the records meet in. `engine on` with the owner's words on that machine moves it (`engine on: moved here from <machine>`).

**What the work stands on.** Each board in `/state` carries `stands`: `on` (`owner`, `gates`, `credit`, `outside`, `away` or `nothing`), `line`, `counts` (things on the owner, pull requests waited for, credit, questions outside, repositories with no checkout here), `agents` at work and `stale` (each stale batch and stalled review with `label`, `text` and its `move`). With the engine off the board stands on the owner. With it on: credit when agents cannot run for credit or a daily budget, nothing while agents work or work is starting, else the first of the owner, the gates, people outside and a place this machine cannot reach that holds anything; the others that hold something follow after `· also`. `machine` in `/state` gives the same for the machine (`name`, `on`, `line`, `counts`, `agents`, `driven`, `stale`): `<name> stands on <line> · holds <k> of <n> boards`, where only boards whose engine is on decide what it stands on. The hub page's first line is this line, with the stale work under it; each board's card carries its own.

| Route | Answer |
|---|---|
| `GET /` | the hub page |
| `GET /state` | `{ "at", "patterns", "machine", "boards": [ { "key", "name", "root", "url", "goal", "columns": { "<column>": <count> }, "batches", "lead": { "who", "line", "at" }, "waiting", "engine": { "on", "machine", "elsewhere", "driver": { "via", "url", "pid", "here", "text" } }, "stands", "series", "error" } ], "queues": { "himself": [item…], "ready": [item…] } }`; `?scan` looks for boards first |
| `GET /events` | a `change` event whenever a board appears, goes, or its record, runs, agents or server change |
| `* /b/<key>/…` | the routes of 10.1 for that board, answered by the board server's own code; `/b/<key>` moves to `/b/<key>/` |

A board's `key` is its folder name with a short hash of its path. `lead` says who leads the board now, by the same answer as the board's own page (10.2): the engine (on another machine for a shared board driven there), else the sessions that hold work or open reviews, else nobody, which with the engine on says that nothing drives it. A board whose record cannot be read carries `error` with the reason and holds no items; the others are not affected.

An item is one entry of `owner` (7.3) with its board: `board`, `boardName`, `queue`, `kind`, `label`, `title`, `plain` (the question, or the plain line of its one card), `default`, `holds`, `since`, `release`, `cards` (`no`, `title`, `plain`), `pending`, `series` (the tags of its cards), `refs` (the references of its cards), `exhibits` (`card`, `file`, `caption`, `url` under `/b/<key>/exhibit/`) and `open` (the hub address that opens it on its board's page). Questions, ticks, conflict markers and the owner's own tasks go to `himself`; ideas, cards in consideration and agreed requirements to `ready`; a kind the hub does not know to `himself`. Each queue is ordered by `holds`, then by `since`.

The page's first screen holds the two queues with filters by board, series and reference, then the boards. A board opens in a frame under the hub's bar, with every act of its own page; its acts reach only its record. The guards of 10.1 hold for the hub and for every board in it: the `Host` check, the token of each board page, the JSON and origin checks of `POST /act`, the exhibit sandbox. The hub page carries `frame-ancestors 'none'`; a board's answers inside the hub carry `X-Frame-Options: SAMEORIGIN` and `frame-ancestors 'self'`, so only the hub frames them. The board page reaches its server by relative addresses, so the same page works at `/` and under `/b/<key>/`.

`serve` on a board that a running hub holds prints `the hub holds this board: <address>` and starts nothing, unless `--drive` is given or the board's engine is on.

### 10.2 State JSON

`board --json` and `GET /state` return one object:

```
{ "n": <highest n>, "at": "<time>",
  "board": { "goal", "root", "loop", "mode", "intake", "target", "landCheck",
             "engine": { "on", "idle", "why", "waitsOnOwner": <how many things that wait on the owner hold work> }, "lead": { "who": "engine|session|nobody", "sessions": [<name>] }, "budget": { "agents", "tokens", "usd", each as { "used", "limit" } }, "credit", "holds": [ … 11.4 ] },
  "series": [ { "tag", "title", "done", "total", "state", "notes": ["1 rule pinned", …] } ],
  "columns": { "ideas": [card…], "considering": [card… with "plain", "exhibits": [ { "file", "caption", "url" } ], "considered"], "ready": [card…], "doing": [ { "batch", "session", "worker", "model", "secs", "line", "alive", "cards": [card…] } ],
               "checking": [card…], "done": { "count", "latest": [card…30] }, "parked": { "count", "latest": [card…10] } },
  "reviews": [ { "label", "kind": "batch|debt", "repo", "area", "reviewer", "since", "batches": ["B1", …], "cards": [<no>, …] } … every open review ],
  "handed": [ { "batch", "text", "worker", "session", "model", "at", "cards": [<no>], "line" } … every batch a session handed out and still holds ],
  "waiting": [ { "kind": "question|tick|ideas|considering|markers", "label", "title", "default", "options", "since", "holds": <cards held>, "exhibits": […], "ref", "where", "leftovers" } ],
  "outside": [ { "label", "title", "who", "default", "since", "holds", "cards", "line", "cmd" } ],
  "own": [ { "no", "title", "plain", "why", "proposed", "by", "since", "holds": [<no>…], "refs", "from", "related" } … the owner's own tasks not done ],
  "requirements": [ card… with "plain", "column" (`agreed`, `delivered`), "line", "done", "seen", "delivered", "delivered_by", "cut_finished", "changed", "diff", "cut": [ { "no", "title", "column", "earlier" } ] ],
  "merges": { "count", "areas": ["<area>", …], "batches": [ { "batch", "url", "base", "area", "repo", "on", "cards": [<no>] } ] },
  "owed": [ { "label", "no", "ref", "system", "key", "moment", "when", "text", "since", "cards", "state", "closed" } ],
  "agents": [ { "label", "by": "engine|session", "role", "on", "model", "secs", "tokens", "line", "alive" } ],
  "health": { each indicator of 9 as { "value", "level": "ok|warn|bad|plain", "detail" } },
  "words": [ { "words", "what", "via", "at" } ],
  "feed": [ { "at", "text", "level" } … the last 50 events as lines ] }
```

A card in the JSON: `{ "no", "title", "class", "kind", "area", "tags", "refs", "by", "blocked", "unshaped", "evidence": [ { "level": "seen|said|pending|failed", "text" } ], "links": { "from", "to", "related" } }`, where `links` holds the numbers of the cards it came from, the cards that came from it, and the related cards. A card taken from another board also has `origin` (one line naming the board and its card there), and a card another board has answered about has `said` (`[{ board, state, proof, note, done_when, at }]`, 7.10). `seen` is what the tool observed green, `failed` what it observed red, `said` what an agent or the owner stated, `pending` what is still missing. `waiting` is ordered by `holds`, highest first. `outside` holds the open questions to someone outside (7.2), in the order they were asked, each with `who` and its default; they are never in `waiting`. `owed` holds the open duties owed outside (6.8), the oldest first, each with the filled text, `when` (the moment in words) and the numbers of the cards that carried the reference; they are never in `waiting` either. An item of kind `markers` is a batch held for its conflict markers: `where` names them and `leftovers` is the command for leftovers, `takeover` or `cancel`; both are `null` on other kinds. An item of kind `considering` holds every card in consideration, with `plains`, `whys`, `considered` (the line `show` prints, by card) and `exhibitsOf` (each card's exhibits as `{ file, caption, url }`).

**Who is at work.** A batch is held by the session that handed it out on the same condition under which the engine leaves it alone (11.1, step 5). While it is, it is listed in `handed`, its `doing` entry names the `session` (`null` otherwise), `next` prints `running: B1 · cards … · worker … · led by the session <name>, which handed it out` and `next --json` carries `handed`. The session's name is who dispatched; for a dispatch in the owner's words, who relayed them. `lead` says who leads: `engine` when it is on and a server or the hub runs it, or a shared board is driven on another machine; else `session` when sessions hold batches, or reviews they opened within `stale` and without a verdict; else `nobody`. While a session leads with the engine off, what is coming next waits for `the session to hand it out` (a dispatch) or `the session`, unless it waits for something nearer, and never for the engine; an entry for a held batch carries `hand: true` and keeps its own reason.

### 10.3 The page

The page is an application of six screens, designed in `docs/board-interface.md`, which is part of this contract: Your turn, Board, Live, Series, Rules, Health, in a fixed shell that never scrolls as a whole. Your turn shows the questions to someone outside under the queue, read-only, with who each waits on and its default, and under them the duties owed outside, read-only, each with its reference, its text, its moment and since when; the queue and its count hold only what waits on the owner.

- One HTML file with inline CSS and JS, served by the server, with no request to another host. The two fonts (Inter and JetBrains Mono, both under the SIL Open Font License) ship in `page/fonts/` with their licence files and are served from `/fonts/`.
- It loads `/state`, renders, listens on `/events` and loads `/state` again on every `change`. Timers of running agents tick locally between changes. A list the owner is pointing at or has a selection in does not reorder under him: changes wait behind the "updates" pill of the design.
- Every act posts to `/act` and shows the tool's answer line as a toast. Undo, where the design offers it, posts the act that takes it back (`accept` → `mark … open` as an idea is not possible, so accept offers no undo; `park` ↔ `unpark`, `move` ↔ the earlier place, `tick` and `return` within the same six seconds are held back by the page and sent only when the time is over).
- The state object of 10.2 grows by what the six screens need, and `board --json` stays equal to `/state`: `reviews` (the open ones, each with `stalled`, the text of 9 or `null`) and `away` (for each repository with no checkout here: `repo`, the numbers of its `cards` in Ready, `since` the oldest was filed); a change of what `repo add` recorded reaches an open page like a change of the record; for Live, `next` (what the engine would start and what each waits for; it names no review opened by hand; a review that has used its `attempts` appears as its lead call `stalled` until one is open, and a batch out of `attempts` or `rounds` as its lead call and not as its worker, a lead call that no agent will take waits for an answer from the owner, and a worker over `wip` waits for a free slot) and `finished` (agents ended today with their outcome, and what sessions finished today without an agent record: a batch they handed out, once reported or cancelled, and a review they opened, once it has its verdict; each says `by`, `engine` or `session`) and `landings` (the last ten, each with `by`); for Rules, `rules` (every decision in force: text, scope, the owner's words, `via`, when, whom it reaches now) ; for Series, `GET /state?series=<tag>` returns the register rows of one series; for the inspector, `GET /state?card=<no>` returns one card with its criteria and evidence, its links to cards of other boards (`far`: `rel` `from`, `to` or `related`, `name`, `no`, and in the hub `url`, `title`, `column`), probes, exhibits, history and batch.
- The Board screen filters by reference beside series and area, the search matches references, a card's label can show them, and the inspector lists a card's references. The filter offers the references the cards on the page carry; `show ref` answers for every card.
- The card panel shows a card's document under Document, rendered from its markdown (headings, paragraphs, lists, quotes, tables, code, bold, italic, and links only to `http` and `https` addresses). Every character of the document is escaped before it is rendered: no tag, script or handler in it runs.
- Your turn shows the owner's own tasks under What you do yourself, below the queue and apart from it: each with its plain line and the cards it holds, `Take it` and `Not mine` while proposed (accept, drop), and `Done` once his (a tick).
- The Board screen shows a lane Requirements first while a requirement is agreed or delivered: each requirement as a card that says how many of its cards are done, or that it is delivered, and that it changed since agreed when it did, and under it each card that came from it, with its column and `built to the earlier text` when it is, which opens that card.
- The Board screen shows a column Considering between Ideas and Ready while it holds a card, with the acts of an idea (accept, put away, drop); Your turn shows the cards in consideration as one item, each card with its plain line, who considers it and its exhibits.
- The page's texts are English.

## 11. The engine

### 11.1 What it does

The engine makes the moves that need no judgement and raises agents for the rest. It keeps no state of its own: every tick reads the record. A tick runs when the record changes, when a process it started ends, and every 15 s. Each tick first writes down that a round was made and whether a gap came before it (11.4). Then, in order:

1. **Reconcile.** Finish detached runs. For every agent recorded as running: when its process has ended, record `agent.end` with its exit, time and usage; when its process is gone with no result, record `lost`. Finish or undo a half-made landing (7.7).
2. **Stop here** when the engine is off (`engine off`, or `serve --stop`, 10.1), or a daily budget is reached. With the engine on it first tries the remotes that are due and the landings they stopped (11.4). A reached budget appends one question to the owner (`the daily budget of <x> is used: raise it or wait for tomorrow`, in his language, 6.1) and nothing more. It asks only while something is left that the engine would start. Every tick, the engine on or off, first withdraws that question when a new day has begun, when the budget it names is no longer used up (the owner raised or removed the limit), or when nothing is left that the engine would start: an `answer` by `engine` whose text begins `withdrawn:`. Work that appears later the same day brings the question back. `stats` does not count a withdrawn question as answered.
2a. **Merged pull requests.** With `deliver pr` and the engine on: find the work of each batch in an open pull request in the fetched target and land it (7.7.1, item 9). It starts no agent, so it runs before the budget stop of step 2 and with no worker runner set.
2b. **Looks.** With `pr.status` set: run it for each batch whose pull request is recorded and whose look is due, and record what it answered (7.7.1, item 10). It starts no agent either.
2c. **Visits.** For each batch that waits for its pull request, no agent runs on it and a visit is due (7.7.1, item 10): start a visit. It needs the worker runner and is held by credit and the budgets as any agent; it is no worker, so `wip` does not hold it, and it is no attempt.
3. **Reviews before landing.** For each reported batch that needs one and has no open review: open it and start a reviewer. A reviewer that ends without a verdict is started again, `attempts` times in all for one review. After that the review is **stalled**: the engine starts it no more and opens a lead call `stalled` on it, once for every run of attempts (the owner may raise `attempts`, and the engine then starts the reviewer again). A session takes over an engine's review that has no reviewer running with `minions review <B>` (or `review --debt`): the review gets a new code, the code the engine gave is dead, the session raises the reviewer itself, and the engine starts no reviewer on that review again. While the engine's reviewer runs, `review` refuses and names it. Without a `lead` runner that becomes a question to the owner, as for any lead call. The same holds for a debt review (step 7). `next`, `owner` and `health` show the review as stalled (9).
4. **Batches that came back** (red, guard, conflict, markers, probe, changes) with no live worker: start the worker again on the same batch; its brief shows what came back. Every worker started since the last takeover is an attempt, except the first one after a landing conflict with a tip of the target the batch has not conflicted with before: the target moved under it, which is not the worker's failure. While such a conflict is the latest return and no worker has started after it, one attempt fewer is counted, so that the worker who is to resolve it is started. After `attempts`, or when the review rounds are used up, open a lead call `escalated` instead. When the batch has already been taken over `takeovers` times, ask the owner instead, once: `B3 (cards …) came back after 2 takeovers, the most takeovers allows: cancel it, or raise takeovers and take it over again?`. A batch held by a target that is red by itself (`waits`, 7.7) has not come back: it stays reported, and no agent is started for it. A batch that came back for conflict markers waits for the owner's word instead (7.7): no agent is started for it and it does not escalate until he clears the markers with `fine`, and the next worker then reports again, or its worker removes them and reports again. Until then `next` offers the owner `B3 came back: conflict markers in <file:line, …>; the owner says whether they are meant to be there → minions fine B3 --words "…"` and, after it, `B3: when they are leftovers, a fresh worker takes it over → minions takeover B3 --worker <name> --why "…"` (`no takeover is left: cancel it → minions cancel B3 --why "…"` once it was taken over `takeovers` times), `owner` and Your turn list the batch with the same two commands, what is coming next lists its worker as waiting for `the owner's word on its conflict markers (fine B3)`, and the engine's `why` counts it among what waits on the owner (`1 batch with conflict markers`).
5. **Dead workers.** An open, unreported batch whose agent ended or was lost: start a worker again (it counts as an attempt). A batch that a session dispatched by hand is held by the worker that session raised, which the record does not know: until it reports for the first time, is taken over or cancelled, or goes stale by `stale` (9), the engine starts no worker on it, and what is coming next shows its worker waiting for `the worker <by> handed it to by hand, until it reports or goes stale (…)`. Once the engine has started an agent on it, it is the engine's.
6. **Stuck cards.** For each open question `--to lead`: open a lead call `stuck`.
7. **Debt.** Over a threshold, or under it when nothing else can move and the debt holds a card (7.3), and no open debt review for that repository and area: open one and start a reviewer.
8. **Shaping.** Accepted, unshaped cards and no open `shape` call: open one.
9. **Dispatch.** While open batches are fewer than `wip` (a batch held by a target that is red by itself does not count, so the defect that frees it can start, nor one that waits for its pull request), and with `deliver pr` fewer than `pr.open` batches wait for their pull request: take the first proposed batch of `next` whose repository has a checkout on this machine, dispatch it, start a worker. A card whose repository has none here is never dispatched, neither in place nor in the record's own checkout: it stays in Ready (7.4), and what is coming next shows it waiting for `a checkout of <name> here`. The same holds for steps 3 to 5 and 7: an open batch or a review of a repository with no checkout here (opened on another machine that shares the record) gets no worker and no reviewer from the engine here, and does not escalate; what is coming next shows its worker, its review or its reviewer waiting for `a checkout of <name> here`.
10. **Idle.** Nothing started, nothing running, nothing ready: the engine records nothing and waits. It never invents work. When what is left waits on the owner, its state says so (`why`: `waits on the owner: 1 question`), and the page shows that on every screen, in the rail and where the agents would be.

A lead call starts a `lead` runner. Without a `lead` runner, a situation becomes a question to the owner, once.

The engine starts at most one agent per batch, review or lead call at a time, and never more than `wip` workers.

### 11.2 Runners

A runner is a command template in `runner.<role>.cmd`. The tool splits it into arguments (at spaces; double quotes keep an argument together), replaces the placeholders inside each argument and starts the program with that argument list, in the agent's directory (the batch or review worktree; the record's root for a lead), without a shell. On Windows a program that resolves to a `.cmd` or `.bat` file is started through `cmd.exe /d /s /c` with each argument quoted by the tool. Placeholders: `{prompt}` (the spawn prompt, which by 2.1 needs no quoting; a template without it gets the prompt on standard input instead), `{dir}`, `{root}`, `{model}`, `{provider}`, `{effort}` and `{options}` (what the table names, below), `{log}`, `{usage}` (a file path the runner may write usage to). The environment carries `MINIONS_ROOT`, `MINIONS_BY` (the agent's name) and a `PATH` that starts with the tool's `bin` directory, so the agent's `minions` is this installation; every other variable it inherits from the process that starts it. The file the agent is started from, `local/agents/<A>.json`, holds only what the tool sets (those two variables and the `bin` directory), never the inherited environment with its tokens, and the tool creates it and its folder readable by their owner alone where the system has such a mode. An older version wrote the whole environment into these files and could leave one behind: every command that works on a record first removes each such file it finds under `local/agents/` whose agent is no longer running. The end of that agent is still recorded as before, with its usage read from the runner now set for its role. Output goes to `local/agents/<A>.log`. An agent that runs longer than `runner.<role>.timeout` is stopped and recorded as `timeout`. Before the engine starts an agent again for the same batch, review or lead call, it stops what is left of the earlier one's process tree. On Windows, where a `.cmd` or `.bat` program goes through `cmd.exe`, a value that holds `"`, `%`, `^`, `&`, `|`, `<`, `>`, `!` or a line break is refused with the key it came from: no escaping of those is safe there.

**What an agent's output is.** It is whatever the agent's program printed, kept in `local/agents/<A>.log`. It is not the record's events. A platform asked for machine output prints one JSON object per line as it works: what the agent says, each tool it calls, what came back, and a last line with the result and the usage. `runner.<role>.output` names the reader that turns those lines into messages for people; each message keeps its raw line. The kinds are: `says` (the agent's own words), `does` (a tool call: the tool and the command or the file), `gets` (what came back, its first line), `ends` (the result, with time and usage), `other` (a line the reader does not know, or plain text). A line of the platform's own bookkeeping, which carries no message and no tool call (the start of a session, a rate-limit event, a token counter), is a **service row**: an `other` message with `service: true`; every other message has `service: false`. The `claude-stream` reader marks every line whose type is not `assistant`, `user` or `result`; `codex-jsonl` marks `thread.started`, `turn.started`, `item.started` and `item.updated`; the other readers mark none. `minions log <A>` prints the messages without the service rows, `--all` with them, and `minions log <A> --raw` the lines as they came. The page's Output tab shows the messages, lets each one open to its raw line, and asks only for what came after the last line it has. It hides the service rows behind one quiet control beside its tabs that counts them and shows them on a press.

`runner preset <claude|codex|copilot|cursor|t3> [--role <role>] --words "…"` writes a known template for that platform's headless mode and its `usage` and `output` readers. The claude preset asks for the stream (`--output-format stream-json --verbose`), so the output arrives while the agent works. Each preset also holds its table of what to start and the date it was looked at. The preset table lives in one module; each entry is verified by the platform work item and marked unverified until then. `runner test <role>` starts the runner with the prompt `Reply with the single word: ready` in a temporary directory and prints what came back, leaving out the service rows (one line says how many it left out, when there are any), and the usage it read.

**What to start.** A batch has the difficulty of its hardest card. A reviewer takes the step above the hardest card in its scope; `hardest` stays `hardest`. A lead takes the hardest card of its situation, `ordinary` with none. The line `agents.<role>.<difficulty>` answers for that role and difficulty. It holds words separated by spaces: `name=value`, and a word without `=` is the model. `model` and `provider` are read as such, every other name is an option of the platform, for example `effort=high`. Without that line the tool reads `models.<role>.<class>` for the highest class of the same cards, so a board that has only those keys works as before. Without either, the choice is the caller's. `dispatch`, `takeover` and `review` print `model: opus · effort=high · from agents.worker.hard`; a `--model` given to them is printed instead. The engine ends its line about a started agent with the same, and says what the runner command has no placeholder for. `runner test <role>` starts what an `ordinary`, `standard` card would get.

In a template `{provider}` and `{effort}` stand for the provider and the option `effort`; `{name:text}` gives the text used when the value is empty. `{options}` as an argument of its own becomes every option as `id=value`, each after the flag that precedes `{options}` in the template. A `{model}` or `{effort}` with no value drops its argument, and with it the flag before an argument that is only the placeholder or `key={placeholder}`.

`runner preset` also writes the four `agents` lines of each role it sets, from the preset's own table, and prints them with the date the table was looked at. They are defaults, to be replaced with the user's own choice. A line the user changed is kept and named. A role that has `models.<role>.*` keys and no `agents` line gets no table.

**Where the agent runs.** `runner.<role>.session` says whether the runner's agent is a child of the engine (`local`, the default) or lives in another program's session that does not inherit the engine's environment (`remote`, such as a T3 thread). A remote agent has no `MINIONS_ROOT`, no `MINIONS_BY`, no `MINIONS_REVIEW_CODE` and none of the tool's `bin` on its PATH: it finds `minions` on its own PATH, and what it needs from the environment travels in its prompt. For a reviewer that is `--code` and `--root` (7.6). A remote worker or lead gets `--root` when the record is not the main checkout of the repository its session starts in; a record path that a prompt cannot carry then keeps the agent from starting, and the owner is asked. A brief read with `--root` prints every command it names with the same `--root`. `runner preset t3` sets `remote` for the roles it writes; every other preset sets `local`.

Choosing a runner decides what an unattended agent may do on the machine, so every `runner.*` key is the owner's.

### 11.3 Credit and usage limits

A platform that has run out of credit, or hit a usage limit of the account, ends every agent at once with the same answer. That is not the work failing, and it is not an attempt.

- `runner.<role>.limit` is a regular expression for that answer. When an agent ends with an exit code other than 0 and the platform's own final answer matches it, `agent.end` records `limit` instead of `failed`, with what the platform printed from the match to the end of its line. The final answer is read by the runner's output: with `claude-stream`, the `result` of the last `result` line, only when that line has `is_error`; with `t3-json`, the `error` of the object T3 prints. What the agent read, ran or said before it does not count, though it may quote the same sentence. A log of either kind with no such record is matched on its lines that are not JSON. With any other output the last 16 KiB are matched as they are. A `claude` runner with the output `text` and the usage `claude-json` is read like `claude-stream`. The `claude` preset ships `You've hit your \w+ limit` and the `t3` preset `Claude API rate limit reached|You've hit your \w+ limit`, both read from real answers of the platform on 4 December 2026: Claude Code printed `You've hit your weekly limit · resets 2am (Europe/Warsaw)` as the agent's last message, and T3 Code ended the thread with `Claude API rate limit reached. Try again later.` The other presets set none, and a preset clears one left by another. A role with no `runner.<role>.limit` at all, as on a board that took its preset before the setting existed, takes the one of the platform its output names (`t3-json`, `claude-stream`, or `claude-json` usage with `text` output); a limit set to nothing means none.
- An agent that ended `limit` is no attempt for its batch, review or lead call, and it does not count toward `budget.agents.day`: no batch escalates, no review stalls and no lead call goes to the owner because of it.
- Agents **cannot run** from the first such end until the hold lifts. Meanwhile the engine starts no agent and dispatches nothing. `credit.pause` minutes after the last such end it starts one agent, and no other while that one runs. The hold lifts when an agent started after the last such end runs for a minute or ends any other way, or when the record shows work after it (a report, a verdict, a closed lead call, a run by an agent); the engine then goes on by itself.
- While agents cannot run, `next`, `owner` and the page say so in one line: `agents cannot run for lack of credit or a usage limit since 2026-12-04 19:53 UTC+01:00 (A12 on B60: "You've hit your weekly limit · resets 2am (Europe/Warsaw)"); the next try is due at 2026-12-04 20:23 UTC+01:00` (`A13 tries now` while the try runs, `a try is due now` once it is due). A time written in words is the local time of the machine that wrote it, with its zone named (`UTC`, or `UTC+01:00`), so a container on UTC is not read as local time. `board --json` carries it in `board.holds` (11.4) and as `board.credit` (`since`, `next`, `said`, `agent`, `short`, `line`, and `unzoned`, the line with `{since}` and `{next}` in place of its two times), the engine's `why` is that line, and the page's engine lamp reads `Agents cannot run` with `no credit or usage left since …`; the page writes both times in the browser's own zone.
- A session that leads by hand raises its helpers itself, and the record does not see them end. When one ends without its last line, the session passes on what its platform printed: `minions ended <B|V|L> --said "<what it printed>"`. When that matches the limit of a runner or of a preset, the tool records a `limit` end on that batch, review or lead call and answers with the same line, then `it counts as no attempt on B3: raise no new agent until the next try is due, then hand B3 out again`. Anything else is recorded nowhere: `that is not what a platform prints when credit or a usage limit ran out: nothing recorded on B3`, with the next move.

### 11.4 Holds: a gap in the rounds, an unreachable remote

A hold is something outside the work that stops it or cuts it off. There are three: no credit (11.3), a remote that cannot be reached, and a gap in the engine's rounds. None of them is an attempt. `next` and `owner` print one line for each hold that stands, `board --json` lists them in `board.holds` (each with `kind` `credit`, `remote` or `gap`, `title`, `stops`, `since`, `next`, `said`, `line`, `short`, and `unzoned` and `unzonedShort`, the same with `{since}`, `{next}` and `{to}` in place of the times), and the page's engine lamp shows the first of them. A hold that `stops` work is also the engine's `why`.

**A gap in the rounds.** A machine that sleeps, or an engine that is not running, makes no rounds. When a round comes more than `engine.gap` minutes after the end of the one before, the time between them is a gap.

- An agent that ended in a gap, or within `engine.gap` minutes after it, and left no report, verdict or closed lead call, records `agent.end` with `gap`. It is no attempt, and the engine starts it again as it would any batch, review or lead call with no live agent. It still counts toward the daily budgets, since it ran.
- A check that ends red after running across a gap runs again at once, twice at the most. The red run is not recorded, and green after it is not `flaky`. A detached run that ends red or is lost across a gap records `run.end` with `gap`, and a new detached run of the same command starts.
- The hold lifts as the credit hold does: when an agent started after the cut one runs for a minute or ends any other way, or when the record shows work after it. It stops nothing: `the engine made no round from <time> to <time>: A3 on B1 ended across that gap and counts as no attempt; the engine starts it again` (`A4 runs now` while it does).

**An unreachable remote** (with `deliver pr` only). A fetch of the target that fails while `git ls-remote <remote>` fails too records `remote.down`. A remote that answers and refuses the fetch, for example for a branch it lacks, is no hold. A fetch that gets no answer within `remote.timeout` seconds records `remote.down` at once, with `no answer within <n> s`; git and what it started for the remote (ssh, a remote helper, a credential helper) are stopped. Every git call to a remote that the tool makes has that limit, so a remote that hangs never holds the engine's round longer. The next fetch that succeeds, whoever makes it, records `remote.up` and lifts the hold.

- While the hold stands the engine dispatches nothing from that repository and starts no worker and no reviewer there. An agent that ends without leaving its work while the remote does not answer records `agent.end` with `remote`: no attempt.
- Every `remote.pause` minutes the engine, when it is on, fetches again by itself. No agent is started to try.
- A landing that the remote stopped (a report, an approval, `land`) is tried again by the engine once the remote answers, when `land.auto` is on: it records `batch.retry` and lands as in 7.7.1. The refused call says so when the engine is on: `do: nothing more: the engine tries origin again and lands B1 when it answers`.
- The line: `origin cannot be reached since <time> ("<what git said>"); B1 waits to be checked; the next try is due at <time>` (`a try is due now` once it is due). What is coming next shows the held workers, reviews and dispatches waiting for `origin to be reachable`.

Without a `worker` runner, `serve --drive` and `engine on` are refused with the preset command.

## 12. Session hook

`minions hook session-start --platform <claude|codex|copilot|cursor>` reads the platform's hook JSON on stdin and prints that platform's hook JSON on stdout. A platform's hook file calls it as one `node` command with the script's path, with no shell syntax around it; where a platform takes separate commands for bash and PowerShell, both are given. It must never fail a session: on any error it prints nothing and exits 0. It finds the record from the `cwd` in the hook input.

No record: prints nothing. A record: prints the context below, cut to 6000 characters, in the platform's envelope (`hookSpecificOutput.additionalContext` for claude and codex, `additionalContext` for copilot, `additional_context` for cursor). Each group of rules is the newest first. When the context is too long, rule lines are left out, the oldest first, the rules before the boundaries, and a line says how many more `list decisions` prints.

```
Minions board at <root>. This is the state from the record, not a summary: act on it.
You are this board's console: you shape it with the owner and, when the engine is off, you may drive it. If you were raised with a worker, reviewer or lead brief, follow only that brief.
Goal: <goal, whole>
Series: <tag> <done>/<total> · …
Boundaries:
- D1 (owner: "<words>"): <text>
<the digest of `next` from the line "cards:" on, without its rules>
rules for you:
- D2 (lead): <text>
Use the minions skill for how to work the board. Never work a card that is not in Ready. Never change the goal, the intake or a protection without the owner's words.
The tool: <the tool's own name, as in section 5>
```

The second line says who the caller is. The caller's name is `MINIONS_BY` of the session, else the worker of the open batch whose worktree the session is in. With no name, or `lead`, `console` or `owner`, the line is the one above. The name of a worker or a reviewer of the board gives:

```
You are not this board's console: you work on it as <name>. Follow only your brief.
```

Any other name is a session of the owner's beside the board (a pass over a tracker or his meetings, an analysis), and the line names the part of the skill and of `docs/guide.md` that is written for it:

```
You are not this board's console: this session is <name>. Before you touch the board, read the part "A session that is not the console" of the minions skill (docs/guide.md has it too). The moves below are the console's: make none of them. If you were raised with a worker, reviewer or lead brief, follow only that brief.
```

A session that names itself only with `--by` is not seen by the hook and gets the console's line.

## 13. Tests

`scripts/test.sh` runs `node --test` from the repository root inside the dev container (Node 22 takes no directory there and finds `*.test.mjs` itself). The suite builds throwaway git repositories under the system temporary directory (`mkdtemp`) and removes them. Agents are played by small node scripts used as runners; no test calls a model. The suite itself follows 2.1: it passes unchanged on Windows, Linux and macOS.

Scenarios the suite must hold, each as its own test:

1. `init`, bulk `add`, acceptance by each rule of 6.2 and under each intake; `add --done` files a register entry.
2. Owner-only changes are refused without `--words` and recorded with them.
3. `dispatch` creates the branch (with the loop id), the worktree and the root pointer; a call from the worktree finds the record with no `--root`; two records in one repository do not collide in branches, worktrees or the landing lock.
4. `run` records commit, exit, tail and log; a dirty tree is flagged; a detached run is finished by a later command; an exclusive check waits for the lock; red then green with `retries` is flaky and files one card.
5. `report` auto-lands: merge commit with trailers on the target, landing check recorded, worktree and branch gone, cards done.
6. A red landing check resets the target to `pre` and sends the batch back; a conflict aborts the merge and names the files; a half-made landing is finished or undone by the next command.
7. Probes: a passing probe is refused at registration; a card with a probe is done only after the probe is green on the target; the worker of the batch cannot register one; a changed probe file is `tampered`; a standing probe that turns red makes a later landing red and names its card.
8. A critical batch waits for a review; a verdict with a failing probe sends it back; the fixed report passes the probe and lands without a second review; a blocking finding whose probe passes becomes a card; a probe-less blocking finding outside a critical batch becomes a card; the round limit refuses a third review.
9. Debt accrues under `balanced`, a debt review clears it, its confirmed blocker becomes the first Ready card carrying the probe, `[see]` criteria of covered cards are satisfied, `drift` entries become questions.
10. Decisions reach exactly the briefs their scope names, including `tag:`; `--until` ends one; a boundary is printed first.
11. A question with a default holds nothing; `--blocks` holds exactly those cards; an answer closes it; a `stuck` card becomes a question to the lead.
12. Series: progress counts; parking hides cards from Ready and from proposals; an agent cannot close a declared series.
13. Two writers: two clones file cards at once, the event files merge with no conflict, the fold reports the duplicate number, `renumber` repairs it, later references still resolve.
14. `--here` batches and `land --here` attach existing commits; side work is counted before and is zero after.
15. The protection heuristic flags a deleted test and an added `.skip(`.
16. `next` proposes batches by area, respects `after`, `wip`, `batch.max`, unshaped and parked cards; `next --check` exit codes.
17. The budgets of 8.5.
18. Loose input: card lists, `tag:` selectors, missing markers, the `read as:` line; a refusal prints `try:` with the caller's values.
19. A plain folder with no git: cards, decisions, questions, `done`, `see`, `tick` work; `dispatch` without `--here` is refused with the move.
20. `hook session-start` prints nothing without a record and a valid envelope per platform with one.
21. `gate` is not ready with open blockers (in Ready or waiting in `ideas`), debt, a red checkpoint check or a red standing probe, and ready without them.
22. Server: `/state` matches `board --json`; `/events` emits a change after an append; each `/act` action records the owner's act with `via: "board"`; exhibits and logs are served; a second `serve` finds the first.
23. Engine with scripted runners: a ready card is dispatched, worked, reported and landed with no other command; a worker that dies is started again and then escalates after `attempts`; a critical batch gets a reviewer; debt over the threshold gets a debt review; a `stuck` card raises a lead call; a reached budget stops new agents and asks the owner once; with nothing ready the engine starts nothing; a restart of the engine in the middle picks up from the record.
24. Three systems: no source file starts `sh`, `bash` or a Unix utility; a record whose root path holds a space works end to end; an event file with `\r\n` endings is read and appended to; `report` and `verdict` read the inbox; `{probes}`, `{dir}` and `{root}` are replaced before a command runs; a spawn prompt for a runner holds only the characters 2.1 allows; `bin/minions.cmd` exists and names the same script.
25. The review of 4 December: every test in `review-*.test.mjs` runs as an ordinary test and passes. Together they hold section 4.1 (no act of the owner without words; agents cannot change what protects), acceptance by 6.2, proof by 6.3 and 7.5, the landing of 7.7 (the target untouched by a red result, the owner's uncommitted work untouched, a stop at any point), the record's tolerance of a damaged line, and the server's checks of 10.1.
26. The review code: `verdict` without the code or with a wrong one is refused; the worker of the batch cannot hand in a verdict it has no code for.
27. The second review round of 4 December: every test in `review2-*.test.mjs` runs as an ordinary test and passes.
28. A checkout the platform made: `dispatch --bring` makes no branch and no worktree; `brief` from a fitting worktree adopts it and a later `report` lands from there and removes it; a checkout on the target, or one that does not contain the base, is refused; a second checkout is not adopted; a reviewer hands in its verdict from a checkout of its own at the reviewed commit; `dispatch.bring` makes it the default and the engine starts the runner in `{repo}` with `{ref}` and `{title}` filled in; a leading `~` in the worktrees pattern is the home folder.
29. One hop: a defect with a failing probe found in work on a card the owner filed goes to Ready as `routine`, and under `balanced` its landing adds nothing to the debt; a defect with a failing probe found in the fix of that defect waits in `ideas`, by `caused_by` and by the scope of the review or batch it comes from; a blocker of a debt review charged to such a fix waits in `ideas` and holds the release; a defect charged to a critical card is `critical`; a red run of a standing probe on the target is still let in; a decision that accepts defects lets every one of them in; `about` outside the scope counts as none; the debt brief lists the batches in its range that it does not judge.
30. A board per topic: from a folder under a repository's top, with a space in its name, cards of named repositories and of that repository are added, dispatched (a worktree of the tool's and a worker's own checkout), reported, checked and landed each in its own repository, with worktrees at the configured pattern, then reviewed and read on the page; a record in a folder in no repository lands cards of a named repository; a shared record in such a folder is committed and pulled between two clones while one has a batch open, with no conflict and one board after the pull.
31. Known already: a reviewer brief lists an open card that an earlier review filed, with its column, and rule 5 says not to report it again; a brief with no such card has no such section and no such sentence; a done or dropped card is not listed; the list stops at 30.
32. References (6.7): `add`, `edit`, a list and a `found` entry record several per card; one with no system or no key is refused and records nothing; `show ref` and `list refs` give the cards by column and where the whole stands, as text and as JSON; `filed --ref` names the cards filed for it or none; `add --once` refuses a second card with the same reference and title, in any column; `ref:<system>` in `accepts` lets such cards in; a record written before references reads with none.
33. Stacked pull requests (7.7.1, items 8 and 9): with `deliver pr` a dispatch of cards of two requests is refused with the split and `next` proposes them apart, while a local board groups them by area; a card after a card in an open pull request starts on that batch's branch, its brief names the pull request, a base other than the target or that branch is refused, the first landing says what the second merges in, and the second lands with only its own lines; a stack merged from the top down lands both; an area with an open pull request takes a batch on it up to `pr.depth`, a recorded pull request frees its `wip` slot, and `next`, `owner` and `board --json` count the merges and their areas; the engine lands a pull request merged with a merge commit and one squashed among later commits by itself, and does not land a squash that brings more than the reported change.
34. A shared record carried by `sync` (7.12), between clones of a bare repository: the working copy, its staged, unstaged and untracked files, its own unpushed commit and its branches are the same after a sync; the line holds only event files; without `sync.push` nothing is pushed and the waiting commit is named; with it the line is pushed, and pushed again after another clone pushed first; three clones read as one board; two clones that filed a card under one number read as one board after a sync, with the same numbers; two clones that wrote one file differently stop the sync with the file named, and `next`, `owner` and the page's state say since when the record stands unsynced; a remote out of reach stands unsynced until a sync goes through; after another session's `git stash` rolls the clone's event file back, the board keeps every event, new events take fresh ids, and sync goes on; a hub given a short period brings one clone's card to the other with no command.
35. Requirements: `--kind requirement` goes through ideas and considering to agreed by the owner's words or a rule, never by the open intake; `dispatch`, `land --here` and `done` refuse it and no move or plan of the engine holds it; it is delivered only when cutting it is marked finished, its cards are done and its own `[run]` or `[see]` criteria are proven on the target, or by the owner's tick, and its line counts the done ones and those with a proof the tool saw beside that, never instead; `gate`, `health` and the board state count requirements and give the lane with the cards of each; a worker's brief carries the requirement's title and document once, and names `show` when the document does not fit; its rules reach the brief with the other rules.
36. The owner's own task and needs: `--for owner` is never dispatched nor planned, shows under what he does himself, holds the cards after it, and his tick closes it while `done` needs his words; an agent's proposal needs its plain line and what it is about and waits until he takes or drops it; a card that needs what this machine does not reach is refused by `dispatch`, named in `next` and in the engine's plan, until `reach` says this machine reaches it, which is kept in the machine's local settings and not in the record.
37. Where a result goes: a batch never mixes merge, show and record; a show's report with nothing to look at is refused, its work is kept on the branch its card names, no landing check runs and the target stays where it was, someone who is not its author and the owner for his criterion finish its cards, and its branch goes when they are done unless the owner keeps it; a record's worker gets a copy of the target or of the `--on` branch, its report with no document, exhibit or found card is refused, its document is recorded and nothing lands; a review the class asks for comes first; the brief says which and what to hand in.
38. A found entry keeps `for`, `needs` and `result`; `takeover` refuses a batch whose cards need what this machine does not reach; `edit` refuses to turn a card in work into a requirement; a card this machine cannot reach does not keep the other cards of its area from being offered.
39. Cards handed to another board keep `for`, `needs`, `result` and `on` in the file of cards and in the found cards of a file of results, and `take` refuses values a card would refuse; `land --here` refuses a card this machine cannot reach; `edit` refuses to change what a card in work needs or where its result goes; an agent cannot file the owner's own task as done.
40. A reviewer's finding keeps `for` and `needs` and refuses a value a card would refuse; changing what an accepted card needs is the owner's; with `deliver pr` a show that waits on a card in an open pull request starts from that pull request's branch and makes no pull request of its own.
41. Pull requests in care (7.7.1, items 10 to 12): a green batch frees its `wip` slot and counts against `pr.open`, which stops dispatching while it is full; the engine starts a visit (role `visit`, no attempt) for a batch whose pull request is not open, and none while one waits only on the owner's merge, until a wake; `pr --seen` records the look as said by the agent with its age, `pr --look` and the engine run `pr.status` and record it as seen by the tool, and an answer it cannot read records nothing; `merge.by` and `merge.by.<name>` are the owner's, `repo add` and `show` say who merges, and the visit brief says to merge only when the forge allows it, or never; a pull request that can be merged and that the owner merges is an item of what waits on him with its address; a remark is filed once as a card or a question with its address; a card from a remark joins the batch of its pull request when the owner accepts it or a decision `from:remark` does, the next visit is due at once, and a pull request merged before the card was reported lands without it.
42. An agreed requirement keeps the text it was agreed on: a change shows as changed since agreed with the difference, holds its cards not started until the owner agrees it again, and marks its started cards built to the earlier text until someone confirms each; a change takes delivered away; `cut`, `confirm` and the owner's tick on a requirement work as 6.1 says.
43. A worker's brief lists the open defects under Known already, as a reviewer's does, and its rule 4 says not to file them again; a found entry may add to a card that exists (`adds_to`) instead of filing one, and may name the requirement it is about; a found entry with no area is filed with none.
