# Changelog

What changed between versions of Minions, for the person who runs one version and thinks about the next.

## 0.5.0 (2026-12-13)

### Before you upgrade

- Minions starts agents only through T3 Code. The runner presets `claude`, `codex`, `copilot` and `cursor` are gone. A board that still uses one starts no agent until you switch it: `minions runner preset t3-workflow --words "…"`.
- A board whose runner still names a removed output reader (`claude-stream`, `codex-jsonl`, `copilot-jsonl`) or usage reader (`claude-json`, `codex-jsonl`, `copilot-file`) cannot save that setting. Run `minions runner preset t3 --words "…"` to set what T3 Code reports for every role.
- `budget.tokens.day` and `budget.usd.day` are removed, because T3 Code reports no usage. `set` refuses both, so a script that sets one fails. Remove that line, and use `budget.agents.day` for a daily limit on agents started.
- The board page shows only the wall of your requirement tree. Work, For you, Rules, Requirements and Health are gone, and a link to one of them opens the nearest place on the wall. The board's name opens a sheet with its health, Pause and Resume, the last landings and events, and the rules that hang on no branch.

### Added

- The board page opens on a wall of your requirement tree: one tile per branch with its agent time, what waits on you, who is at work and what went red. Each branch has a page, and any row opens a details sheet.
- The wall ranks the cards you ordered by the agent time spent on the work that grew from them, and lists what grew from each.
- The wall shows what agents decided in your place, and its list of what waits on you puts first what is yours and hard to undo, with the option the agent recommends marked.
- `minions stop --words "…"` asks every agent to end at its next safe point with its work committed. `minions stop --hard --words "…"` stops them at once. `minions start --words "…"` lets each stopped agent go on in its own T3 thread. The board shows "stopping", then "stopped".
- With a decision model on, every question an agent asks you is read as it is filed: whether it is yours and hard to undo, yours and easy to undo, or one an agent could decide, and why. The ones that are yours and hard to undo come first.
- With a decision model on, a question is also read the way someone who knows nothing of the project would read it. A part such a reader could not follow sends the question back to the agent to rewrite.
- With a decision model on, an agent that settles a question in your place tells you what it was about, what was decided and what it means for you. The owner digest lists these for the last day, the last week or since the start.
- With a decision model on, every new card is placed under a branch of the requirement tree. `minions home <card> <requirement>` places one by hand, and `minions home --all` places the cards filed before.
- A requirement or a card can name the tests that prove it, taken from the project's own test run. When one thing is checked only those tests run. When the whole run happens, Minions reads from it which of them passed, failed or were skipped.
- A project that sets how its test results are read sees, for every check run, how many tests passed, failed and were skipped, and which ones failed.
- A delivered requirement whose code a later landing changes is marked to prove again. `minions owner` and the digest list it with what it waits for, and the release gate lists it until it is proven again. Every requirement shows the day and the commit it was delivered at.
- One sentence of yours can accept, tick or put in force a whole set: `accept` and `tick` take a list, a range or `--select "<selector>"`, such as `kind:`, `area:`, `tag:`, `ref:` or `state:agreed`. Prunings filed with `--group <name>` go in force together with `prune --group <name> --words "…"`.
- `requirements export <folder>` writes one Markdown file per requirement. `requirements import <folder> [--dry]` files what the files change.
- `quote <card>.<point> <source>#<lines>` quotes source lines to one numbered point of a requirement. `show` lists the lines behind each point and flags a point that no line backs.
- `source <ref>#<lines> --overrides <ref>#<lines>` records which lines of one ticket or comment override lines of another, and `show source` marks them. A comment can be kept as a source under its ticket with `--under <ref>`.
- `carry <card> --carrier "<thread>" --progress <file>` marks a Ready card as worked by a thread outside a batch. `next`, `owner`, the board and the hub show who carries it, and `done <card> --note "…"` closes it.
- A repository can deliver through pull requests while the board's other repositories land locally: set `deliver.<name>` and `push.branch.<name>` for it.
- `probe move <P> <new path>` points a probe at its script's new file, as long as the file has the same text.
- When GitHub does not answer, `minions health` and the session start say that new work is held back from the branch, since when, and how many landings wait.
- Minions installs as a plugin in Google Antigravity: `agy plugin install https://github.com/krzysztofdudek/Minions`. To fit Antigravity's limit, the skill is now a short core that opens its other parts when needed, on every platform.

### Changed

