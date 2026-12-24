# Minions: The settings

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## The settings

`minions config` prints every setting in force. `minions set <key> <value>` changes one, and `none` clears one that has no default. Anyone sets the pace of work (`wip`, `batch.max`, `attempts`, `rounds`, `stale`, `engine.gap`, `remote.pause`, `pr.open`, `pr.visit`, `pr.visit.max`) and `product`, without his words. Every other key takes his words (`--words "<his words>"`), from the console as from anyone, and nothing is recorded without them; an agent of the board is refused. When the words you give are those of a rule in force, the answer names the rule. When he asks for a change, show him the line you would run and use his words; never set a key to get past a refusal. A key the tool no longer has is refused with the reason.

Every setting has one home, told by its key. What decides whether work is good enough is the board's and holds on every machine of it. What says how one computer runs agents is that machine's own: it is never sent, and each clone sets it for itself.

Kept by each machine: `runner.*`, `agents.*`, `models.*`, `budget.*`, `engine.tags`, `engine.gap`, `wip`, `credit.pause`, `agent.silent`, `lead.silent`, `shell`, `worktrees`, `dispatch.bring`, `probes.container`, `sift.cmd`, `sift.timeout`, `surface.cmd`, `remote.pause`, `remote.timeout`, `sync.timeout`, `log.days`.

Every other key is kept by the board. `set` writes a key into its home and says which, and `config` shows each key with its home. A new machine of a shared board has no runner yet, so `engine on` refuses there and names the command that sets one. Who may set a key does not depend on its home.

In the keys below, `<name>` is a check's name or the name `repo add` gave a repository, `<role>` is `worker` or `reviewer`, `<class>` is `routine`, `standard` or `critical`, and `<difficulty>` is `mechanical`, `ordinary`, `hard` or `hardest`. Times are in minutes unless the line says seconds.

### Where work goes, and who may put it there

| Key | Default | What it changes |
|---|---|---|
| `target` | the branch checked out at `init` | The branch work lands on |
| `target.<name>` | `target` | The branch work lands on in the repository `<name>` |
| `engine.tags` | none | The tags whose Ready cards the engine and the lead take, separated by spaces or commas; a tag reaches the tags under it. With none, the engine starts nothing, except a fix for a check that is red on the target. `dispatch` by hand does not hold to it. A card outside its window (`edit --window`) is not taken until the window opens. The engine also files a card for each criterion the target does not meet of an agreed requirement that carries a listed tag or stands under one that does; with none it files none. |

### Checks and probes

| Key | Default | What it changes |
|---|---|---|
| `checks.<name>.cmd` | none | The shell command of a named check, such as `fast` or `full`. A run about the target or a batch starts in a clean folder of its own, made from the commit, without installed packages or anything else git does not track: the command brings what it needs (an install step first, or the dev container) |
| `checks.<name>.when` | `landing` for the board's first check, `release` for the others | When the check runs as a gate: `landing` (on the merged result before every landing; red sends the batch back), a number N (on the target's tip after every N landings) or `release` (only at `gate`). Every check runs at the release gate |
| `checks.<name>.heavy` | `false` | A heavy check is never repeated by a reviewer and may run detached |
| `checks.<name>.exclusive` | `false` | The check runs alone on this machine. Every check does so unless its command keeps its own time (`queues`), so it matters only beside that |
| `checks.<name>.queues` | `false` | The command keeps its own time: it waits in a queue of its own, as `lease cpu -- …` does, and says itself when it was cut, by ending with code 124. Every other check runs one at a time on the machine, over every board: it waits for the running one and says once what it waits for. A check that queues waits for no other check and for no place among the full test suites, is not run a second time when it is cut, and has no time limit unless `checks.<name>.timeout` is set for it, which then counts its waiting too. A stop of the board and the cancel of its batch end it, and it reads not run |
| `checks.<name>.ci` | `false` | The check reads the CI result of the push branch (`push.branch`): the tool runs it once after each green or red CI result of that branch, with the engine on or off, whatever its `when` says, and a card waiting for it waits for that run. No other check runs after a CI result. An agent's `run` of it executes nothing and reports the last result, and a worker's brief does not list it |
| `checks.<name>.retries` | `0` | Reruns after a red result; red then green on one commit marks the run flaky |
| `checks.<name>.timeout` | `1800` | Seconds before a run is stopped, counted from the start of the command: no wait for another check or a place among the suites is counted. A check that `queues` has this limit only when it is set |
| `checks.<name>.outcomes` | none | How each test's outcome is read after a run: `junit <report file>`, `tap <report file>`, or `command <command>` printing `passed`, `failed` or `skipped`, a space and the test's name, one line per test. The report file is removed once read. A whole run says nothing of a missing report that only `checks.<name>.only` (its command or a file it runs) names. Without it a run records only the check's own result, passed or failed, and a requirement can name that one but no test |
| `checks.<name>.only` | none | A command that runs only the tests named to it, with `{tests}` where their names go; used by `run <check> --test "<name>"` |
| `probes.container` | `true` | Whether the probes of a checkout with a dev container run in that container. `false` runs them on this machine, as a check runs, and brings no container up for them. Working copies that lie in one folder of their own share one container when its settings need nothing of a single checkout; with a setup command such as `postCreateCommand`, a port or a value that names the checkout's folder, each copy has its own, set up in that copy. A probe whose container cannot be brought up does not run: its run says so, and it is neither red nor green |
| `land.check` | none | Older: `land.check <name>` reads as `checks.<name>.when landing` for that check and `release` for the others (`none`: no landing check), unless a check has its own `when`. Set `checks.<name>.when` instead |
| `checkpoint.check` | none | Older: reads as `release` for that check, which every check is at the release gate anyway |
| `shell` | the system's | The shell that runs checks and probes, such as a path to bash on Windows |

