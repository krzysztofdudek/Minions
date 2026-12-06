# Changelog

What changed between versions of Minions, for the person who runs one version and thinks about the next.

## Unreleased

### Before you upgrade

- A series is now called a tag. `minions series` is now `minions tag`, and `minions list series` is now `minions list tags`. A script or agent of yours that runs the old command is refused, nothing is recorded, and the refusal prints what to run instead. Your series stay as they are, as tags with their titles, criteria, ticks, state and your words.
- If several machines share one board, update Minions on all of them together. An older version does not see a title, criteria, close or put-away recorded by this one, and does not see your tick on a tag.
- A script of yours that reads the output of the tool has to read the new words. `next` and the session start print `tags:` and `Tags:` where they printed `series:` and `Series:`, and `minions filed --json` lists a card's tags under `tags`. `minions list tags --json` takes the place of `minions list series --json`.
- A script of yours that reads `minions board --json` or the `/state` of a board server or hub finds the tags in one list, `tags`, where `series` held the declared ones and `tags` the other names. Each entry has `tag`, `family`, `title`, `declared`, `done`, `total`, `state` and `notes`. In the hub's `/state`, `series` is now `tags`. `/state?series=<tag>` is now `/state?tag=<tag>`.
- A colon in a new tag now ends its family. A script or agent of yours that files a tag with a colon is refused when the part before it is not one word that starts with a letter, or when either side is empty. The family is stored in lower case, and a leading `tag:` is taken off.
- Replacing a rule (`minions decide --replaces`, or `Replace…` and `End…` on the board page) no longer sends back the work built under it. If the old rule was wrong and the work has to change, run `minions overturn D<n> --words "…"` instead. Answering a question against its default still sends work back.
- A question to you that a script or agent asks without your words now needs five parts, or it is refused: the question, `--context`, two to four `--option "<choice> => <what it leads to>"`, `--recommend <n>` with `--because`, and one of `--meanwhile <n>`, `--blocks <cards>` or `--nothing-waits`. `--default` no longer goes with a question to you; use `--meanwhile <n>`. The refusal prints the command to complete.
- A reviewer's `drift` entries in a verdict are now objects with the same five parts, not lines of text. A verdict with a plain line under `drift` is refused.
- An open question to you asked before this version, without the five parts, no longer shows on the board page, and `minions owner` lists it only as still to be written up. `minions next` lists it with the `minions ask … --rewrites Q<n>` command that replaces it.
- `minions board --json` and `minions owner --json` no longer list ticks, ideas, cards in consideration, batches held for conflict markers or cards with no one reference under `waiting`, and `owner --json` no longer has `away`. A script that reads them finds them under `settle` in `minions board --json`, or under `to_write_up` in `owner --json`.
- `minions owner` no longer prints the rulings agents made without asking, what was recorded in your name, what landed or the health numbers. Run `minions list decisions --all`, `minions filed --all`, `minions list batches` and `minions health` for them.
- `minions list decisions` no longer lists a ruling that reaches nobody or a ruling that has ended. `--all` lists them too. A script of yours that reads the list and expects them has to add `--all`.
- The `waiting` list of `minions owner --json` now holds your own tasks too, as items of kind `task`. A script that treats every item there as a question or a pull request has to skip them.
- With no `lead` runner set, a review whose reviewer keeps ending without a verdict no longer becomes a question to you. `minions next` lists it as a move for whoever leads the board.
- A script of yours that reads the hub's `/state` finds one list under `items` in place of `queues.himself` and `queues.ready`. Ideas, cards in consideration and agreed requirements are no longer in it.
- An engine whose Minions checkout or installation sits at a path with a space, or with any character other than letters, digits and `. , : - _ /`, starts no agent, and asks you once. Each agent's prompt names that path, and a prompt cannot carry such a path. Move the checkout or installation to a path made of those characters only.

