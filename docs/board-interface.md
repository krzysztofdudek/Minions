# The Minions board: interface design

This design starts from who opens the board and why. It is the contract for the page the plugin ships.

## 1. Who opens it and why

One person: the owner of the loop. He opens the board between other work, on a wide screen most of the time, sometimes on a phone. He stays for seconds or for a few minutes. Seven jobs bring him there, in this order of frequency:

| Job | What he needs | Screen |
|---|---|---|
| "Is it working and on track?" | an answer in three seconds, without reading | the rail, on every screen |
| "What needs me?" | only what he can decide or answer, one item open at a time, with everything needed to decide | For you |
| "What happened while I was away?" | what landed and what agents decided without asking | Board, Live, Rules |
| "Steer the work" | add a card, change the order, accept or put away ideas | Board |
| "What is planned, and in what order?" | every card not done, in the tree of tags, while an agent reshapes it | Plan |
| "Look closer" | one card, one agent, one run, with the evidence | inspector, Live |
| "Is it drifting?" | the signals of drift and what was recorded in his name | Health, Rules |

A second reader exists and matters less: an agent session asked "show me the board". It gets the same data as text from the command line, not this page.

## 2. Principles

1. **An application, not a page.** The window never scrolls as a whole. A fixed shell fills the viewport; only panes scroll, each on its own.
2. **One screen, one job, one primary action.** Each screen has its own composition. At most one button on it is the primary one. `Enter` triggers it only where that opens something; on a question, a tick or ideas it changes nothing.
3. **Overview first, detail on demand.** A card on the board shows its number, its title and the one fact that matters now. Everything else is one click away in the inspector, which opens beside the list and never hides it on a wide screen.
4. **Colour carries meaning, never decoration.** Green and red appear only on what the tool observed: a run, a probe, a landing. Gold marks what a person said and what waits on the owner. Everything else is bone and warm gray. No fact is told by colour alone: each state also has a shape (filled dot seen, ring pending, cross failed, quote mark said).
5. **Live and calm.** The board updates by itself. Nothing moves under the pointer: while the owner hovers or has something selected in a list, new items wait behind a small "2 updates" pill, and no change redraws a lane while a finger is on it or its scroll still coasts. Timers tick. Nothing flashes.
6. **A tap opens, a button acts.** A tap or a click on a card, a row or a tile only opens it; the buttons that change something are in what opens. A weighty act (one that touches many cards, the engine, a tag or a rule, or cannot be taken back) asks first and says what it touches. Undo shows no countdown (section 3).
7. **Keys move and open, buttons change.** Keys go between screens, lists and cards and open what is there. A key shown next to a button does what the button says. Everything also works with the pointer alone.
8. **His words, as he typed them.** Wherever the owner decides something, he types or picks his own words, and the board shows them back verbatim, in whatever language he used.
9. **No estimates.** The board says what is happening and since when. It never says how long something will take.
10. **Honest empty states.** An empty pane says what its emptiness means: "Nothing waits on you. 3 agents are working."

## 3. The shell

```
┌────────────┬──────────────────────────────────────────────────────────────┐
│ rail 232px │ header 60px: kicker · title · sub        [primary]  [⌘K] [?] │
│            ├──────────────────────────────────────────────────────────────┤
│  brand     │                                                              │
│  loop      │  body: the screen's own composition, fills the height,       │
│  nav       │  panes scroll inside                                         │
│            │                                                              │
│  engine    │                                                              │
│  budget    │                                                              │
│  live      │                                                              │
└────────────┴──────────────────────────────────────────────────────────────┘
```

**Rail, top to bottom**

- Brand: the gold bar and `MINIONS`.
- Loop: its short name and, under it, its path in small mono type, cut in the middle when long. One server shows one loop, so there is no switcher.
- Navigation, four items, each with an icon and a label:
  1. **For you**: a gold count of the decisions that wait.
  2. **Plan**
  3. **Board**
  4. **Live**: the number of running agents with a slow pulse.

  Nothing else in the rail counts or colours. **Rules** and **Health** are not in the rail: they open from the header of Board (`Rules`, `Health`) and, on a phone, from `More`, and they carry no dot and no count. A landing or a standing probe that is red is shown on Health itself, on Live and in the cards, and does not call the owner from the rail.