`probes.when`, `probes.recent` and `land.probes` are not settings any more: a probe proves no criterion, and none stands guard once its card is done, so no landing, gate or release runs the probe of a done card. `set` refuses them with that reason, and a record that holds them loads as before.

### Review

| Key | Default | What it changes |
|---|---|---|
| `mode` | `balanced` | The review preset for the three classes: `fast`, `balanced`, `strict`. `minions mode <preset>` sets it |
| `review.routine`, `review.standard`, `review.critical` | from `mode` | overrides the preset for that class; the values are under `mode` in The commands |
| `review.clears` | `false` | A reviewer may clear, with a reason, any protection flag its review lists (a test line deleted or skipped, a large or binary file, a new command on a card the batch does not carry, conflict markers), or answer `doubt`, which goes to the lead to decide; off, only his `fine` clears them |
| `protect.paths` | none | The paths that count as tests and CI settings for a protection change: globs from the top of the repository, separated by spaces or commas (`*` part of a name, `**` any folders, `?` one character; a name with no slash, such as `.gitlab-ci.yml`, matches at any depth). Set, they replace the tool's default paths: folders named `test`, `tests`, `spec`, `specs`, `__tests__`, `e2e` or ending in `.test`/`.tests`, `.github/workflows/`, and files named `*.test.*`, `*.spec.*`, `*_test.*`, `*_spec.*` or `test_*.py` |
| `protect.skips` | none | The markers that count as a skipped test in those paths: literal text separated by spaces or commas, such as `.skip( xit( @pytest.mark.skip`; a marker that starts with a letter must begin a word, so `xit(` does not match `exit(`. Set, they replace the default markers: `.skip(`, `xit(`, `xdescribe(`, `@pytest.mark.skip`, `t.Skip(`, `#[ignore]` |
| `checkpoint.cards` | none | Landed cards not yet reviewed that start a debt review; with none, the debt is reviewed once no Ready card in the engine's tags can start, which is at the release, or sooner when such a card waits behind a card of the debt |
| `checkpoint.lines` | none | Changed lines not yet reviewed that start a debt review; with none, the same |
| `checkpoint.look` | none | How long a `[see]` criterion may wait for a look before a debt review starts; with none, its look comes with the debt review at the release |
| `rounds` | `2` | The most review rounds on one batch, counted since its last takeover |

### Landing and delivery