- The model line that `minions dispatch`, `takeover`, `review` and the engine print now ends with where the model came from: `, as no card has a worker pick` (or `reviewer`) when the card has none, or the day of the model data the card's pick was taken from. A script that reads that line has to read the new ending.

### Added

- `minions pick <card> --worker "<model> provider=<p> effort=<level>, because <why>" --data <yyyy-mm-dd>` says which model and effort works a card, and `--reviewer` says the same for its review. `--clear` takes the pick away. `--data` is the day of the model data the pick was taken from; a day that does not exist, such as 2026-02-30, is refused. A card with a pick uses it before the model table.
- `minions runner preset t3-workflow` starts each agent as a step of a T3 workflow, so worker, reviewer and lead threads no longer fill your T3 thread list: T3 shows them under the run on its Workflows page. It needs T3's workflows on (Settings → Labs → Workflows); while they are off, the preset and `minions dispatch` say so and start nothing. `minions runner preset t3` stays as it was.
- `runner.<role>.stop` names a command that stops an agent living in another program when Minions stops it, times it out or loses it. The `t3-workflow` preset sets it to cancel the agent's run in T3.
- A tag can have a family before a colon, such as `release:0.3.0`, `epic:plan` or `client:jb`, and a card can carry several tags of one family. The family is stored in lower case. A tag with an empty family or name is refused. In `--scope`, `--accepts` and `--blocks`, write it with `tag:` in front (`tag:release:0.3.0`).
- Any tag can have a title and closing criteria of its own, and you close it with `minions tag <tag> --close --words "…"`. A release is a tag such as `release:0.3.0` with criteria.
- `minions show <tag>` shows a tag's progress, its criteria with your ticks, your words, its cards, its rules and its history.
- `minions list tags` shows your tags grouped by family, with the title, state, card count in each column and the rules that reach the tag. `--family release` shows one family. `minions board --json` now lists the families under `families`.
- You can let reviewers judge flagged protection changes, such as deleted test lines, an added skip, a large file or a retired probe: `minions set review.clears true --words "…"`. Each reviewer's brief then lists the changes it has to judge. Its verdict clears each one with a reason, or doubts it in one plain line. A cleared change leaves the count in `minions health` and stays listed there with the reviewer's name and reason. A doubt reaches you as one question: keep the change, or restore it. Picking the second option files the card that puts back what was removed. Your answer covers what you were asked about: if the same batch removes more checks later, they are judged again. The change stays flagged until you answer. Your `fine` still clears any flag, and a reviewer never judges a change from a batch it worked on.
- `minions health protection` lists each protection change and who cleared it, or which question it waits on.
- You can put off a question, a pull request that waits for your merge or a task of your own. `Not yet…` on the board page takes a day, or the card or tag it waits for, and your words, and the hub offers it on the same items. The item leaves your list until then. With nothing named it comes back the next day. From the command line it is `minions later <item> --until <date, card or tag> --words "…"`. A card or a tag that cannot be done while the item waits for you, or that waits for a card the item is about, is refused.
- What you put off is listed under `Around the board` on the Board screen, on the hub's `Boards` screen, in `minions owner` and in `minions board --json` under `later`. `Bring back`, or `minions later <item> --back --words "…"`, returns an item to your list at once.
- `minions ask … --not-before <date, card or tag>` records a question now and shows it to you later. It holds what it holds in the meantime. `minions owner --json` lists it under `later`, and `minions gate` says until when it is put off.
- Worker and reviewer briefs now list the questions about their cards that run on a default while you have not answered.
- The board page has a screen `Plan` (`G` then `P`): every card that is not done, grouped by up to three levels you pick under `Group by`, in the order you tick them. A level is a tag family such as `release`, `Request` (one group per reference, with where the whole of it stands) or `Area`. A card with two tags of one family, or two references, stands under each and says so. The cards with nothing of a level stand in a last group named for it, such as `No request`. Each group shows its requirements with the cards cut from them, then its other cards in the order work would be taken, and a line of the done ones. A tap opens the card. The levels you pick are kept for that board in your browser and show in the address, `#/plan?by=release,area`.
- A tag with criteria opens on Plan as its register, the way the Series screen showed it: its criteria with their ticks, the rules pinned to it, and for each done card its state, evidence, landing and proof, with `Close tag…`, `Reopen tag…`, `Put away…` and `Bring back…`, each asking first.
- On a phone, the groups of Plan are folded to their title, their cards counted by state and their changes. A tap opens a group as a page with `Back`, and a card opens as a page with `Back`. The strip of what changed stays at the top while you scroll, and no row is wider than a 320 px screen.
- `minions board --json` lists every card and every tag under `plan`, with each card's state in one word and what it waits for.
- `minions plan` prints the same outline as text, so an agent and you speak of the same groups and cards while you shape the plan in a chat. `--by release,area` groups by one tag family, then the next; `request` and `area` count as levels too. `--tag` narrows it and `--done` adds the done cards. `minions plan --changes` lists what the strip at the top of the screen counts, each changed card with its kind of change and, for a reworded one, the lines before and after. It records nothing and does not mark anything seen. `minions plan --json` gives the data the page reads.
- An option of a question to you can record a rule when you pick it: `minions ask … --act "<n> rule lead area:<area>"`. Picking the option records its text, word for word, as a rule that reaches the leads on cards of that area. You can write `tag:<tag>` in place of `area:<area>`, and `all`, `worker` or `reviewer` in place of `lead`. A rule cannot name a card or reach nobody.