- Engine: a lamp and one of `Engine driving`, `Engine paused`, `Engine off`; under it `3 agents · 2 of 3 slots`; one button, `Pause…` or `Resume…`, which asks first and is absent while a session leads the board.
- Budget: `Tokens used today`, `1.9M of 6M` and a thin meter. Hidden when no budget is set.
- Connection: a lamp and `Page updated 2 s ago`, or `Reconnecting…` in amber.

The rail answers "is it working and on track?" on every screen. It is the only place for global state. Over the engine's state it says who leads the board now (`Leads now: The engine`, `A session` with its name, or `Nobody`); on a phone the same line is in `More`.

Where the rail is too narrow for the engine's words (below 1100 px), its title carries them; on a phone `More` lists them in full: who leads, the engine, the day's budget and the connection. The narrow rail names every screen under its icon and keeps the engine button, the link to what waits on the owner and, in a failure, the word `Offline` or `Unsynced`.

**Header**: a kicker with the screen's name, a title that states the situation in words ("3 decisions wait", "Nothing needs you"), one line of supporting text, the screen's primary action at the right where the screen has one, then the command button and help.

**Command palette** (`⌘K`, `Ctrl K` or `/`): one input over a short list. It finds cards by number or words, tags, agents and rules, and runs actions: New card, Pause or Resume the engine (asks first), New rule, Show all keys, Go to a screen (the four of the rail, Rules and Health). Arrow keys move, Enter runs, Esc closes.

**Keys**: `g` then `t`, `p`, `b`, `l` go to For you, Plan, Board and Live, and `g` then `r` or `h` opens Rules or Health. `n` opens New card. `j` and `k` move in the focused list. `Enter` opens what is focused; with nothing focused it opens the screen's dialog (New card, New rule) or, on an empty For you, Live; it never answers, ticks or accepts. `Esc` closes the inspector, a dialog, the palette. `?` shows all keys. What a person typed is sent from its field or dialog with `⌘ Enter`; `⌘ Z` takes back the last act while its Undo stands.

**Addresses**: every screen and every selection has a hash address (`#/turn/2`, `#/board/176`, `#/plan/release:0.3/176`, `#/live/A12`, `#/health/protection`), so a link opens the same view and Back works. The addresses of the earlier screens still open the right thing: `#/series/<tag>` opens that tag on Plan and `#/series` opens Plan; `#/turn`, `#/rules` and `#/health` are the same as ever.

**Toasts** appear at the bottom centre: what happened, and `Undo` where it applies. A note with `Undo` never covers a button. It hides 10 seconds after it appears (not while the pointer or the focus is on it) and when the owner leaves its screen; the Undo itself stays until his next act, under `Done here today` (Around the board) and on `⌘ Z`. The note of a held act is the one place its Undo can be tapped, so it stays until the act is sent or the note is closed; it hides on another screen and is back when he returns.

- **Held, then sent.** A tick, a returned card, the acceptance of one card, taking one into consideration and `Done` on his own task are not sent at once: the page sends the act at his next act, when he closes the note, or once the page has been shown and untouched for 20 seconds, and `Undo` before that records nothing. Any tap, key, scroll or pointer move starts the 20 seconds again. If the page is hidden or left first (another tab, a locked screen), the act is not sent, and the page says so when he returns.
- **Sent at once, with Undo.** Putting away one card, dropping one card (after a question), bringing a card back, a move in Ready and a new card are recorded at once; `Undo` posts the act that takes it back.
- **Sent after a question.** Where `Undo` follows a weighty act (pausing or resuming the engine; putting away, bringing back, closing or reopening a tag; putting away or dropping several cards), it asks the counted question of the opposite act instead of reversing it on one tap.

## 4. Screens

### 4.1 For you

The home screen. It holds what the owner can decide or answer, as one list, the day line above it and two folded lines under it. It is read only: he answers to an agent in the chat, by the name each thing carries, and the agent records it and says back what it recorded. It has no focus, no view and no field, and a focus, a view or words set on another screen do not reach it.