| Key | Default | What it changes |
|---|---|---|
| `land.auto` | `true` | The tool lands at report time when the checks allow; with the engine driven on this machine, the engine lands instead |
| `land.size` | `1048576` | Bytes; a landing that adds or changes a larger file is flagged as a protection change |
| `land.join` | `merge` | How a landing joins the target: `merge` (a merge commit), `squash` (one commit with the worker's landing message) or `ff` (the batch's own commits on the target with no merge commit, replayed on its tip when it moved on; a conflict sends the batch back as a merge's does) |
| `land.join.<name>` | `land.join` | The same for the repository `<name>` |
| `branches` | `{name}` | The pattern of the branch names the tool makes, with `{name}` for the name of the work, such as `feature/{name}`; it never names the board |
| `branches.<name>` | `branches` | The same for the repository `<name>` |
| `deliver` | `local` | How work reaches the target: `local` (the tool moves the target on this machine), `push` (the tool pushes the checked landing onto the target's branch on the remote) or `pr` (through pull requests on the remote). A shared board starts no card of a repository with `local` |
| `deliver.<name>` | `deliver` | The same for the repository `<name>`; `none` takes the board's again |
| `deliver.remote` | `origin` | The remote a board with `deliver push` or `pr` fetches from, and with `push` lands on |
| `push.branch` | none | The branch on `deliver.remote` the tool pushes the target's tip to after landings, such as `next`, with the engine on or off, while the hub runs. `main` on the remote moves only at a release. Only for a board of one machine with `deliver local` |
| `push.branch.<name>` | `push.branch` | The same for the repository `<name>` |
| `push.ci` | none | The command that reads the CI of the branch the engine pushed, or with `deliver push` of the branch a landing went onto, run in the checkout with `MINIONS_PUSH_COMMIT`, `MINIONS_PUSH_BRANCH`, `MINIONS_PUSH_REMOTE` and `MINIONS_PUSH_AT` in its environment. It prints one JSON object: `{"state":"passed"}`, `{"state":"red","failed":[{"name":…,"url":…,"jobs":[…]}]}` (a red run files a defect), or `{"state":"not answering","ended":true|false,"said":"…"}` while it cannot answer yet, with the runs of that commit in `runs` (a commit with none listed reads as one no CI run came for); it exits 127 when it cannot run on this machine. `init` sets the ready GitHub script on a GitHub board. Without it the engine follows no CI and files nothing, except on a GitHub remote, where the ready GitHub script is the command |
| `pr.depth` | `2` | With `deliver pr`, the most batches in one stack of pull requests |
| `pr.open` | `3` | With `deliver pr`, the most batches waiting for their pull request at once; while that many wait, the engine dispatches nothing new (a dispatch by hand does not hold to it) |
| `pr.visit` | `30` | Minutes between two visits that look after one pull request |
| `pr.visit.max` | `240` | The longest gap between visits to a pull request that waits on someone while `pr.status` cannot answer; the gap doubles from `pr.visit` while nothing changes |
| `pr.status` | none; `init` sets the ready GitHub script on a GitHub board | A command that prints a pull request's state as one JSON object, `{"gates": "green\|red\|pending", "remarks": ["<address>", …], "mergeable": true\|false}`; it gets `MINIONS_PR_URL` (the recorded address), `MINIONS_PR_BRANCH` (the batch's branch) and `MINIONS_PR_BASE` (the branch it goes into) |
| `product` | none | The repository the board's work changes, by the name `repo add` gave it. `init` at the top of a repository names that one. A board with none holds only matters. Naming it later takes no proof from what was done before. Once the board holds an agreed requirement, another product, or `none`, takes the owner's words. |
| `merge.by` | `owner` | Who merges the board's pull requests: `owner`, or `worker` (the batch's worker, through its visit, once the forge says it can) |
| `merge.by.<name>` | `owner` | The same for the repository `<name>`; unset it is `owner`, not the board's `merge.by`, except for the board's product (unlike `deliver.<name>` and `push.branch.<name>`, which fall back to their board key) |

### Batches and agents

