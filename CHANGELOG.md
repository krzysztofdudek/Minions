# Changelog

What changed between versions of Minions, for the person who runs one version and thinks about the next.

## Unreleased

### Before you upgrade

- A script or agent of yours that files cards, asks you questions or hands in findings without your words is now refused when the text for you is missing or holds names and numbers only an agent reads. The refusal says what to change.
- A script or agent of yours that runs `minions decide` without your words must now give `--scope`. Without it the ruling is refused and the refusal lists the scopes to choose from. `--scope once` records a note that reaches nobody.
- The engine now leaves a batch you handed out with `minions dispatch` to your own worker. It starts no worker on it until that worker reports, you run `minions takeover`, or the batch goes stale (the `stale` setting, 30 minutes unless you changed it). If you want the engine to carry such a batch sooner, run `minions takeover`.
- A question that holds cards (`minions ask … --blocks`) now stops their finished work from being merged, as well as their start. Answer the question and then run `minions land B<n>`.
- A report that marks a card `stuck` is refused unless its note holds at least three words: the question that stops the card. Nothing is recorded, and the refusal says what the note must hold. A script or agent of yours that reports stuck cards must give that question.

### Added

- **A sentence for you on what waits for your decision.** An agent that files a card without your words, or reports something it found, now writes one to three sentences for you: what goes wrong or what you gain. `minions owner`, `minions show` and the board page show it. A line with file names, card numbers and the like is refused.
- **Overturn an agent's ruling in one move.** `minions owner`, `minions next` and the board page list the rulings agents made without asking since your last visit. `minions overturn D<n> --words "…" ["<what holds instead>"]` ends one and records yours in its place, and the page has an Overturn button for each. Briefs stop carrying the old ruling.
- **Work remembers what it was built under.** Each batch records the rulings and the question defaults in force when it starts. When you overturn a ruling or answer a question against its default, the tool lists the batches built under it: the ones that landed, so you can file what to undo, and the ones not landed yet, which go back to their worker.
- **A ruling about a card follows the cards that came from it.** `minions decide … --scope card:<cards>` reaches the briefs of those cards and of every card filed from them. `minions show <card>` lists the rulings about it with who made each one and your words when it is yours.
- **A new ruling names the ones it overlaps.** `minions decide` prints the rulings in force that reach the same people and cards.
- **No more waiting on a card.** `minions edit <card> --after none` takes every wait off a card.
- **Findings that add to a card.** A reviewer or a worker that finds something a card on the board already describes adds it to that card (`"adds_to": <number>` in the verdict or the report) instead of filing a second one. `minions show <card>` and the board page list what was added.
- **Cards to a board on another machine, and results back.** `minions send <cards> --to <file>` writes the cards with their documents, links and exhibits into one file, and `minions take <file>` on the other board files them as ideas that name where they came from. `minions send --results all --to <file>` there and `minions take <file>` here bring back each card's state, its exhibits and the cards found on the way, marked as what the other board says. Nothing but the file passes between the two.
- **A hold when credit or a usage limit runs out.** The engine recognises what Claude Code and T3 Code print then. It does not count that agent as a failed try, and it starts no new agents for a while (`credit.pause`, 30 minutes). Then it tries one. `minions next`, `minions owner` and the board page say since when and when the next try is due. The command line names the time zone and the page uses your browser's.
- **A hold when the machine sleeps or the remote cannot be reached.** When the engine could make no round for more than 5 minutes (the `engine.gap` setting), an agent that ended without finishing is not counted as a failed try, and the engine starts it again. A check that went red across that time runs again. With delivery through pull requests, an unreachable remote counts no failed try either. A remote that gives no answer within a minute (`remote.timeout`) counts as unreachable. The engine starts no agent for that repository, tries the remote every 5 minutes (`remote.pause`) and then checks the batches reported meanwhile. `minions next`, `minions owner` and the board page name both.
- **`minions ended`.** When you lead the board by hand and a helper stops without finishing, `minions ended <batch, review or lead call> --said "<what it printed>"` records that it ran into the limit.
- **Delivery through pull requests.** With `minions set deliver pr`, a finished batch is checked against the target branch on the remote, and the tool then waits for its pull request instead of moving the branch itself. Your agent pushes and opens the pull request with its own means and records the address with `minions pr B<n> <address>`. The cards are done only when the tool fetches the target and finds the work there: after a merge commit by itself, after a squash or a rebase with `minions land B<n> --commit <commit>`. `minions pr B<n> --closed --why "…"` sends the batch back. Without the setting, work lands locally as before.
- **Questions to someone outside.** `minions ask "…" --to outside --who "…" --default "…"` asks a question that someone other than you answers, such as a bank or your finance office. The work goes on with the default until the answer comes in. `minions answer Q<n> "…" --who "…"` records the answer, and anyone may record it. The questions are listed on their own in `minions next`, `minions owner`, `minions board --json` and on the board page. They never appear in what waits on you. `minions gate` lists them, and a release does not wait for them; a question to you or to the lead still holds the release.
- **References to things outside.** A card can name the tickets, meetings or mails it is about: `minions add … --ref jira:ABC-12`, as many as it needs, and one ticket can stand behind many cards. The tool only records the name and the key; it never contacts the tracker.
- `minions show ref jira:ABC-12` lists the cards for one ticket by column, with one line that says whether nothing is accepted, the work is going on, or all of it is done. `minions list refs` gives that line for every reference.
- A daily pass that files cards from a tracker asks `minions filed --ref jira:ABC-12` first, and `minions add … --once` refuses a card with the same title and reference as one already on the board, done or dropped included.
- A rule of yours can let in the cards about one system: `minions decide … --accepts "ref:jira"`.
- **Your other sessions have their own instructions.** A session that only feeds or reads a board, such as a daily pass over your tracker, has a part of its own in the skill and in the guide: how it files, what it never does without your words, and how you let its cards into work. Give it a name with `MINIONS_BY=<name>` and its session start says it is not the one that leads the board.
- The board page filters by reference and lists a card's references in its details.
- **A hold on a ticket.** `minions ask "…" --blocks jira:ABC-12` holds every card that names the ticket, including cards filed after the question.
- **One ticket for each card to go out under.** A card with one reference goes out under it. For a card with two, `minions edit <card> --out jira:ABC-12` picks one. Once your cards use references, `minions owner` and the board page show one item that lists the ready cards and the cards in work with none or with two.
- **What a tracker is owed when work moves.** `minions owed jira enter:doing "Move {key} to In Progress" --words "…"` writes a line of your own table: when a card enters or leaves a column, when all cards of a ticket are done, or when a card goes back. The tool never contacts the tracker. It keeps what each ticket is owed now, one open item at most, and pointing a card at another ticket owes nothing.
- `minions duties` lists what is owed. An agent with access to the tracker does it and marks it with `minions duty done O<n> --note "…"` or `minions duty skip O<n> --why "…"`. `minions next`, `minions owner`, the session start and the board page list it apart from what waits on you.
- **One page for every board on this machine.** `minions hub` serves it. It looks for boards in the folders you name with `minions hub find add "<folder pattern>"`, such as `"~/repos/*/*"`, and it finds a board made after it started. `minions hub find list` and `minions hub find remove` show and change the list.
- The hub's first screen lists what waits on you on every board, in two lists: what only you settle, such as questions and ticks, and what you make ready, such as ideas and cards in consideration. You can filter both by board, series and reference. Below them, each board shows its goal, its columns in numbers and who leads it now.
- Each board opens inside the hub with every button of its own page. `minions serve` on a board the hub holds prints its address in the hub and starts no second server, unless the board's engine is on.
- `minions hub --status` and `minions hub --stop` work like those of `minions serve`.
- **Bring a Jarl loop over.** `minions import jarl <loop folder> --words "…"` files its issues as cards and its rulings as decisions. `--dry` shows first what it would file.
- Run the import again and the cards it filed take what changed in the loop since, such as an issue done, dropped or retagged. A title or a state you changed on the board too stays as you have it, and the output names it.