- **The day line** (only when the lead took, put away or dropped a card in the last 24 hours): a heading in English (`the lead's intake of the last day`), then one row per card (`Taken into Ready · card 12 · <title>`, `Put away …`, `Dropped …`) with what to tell an agent to undo it (`to undo: 12: drop`, `14: bring back`) where the card still stands as the line says, then the plain sentences the lead gave for that day, in his language and shown as written. The one-line form of the same intake (`2 cards taken into Ready (12 13) · 1 card dropped (14)`) is what `minions owner` prints, not the page. It is not counted in the header or the rail, and it is not an item to answer.
- **Header**: `FOR YOU` · "3 decisions wait" (`1 decision waits`, `Nothing needs you`), and under it `Read here. Answer to an agent in the chat, by the name on each one.` No account of what happened since his last visit, no pager. The heading and the gold count in the rail are one number, the count of the whole board.
- **Names**: every item starts with the name he says. A question is its label (`Q31`); a tick, an idea and his own task are the card's number (`157`); a pull request is its batch (`B12`). Options are numbered from 1 in the order of the record, so `Q31: 2` is the second option.
- **The list** (one column, at most 760 px wide, the same on every screen size): the first item is open, every other one is folded to one row: its name, its question or title, its kind and how much work waits on it (`2 cards wait` in gold, `nothing waits` in gray, `all work waits` for what stopped all work). A tap or `Enter` on a row opens that item in place and folds the one that was open. `J` and `K` open the next and the previous item.
- **Order**: first what has stopped all work, then what holds the most cards, then what has run longest on an assumed answer (a default or what goes on meanwhile), then the oldest.
- **An open item** shows, in this order and nothing else: its name, kind and since when; what there is to look at first (an exhibit or an address, each a link); the question or the title; its context; every option whole, numbered, with what it leads to; the recommended option marked, with `Recommended because …`; what happens meanwhile (`Meanwhile. The work goes on with “…”`, or which cards wait); and one box, `Tell an agent`, with each thing he can say (`Q31: 1`, `Q31: <your words>`, `Q31: later`) and what it does. Options are text: no hover, no pointer, no button.
- **What each kind can be told**: a question its option numbers, his own words or `later`; a tick (a card waiting on his `[owner]` line, also when the lead asked it as a question) `tick`, `back <what is wrong>` or `later`; an idea `accept`, `put away` or `drop`; his own task `done` (or `accept` while proposed), `not mine` or `later`. A pull request that waits only on his merge shows its address as a link: he merges it where it is hosted, and the board lands the work when it sees the merge. What stopped all work says what lifts it: `turn the engine on` when the engine is off while cards wait, and for credit or a usage limit since when it stopped and when the board tries again by itself. A daily budget that is used up comes as the engine's question and stands first as well.
- **Under the list**, two folded lines: `Put off` (what he put off: its name, until when, his words and `to bring it back, tell an agent Q3: now`) and `Answered today` (each sentence agents recorded in his name today, newest first: his words, who relayed them and when, and what they became: an answer, a card filed, a card ticked, a rule).
- **Empty**: "Nothing needs you." and one link, `3 agents are at work` (`Nobody is working right now`), that opens Live; `Enter` opens it too. The two folded lines stay.
- **On a phone** the list is the same single column; an open item reads at 320 px without scrolling sideways and without cutting a line.
- **On the hub** (`minions hub`) the first screen is this screen across every board: the same list, layout, order, names, keys and folded lines, with the board's name on each row and over the open item. It has no board filter and no act. The second screen, `Boards`, holds the line of what the machine stands on with the stale work and its moves, every board, and what he put off, with `Bring back`.
- **What is not here**: where the work stands is in the rail (on a phone in `More`) and on Live; what waits outside, what is owed outside, the pull requests in care, what he put off (with `Bring back`) and what he did here today are under `Around the board` on Board (4.2); the holds, the facts and the trace of an item are in its card.

### 4.2 Board