| Key | Default | What it changes |
|---|---|---|
| `wip` | `3` | The most open batches at once |
| `batch.max` | `8` | The most cards the tool proposes for one batch |
| `attempts` | `3` | How many times a batch may come back to its worker before the engine starts no worker on it and the lead decides |
| `takeovers` | `2` | How many times a batch may be taken over; then `takeover` is refused, the lead cancels the batch, and only the owner raises the limit (`takeover` in The commands) |
| `stale` | `30` | Minutes without a commit, a change or an event before a batch shows as stale |
| `wait.limit` | `30` | Minutes a wait nobody holds (a card or batch that no agent, session, the owner, someone outside, another card or the engine's next step is holding) may last before it goes to the lead to decide |
| `agent.silent` | `60` | Minutes a running agent may go without a sign before it counts as a wait nobody holds |
| `lead.silent` | `60` | Minutes the lead's thread may run no command after the hub's last message to it before everything that waits for it is sent in one message; an answer of the owner goes at once all the same |
| `worktrees` | `<repo parent>/{repo}.minions/{name}` | Where batch checkouts go: `{repo}` is the repository's folder name and `{name}` the checkout's name the tool gives it (from the board and the batch); a leading `~` is the home folder; the environment variable `MINIONS_WORKTREES` overrides it |
| `dispatch.bring` | `false` | Every batch is opened for a checkout the platform makes, as `dispatch --bring` |
| `agents.<role>.<difficulty>` | written by `runner preset`: `mechanical` = `claude-haiku-5-5 provider=claudeAgent effort=medium`, `ordinary` = `claude-haiku-5-5 provider=claudeAgent effort=max`, `hard` = `claude-opus-5-5 provider=claudeAgent effort=high`, `hardest` = `claude-opus-5-5 provider=claudeAgent effort=xhigh`; a line he set himself is kept | What to start for a role at a difficulty when a card has no pick: a model and `name=value` options, such as `provider=<id> effort=<level>`. The tool passes them to the runner as written and checks no list: take the model, provider and effort from the skill `model-choice` (efforts such as `low`, `medium`, `high`, `xhigh`, `max`) |
| `models.<role>.<class>` | none | The older model table, by class instead of difficulty: text passed to the runner as the model. Read only where no `agents` line answers |
| `budget.agents.day` | none | The most agents the engine starts in one day |

### The runners (how the engine starts agents)

`minions runner preset t3-workflow --words "…"` writes these for every role; set one by hand only on his request.

| Key | Default | What it changes |
|---|---|---|
| `runner.<role>.cmd` | none | The command the engine starts an agent with, written by `runner preset`: split at spaces (double quotes keep an argument together) and run in the agent's folder without a shell, with these filled in: `{prompt}` the brief's prompt (else it comes on standard input), `{dir}` the agent's folder (its checkout), `{root}` the record's folder, `{model}`, `{provider}` and `{effort}` from the card's pick or `agents.<role>.<difficulty>`, `{options}` the other `name=value` options of that line, each as its own argument (after a flag, the flag is repeated before each), `{log}` the file the agent's output goes to, `{repo}` the repository's folder, `{ref}` the target or the batch's branch, `{title}` the thread's title, and `{agent}` the agent's name; `{model}` or `{effort}` with no value drops its argument, and `{<key>:<text>}` gives `<text>` when the key has none |
| `runner.<role>.output` | `text` | How the agent's output is read for the agent's log that people see: `t3-json` (T3's own JSON lines, which the T3 preset writes) or `text` (shown as it is) |
| `runner.<role>.timeout` | `7200` | Seconds an agent may run |
| `runner.<role>.session` | `local` | `local` (the runner's command runs as a child of the engine, with its environment; the T3 preset still starts the agent in T3 from there) or `remote` (the agent lives in another program's session, such as a T3 thread, and gets none of the engine's environment); `runner preset` sets it |
| `runner.<role>.limit` | written by `runner preset`: `Claude API rate limit reached\|You've hit your \w+ limit`; none without a preset | A regular expression for what the platform prints when credit or a usage limit ran out |
| `runner.<role>.stop` | from the preset | The command that stops an agent that lives on in another program, with `{run}` for its run id |
| `credit.pause` | `30` | Minutes the engine waits after an agent hit a credit or usage limit before it tries one again |

### Remotes, a shared record and the decision model

| Key | Default | What it changes |
|---|---|---|
| `remote.pause` | `5` | Minutes between tries of a remote that cannot be reached |
| `remote.timeout` | `60` | Seconds a fetch or push may wait for a remote; `0` sets no limit |
| `engine.gap` | `5` | Minutes without an engine round that count as a gap; `0` counts none. In a gap an agent that ended without a report counts as no attempt and starts again, and the board shows that the engine made no round |
| `sync.push` | `false` | `sync` also pushes a shared record's branch (`minions-record/…`); off, it commits and fetches only |
| `sync.timeout` | `300` | Seconds a whole `sync` may take, however many calls to the remote it makes; past it the sync stops, says so, and changes nothing more; `0` sets no limit. The hub's own syncs keep their limit of five minutes |
| `sync.keep` | `30` | Days a picture of finished work stays on a shared record's branch |
| `log.days` | `14` | Days the log of runs, agents, reports, reviews and calls of the decision model stays on the machine that made it |
| `sift.cmd` | none | The command that reaches the decision model, which sifts findings, changes, sources and questions and never proves anything; it holds no address and no key (it reads them from its environment). It runs in the board's folder, so `node .minions/<file>` names a file kept beside the record |
| `sift.timeout` | `120` | Seconds one call of the decision model may take; for `sift <requirement>` it is the time of the whole command |
| `surface.cmd` | none | The command that prints the product's surface (its commands and flags, settings, screens, routes), one item per line, run in the checkout; an item no requirement's text names as a whole (`minions run` is not named by `minions runner`) is listed as not in the tree. Without it the surface reads `not measured` |
| `description` | none | The path of the product's written description in the repository, such as `docs/spec.md`. Its hand-written text is kept as sources `description:<path>`; once every line of them is decided and each quoted line stands in a requirement's document, the release writes the file from the requirement tree and a batch that edits it is refused at the landing |