### Fixed

- On a phone, a finger could not scroll the board: a swipe that started on a card did nothing, so cards below the first screen were out of reach. Lanes now scroll, a swipe sideways goes to the next lane, and on a tablet a finger no longer drags cards. `Move up` and `Move down` in a card's panel change the order in Ready by touch.
- On a phone and a tablet, the board page and the hub page had buttons too small to tap and actions that appeared only under a mouse pointer. Both are now sized and shown for a finger, and tapping a text field no longer makes Safari zoom in.
- A board kept in a folder with a space or an apostrophe in its path, below the top of its repository, could not start agents in another program's session, such as T3 threads. They now start, and their commands carry `--record <id>` in place of the folder's path.
- A check or a probe that built a board of its own, in its own folder, wrote the cards into your board. They now go into the board it built.
- Questions that agents and reviews asked you could name files and card numbers. A question an agent asks you, its default, its options and the lines a review of finished work asks you about are now held to the same rule as the sentence for you.
- The questions the tool asks you by itself (a used up daily budget, a helper that cannot be started, a decision nobody can make, work that came back too often) named batches, cards and the runner's error. They now say what you have to decide in plain words, in Polish when your latest words are Polish and in English otherwise. `minions show Q<n>` keeps the technical cause.
- A review the engine opened and no reviewer finished could not be finished by hand. `minions review` now takes it over.
- `minions serve --drive` did nothing when the board page was already being served. It now turns the engine on and says so.
- An engine stopped while it was still starting could leave a lock that named nobody. The next engine then said another engine runs and stopped, so `minions serve` showed the board with no engine behind it, and a landing could wait for hours. A lock that names nobody for 10 seconds is now taken over, and a starting engine waits for it.
- `minions review` opened a review of a batch whose repository is not checked out on this machine. It now refuses, and `minions next` shows how to say where the repository is.
- A card in a bulk `minions add` that named its series with `tag` got the series of `defaults` instead. It now keeps its own.
- A report with an exhibit or a note in the wrong form stopped with an internal error after the report had already been recorded. `minions report` now names the part that is wrong and records nothing, so the report can be sent again.
- **A card that a reviewer or a worker files takes the difficulty they give it.** Until now a reviewer's card always came out `ordinary`, and a worker's brief never asked for a difficulty, so a hard task could reach a weak worker. The reviewer's and the worker's briefs now ask for one. Cards already on the board keep theirs: `minions edit <card> --difficulty <value>` changes one.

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