- **Header**: `BOARD` · the loop's name · "12 ready · 4 doing · 3 checking". `Rules` and `Health` (links to those screens, with no count and no dot), `Around the board`, with a count of what it lists, and primary `New card` (`N`).
- **Around the board** (`#/board/around`, a page of its own with `Back to the board`): the pull requests in care, each with its area, the batch it stands on, its last look and a link; the questions waiting outside, read-only, each with who it waits on, its default and since when; the duties owed outside, read-only, each with its reference, its text, its moment, since when and its cards; what the owner put off, each with until when, his words and `Bring back`; and `Done here today`, every act of his on this board's page today, on any of his devices, with `Undo` while it can still be taken back. None of it is a decision, so none of it is counted on For you.
- **Toolbar**: one bar that wraps onto a second line when the screen is narrow. It holds the filters `Tag`, `Area` and `Reference` (the last one only when a card carries a reference), a search field (`/` focuses it), `Clear filters` while one is set, a selector for the label shown on cards (`Tag`, `Area`, `Reference`, `None`), and a toggle `Put away (6)` that opens the sixth lane. Below 1000 px the filters fold behind a `Filters` button that counts the active ones.
- **Filters and selectors**: every one of them, here, on the hub and in the rule sheet (`Whom it reaches`), is the same picker. A tap or click opens it once. It holds a search field, the values to tick, the chosen ones as chips that a tap removes, `Clear all` and `Done`. It stays open until a tap outside, `Esc` or `Done`; a change on the board that redraws the page leaves it open with its choice. A filter takes several values at once: a card shows when it matches any of them. A selector of one value closes when the value is picked. Below 760 px the picker opens as a sheet from the bottom. The page keeps the filters and the label after a reload, per board, in that browser.
- **Four columns**, Ready, Doing, Checking and Done, share the width and fill the height; `Put away` opens a fifth. Each has a fixed head with its name and count, and its own scroll. Ideas, cards in consideration and requirements are not here: they live on Plan (4.3), and an address that opens one of them on Board opens it on Plan. The header counts only these columns.

| Column | What a card shows | What a tap or click does |
|---|---|---|
| Ready | its place in the order, title, one badge when blocked, unshaped, a blocker, or carrying a red probe | opens the card, with `Move up`, `Move down` and `Move to top` (the first card has no `Move up` or `Move to top`, the last card no `Move down`); a mouse can also drag a card within the column (not on a phone). The order is the owner's and the engine takes from the top |
| Doing | grouped by batch: batch, worker, model, a ticking timer, the agent's last line, `Open pull request #<n>` while it waits in one; under it the batch's cards | the batch head opens its agent in Live; a card opens |
| Checking | the one thing it waits for: `your tick`, `review`, `probe still red` | opens the card; `Open your tick` goes to the item in For you |
| Done | the newest thirty, each with what the tool saw | opens the card; a link under the column opens Plan |

- **A card** is two lines of title at most, the number in mono before it, its state line, and the label chosen for cards. Critical cards carry a small red label; the label is text, not only colour.
- **The state line** is one sentence made in one place and printed the same on the tile, in the card, on Live, in the register of a tag and in the palette: `Ready · waits for a worker`, `Being reviewed`, `Landed · waits for your tick`. A card whose batch waits in a pull request reads `In pull request #<n> · checks running` (`passed`, `failed`, `not seen yet`) and offers `Open pull request #<n>`. The address itself is not printed.
- **Inspector** (400 px): opens at the right when a card is selected. From 1440 px up the columns make room for it; below that it lies over the last columns. `Esc` closes it; `j` and `k` move the selection within the column while it stays open.
  - Head: number, title, state, class, tags, area, and the buttons that fit the state (`Accept`, `Take into consideration`, `Put away`, `Drop`, `Move up`, `Move down`, `Move to top`, `Edit`, `Open your tick`, `Bring back`, `Watch the worker`).
  - `Overview`: `For you`, the card's plain line, first; under it `Why, for agents`, the technical why, in grey. A card without a plain line shows `Why` as before. Then the owner's words where the card came from them. Done when: each criterion with who or what proves it and the evidence. Probes: the command in mono, red before, green after, when. Exhibits as thumbnails. A card that was taken from another board, or that another board has answered about, has `Another board`: where it came from, and each board's state, proof and note with `This board did not see it.` and when it was taken.
  - `History`: the card's events, newest first.
  - `Batch`: worker, runs and reviews, each a link into Live.
- **New card** (a dialog, 560 px): Title. Why. Done when, one line per criterion, each with a picker `test`, `see`, `owner`. Class as three choices with one line each of what it means. Tag with suggestions. Area. `Add to the top of Ready`. Primary `Add card` (`⌘ Enter`). Under the button: "Filed by you: it goes straight to Ready."

### 4.3 Plan

The work as a tree of tags. It answers "what is planned, where does it stand, and which rules reach it?", and it is the screen the owner keeps open while an agent reshapes the backlog with him: the agent changes the board, the screen shows the change, and he sees when it is right. The screen has no act: it changes nothing on the board. Its details end in `Read only. To change it, tell an agent: card 61.` with `Copy link`.