- A requirement's `[run]` criterion is proven only by a test of its own, attached with `minions probe <requirement> "<command>" --criterion <n>`, or by tests named from the project's run. A green run of the whole suite no longer proves it. A requirement already delivered that way stays delivered and says "proven by the whole suite only".
- A requirement that only groups others is delivered once everything under it is delivered, so you no longer tick it or prove it again. Your words can take every criterion off such a requirement, and nothing under it asks to be confirmed again.
- After the machine restarts, an agent whose T3 thread is still there goes on in that thread and its checkout, with either T3 preset. Before, a new agent started over from the committed work.
- What waits on you is told in sentences written for you: what it is, what changed since you last saw it, and what each answer does. Questions, options and lists name cards, checks, changes and rules by what they say, not by numbers or labels such as P1, B1 or D1. An option on more than three cards names three and counts the rest.
- A question an agent sends you is turned back when it names a card by number, a board label, a file, a command or a setting, and the agent is told each one it found.
- When you write to the board in another language, what waits on you is told in that language once an agent has written it so. A short English sentence of yours, such as "Go for option 2", is recognised as English.
- `minions owner` and `minions health` list each sentence you wrote once, however often it was recorded, and say what was done with it. The digest lists your words since the start of the day.
- `minions runner preset` keeps every agent setting you chose yourself, even when it matches the preset's value, and lists what it kept.
- `minions stats` shows a dash instead of zero for the tokens and cost of agents run through T3, because T3 Code reports no usage.
- Two standing probes that run the same command become one, and a probe names every card it guards. A review finding whose check already runs as a standing probe joins that probe instead of adding a copy.

### Fixed

- An agent whose turn was cut short when the subscription ran out counted as a failed attempt, and once its attempts were used up you were asked what to do. It now counts as a usage limit: no attempt is used, nothing is asked, and it starts again once the provider answers.
- On a paused board, `add --probe`, `probe` and `run` started the project's dev container and could build an image. Now nothing starts until the board starts again, and a landing or a report waits for the start instead of sending good work back.
- `add --probe` waited for the dev container to build before filing the card, and stopping it then left a card without its probe. The card is now filed at once, and its probe first runs when the card is dispatched or with `probe <card>`.
- A probe that writes to your board, such as one that asks you a question, is refused when it is added, so a test question no longer lands on your list.
- A card waiting in checking on a red probe now moves on as soon as the fix makes the probe pass, in every repository of the board, instead of waiting for an unrelated landing.
- A card whose own check can pass only after its batch replaced old checks no longer sends the batch back at every report: the check runs on the landed code.
- `gate` said a release was not ready because of a question you had put off, to a day, a card, a tag or that release. A put-off question no longer holds a release.
- A check replaced by a landed change no longer runs twice at every gate.
- After you answer a question about a standing probe, later changes to that probe reach the review again.
- A batch you hand out yourself with `dispatch --carrier` stays with that worker: the engine starts no worker of its own on it and does not cancel it.
- A requirement you ticked as delivered went back to not delivered when someone proposed a requirement under it. It stays delivered until a requirement under it is agreed.
- A card the tool sent back after a re-import said "you sent it back" and quoted the tool's reason as your words. It now says "sent back" with the tool's reason.
- The list of your words showed some acts by internal names such as `card.add`. It shows them in plain words.

## 0.4.1 (2026-12-11)

### Added

- `minions quote context <source>#<lines>` marks source lines that ask for nothing, such as a title, a heading or background text. They show as `context` and count neither as quoted nor as not decomposed yet.
- `minions set twins.unproven <tag> --words "…"` lists the tags whose replaced probes may land without a red run before the fix and without a run before landing. The record and the review say the proof is missing. After landing, the new probe runs like any other.
- A retired probe can come back. When your decision names the card that asks for it, the lead restores the probe, and it guards its card again.

### Changed

- A pruning filed without your words waits as a proposal, `X1`, and the source lines quoted onto it show as `proposed`. It prunes nothing until you put it in force with `prune X1 --words "…"`. You can put it off with `later X1 --words "…"` or drop it with `prune drop X1 --why "…" --words "…"`. `show X1` shows your words.

### Fixed

- Accepting a changed requirement together with new requirements under it left the new ones marked stale until a second accept. One accept is enough now.
- A finished card that waited only for a probe run at the release gate made the engine ask you about it again and again. The board now shows what the card waits for, the release gate, your tick or a look, and asks nothing.
- A batch that waited for a card in checking kept the debt review from starting for up to a day.
- A change you put off with `later` still showed as waiting for you in the next moves.
- A probe whose red run was never seen read like any proven probe. `show` now says so, as text and in its data.

## 0.4.0 (2026-12-10)

### Before you upgrade

- In a project with a dev container, probes run inside it. Install the `devcontainer` command and start Docker. On Windows such probes are refused with a plain message.
- The engine takes only Ready cards with a tag it lists. Set it with `minions set engine.tags "<tag>" --words "…"` and tag the cards.
- The board page no longer changes the board, except Pause and Resume. Do the rest through an agent or the commands.
- `minions decide` with your words needs `--scope`.
- `minions edit --ref` adds references. Use `--replace-ref` to replace the list.
- A probe shows a fault only by exiting 1. Name scripts in `.minions/probes` as `{probes}/<file>`.
- Closing a tag ends the rules on it.

### Added

- Tags form a tree. A tag holds the cards and the rules of the tags under it.
- Requirements form a tree under tags, with the sources they quote. Each shows whether it is proposed, agreed, delivered or pruned, on a new Requirements screen.
- `minions prune` records what you do not want: one situation, or a whole branch with `--branch`. A finding that names a pruning closes under it and is counted.
- `minions pause` and `minions resume` stop and restart every agent without losing work.
- The engine removes what finished work leaves behind: checkouts, branches, containers, images, test folders and processes.

