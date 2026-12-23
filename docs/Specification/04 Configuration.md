## 4. Configuration

Configuration is the fold of `config` events over these defaults.
`minions config` prints the effective values; for `worktrees` it prints the value in force, and when `MINIONS_WORKTREES` set it, it says so (`config --json` then carries `worktrees.from`).

| Key | Default | Meaning |
|---|---|---|
| `target` | branch checked out at `init` | branch that work lands on |
| `target.<name>` | `target` | branch that work lands on in the repository `repo add` named so, when its main line is named otherwise |
| `intake` | `guarded` | who may put cards into Ready: `open`, `guarded`, `closed` (6.2) |
| `mode` | `balanced` | review policy preset: `fast`, `balanced`, `strict` (6.6) |
| `review.routine`, `review.standard`, `review.critical` | from `mode` | `none`, `checkpoint`, `before`; an explicit key overrides the preset |
| `review.clears` | `false` | a reviewer judges each change to what protects in its range and may clear it (7.6, 9); off, only `fine`, by the session that leads the board, clears a flag |
| `checks.<name>.cmd` | none | shell command of a named check. A run about the target or a batch starts in a clean folder of its own, made from the commit, so the command brings what it needs (an install step, or the dev container); a run that fails there with its command or a package not found says so |
| `checks.<name>.heavy` | `false` | a heavy check is never repeated by a reviewer and may run detached |
| `checks.<name>.exclusive` | `false` | the check runs alone on this machine: the tool takes a machine-wide lock for it |
| `checks.<name>.ci` | `false` | the check reads the CI result of the push branch (`push.branch`): the engine runs it once after each green or red CI result of that branch, whatever its `when` says, with `MINIONS_CI_BRANCH` set to that branch, and a card waiting for it waits for that run; no check that is not set so runs after a CI result. An agent's `run` of it executes nothing: it prints the check's last run and the last CI result and records nothing; a worker's brief lists only the landing checks and the other checks its cards name that are not so set |
| `checks.<name>.retries` | `0` | reruns after a red result; red then green on one commit marks the run flaky |
| `checks.<name>.timeout` | `1800` | seconds |
| `checks.<name>.outcomes` | none | how the outcome of each test is read after a run of the check (7.5): `junit <report file>` or `tap <report file>` (a reader the tool brings, with the report's path from the folder the check ran in; the report is removed once its outcomes are read), or `command <command>` (a command of the project that prints one line per test: `passed`, `failed` or `skipped`, a space, the test's name); with none set, a run records no outcomes. Where only the run of chosen tests (`checks.<name>.only`) names the report, in its command or in a file that command runs, and `checks.<name>.cmd` does not, a whole run that writes none says nothing of it |
| `checks.<name>.only` | none | a second command that runs only the tests named to it, with `{tests}` where their names go (`run <check> --test "<name>"`, 7.5); a value without `{tests}` is refused |
| `checks.<name>.when` | `landing` for the first check the board was given, whatever its name; `release` for every other | when the check runs as a gate (7.7, Gates on an interval): `landing` (on the merged result before every landing; red sends the batch back), a number N (on the target's tip after every N landings, beside them), or `release` (only at the release gate, `gate`); every check runs at the release gate whatever its setting |
| `probes.container` | `true` | whether the probes of a checkout with a dev container run in that container. `false` runs them on this machine, as a check runs, and no container is brought up for them (6.4, which also says which container a checkout runs in). A probe whose container cannot be brought up does not run: its run says so, and it is neither red nor green |
| `land.check`, `checkpoint.check` | none | the older way, still read: `land.check <name>` (or `none`) reads as `checks.<name>.when landing` for that check and `release` for every other, unless a check has its own `when`; `checkpoint.check` reads as `release` for that check, which every check is at the release gate anyway; nothing is written into the record when they are read |
| `land.parallel` | `4` | how many probes of one landing run at once; `1` runs them one after another (6.4) |
| `land.auto` | `true` | land at report time when the gate allows; with the engine driven on this machine, the engine lands instead (7.7, Landing together) |
| `land.join` | `merge` | how a landing joins a batch's work to the target: `merge` (a merge commit with the message the worker's report gave, else git's own `Merge branch '<branch>'`), `squash` (one commit with that message) or `ff` (the batch's own commits, rebased onto the target when it moved); `land.join.<name>` says it for the repository `repo add` named so; no landing carries a trailer, a label or a card number (7.7) |
| `land.size` | `1048576` | bytes; a landing that adds or changes a file larger than this is flagged as a protection change (9) |
| `protect.paths` | none | the paths that count as tests and CI settings for a change to what protects (9): globs from the top of the repository, separated by spaces or commas; `*` is a part of a name, `**` any folders, `?` one character, and a name with no slash, such as `.gitlab-ci.yml`, matches at any depth; set, the globs replace the default paths of 9, which hold while none is set |
| `protect.skips` | none | the markers that count as a skipped test in those paths (9): literal text separated by spaces or commas, such as `.skip( xit( @pytest.mark.skip`; a marker that starts with a word character must begin a word, so `xit(` does not match `exit(`; set, the markers replace the default markers of 9, which hold while none is set |
| `deliver` | `local` | how work reaches the target: `local` (the tool moves the target after the landing check, 7.7) or `pr` (through pull requests into the target on the remote, 7.7.1) |
| `deliver.remote` | `origin` | the remote whose target branch a board with `deliver pr` fetches and looks in |
| `deliver.<name>` | the board's `deliver` | the owner's: how the work of the repository `repo add` named `<name>` reaches its target, `local` or `pr`, as `deliver` does for the board; `none` takes the board's again (7.7.1) |
| `sync.push` | `false` | the owner's: `sync` pushes a shared record's line (7.11); off, it commits and fetches only |
| `sync.timeout` | `300` | seconds a whole `sync` may take, however many calls to the remote it makes and however long `remote.timeout` lets each wait; past it the sync stops with `sync stopped: the sync gave no answer within <n> s and was stopped`, the record stands unsynced, and nothing more is changed; `0` sets no limit. A sync the hub starts keeps the hub's own limit |
| `push.branch` | none | the owner's: the branch on `deliver.remote` that the engine pushes the target's tip to after landings, such as `next`, once the CI run of the push before has ended, and whose CI it follows (11.1, step 2b); `none` pushes nothing; `main` on the remote moves only at a release; with `deliver pr` nothing is pushed |
| `push.branch.<name>` | the board's `push.branch` | the owner's: the branch the engine pushes the target of the repository `repo add` named `<name>` to, as `push.branch` does for the board; `none` takes the board's again (11.1, step 2b) |
| `push.ci` | none | a command of the owner's that answers the CI of each push to `push.branch`, run through the shell in the checkout with `MINIONS_PUSH_COMMIT`, `MINIONS_PUSH_BRANCH`, `MINIONS_PUSH_REMOTE` and `MINIONS_PUSH_AT` set; it prints one JSON object: `{"state":"passed"}`, `{"state":"red","failed":[…]}`, or `{"state":"not answering","ended":true|false,"said":"…"}`, and exits 127 when it cannot run on this machine. A board in a repository whose remote is on GitHub gets `node "{templates}/GitHub CI.mjs"` when `init` makes it. Without it, on a GitHub remote the ready script above is used; elsewhere the engine follows no CI and nothing waits for one (11.1, step 2b) |
| `sync.keep` | `30` | days a picture or probe file of finished or retired work stays on a shared record's line (7.11) |
| `log.days` | `14` | days a day's folder of the log stays on the machine that made it (7.11) |
| `pr.depth` | `2` | with `deliver pr`, the most batches in one stack of pull requests, each standing on the one below (7.7.1, item 8); `1` stacks nothing |
| `pr.open` | `3` | with `deliver pr`, the most batches that wait for their pull request at once (green at the reported tip, recorded or not); while that many wait, nothing new is dispatched (7.7.1, item 10) |
| `pr.visit` | `30` | minutes between two caretaking visits of one pull request, and between two looks of `pr.status` (7.7.1, item 10) |
| `pr.visit.max` | `240` | the longest period, in minutes, between visits to a pull request that waits on someone while `pr.status` cannot look: the period doubles from `pr.visit` with each look in a row that found it unchanged (not red, no remark left to file, not mergeable yet), up to this; a changed look brings `pr.visit` back, and a wake a visit at once (7.7.1, item 10); like `pr.visit`, no words needed |
| `pr.status` | none | a command that answers a pull request's state, run by the shell with `MINIONS_PR_URL`, `MINIONS_PR_BRANCH` and `MINIONS_PR_BASE` set; it prints one JSON object `{"gates": "green|red|pending", "remarks": ["<address>", …], "mergeable": true|false}`; a board in a repository whose remote is on GitHub gets `node "{templates}/GitHub pull request.mjs"` when `init` makes it (7.7.1, item 10) |
| `product` | none | the repository the board's work changes, by the name `repo add` gave it; `init` at the top of a repository names that one. It is the one sign of whether the board changes a product (6.1). A card that changes the product and names no repository goes to it. A run, a landing, a push, a review and a proof that name no repository are the product's, also those recorded before it was named, so naming it takes no proof from a requirement. The repository a board lies in needs no name: lists of lines, of areas and of moves, and the card of a board at the top of its product, name a repository only when it is another one |
| `merge.by` | `owner` | who merges the pull requests of the record's own repository: `owner` or `worker`, the worker that stays with the pull request (7.7.1, item 11); `merge.by.<name>` says it for the repository `repo add` named so, `owner` by default as well; the product with no line of its own takes `merge.by` |
| `checkpoint.cards` | none | review debt threshold in cards; with none, the debt is reviewed at the release (6.6) |
| `checkpoint.lines` | none | review debt threshold in changed lines; with none, the same |
| `checkpoint.look` | none | minutes a card may wait for someone's look (a `[see]` criterion, 6.3) before a debt review starts, whatever the debt's count (6.6, 7.6, 11.1); with none, its look comes with the debt review at the release |
| `rounds` | `2` | most review rounds on one batch, counted since its last takeover |
| `attempts` | `3` | most times one batch comes back to its worker before the lead is called; a landing conflict with a tip of the target the batch has not met before is not counted |
| `takeovers` | `2` | most times one batch is taken over; after that the batch waits for the lead, who cancels it, and only the owner raises this |
| `batch.max` | `8` | most cards the tool proposes for one batch |
| `wip` | `3` | most open batches at once; a batch held by a target that is red by itself (7.7) does not count, nor one that waits only for the engine to land it, green at its reported tip (7.7, Landing together), nor one green at its reported tip that waits for its pull request, which counts against `pr.open` instead (7.7.1) |
| `stale` | `30` | minutes without a commit, an uncommitted change or an event before a batch with no known process shows as stale |
| `wait.limit` | `30` | minutes a wait nobody holds (9) may last before it goes to the lead to decide (11.1, step 7a; 11.5) |
| `agent.silent` | `60` | minutes a running agent may go without a sign (its log, an event of its batch, a commit or change in its checkout, a change in its T3 thread) before it counts as a wait nobody holds (9); a T3 thread that changed in the last ten minutes is never silent, whatever this is set to |
| `lead.silent` | `60` | minutes the lead's T3 thread may run no command after the hub's last message to it before all that waits for it goes to it in one message (the board's state and the hub show the silence meanwhile) |
| `worktrees` | `<repo parent>/<repo name>.minions/{name}` | pattern for worktree paths; `{repo}` and `{name}` are substituted and a leading `~` is the user's home folder; the environment variable `MINIONS_WORKTREES` overrides it |
| `branches` | `{name}` | pattern for the names of the branches the tool makes (a batch's, a shown result's, a revert's), with `{name}` where the name of the work goes, such as `feature/{name}`; `branches.<name>` says it for the repository `repo add` named so; a pattern without `{name}`, or one that makes no valid branch name, is refused; no name carries the tool's name, a label or the loop (7.4) |
| `dispatch.bring` | `false` | batches are opened for a checkout the platform makes (7.4.1) |
| `agents.<role>.<difficulty>` | none; `runner preset` writes them | what to start for a role at a difficulty: a model and `name=value` options, `provider=<id>` among them (11.2) |
| `models.<role>.<class>` | none | the older way, still read where no `agents` line answers: text passed to runners as `{model}` and printed with spawn prompts |
| `runner.<role>.cmd` | none | command the engine starts an agent with (11.2); roles `worker`, `reviewer`; a `runner.lead.*`, `agents.lead.*` or `models.lead.*` setting is refused as no setting any more, since no agent is raised to decide one thing for the lead (11.5), and one an older record holds is read as nothing |
| `runner.<role>.output` | `text` | how the agent's output is read for people: `t3-json`, `text` (11.2); the readers of the platforms that were removed are gone, and setting one of them is refused |
| `runner.<role>.timeout` | `7200` | seconds |
| `runner.<role>.session` | `local` | where the runner starts its agent: `local` (a child of the engine, with its environment) or `remote` (in another program's session, which does not inherit the engine's environment; 11.2) |
| `runner.<role>.limit` | the platform's, else none | a regular expression for what the platform prints when credit or a usage limit ran out (11.3) |
| `credit.pause` | `30` | minutes the engine waits after an agent ended on a credit or usage limit before it tries one agent again (11.3) |
| `remote.pause` | `5` | minutes between the engine's tries of a remote that cannot be reached (11.4) |
| `remote.timeout` | `60` | seconds a fetch, `ls-remote` or push may wait for a remote; one that has not answered by then cannot be reached (11.4); `0` sets no limit |
| `engine.gap` | `5` | minutes without a round of the engine that count as a gap in its rounds; `0` counts none (11.4) |
| `engine.tags` | none | the owner's: the tags of the Ready cards the engine and the lead take, a list set with his words (`none` clears it); a tag on the list reaches the tags under it, and a Ready card with none of them waits outside the engine; a card the engine or an agent files that is no finding carries the listed tags of the cards it came from, and, with none of them behind it, the one tag of a list that holds exactly one; a finding (6.2) carries no release or engine tag, unless a rule of the owner's own words lets it in; with no list nothing goes into work, except a fix for a check that is red on the target (11) |
| `budget.agents.day` | none | ceiling per calendar day on the agents started; the engine stops starting agents when it is reached. `budget.tokens.day` and `budget.usd.day` were removed: T3 runners report no usage, so a limit on tokens or spending never acted, and setting either is refused with that reason (11) |
| `shell` | the system's | shell that runs checks and probes, when the system's own is not wanted (for example a path to bash on Windows) |
| `sift.cmd` | none | the command that reaches the decision model (4.2); none, the default, keeps it off, and `none` turns it off again. It holds no address and no key: a value with an address (`://`, an IP address, `localhost:<port>`) or something that reads as a key (a token, a bearer, `key=…`, a long run of letters and digits) is refused, since every setting is kept in the record and the record goes where the repository goes; the command reads them from its own environment (`$NAME` in the value is fine) |
| `sift.timeout` | `120` | seconds one call of the decision model may take; one that has not answered by then is stopped, with what it started, and recorded with no answer |
| `sift.beyond` | `0.7` | how sure the decision model must be, from 0 to 1, that a part of a card promises beyond or against the requirement it hangs under before the door holds the card out of work (4.2); a value outside 0 to 1 is refused |
| `surface.cmd` | none | the command that prints the product's surface, its commands and flags, settings, screens and routes, one item per line; it runs through the shell in the repository's checkout at each landing, at the gate and for `outside`, within `sift.timeout`. An item no requirement in the tree names, as a whole, in its title, line for the owner, criteria or document (`minions run` is not named by `minions runner`, nor `pr.visit` by `pr.visit.max`) is an entry of what the application does that the tree does not hold (7, `outside`). Without it, or when it fails, the surface reads `not measured` |
| `description` | none | the path, from the repository's top folder, of the product's written description, which the release writes from the requirement tree (7, `release`). Its hand-written text is kept as sources of the system `description`, one per file (`source description:<path> --file <path>`); once a copy is kept, no line of any of them is undecided (`not decomposed yet` or `proposed`) and each quoted line is a line of the document of an agreed requirement, the release writes the file and the landing refuses a batch that edits it (7.7). Until then the release leaves the file as it is and nothing is refused. `none` turns it off |

`probes.when`, `probes.recent` and `land.probes` are not settings any more: a probe proves only its own card and stands guard over nothing once that card is done (6.4), so there is nothing left to schedule or to sweep. `set` refuses each of them with that reason; a record that holds them loads as before, and `config` does not show them.
`runner.<role>.usage` is not a setting any more: T3 runners report no usage, so there is nothing to read it as, and `set` refuses it with that reason.

### 4.1 What only the owner changes

An act of the owner is a command with `--words "<his exact words>"`.
The words must hold at least one letter or digit.
His words sign what he answered, whenever he said them: the same words sign an act a day later as well, and no flag gives the moment he said them.
What keeps an old quote of his from signing much is the short table of his acts below: every other act is the console's, and needs no words.
`--by owner` and `MINIONS_BY=owner` do not make an act his: without words they are refused.

Agents cannot change what protects.
One table holds his acts, and these always need his words:

- `init`, the goal, `share` and `close`;
- `release --write`, and releasing over what the gate holds on (`gate --over`);
- every setting but the pace of work and the product repository, and choosing a runner;
- taking in an idea of a new feature, or a finding an agent filed;
- agreeing what a requirement promises or a change to it, and the setting of a branch; on an accepted requirement, an edit that changes its agreed text;
- recording, replacing and ending a rule, and applying a change to one;
- putting a pruning in force, and lifting one;
- moving another board's requirements and cards onto this one, rewriting commits, and the table of what is owed outside (6.8);
- agreeing what goes out from a matter, for exactly its text, and taking back an item he agreed (6.8);
- his tick, sending back what he did not tick, and removing or changing an `[owner]` criterion of an accepted card;
- his answer to a question or another item on his list (`later`, not yet and now, and `withdraw` among them), and the board's first question on tracing its work (`trace`).

Every other act that once took his words is the console's: the session that leads the board does it without them, and the record says `by: lead`.
That covers turning the engine on, accepting any other card, dropping an accepted card that names criteria, reopening one his words did not put away or drop (who may do which of these is in 7, `mark`), starting a new tag and every change to a tag, dropping a proposed pruning, the other changes to an accepted card that `edit` names, retiring a probe, `stop`, `start`, `keep`, `fine` and taking the numbering.
The free keys are those of the pace of work, `wip`, `batch.max`, `attempts`, `rounds`, `stale`, `engine.gap`, `remote.pause`, `pr.open`, `pr.visit`, `pr.visit.max`, and `product`: anyone sets them, without words. A value given in the words of a rule in force is answered with the rule's name. With `review.clears` on, `config` and the reviewer's brief print the words it rests on.
A caller that is not the session that leads the board and gives no words of his is refused a console act, with nothing recorded.

Who clears a change to what protects (9): the console, with `fine`, always.
A reviewer, only while the owner has `review.clears` on: it clears a change listed in its brief with a reason, which the record keeps as what that reviewer said, never as something seen; or it doubts it, and then the change stays flagged until the lead settles the doubt (`doubt`, 7.6), keeping it, filing the card that restores it or asking the owner.
A reviewer never judges a change it made: a review whose list holds a change of a batch it worked, or a probe it retired, is refused, as for the scope of a verdict.

Nothing records what the owner has seen.
What changed is counted from a moment that no agent can move, the start of today on the machine's clock (`plan --changes`, `filed --all`, the owner's words in `health`, `board --json`), and counting it records nothing.

The board as it stood then is the record's events folded up to the last event before the moment; for a board started after it, that is an empty board, and every card is new.
What was recorded in his name, the rulings decided without asking him, the changes of the plan and of the rules all count from the same moment.
A `seen` that an earlier page recorded stays in the record and counts for nothing.

The worker of an open batch cannot edit the cards of that batch at all: it reports, and the report is the record.

An agent of the board never acts as the owner, with words or without: the call is refused with nothing recorded, and the refusal says how to ask him.
The tool knows such an agent by any of these:

- `MINIONS_AGENT` in its environment, which the engine sets for every agent it starts (11.2), when it names a writer of this record;
- `--by` or `MINIONS_BY` naming a worker or a reviewer of this record (not when `MINIONS_ROOT` names another record);
- its checkout: the call runs in the worktree of a batch (never one opened with `--here`), open or finished, of a review (never one of a batch opened with `--here`, nor a debt review that uses the checkout it was opened from) or of a visit, or in a linked worktree where an agent of another program's session read its brief (11.2); or the copy of the tool it runs lies in one.

On a board an agent makes for a proof none of these holds, so there it plays the owner.
What the agent may do it does in its own name: a lead's acts are signed `lead`.

An agent that needs one of these asks: `minions ask "<question>" --blocks <cards>`.
Work that does not depend on the answer goes on.
It may also give an option of the question the act itself (`--act`, 7.2): asking records nothing of the act, and the act is recorded only when the owner picks that option, by him, with the words he said as his words.

Nothing here proves who is typing: agents and the owner are the same user of the machine.
A program of that user can read the reviewer's code and can run any command of the tool.
What the tool guarantees is narrower and checkable: nothing of the owner's is recorded without words, or from an agent it knows by the marks above, every act says how it arrived, and the board lists everything recorded in his name since his last visit, so an invented quote is seen.
The name `owner` is refused as the name of a worker or a reviewer.

### 4.2 The decision model

A project may turn on a decision model: a cheap model that sifts what a finding, a change, a source and a question to the owner or to the lead say, so the lead or the owner decides faster.
It is off by default, and everything else works the same without it.
Turned on, its answers create, close and change no work, with three exceptions (below): the reading of a card against the requirement it hangs under, which holds a card it reads beyond or against that requirement out of work; the reading of a question to the owner as a stranger reads it, which sends the question back to the agent, and the reading of a question as the owner's, which makes an agent that settles it in his place write it up for him: they are recorded and shown as `sifted`, a kind of evidence of their own that is never drawn as seen or failed and never counts as proof (3.4, 7.2, 10).

The tool runs `sift.cmd` through the shell (`shell`), in the board's folder (the one that holds `.minions`, so a board kept outside the repository it works on names a file of its own by a relative path, such as `node .minions/decision-model.mjs`), writes one JSON object to its standard input and reads one from its standard output:

```
in:  {"state": "<what is judged>", "questions": {"<id>": {"type": "choice", "instructions": "<the question>", "criteria": {"<answer>": "<what it means>", …}}, …}}
out: {"answers": {"<id>": {"choice": "<answer>", "probabilities": {"<answer>": <0 to 1>, …}}, …}, "usage": {"input_tokens": <n>, "output_tokens": <n>}}
```

An answer whose choice is not one of its question's answers is left out; `"tokens": <n>` stands for `usage` when the command counts them itself.
A command that ends with another exit code, prints no such object, answers no question or takes longer than `sift.timeout` gives no answer, and that call is recorded too, with why.
Each call is one `sift` event with its token count (3.4); `stats` adds them up (9).

It does nine things, each where the work meets it:

- a finding that names and quotes what it breaks or argues with (6.2, 7.5, 7.6): does the quote cover the finding (`covers`, `misses`);
- every finding that is not closed under a pruning: does it fall under one of the prunings in force, the newest 40 (`under`, `apart`); the tool's own closing of a finding under a pruning (7.6) does not change;
- a change above (6.1): each of the likeliest criteria and each of the owner's rules it may meet gets one pick (`same`, `contradicts`, `narrows`, `unrelated`): the criteria of the requirements its lookups name (below), and the three likeliest the model offers for its text in two steps as for a card, up to 80 criteria and 40 rules; the calls are sized to what the model takes and a call it refuses for its size is asked again in halves (`sifted, C3: it contradicts criterion 1 of requirement 4 (0.80); it narrows rule D1 (0.70); of 5 criteria and rules it was asked about, the rest are unrelated (…)`);
- a new copy of a source (`source`, 7.2): under which requirement each line not decomposed yet belongs, up to 80 lines and the newest 40 requirements (`R<n>`, or `none`);
- on request, `sift <requirement>` (7.2): each file of its places in code (6.1), as the target branch holds it, against each of its criteria (`unrelated`, `holds`, `contradicts`); a file over 512 KB or one that is not text is skipped;
- a card as it is filed (`add`, a report's or a verdict's found card, any card the tool files, 7.2), and on request every card with no place yet (`home --all`, 7.2): under which branch of the requirement tree it belongs (`R<n>` among the branches right under the top branches, the first 80 by number, or `none`), up to 100 cards a call, asked only about a card that has no place by where it came from or by hand and only while the tree has a branch (6.1); each answer is recorded as the card's place, sifted, with its probability, and `none` as no place; a place moves no card and holds nothing, it only says which branch counts the card; a card filed with no requirement behind it then gets an offer: the criteria of its two likeliest branches, each with its requirement's line, are the options of one more question, its parts sized to what the model takes and halved when refused for size, and the three likeliest are shown (`sifted, card 7: the likeliest criteria: criterion 2 of requirement 2 (0.50), …`; `show` lists them with their texts, and `--json` gives `offers`); an offer links nothing;
- a question an agent asks the owner (`ask`, 7.2), before it is filed: it reads whether the question is his to decide, and whether a person who has read nothing of the project could understand each of its parts (below);
- a question an agent asks the lead (`ask --to lead`, and the question a worker's stop files, 7.5): the same reading of whether it is the owner's, without the parts read as a stranger reads them (below).
- a card at the door (`accept`, `dispatch`, the engine's hand-out, 6.2.1, and every card of a release at `gate`, 7.10): each part of it, its line for the owner and each criterion, against the criteria of the requirements behind it (below).

The reading of a question comes from a trial on 680 questions of one board, where agents had sent the owner 222 questions in eight days and he answered 119 of them with one sentence for many at once.
The state holds the owner's rules in force that are not about one card (the newest 40, as rules with his words), his newest 60 decisions of any scope, the newest 50 questions asked before, then the question, its context, its options, the recommended one and its card.
One call asks six questions about what it decides, and one more for each of its parts (below):

- `kind`: what the question decides: `product` (what the product does or shows), `scope` (what goes into a release, when, or which work comes first), `outward` (something that leaves the machine or cannot be undone), `protection` (less guarded than before), `resources` (his machine, subscription or time), `taste` (what only his eyes can judge, or only he can do), `conflict` (two of his goals or rules cannot both hold), `meaning` (his words read two ways), `authority` (who may decide, approve or agree something in his place: giving an agent or a session a right that only his own words have today, or taking one back); or `technical`, `defect` and `process` (how to build, fix or work the board);
- `differ` (`yes`, `no`): would the options lead to a product, a cost or a risk he would notice as different;
- `undo` (`yes`, `no`): could an agent's choice be undone later in one step with nothing lost;
- `rule` (`D<n>` among those rules, or `none`; asked only when there is one): does one of them already give the answer;
- `prior` (`D<n>` among those decisions, or `none`; asked only when there is one): has he already decided this very matter;
- `same` (`Q<n>` among those questions, or `none`; asked only when there is one): does it ask for the same decision about the same thing.

A question is his when its kind is one of the first nine, `differ` is `yes` at 0.5 or more, `rule` names none at 0.7 or more, `prior` none at 0.6 or more, and `same` names no question at 0.6 or more that was answered before the call; his question is hard to undo when `undo` is `yes` under 0.5. An `authority` question is his and hard to undo whatever `differ` and `undo` say; `rule`, `prior` and `same` still apply to it.
A question that holds a requirement waiting to be agreed (not agreed yet, or changed since it was agreed) is his and hard to undo whatever the model answers, when the requirement stands in a branch where only his words agree one (`written` or `ask`, 7.2).
So it reads `yours and hard to undo` or `yours and easy to undo`, with the kind and why (`· outward: it goes out or cannot be taken back`), or `an agent could decide this`, with the kind and the first reason that holds: the kind is not his (`· technical: a choice of how to build, test or repair`), `you would not notice the difference`, `D<n> already answers it`, `asked before as Q<n>`. A right given or taken back reads `· authority: who may decide in your place`, and a requirement waiting to be agreed reads `· agreement: only your words agree a requirement here`.
Among the questions waiting on him, those of one matter (joined by `same` at 0.6 or more, or his, on the same card and of the same kind) take the hardest reading of the matter and name the others (`; the same matter as Q12`).
The reading decides nothing: the question is filed either way, and the lead or the owner acts.

A question to the lead is read in the same call, with the same state and the same six questions, once it is filed (a worker's stop) or as `ask` files it, so that the lead sees what the owner would see: one `sift` event with `task: question` on it, the line `sifted, Q<n>, read for the owner: …` to the agent that asked, and the reading in the line the watch sends the lead about the question (11.5). A question to someone outside and one the owner asks are not read.
A matter is one question, or several the reading joins: by `same` at 0.6 or more, whatever each reads, or his on the same card and of the same kind; a matter reads the hardest reading of its questions and is counted by them.
Whoever settles in his place a question whose matter reads as his, hard or easy to undo, writes it up for him (rule D895 of the owner): an agent's answer, a question to the owner the lead takes back, and a question to the lead with a default, which the work goes on with until it is answered. The write-up has three parts, what it was about, what was decided and what it means for him, each 1 to 3 sentences passing the check of text meant for him (6.1); without it the answer, or the question with its default, is refused (7.2). One write-up stands for its whole matter, and a matter the owner answered himself needs none.
`owner` and `board --json` list for a period the matters decided without him: those of his matters in which an agent answered, the lead took a question back, or a question to the lead runs on its default, and none of whose questions he answered himself (7.3).

The same call reads each part of the question as a person stopped in the street would, one who has read nothing of the project: not the board, its code, its files or any earlier question (rule D895 of the owner: nothing reaches him that a stranger could not answer).
For the question, its context, each option with what it leads to, and the reason, it asks `clear_question`, `clear_context`, `clear_option_<n>` and `clear_reason` (`yes`, `no`): reading only the question as it is written, could that person understand this part well enough to answer.
A part is read as not understandable when its answer is `yes` under 0.5.
A question with such a part is refused and not filed: the refusal names those parts, says how to write them (what each thing is, why it has to be decided now, what each option gives him or costs him), counts the refusal and prints the `ask` command to complete; the call is recorded as a `sift` event of the task `stranger` on the card the question is about (`--card`, else its first held card, else `asker:<agent>`), with the parts in `unclear`, and nothing else is recorded.
The third reading like this for the same card files the question all the same, marked as hard to follow (`unclear` on the question, with its parts; its count of refusals in `refused`): `owner`, `show` and the board's state show the mark (`hard to follow: after three tries, the decision model still read <parts> as not understandable to a person who has read nothing of the board`); a question filed for the card starts the count again.
`stats` counts the questions refused, those rewritten after a refusal and filed, and those filed with the mark (`questions to the owner read as a stranger would: refused <n> · rewritten after a refusal and filed <n> · filed marked as hard to follow <n>`, and `sift.strangers` in its JSON).
With no decision model, or with one that answers none of these four kinds of question, `ask` does what it does without this reading. Moving the `differ` cut to 0.4 or 0.6 moved the questions waiting on him in the trial by at most one; moving the `undo` cut did more, so both stay at 0.5.

A card is a cut of the requirement it hangs under: it promises a person using the product nothing that requirement does not, and nothing against it (the owner, 2026-12-15).
On a board that traces its work (6.2.1), the door reads every task, idea or defect with an agreed requirement behind it, except the owner's own task, a card whose result is shown or recorded, and a fix for a check red on the target.
The state holds what a card may promise, how the work is built adding nothing (a file, a test, a method, a command or a check named on the card), each requirement behind it with its title, line for the owner and criteria (as the change it travels with leaves them, when it travels with one), and the card's title.
One call asks one question for each part of the card, its line for the owner (`plain`) and each criterion (`c<n>`): `inside` (everything it promises is said by the criteria, or it only says how the work is built or checked), `beyond` (it promises behaviour a person meets that no criterion says), `against` (a criterion contradicts it).
A part is read beyond its requirement when `beyond` and `against` together reach `sift.beyond` (0.7 by default), or the picked answer does when the model gives no probabilities for the others.
The call is one `sift` event of the task `within` on the card, with `key`, a digest of the card's parts and the texts it was read against, and `reqs`, those requirements; a reading counts only while its `key` matches the texts as they stand, so an edit of the card or of a requirement behind it asks again.
`accept` reads the card before it lets it in, `dispatch` and the engine's hand-out read a card in Ready that has no reading for its texts as they stand, and an edit of a card read before asks again at once (`read again by the decision model: card 7 stays within requirement 2 now, so the door lets it pass`).
A card read beyond its requirement is held: `accept` refuses it, and in Ready it carries the blocker `the decision model, which reads it beyond its requirement: criterion 2 ("…") beyond requirement 3 (0.91)`, which `dispatch` refuses and the engine passes over; the refusal names each part read beyond, with the two ways to mend it, an edit that keeps it within its requirement or the change the requirement needs brought with it for the owner's yes (7.2).
A call that gives no answer holds the card with why (`card 7 waits for the decision model to read it against requirement 2, and it gave no answer: …`); nothing is kept for it, so the next `accept`, `dispatch` or round of the engine asks again, and once one call of a round gave no answer the engine reads no other card that round.
`show` gives the newest reading of the texts as they stand (`read against requirement 2 by the decision model: …`), and `gate` reads every card of the release that went into work and is not released (7.10).
With no decision model set, none of this happens: the door holds only what 6.2.1 holds.