- **Header**: `PLAN` · "212 cards left" (`No cards left`, `No cards yet`) · `3 wait on you` (a link to For you) or `Nothing waits on you`, and how many cards are done.
- **Toolbar**: the filters `Tag`, `Area` and `Reference`, the search field (`/` focuses it) and `Clear filters` exactly as on Board. Below 1000 px the filters are in the `Filters` sheet. While a filter or the search holds, the tree shows only the branches that lead to a matching card, and opens them by itself when forty cards or fewer match.
- **The tree**: the roots are the tags with no parent, in the order of their first card that is not done, then by name. Under the roots stand three branches of their own, each only when it holds something: `No tag` (the cards with no tag), `Put away` (the tags and cards put away, each tag with its cards) and `Finished` (the closed roots). Every card that is not done, dropped or put away stands in the tree. On a board where no tag has a parent the roots are the flat list of tags, under the line `No tag has a parent yet, so this is a flat list. Ask an agent to arrange them: a release, its features, their parts.` An empty board says `No cards yet.`
- **A branch row** is one line, closed by default: a chevron, the tag, its title in grey, then three marks that count everything below it, each shown only when it is not zero: a gold count of the cards that wait on the owner, a red `✕ n` of the agents whose work came back, and a pulsing dot with the agents at work. Then a bar and `done/all`. A card with two tags counts once in every branch above both. A press opens and closes the branch and chooses it; which branches are open is kept per board in that browser, so a reload shows the same tree.
- **Inside a branch**: first its own branches, then its cards in the order work would be taken (work in hand first, then the whole order, 6.1 of the specification). Twelve cards show, then `Show 36 more`. The done cards are behind one line `5 done · show`, each with its evidence, its landing (the commit, or `declared`) and its proof. A card with two tags stands under each and says `also under` the other.
- **A card row** is its number in mono, its plain line (its title when it has none) and its state in words: `in work · 12 min`, `in review · 3 min`, `the lead decides · 2 min`, `came back · attempt 2 of 3`, `your answer to Q31`, `your tick`, `idea · yours to accept`, `your merge of B12`, `in pull request #40 · checks running`, `next · waits for the free slot`, `ready · waits for card 12`, or the column's word (`idea`, `being considered`, `agreed`, `ready`, `changed since agreed`). A card that holds two or more others says so. A requirement is a row with a chevron of its own, and the cards cut from it stand under it.
- **Marks of change**: a row that changed since the owner last pressed `I have seen these` on Rules carries a mark in gold beside its state: `new`, `reworded: title, plain line`, `moved: was after card 111`, `accepted · was idea`, and `dropped` in red.
- **The details** stand beside the tree from 1440 px, over it from 1000 px, and as a page with `Back` below that.
  - **A card**: `Card 61` and its state, its plain line, where it hangs (the path of each tag, its area, its references), `Now` (who works it, for how long, `Open its thread` and `What it was told`; or what it waits for, with a link to For you when it waits on the owner; and which cards it holds), `Changed since you last looked`, `Rules that reach it` with where each hangs, done when, `For agents`, its links, exhibits, document and history. A done card shows `Rules it was built under` instead: the rules its worker was told, and one that has ended since is marked.
  - **A branch**: the tag, its title, the path above it, `12 of 40 done` and what is left counted by state, `Left in it` (the first eight, or `At work in it`), its done-when criteria, the rules that hang on it (`They end when the branch closes.`), the ones that reach it from above, and how many rules hang below it, with `Show them in Rules`.
  - **An agent with no card** (`?agent=A12`): what it does, for how long, and links to its thread and its brief.
- **Rules in the details** come from the tool in the order a brief prints them and show nearest first, grouped by where they hang: `Boundary`, `On this card`, `From piece:a1x`, `From feature:a`, `From release:1`, `From area print`, `Everywhere` (folded when it holds more than two). Each rule shows its text, its label and who made it (`your words`, `by the lead`); opened, it shows the words behind it, where it hangs and `Show it in Rules`. The line above says `Nearest first. When two disagree, the nearer one holds. A boundary always holds.`
- **Live and calm**: the screen updates with the board. While the pointer is over the tree or something is chosen, changes wait behind the `updates` pill; on a touch screen nothing redraws while a finger is down.
- **Keys**: `j` and `k` move through the rows, `Enter` opens what is focused, `Esc` lets the chosen card, branch or agent go and returns to its row.
- **Addresses**: `#/plan`, `#/plan/<tag>` (that branch, opened and chosen), `#/plan/<tag>/<card>` (the card under that branch), `#/plan/-/<card>` (the card wherever it first stands), `#/plan/changes` (only what changed since the owner last looked, with `Show the whole plan`) and `#/plan?agent=A12`. The branches above what an address names open by themselves. `#/series/<tag>` opens `#/plan/<tag>`, and `#/series` the plan.
- **On a phone** (below 760 px) the branch rows hide their titles and bars and keep the marks and `done/all`; a card row puts its state under its line. Every control is 44 by 44 px or more, nothing needs hover, text fields are 16 px, and at 320 px nothing is wider than the screen.