### Changed

- Work replaces Board, Plan and Live on the board page, with three views: All, Waiting and Changed. For you shows each decision whole.
- An agent's finding says what it breaks. One that breaks nothing written stays a proposal and does not become work.
- Standing probes run every 5 landings and all of them before a release. `checks.<name>.when` sets when each check runs.
- The engine pushes to GitHub in groups and waits for the previous CI run to end.
- On a long board, the engine, the board server and the hub each stay under 500 MB and answer in a second or two.

### Fixed

- A card changed while its worker was at work could land on its old text.
- A check that hit its time limit counted as red and sent its batch back.
- Stopping the engine left the commands of a running check behind.
- A command could hang on a lock left by an ended run.

### Removed

- `checkpoint.check`. Use `checks.<name>.when`.

## 0.3.0 (2026-12-07)

### Before you upgrade

- A series is now called a tag. Run `minions tag` where you ran `minions series`, and `minions list tags` where you ran `minions list series`. The tool refuses the old commands and prints the new one. Your series keep their titles, criteria, ticks and state.
- A script that reads series has to read tags. `next` and the session start print `tags:` and `Tags:`. `minions filed --json` lists a card's tags under `tags`. `minions board --json` and a board's `/state` hold one list, `tags`, in place of `series` and `tags`. Each board in the hub's `/state` has `tags` in place of `series`, and `/state?series=<tag>` is now `/state?tag=<tag>`.
- If several machines share one board, update Minions on all of them together. 0.2.0 does not see a tag you close, put away or tick with 0.3.0.
- A new tag cannot hold a space or a comma. A colon in it now ends its family, as in `release:0.3.0`, and the family has to be one word that starts with a letter. Rename such tags in the scripts that file them. Tags your board already has keep working.
- No worker gets a defect card until a command shows its fault on the target branch. This includes the defects already in Ready. Add a failing command with `minions probe <card> "<command>"`, or make the card a task with `minions edit <card> --kind task --words "…"`. With the engine on and a `lead` runner set, a lead looks for such a command first.
- Minions refuses a batch that edits `CHANGELOG.md` at the top of the repository. The worker puts the card's line in its report under `changelog`. At a release, `minions release <version>` prints the section from those lines, and `--write --words "…"` writes it into the file. Take "update the changelog" out of the instructions you give your workers.
- `minions edit <card> --c` is refused on a card that has criteria. Use `--replace-c` to replace the list, as `--c` did, or `--add-c` to add one.
- A probe for work that has not landed cannot name the project folder by its full path. Write `{dir}` in its place, such as `node {dir}/check.mjs`.
- `--words` is refused in the checkout of a batch or a review, and under the name of a worker or a reviewer. Run the command from the project folder, under another name.
- A question a script or an agent asks you without your words needs `--context`, two to four `--option "<choice> => <what it leads to>"`, `--recommend <n>` with `--because`, and one of `--meanwhile <n>`, `--blocks <cards>` or `--nothing-waits`. `--meanwhile <n>` takes the place of `--default`. The refusal prints the command to complete.
- Open questions that agents asked you in 0.2.0 leave your list until someone rewrites them in that form. After the upgrade, run `minions next`: it prints the `minions ask … --rewrites Q<n>` command for each one.
- If you write to the board in a language other than English, you no longer see the questions Minions asks you itself at once, such as the one about a daily limit that is reached. 0.2.0 showed them at once, in English or Polish. With the engine on and a `lead` runner set, a lead first writes each one in your language. With no `lead` runner, have the session that leads the board run `minions next` and complete the `minions ask … --rewrites Q<n>` command it prints. A question nobody rewrites in 30 minutes (`stale`) comes to you in English.
- An answer you type in your own words to a question with a default can now wait for someone to read it. This happens with most answers in a language other than English, and with English ones such as `blue please`. Until then the default stays in force and no work goes back. In 0.2.0 an answer such as `nie` sent the work back at once. Pick an option or type its exact text, and your answer counts at once. For other answers, turn the engine on and set a `lead` runner, or have the session that leads the board run `minions next` and the `minions answer Q<n> --read keeps|against --note "…"` command it prints.
- Each `drift` entry in a reviewer's verdict is now an object with the parts of such a question. A plain line of text is refused.
- Finished work that needs your tick, cards in consideration, ideas about work you already asked for or with no plain line, conflict markers, missing references or checkouts, and stalled reviews no longer come straight to you. With the engine on and a `lead` runner set, a lead settles each one or asks you one question about it. With no `lead` runner, have the session that leads the board run `minions next`, which lists them.
- A script that reads `waiting` in `minions owner --json` or `minions board --json` no longer finds those things there. They are under `to_write_up` in the first and `settle` in the second. Each idea left for you to decide is now an item of its own, of kind `idea`. In `owner --json` your own tasks are items of kind `task`, and `away` is gone.
- A script that reads the hub's `/state` finds one list, `items`, in place of `queues.himself` and `queues.ready`.
- `minions owner` no longer prints agents' rulings, what was recorded in your name, what landed or the health numbers. Run `minions list decisions`, `minions filed --all`, `minions list batches` and `minions health`.
- `minions list decisions` leaves out rulings that have ended or reach nobody. Add `--all` to list them too.
- Replacing or ending a rule no longer sends back the work built under it. When that work has to change, run `minions overturn D<n> --words "…"`.
- With the engine on and a hub or server driving it, `minions report` and an approving `minions verdict` no longer wait for the landing. They answer that the engine lands the batch. A script that waits for `landed` there has to look at `minions show B<n>`.
- The engine now tells each agent to run `node <path>/minions.mjs`, the copy that started it, where it said `minions`. If your runner starts agents in a container, on another machine or with a list of allowed commands, make that path exist there and allow the command. The engine starts no agent when the path holds a single quote: move Minions to a folder without one.
- While an engine runs, a command that writes to the board is refused when it comes from a copy of Minions with different code. Keep the plugin and your clone at the same version.
- The model line that `dispatch`, `takeover`, `review` and the engine print has a longer ending, such as `, as no card has a worker pick`. A script that reads the line has to accept it.