### Changed

- The first screen of the board page is now `For you`: one list of what you can decide or answer, and nothing else. The first item is open, each other one shows its question and how many cards wait on it, and after you answer the next one opens. Your own tasks, with `Done` and `Not mine`, pull requests that wait only for your merge, with their address, and what has stopped all work, such as the engine being off while cards wait, are items of the same list. The header only counts the decisions that wait. Questions waiting outside, duties owed outside, pull requests in care, what you put off and what you did today are under `Around the board` on the Board screen.
- On a phone, and on a tablet held upright, the board page scrolls as a whole, so its header leaves the screen with it and the browser's bars can shrink. A card and an agent's output open as full pages, with `Back` at the top and one main button and `More` at the bottom. The board shows one column at a time, picked from the tabs or with a swipe.
- The board page has four screens in its navigation: For you, Plan, Board and Live. `Series` is gone: its register is part of Plan, and the old address `#/series/<tag>` opens that tag on Plan. Rules and Health open from links in the header of Board, and on a phone from `More`. They no longer carry a dot or a count, so only For you and Live count anything. The keys are `G` then `T`, `P`, `B` and `L`, and `G` then `R` or `H` for Rules and Health. The board page and the hub say tag where they said series.
- A tablet held upright now gets the same layout as a large phone, with a side rail. The floating buttons that jumped to the next column are gone at every width.
- Every card says where it stands in one line, worded the same on the board, in the card, on Live and in the register of a tag, such as `Ready · waits for a worker` or `In pull request #42 · checks running`. On Live, the tile of a running reviewer or lead says that the work is being reviewed or decided. A card in a pull request has a button that opens it.
- A Live tile of work in progress shows the last thing heard from it. On a phone and an upright tablet, a tap on a running agent opens its output with `Output`, `Brief` and `Events`.
- On a touch screen no text on the board page or the hub is smaller than 12 px.
- The board page, `minions owner` and the hub now count as waiting on you only questions, your own tasks and pull requests that wait for your merge. Ticks, ideas, cards in consideration, conflict markers, cards with no one reference, missing checkouts and stalled reviews go to whoever leads the board first. `minions next` lists each one with the `minions ask` command that writes it up for you, and `minions owner` lists them apart, as still to be written up. With the engine on and a `lead` runner set, the engine starts a lead for each one: it settles what is technical and can be undone, and asks you one question about the rest. Before this version, `minions hub --status` said `nothing: nothing is left to do` while your own tasks waited on a board with the engine off. Now it says the owner has them waiting.
- `minions owner` prints each question whole, in the order of the board page, then your pull requests and your own tasks, then what is still to be written up for you, then what only waits outside. The agent in your chat is told to pass you one question at a time, with all of it, and to record the option you picked.
- `minions next` and the start of a session say in one line how many questions are written for you and how many things still wait to be written up. The line no longer counts the rulings made without asking.
- A question on the board page now shows what you need to know to answer it, what each option leads to, which option is recommended and why, and links to anything it names to look at. `minions show Q<n>`, `minions owner` and the board's JSON carry the same parts. The board's own questions (a used daily limit, a helper that cannot start, a decision nobody else made, the end of handovers) come in the same form, in English or Polish.
- `minions move <card> --before <card>` and `--after <card>` now work between any two cards that have not started, such as an idea and a card in Ready. All of them stand in one order. The answer gives the card's place in its column and in that order, and `minions board --json` lists the order. A card in work, finished or dropped is now refused there.
- A reviewer's `drift` entry no longer reaches you as a question by itself. The lead decides it: leave it and record why, file the fix as a card, or ask you when it goes against your words or changes what you see or get. With no lead runner, or with the engine off, it waits in `minions next`. The lead closes it with `minions lead L<n> --note "…"` and one of `--left`, `--card <n>` or `--asked <Q>`, and `minions show V<n>` says what became of each entry.
- The narrow side rail names every screen and no longer shows cut-off words. On a wide screen the bottom of the rail says the same in fuller words, such as `Agents started today` and `Page updated 15 s ago`.
- When a session drives the board by hand, the Minions skill now has it raise each agent by a means that outlives the session's turn and gives the agent its own checkout, such as a thread in T3 Code. A subagent is left for platforms with nothing else. Your own rules on raising agents come first. What a helper hands in is read from the board, not from the message the platform shows when it ends.
- The filters on the board page (tag, area, reference) and the board filter of the hub now take several values at once, with a search field and the chosen values shown as chips. The board page and the hub keep them after a reload, in the same browser. Below 1000 px wide the board's filters sit behind a `Filters` button that counts the active ones.
- What you tick for a whole tag is written up for you only once every card of the tag that is not dropped has landed or been declared done.
- A decision of the lead that changes what you see or get now reaches you as a question that already runs on the lead's choice. Answer against it and the work built under it goes back.
- The header of the board page no longer counts rulings made without asking. Rules lists the rulings that reach someone, and `minions list decisions` now prints the command that overturns each.
- A ruling that reaches nobody, such as a note recorded with `--scope once` or your answer to a question, is no longer on Rules. `rulings recorded once: N` under Rules lists them. A card's history, and `minions show <card>`, list the ones that concern that card, with `Overturn…` on each one still in force.
- The note with `Undo` on the board page now hides after 10 seconds or when you leave the screen. You can still take the act back under `Done here today`, which `Around the board` on the Board screen opens. The note of an answer or another decision that is not recorded yet stays until it is, and comes back when you return to its screen.
- `Drop` on the board page now asks first, also for one card.
- The first card of Ready no longer offers `Move up` and `Move to top`.
- A pull request that is not ready to merge is listed under `Around the board` on the Board screen, apart from what waits for your decision.
- The first screen of the hub is now `For you`, laid out like a board's: one list of what waits on you across every board, each item with its board's name. You answer, mark your task done, put an item off or resume a stopped engine right there. The board's name opens the item on its board.
- The boards, the stale work and what you put off are on a second screen of the hub, `Boards`. Its first line reads like `8 agents at work · 39 things wait on you`, without the machine's name. `minions hub --status` prints what it printed before.
- The hub filters by board, and shows the filter only while items of more than one board wait. Its tag and reference filters are gone.
- When a question about replacing, retiring or rewriting a probe comes to the lead, and the lead already ruled one like it, the lead sees that earlier ruling. It then records a rule when the matter is technical, or asks you once, with the rule as option 1, when the matter is yours.
- With the engine on and `land.auto` on (the default), `minions next` no longer offers `minions land B<n>` for a reported batch: the engine lands it.
- A worker whose card changes behaviour that a test of the project checks updates that test in the same batch, instead of stopping to ask you, and lists the update in the report with the old and the new expectation. The reviewer checks each update. A weakened check that the card does not change sends the batch back once a probe shows the loss.
- With the engine on and a hub or server driving it on the same machine, a worker's report no longer waits for other landings. It answers `B3 reported: the engine lands it with the other batches that are ready. Your part is done.`, and the worker ends.
- The engine lands the reported batches of a repository together. It merges them into one candidate and runs the landing check and the probes on it once. When that is green, all of them land. When it is red, the engine lands them one at a time, in the order they were reported, and only the batch that breaks the check goes back to its worker. A batch that conflicts with another one of the group lands on its own after the group.
- A reported batch that waits only for the engine to land it, with its landing check green at its reported tip, no longer holds a `wip` slot or its area. The next card of that area can start.