### 4.4 Live

The control room. It answers "what is running right now, and what is it doing?"

- **Header**: `LIVE` · "3 agents at work" · "2 of 3 slots · 1 review". No primary action: the engine is paused and resumed from the rail (on a phone, `More`) or the palette.
- **A tile** shows the card's title, its state line, the last line its agent said and since when. A running reviewer's tile reads `Being reviewed` and a lead's `The lead decides`: their cards' own state says nothing about their work. Below 1000 px a tap on a running agent opens its output as a full page with `Output`, `Brief` and `Events`; a tile of work a session handed out opens its card, as there is no output to show.
- **Agents** (320 px), these groups: **Running** (role and name, what it is on, model, a ticking timer, tokens so far, a lamp); **Open reviews** (each with its cards and reviewer, and `stalled:` with the reason in amber when the engine has stopped starting its reviewer); **Up next** (what the engine starts next, and what it waits for: "B9 · 2 cards in ui/fields · waits for a free slot"); **Finished today** (the last ones with their outcome: `landed`, `came back`, `escalated`, each saying whether the engine or a session started it).
- **Work a session handed out** is in **Running** beside the engine's agents (card title, worker and batch, `led by the session <name>`, the timer), counts in the header and the rail, and is not repeated in **Up next**. It has no output to select. While a session leads, the Ready column and its cards say they wait to be handed out.
- **Output** (the middle), for the selected agent, with three tabs: `Output` (its lines as they arrive, in mono; it follows the end until the owner scrolls up, then a pill `Jump to live` appears; rows that carry no message, such as the start of a session or a rate-limit event, are hidden, and a quiet control at the right of the tabs, `3 service rows hidden`, shows them and then reads `Hide 3 service rows`), `Brief` (the brief the agent was given), `Events` (the board-wide feed).
- **Engine** (320 px): state, slots, the limit of attempts, the three budget meters, today's counts (batches landed, cards done, red landings), and **Landings**: the last ten, each a dot, the batch, the commit, the check result.
- Stopping one agent (`Stop worker…`, `S`) is the one act on this screen, and it asks first: its commits stay and the batch goes to the next attempt.

### 4.5 Rules

- **Opens from**: the header of Board (on a phone, `More`). No dot or count calls the owner here.
- **Header**: `RULES` · "What you decided" · "7 in force · 2 boundaries". Primary `New rule`.
- **Rules** (the main pane): **Boundaries** first, then groups by whom the rule reaches: Everyone, Lead, Workers, Reviewers, a tag, a card. Each rule: its text; the owner's words under it, in quotes, with the day and how they arrived (`from the board`, `relayed by the lead in chat`); whom it reaches right now ("in the briefs of 2 open batches"). A rule opens a sheet with its text, words and reach; `Replace…` and `End…` are there, and ending asks first. Both say that the work built under the rule is kept.
- **Rulings recorded once** (a ruling that reaches nobody, such as a note with `--scope once` or an answer to a question) are not on Rules. Under the list, `rulings recorded once: N` opens them, each with `Overturn…`. A ruling about a card, a question, a batch or a review also shows in the history of the card it concerns, with `Overturn…`.
- **In your name** (360 px): everything recorded as the owner's since his last visit: the words, what they became, how they arrived, when. One button `I have seen these…`, which asks first. This is the audit against invented quotes, so it lists acts from chat and acts from the board alike. The same press clears the marks of change on Plan.

### 4.6 Health

- **Opens from**: the header of Board (on a phone, `More`). It carries no dot and no count: the owner looks when he chooses to.
- **Header**: `HEALTH` · "1 thing to look at", or "No signs of drift". No primary action.
- **Indicators** (the main pane): eight tiles in two rows: work outside the board; changes to what protects; review debt (with its distance to the threshold as a meter); standing probes; cards let in without the owner; defaults in force; red landings, conflicts and reverts; stalled work. A tile shows the number, one line, and a level. A tile that needs a look is outlined in amber.
- **Detail** (420 px): the selected tile's items. For "changes to what protects": the batch, the file, the lines removed, shown in mono, and two buttons: `Open the card`, `It is fine…` (which asks first, then records the owner's word and clears the flag).