### Added

- The board page has a `Plan` screen: every card that is not done, grouped by up to three levels you pick, such as release, request or area. It marks what changed since you last looked. A tag with criteria opens there as its register, which replaces the Series screen. `minions plan` prints the same outline, and `minions plan --changes` the changes. See [Plan](docs/board-interface.md#43-plan).
- Tags can have families, such as `release:0.3.0` or `client:jb`. `minions list tags` groups them, `--family release` shows one family, and `minions show <tag>` shows a tag's progress, criteria, cards and rules.
- You can put off a question, a pull request that waits for your merge or a task of your own. Use `Not yet…` on the board page or the hub, or `minions later <item> --until <date, card or tag> --words "…"`. With nothing named it comes back the next day. An agent can do the same when it asks, with `minions ask … --not-before`.
- An option of a question can do what it says when you pick it, such as accept cards, tick a card or record a rule: `minions ask … --act "1 accept 12"`.
- An agent can rewrite an open question to you, for example in your language, with `minions ask … --rewrites Q<n>`. Its default stays in force.
- `minions pick <card> --worker "<model> effort=<level>, because <why>" --data <yyyy-mm-dd>` chooses the model for one card, ahead of the model table. `--reviewer` chooses the model for its review.
- You can let reviewers judge deleted test lines, added skips, retired probes and the like: `minions set review.clears true --words "…"`. A reviewer clears each change with a reason, or you get one question: keep it or restore it. `minions health protection` lists them all.
- `minions runner preset t3-workflow` starts agents as steps of a T3 workflow, which keeps their threads out of your T3 thread list. Turn workflows on in T3 first (Settings → Labs → Workflows).
- `runner.<role>.stop` names a command Minions runs to stop an agent that lives in another program. The `t3-workflow` preset sets it.
- `minions hub agents 4` caps how many agents run at once on the machine, over all boards. See the [guide](docs/guide.md#one-process-for-the-whole-machine).
- The hub restarts itself after a plugin update, or when its code changes.
- `minions set push.branch next --words "…"` has the engine push the target branch to that branch on your remote after each landing, never forced. The engine follows the CI run there with `gh` and files a defect when it fails.
- With the engine on and a `lead` runner set, a lead looks at work that nobody has held for 30 minutes (`wait.limit`) and at agents silent for an hour (`agent.silent`). Health shows the longest such wait.
- Health also shows the files that conflict most often when landing, what the probes cost, and the folders T3 threads left behind.
- `minions set budget.agents.day none --words "…"` takes a daily limit off again.

### Changed

- The board page opens on `For you`, one list of what you can decide or answer. It holds questions, ideas, your own tasks, pull requests to merge and whatever has stopped all work. The other screens are Plan, Board and Live, with Rules and Health in the header of Board. Everything that only waits outside is under `Around the board` on Board.
- The hub opens on the same kind of list across all your boards, and you answer there. Its second screen, `Boards`, lists the boards.
- A question shows what you need to know, what each option leads to, and which option is recommended and why. `minions owner` prints it whole.
- With the engine on and a `lead` runner set, a lead writes the line on a defect Minions files itself in the language you write in. 0.2.0 wrote it in English.
- Each new idea for the product is an item of its own on your list, with its plain line, to accept or put away. 0.2.0 put all ideas into one item.
- When a lead makes a choice that changes what you see or get, you get a question that already runs on that choice. Answer against it and the work built under it goes back.
- The lead decides a reviewer's `drift` entry: it leaves it, files a card, or asks you. `minions show V<n>` says what became of each.
- A card whose worker stops on a question stays in its batch, and the batch takes no `wip` slot while it waits. After the answer a worker goes on in the same checkout, with the work already done.
- The engine lands reported batches together, with one run of the landing check and the probes. When that run is red it lands them one at a time, and only the batch that breaks the check goes back.
- A reported batch that only waits for the engine to land it no longer takes a `wip` slot or holds its area.
- A worker whose card changes behaviour on purpose now updates the test or replaces the probe that checked the old behaviour. It lists each change in its report for the reviewer, and no longer stops to ask you.
- Cancelling a batch removes its checkout and branch even when the batch has commits. Git keeps those commits under `refs/minions/`. `minions tidy` cleans up what 0.2.0 left behind, and `minions tidy --dry` shows it first.
- A card that has waited a day for someone's look starts a debt review. `checkpoint.look` sets the minutes.
- The `claude` and `t3` presets now give ordinary work to Haiku at `max` effort, where they gave it to Sonnet at `medium`. Run `minions runner preset` again to take the new line; the lines you changed stay.
- `minions move <card> --before <card>` and `--after <card>` work between any two cards that have not started, such as an idea and a card in Ready.
- The tag, area and reference filters of the board page take several values, have a search field and survive a reload.
- On a phone or an upright tablet the board page scrolls as a whole, shows one column at a time, and opens a card or an agent's output as a full page. `Watch` on a card in work opens its agent's live output.
- Each card says where it stands in one line, such as `Ready · waits for a worker` or `In pull request #42 · checks running`.
- `Drop` on the board page asks first, also for one card. The note with `Undo` hides after 10 seconds, and `Done here today` still takes the act back.

### Fixed

- When a worker stopped on a question about one card and finished the others, its unfinished work on that card landed with them.
- Cancelling a batch deleted the files its worker had not committed. The checkout now stays when it holds such files.
- Cancelling a batch left its worker running.
- Your answer to a question that held a card did not reach that card's worker.
- A card held by a question to the lead could start as soon as the lead passed that question to you. It now waits for your answer.
- `minions answer` misread some answers. `no, leave it` and `yes, remove it` counted as against a default that said the same, and sent work back. `ok, use blue` kept the default `gold` for good.
- A reported batch whose landing was cut short waited until someone ran `minions land B<n>`. The engine now lands it.
- A batch could come back for a merge conflict again and again, because others changed the same file first. With the engine on it now lands before them.
- An agent that ended while the engine was busy could be started a second time on work it had handed in.
- In a repository with its own target branch (`target.<repo>`), a landing could move the board's default branch there when the target was checked out nowhere.
- `minions next` called a batch ready to land while uncommitted changes in the target's checkout blocked it.
- A probe added to a finished card with `minions probe --at` never ran again, and the card stayed in Checking.
- A card you closed with `minions done` stayed in Checking when it needed someone's look. The next debt review now takes it.
- An agent could run another copy of Minions installed on the same machine and report its work through it.
- `minions init` in a git worktree of a project that has a board made a second board that no later command read. It is now refused.
- `minions serve --stop` and `minions hub --stop` printed `not running` for a server started with `--host` on another address, and left it running.
- `minions serve` started nothing while the engine of a stopped hub finished its last step, and then nothing drove the board.
- On Windows, stopping a hub or a server could leave a lock behind. The board then stood still after a restart, or `minions serve --stop` was refused.
- `minions hub --status` said `nothing is left to do` while your own tasks waited on a board with the engine off.
- `Replace rule` on the board page dropped what the old rule let into Ready, and kept only one of the things it reached.
- On a tablet, the area and reference filters of the board page closed by themselves while agents were at work.
- On a phone, the column tabs of the board page jumped back to the chosen column whenever the board changed.
- The board page offered `Move down` on the last card in Ready and `Move up` on the first, and neither did anything.
- The board page could show raw output as the last words of an agent that looked after a pull request.

## 0.2.0 (2026-12-05)

### Before you upgrade

- A script or agent of yours that files cards, asks you questions or hands in findings without your words is now refused when the text for you is missing or holds names and numbers only an agent reads. The refusal says what to change.
- A script or agent of yours that runs `minions decide` without your words must now give `--scope`. Without it the ruling is refused and the refusal lists the scopes. `--scope once` records a note that reaches nobody.
- A report that marks a card `stuck` is refused unless its note holds at least three words: the question that stops the card. A script or agent of yours that reports stuck cards must give it.
- A question that holds cards (`minions ask … --blocks`) now stops their finished work from being merged, as well as their start. Answer the question, then run `minions land B<n>`. While it holds finished work, the other cards of its area are not held back: the board offers them and they can be started.
- The engine now leaves a batch you handed out with `minions dispatch` to your own worker. It starts no worker on it until that worker reports, you run `minions takeover`, or the batch goes stale (the `stale` setting, 30 minutes by default). To let the engine carry it sooner, run `minions takeover` without `--hand`. The engine then starts a fresh worker on it, so you raise no agent for it.
- `minions repo add` now takes only letters, digits, dots, dashes and underscores in a name.
- On a shared board (`--shared`), only the machine that drives it now gives numbers. What you file on another machine carries a label such as `gaia-3` until the driving machine syncs or its engine runs. An engine drives such a board on one machine only. `minions engine on --words "…"` on another machine moves it there, and `minions renumber --take --words "…"` moves the numbering when the old machine will not sync again. Upgrade every machine of the board before you file more on it.
- A board you start with `--shared` now keeps its `events/` out of git; `minions sync` carries them to your other clones. Commit the board's folder once, allow the push with `minions set sync.push true --words "…"` and run `minions sync`. On another clone, run `minions sync` before any other command. A shared board from 0.1.0 keeps its events in git; `minions sync` prints the steps that take them out.

### Added

#### Cards and what you agree to

- A sentence for you on every card or finding an agent files without your words: what goes wrong or what you gain. `minions owner`, `minions show` and the board page show it.
- Take an idea into consideration while someone looks into it: `minions consider <cards>`, or the button in the idea's panel on the board page and under the list of ideas on Your turn. It waits in the Considering column and nobody works it until you accept it.
- A card can carry a document in markdown (`--doc <file>`) for what its title cannot say, such as the examples that make a requirement checkable. Workers and reviewers get it in their instructions, and the card's panel shows it.
- Cards can name the cards they came from (`--from`) and cards related to them (`--related`), also on another board the hub finds. `minions show <card> --tree` follows the chain. `minions edit <card> --unfrom` and `--unrelated` take a link back, also one to a card of another board.
- A requirement (`--kind requirement`) is something you agree on and nobody works. You cut tasks from it, and it counts as delivered when you tick it, or when cutting it is marked finished, those tasks are done and its own criteria are proven on the target branch. When an agent changes its text, the cards not started wait until you agree again.
- A task that was finished or in work when the text of its requirement changed has to be compared with the new text. `minions next` asks for it, and someone who neither worked the task nor marked it done runs `minions confirm <cards> --note "<what you compared>"`. Until then the requirement counts as delivered only when you tick it.
- A task only you can do (`--for owner`), such as one that needs your access to production. No agent is sent to it, and the cards after it wait until you tick it. An agent can propose one.
- A card can say what a machine must reach to work it (`--needs <name>`). `minions reach <name>` says what this machine reaches, and the card waits in Ready on the others.
- A card can ask for work you only look at (`--result show`, kept on a branch) or only a record such as a document (`--result record`). Neither is merged.
- The branch of work you only look at is deleted once all its cards are done or dropped. To keep it, run `minions keep B<n> --words "…"` before that.
- A card says how hard it is (`--difficulty mechanical|ordinary|hard|hardest`). A table (`agents.<role>.<difficulty>`) says which model and options each agent gets, and `minions runner preset` writes a starting one.
- A card you reopen after its fix landed can get a new probe: `minions probe <card> "<command>" --at <commit>` shows it failing on a commit before the fix, since it passes on the code as it is now.
- An agent that finds something a card already describes can add the finding to that card instead of filing a second one. A worker's instructions now list the known defects and the files attached to its cards.

#### Your rules and questions

- `minions owner` and the board page list the rulings agents made without asking. The list holds those still in force since you last pressed "I have seen these…" on the page, and reading it does not clear it. `minions overturn D<n> --words "…"` ends a ruling and records yours, and the page has a button for it.
- When you overturn a ruling or answer a question against its default, the tool lists the batches built under the old one. Those not landed yet go back to their worker. The page's Overturn button says how many batches that holds.
- A ruling can end on a date: `minions decide … --until 2027-03-01` stops it at the start of that day. A rule with an end date brought over from a Jarl loop ends after the same day it ends there.
- A ruling scoped to a card (`--scope card:<cards>`) also reaches every card that came from it. `minions show <card>` lists the rulings about it, `minions show D<n>` lists the cards a ruling let into work, and `minions decide` names the rulings it overlaps.
- A question to someone outside, such as your bank: `minions ask "…" --to outside --who "…" --default "…"`. The work goes on with the default, nothing waits on you, and a release does not wait for it.
- `minions edit <card> --after none` takes off every card it was set to wait for.

#### Things outside the board

- Cards can name the tickets, meetings or mails they are about (`--ref jira:ABC-12`). `minions show ref`, `minions list refs` and `minions filed --ref` say what the board holds for one, the board page filters by it, `--once` refuses a card whose title and reference the board holds already, and a rule can let such cards in (`--accepts "ref:jira"`).
- `minions ask "…" --blocks jira:ABC-12` holds every card of a ticket.
- Once one card on the board carries a reference, a card in Ready or in work that is to be merged needs one reference to go out under. Cards with none, or with several and none chosen, are listed as waiting on you. `--out <system>:<key>` on `minions add` or `minions edit` chooses one of a card's references.
- Your own table of what a tracker is owed as cards move (`minions owed`). The tool never contacts the tracker. It lists what is owed (`minions duties`), and an agent with access does it and marks it.
- A session that only feeds or reads a board, such as a daily pass over your tracker, has instructions of its own in the skill and the [guide](docs/guide.md#a-session-that-is-not-the-console). Give it a name with `MINIONS_BY=<name>`.

#### Delivery through pull requests

- `minions set deliver pr --words "…"` sends work to the target branch on the remote through pull requests. A finished batch is checked against that branch, your agent opens the pull request, and the cards are done only when the tool finds the work there. Without the setting, work lands on your local branch as before.
- With the engine on, the tool lands a merged pull request by itself, a squash or a rebase included. With the engine off, run `minions land B<n>`, with `--commit <commit>` after a squash or a rebase.
- A batch can start on top of one whose pull request is still open. Its pull request goes into that branch, and you merge the lower one first. `pr.depth` caps a stack (2 by default) and `pr.open` the pull requests waiting at once (3).
- With the engine on, a short agent visits an open pull request, fixes a red check and files each remark as a card or a question for you. It never writes on the pull request, and one that waits only for your merge gets no visit. Each visit is an agent run on your account.
- You say who merges: you, by default, or the agent (`minions set merge.by worker --words "…"`). A command of your own (`pr.status`) can tell the tool the state of a pull request.
- `minions revert` of work delivered this way is a pull request too: the tool makes a branch with the undo, and you push it and open the pull request. After it is merged, run `minions revert B<n>` again, with `--commit <commit>` after a squash or a rebase. Only then do the cards go back to Ready, also with the engine on.
- One batch holds cards of one series and one outside reference, so a pull request carries one request. See the [guide](docs/guide.md#your-pull-requests-and-your-ci).

#### Several boards and several machines

- `minions hub` serves every board on your machine on one page and drives those whose engine is on. Its first screen lists what waits on you across boards. Name the folders with `minions hub find add "~/repos/*/*"`.
- A board kept in a notes folder, also outside git, can work cards in the repositories you name. Each repository can land on its own branch (`target.<name>`).
- `minions sync` carries a shared board between your machines on a git branch of its own, without touching your working copy. It pushes only after `minions set sync.push true --words "…"`, and the hub runs it every minute for the shared boards it serves. Run logs, pictures and probe files of up to 4 MB each travel with the record. A JavaScript or TypeScript probe takes along the files it imports by a relative path from the board's probe folder. See the [guide](docs/guide.md#one-board-per-topic).
- The synced branch drops pictures, run logs and probe files of finished or retired work after 30 days (`sync.keep`). Its git history keeps them.
- `minions send <cards> --to <file>` and `minions take <file>` carry cards to a board that yours cannot reach, and `send --results` brings back what happened there, marked as what the other board says.
- `minions import jarl <loop folder>` brings a Jarl 6.3 or 6.4 loop onto a board, with its rulings. `--dry` shows what it would file, and a later run brings over what changed.

#### While you are away

- For agents on Claude, started with the Claude Code or the T3 runner preset, the engine recognises that credit or a usage limit ran out. It counts no failed try, waits 30 minutes (`credit.pause`) and tries again.
- The Codex, Copilot and Cursor presets carry no sign of a limit, so there it counts as a failed try. You can give one with `minions set runner.<role>.limit "<pattern>" --words "…"`.
- When you lead by hand, `minions ended B<n> --said "…"` records that a helper ran into a limit. It knows Claude's limit messages and the patterns you set.
- A machine that slept or a remote that cannot be reached holds the work in the same way, with no failed try. `minions next`, `minions owner` and the board page say what holds it.
- `minions next` and the board page say who leads the board and which batches your session handed out. `minions takeover <B> --hand` gives a batch to a fresh helper of your session instead of the engine.
- The board page and `minions show --json` name the repository of a card.

### Changed

- On the board page, a tap or a click on a card, a row or a tile opens it. The buttons that change something are in what opens.
- Your turn lists what you did on the board page today, from any of your devices, with Undo while it can still be taken back.
- Putting away, closing or reopening a series, ticking a series, accepting, putting away or dropping several ideas, ending a rule, pausing or resuming the engine and a few other acts ask first and say what they touch.
- Ideas on Your turn start with none selected.
- Undo stays until your next act or until you close its note. An answer, a tick, a returned card, the acceptance of one card or taking one into consideration is sent at your next act, when you close its note, or once you leave the page untouched for 20 seconds. If you hide or leave the page or lock the screen first, it is not recorded. The page says so when you come back to it, unless you closed or reloaded it.
- A finding a worker reports without an area is filed with none, instead of the area of its batch.
- A board in a folder below the top of its repository counts side work and reviews only its folder and its own batches.
- Your agent asks you one decision at a time, and starts the engine so that it keeps running after your session ends where your system allows it.

### Fixed

- The board page took seconds to load and refresh over a slow link, such as a phone on a VPN.
- On a phone, a swipe that started on a card did not scroll, so cards below the first screen were out of reach.
- On a phone and a tablet, buttons were too small to tap, some appeared only under a mouse, and Safari zoomed into text fields.
- A landing could delete uncommitted changes in a batch's working copy. It is now refused while there are any.
- A batch sent back for a conflict with work merged in the meantime used up one of its tries, so it could reach you or the lead too soon.
- A worker that took over a batch was not told why the batch had come back.
- The engine's line about what waits on you left out stalled reviews and repositories that are not checked out.
- A review the engine opened and no reviewer finished could not be finished by hand. `minions review` now takes it over.
- `minions serve --drive` did nothing when the board page was already served.
- With the engine on, `minions takeover` without `--hand` printed a prompt to raise an agent, though the engine starts its own worker on the batch. It now says the engine does it. When no server or hub drives the engine at that moment, it says so and names how to start one.
- The board page took seconds to build its state on a busy machine when several batches had no agent at work.
- An engine stopped while starting could block every later one, and the next said another engine runs. An engine that cannot start for another reason now names it.
- An agent whose helper process was killed right after starting it kept running unseen while the engine started another one on the same batch.
- `minions serve --stop` said `not running` when the server was too busy to answer within a second and a half, and left it and its engine running. It now waits for a busy server to answer.
- A server started right after another one stopped could run with no engine, because the old engine was still finishing its round. The new engine now waits for it to end.
- `minions review` opened a review for a repository that is not checked out on this machine. It now refuses.
- `minions answer` said you had answered against the default unless your answer started with yes, ok or tak, also when you repeated the default. When the default is to leave things as they are, saying so in other words, such as `leave it as is` or `zostawmy to`, no longer counts as an answer against it.
- Questions to you, from agents and from the tool itself, named files, batches and error messages. They now say what you decide.
- The questions the tool files by itself, such as on a used daily budget or a helper that cannot start, were in English only. They are now in Polish when your latest sentence of four words or more reads as Polish, and in English otherwise. What you gave on the board page counts only when you gave no such sentence elsewhere, and shorter words only when you never gave one. The same goes for the default of a question a reviewer raises ("leave it").
- A board with lines in its record that cannot be read looked healthy everywhere but in `minions doctor`.
- A board in a folder below the top of its repository, with a space or an apostrophe in its path, could not start agents as T3 threads.
- A check or probe that built a board of its own wrote its cards into yours.
- In a bulk `minions add`, a card that wrote its done-when lines as `c`, its series as `tag` or its cause as `caused-by` got the values of `defaults` instead, when `defaults` used the long name.
- A report with a malformed exhibit or note failed with an internal error after it was recorded. Now nothing is recorded, and you can send it again.

### Removed

- The board page no longer accepts an idea when you drag it onto Ready, and single keys and Enter only move and open. Use the buttons.
- The Live screen has no Pause button. Pause and resume the engine from the side rail, or from More on a phone.

## 0.1.0 (2026-12-04)

The first version. There is no earlier one to compare with, so this section lists what it brings.

### Added

- **A board your agent keeps.** You say what you want and how it is checked, and your agent turns it into cards. A card is one task with a line for each thing that proves it done: a test that must pass, something a second agent must look at, or something only you tick.
- **Taking in what you say.** Your agent names what each thing is (a task, a defect, an idea, a rule, a correction, a note of something done), puts it beside its neighbours and reads back what went where. A new series is your decision, and a rule gets the narrowest scope that fits.
- **Work in batches.** Cards from one part of the code go to one worker, a fresh agent on a branch of its own. Two workers never share a part.
- **Proof the tool saw.** The tool runs your test command itself and records the commit, the result and the output. What an agent only says is recorded as said.
- **Merging by the tool.** A finished batch is merged and checked in a copy of its own, and your branch moves only when your test command is green there. It merges what was handed in and reviewed, and nothing added later.
- **Probes.** Whoever finds a defect adds a failing test for it. The tool sees it fail before the fix and pass after, and runs it again at every later merge.
- **Review by risk.** Three levels, `fast`, `balanced` and `strict`, say which work a second agent reads before it is merged, which afterwards in one review, and which not at all.
- **Only what you agreed to is worked.** Your tasks, and defects that a failing test shows in work you asked for. What else an agent notices waits for your yes, a defect found in the fix of a defect included.
- **Your decisions in your words.** The goal, the test command, the review level and the budget change only when you say so. The board lists everything decided in your name with the sentence it came from. A question to you comes with a default, and the work goes on with the default until you answer.
- **Series.** A tag groups cards into a line of work with its own progress. It can be put away for later, and it can serve as a register of things that happened.
- **The board page.** A page in your browser, served on your own machine, with six screens: what waits on you, the board, the agents at work with their output, series, your rules, and the health of the board.
- **The engine.** The tool can hand out the work by itself while you are away, within a daily limit you set. It stops when nothing you agreed to is left, and it says so when it waits on you or when a review or a batch is stuck.
- **A plugin for Claude Code**, tried with live agents. Files for Codex, GitHub Copilot CLI and Cursor are included and were not run with a live agent. For a host that gives every agent a checkout of its own, such as T3 Code, a batch can live in the checkout its worker brings, and the engine can start its agents as T3 threads.
- **Windows, Linux and macOS.** The tool's tests pass on all three. Live agents ran on Linux and on macOS.