### Fixed

- The last card in Ready offered `Move down`, which did nothing. It now offers only `Move up` and `Move to top`.
- A probe you added to a finished card with `minions probe` was never run again, so the card stayed in checking for good. `minions probe --at` now runs it on the target branch at once. Later landings in that repository (unless `land.probes` is `batch`) and `minions gate` run it until it passes, and the card goes back to done. A card whose result was shown or recorded, not merged, refuses a probe added after the fact, since no run could count for it.
- On a tablet, a tap on the area or reference filter of the board page opened its list and closed it again, over and over, while agents were at work. The list now stays open until you tap outside it, press `Esc` or tap `Done`.
- The tag filter of the board page was a row of chips that scrolled sideways on a tablet. From 1000 px wide the filters now wrap onto a second line, and below that they open in a sheet.
- A `To merge` item on Your turn showed no address for its pull request. It now names the pull request by its number and has a button that opens it.
- While an agent looked after a pull request, the board page could show its raw output as the last thing it said. It now shows the words.
- `minions serve --stop` and `minions hub --stop` printed `not running` for a server started with `--host` on another address of the machine. They removed its record and left it running. Both now ask at that address. When the recorded process runs and does not answer, `--stop` fails and keeps the record, and `--status` prints `no answer from <url>` instead of `not running`.
- With the engine on and no server or hub running, `minions next` said the engine makes the other moves itself. Nothing was driving it, so the moves waited. It now says that no server or hub drives the engine, and names `minions serve` or `minions hub` as the way to start one.
- On a phone, the row of column tabs on the board page jumped back to the chosen column whenever the board changed.
- On Your turn, the heading could count more things than the list and `1 of N` did.
- `Replace rule` on the board page dropped what the old rule let into Ready, so cards its selector had let in no longer got there. The new rule now keeps it.
- `Replace rule` on the board page kept only one of the things a rule reaches, so a rule for a tag and for workers came back for the tag alone. `Whom it reaches` now takes several values and keeps all of them.
- A card left stuck on a question you had already answered still got a lead, which only closed the call with a note that nothing was new. The engine now closes that call itself, and no agent runs for it.
- A card reported stuck and given to a new batch stayed listed in its old batch, and the old batch's landing still carried that card's earlier work, so it came back with a conflict. The old batch now drops the card, and its landing goes back to its worker until the card's commits are reverted on its branch.
- An agent the engine started could run another copy of `minions` instead of the one that started it, when the other copy came first on its PATH. Its brief and its report then went through that other copy.
- With the engine on and `land.auto` on (the default), a batch that a worker reported and nothing landed waited for hours, until someone ran `minions land B<n>`. The engine now lands it by itself, once its worker has ended and no other landing is running.
- `minions next` said that a batch was ready to land while uncommitted changes in the target's checkout blocked its landing. It now says what blocks the batch.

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