## 5. Shared parts

- **Evidence vocabulary**, the same everywhere: `seen` (a filled green dot: the tool observed it), `failed` (a red cross: the tool observed it fail), `said` (a gold quote mark: someone stated it), `pending` (a ring: still missing). Each chip has its word next to the shape.
- **Times** are relative ("40 min ago") with the exact time on hover.
- **Numbers of things** are mono: card numbers, batches, runs, commits.
- **Dialogs** trap focus and return it to what opened them.
- **Loading** shows the shell at once and skeleton lines in panes; the shell never jumps.
- **Disconnected**: the rail's lamp turns amber (the narrow rail says `Offline`), the data stays on screen and is marked as "as of 12:41".

## 6. Sizes

| Width | Layout |
|---|---|
| 1440 px and more | full rail; three panes where a screen has three; the inspector beside the columns |
| 1100 to 1439 px | full rail; the third pane of a screen folds into a tab of the second; the inspector lies over the last columns |
| 1000 to 1099 px | the rail narrows (92 px), each screen named under its icon, and its state is in its titles; two panes at most; board columns keep a minimum of 232 px and the board pane scrolls sideways, snapping to columns |
| 760 to 999 px | compact, as below 760 px, with the narrow named rail in place of the bottom bar |
| below 760 px | compact; the rail becomes a bar at the bottom with five entries: For you, Plan, Board, Live and More (Rules and Health are in More) |

From 1000 px up the board's window itself does not scroll; each lane, pane, panel and dialog scrolls on its own. No button floats over the columns to move between them.

**Compact** (below 1000 px, a phone or a tablet held upright):

- The document scrolls, so the browser's bars can shrink and the page header leaves with the page. One pane at a time.
- The board shows one lane, picked from the tab row, which stays at the top; a swipe sideways goes to the next lane. The filters open in a sheet.
- A card and an agent's output open as full pages: `Back` at the top, and one bar at the bottom with one main button and `More`, which lists the rest. The page header and the bottom bar of screens are not shown there.
- An agent's output fills the screen and scrolls inside itself, so that it can follow the newest line.
- `Back` returns the list to where it was scrolled to.

**On a touch screen** (a coarse pointer, at any width):

- A swipe that starts on a card scrolls. A finger does not drag cards; a Ready card is moved with the buttons of its inspector.
- Every control is at least 44 by 44 px, except a link inside a sentence.
- No text meant to be read is smaller than 12 px. Long words wrap or end in an ellipsis.
- Nothing appears only on hover: the buttons that change something are in what a tap opens.
- Keyboard hints are not shown.
- Text fields are 16 px, so that Safari on a phone does not zoom in on them.

A new part of the page keeps these. It never takes touch scrolling away: no `touch-action: none` and no handler that stops a touch move.

## 7. Look

Golden Dusk:

```
--ink #0B0B0D   --panel #16151A   --panel2 #1B1A1F   --border #211F1A   --lit #332F26
--gold #F8D794  --gold-dim #C9A95F  --bone #E7DECB   --gray #8C8678    --gray2 #6B665C
--proof #45D483 --fail #E5675C     --amber #E6A15C
sans: Inter      mono: JetBrains Mono
```

A kicker in gold mono capitals with a short gold rule before it. Titles in Inter 700 with tight tracking. Labels in mono capitals with wide tracking, in gray. Panels on ink with a one-pixel warm border and 14 px corners. The primary button is gold with ink text; there is one per screen. The open item of For you carries a soft shadow and a gold rule on its left edge; each name stands in gold mono. Two faint radial glows in the corners of the window, nothing else decorative.

Motion: 150 to 250 ms, ease-out, for entering and leaving; none for data that only changes value. `prefers-reduced-motion` turns all of it off.

## 8. Reach

Contrast of text on its ground is 4.5:1 or more; gray2 is used only for text of 12 px and larger that is not needed to act. Every control has a visible focus ring in gold-dim and a name a screen reader can say. Lists are lists, tables are tables, the rail is a navigation landmark, dialogs are dialogs. The live feed is a polite live region; the count of For you announces when it grows.
