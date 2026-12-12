# The Minions board: interface design

This design starts from who opens the board and why. It is the contract for the page the plugin ships.

## 1. Who opens it and why

One person: the owner of the loop. He opens the board between other work, on a wide screen most of the time, sometimes on a phone. He stays for seconds or for a few minutes. Seven jobs bring him there, in this order of frequency:

| Job | What he needs | Where |
|---|---|---|
| "Is it working and on track?" | an answer in three seconds, without reading | the rail, on every screen, and the line of who is at work on Work |
| "What needs me?" | only what he can decide or answer, one item open at a time, with everything needed to decide | For you |
| "What happened while I was away?" | what landed, what changed in the plan and what agents recorded or decided without asking | Health, the marks of change on Work, Rules |
| "What is planned, and in what order?" | every card not done, in the tree of tags, while an agent reshapes it | Work |
| "Who is at work, and on what?" | every agent, also one with no card, and what starts next | the line of who is at work on Work |
| "Look closer" | one card, one branch, one agent, with the evidence | the details on Work |
| "Is it drifting?" | the signals of drift and what was recorded in his name | Health |

He steers the work by telling an agent, by the name or number the page shows. The page changes nothing on the board except the engine's switch: `Pause…` and `Resume…`, which ask first. Everything else he says to an agent or runs as a command, and every detail ends by saying so with its name.

A second reader exists and matters less: an agent session asked "show me the board". It gets the same data as text from the command line, not this page.

## 2. Principles

1. **An application, not a page.** The window never scrolls as a whole. A fixed shell fills the viewport; only panes scroll, each on its own.
2. **One screen, one job.** Each screen has its own composition. Work and For you have no primary button: they are read. `Enter` opens what is focused and never answers, ticks or accepts.
3. **Overview first, detail on demand.** A row on Work shows its number, its plain line and the one fact that matters now, its state in words. Everything else is one click away in the details, which open beside the tree and never hide it on a wide screen.
4. **Colour carries meaning, never decoration.** Green and red appear only on what the tool observed: a run, a probe, a landing. Gold marks what a person said and what waits on the owner. Everything else is bone and warm gray. No fact is told by colour alone: each state also has a shape (filled dot seen, ring pending, cross failed, quote mark said, dashed diamond sifted).
5. **Live and calm.** The board updates by itself. A value changes in place: a timer, the words of a row, a count. A row that would appear, leave or move while the owner points at the tree or has something chosen waits behind a small `2 updates · show` pill, and nothing redraws while a finger is down or a scroll still coasts. Nothing flashes.
6. **A tap opens.** A tap or a click on a row, a branch or a tile only opens it. The one switch on Work, `Pause…` or `Resume…` on the line of who is at work, asks first and says how many agents finish.
7. **Keys move and open.** Keys go between screens, lists and rows and open what is there. Everything also works with the pointer alone.
8. **His words, as he typed them.** Wherever the board shows what the owner decided, it shows his own words verbatim, in whatever language he used.
9. **No estimates.** The board says what is happening and since when. It never says how long something will take.
10. **Honest empty states.** An empty pane says what its emptiness means: "Nothing needs you." with `3 agents are at work`.

## 3. The shell

```
┌────────────┬──────────────────────────────────────────────────────────────┐
│ rail 232px │ header 60px: kicker · title · sub                  [⌘K] [?] │
│            ├──────────────────────────────────────────────────────────────┤
│  brand     │ on Work: the line of who is at work, then the screen          │
│  loop      │                                                              │
│  nav       │  body: the screen's own composition, fills the height,       │
│            │  panes scroll inside                                         │
│  engine    │                                                              │
│  live      │                                                              │
└────────────┴──────────────────────────────────────────────────────────────┘
```

**Rail, top to bottom**

- Brand: the gold bar and `MINIONS`.
- Loop: its short name and, under it, its path in small mono type, cut in the middle when long. One server shows one loop, so there is no switcher.
- Navigation, five items, each with an icon and a label: **Work**, **Requirements**, **For you** (a gold count of the decisions that wait), **Rules** and **Health**. Nothing else in the rail counts or colours. A landing or a standing probe that is red is shown on Health and on the rows of Work, and does not call the owner from the rail.
- Engine: a lamp and one of `Engine on`, `Engine off`, `Led by the session <name>`, `Nobody leads this board`, or what holds every agent back (`Agents cannot run`); under it who is at work and who leads (`3 agents at work · led by the engine`, with the engine off `· nothing new starts`), or why the agents are held back. Under that, `Read only. Agents change the board: tell yours what you want.` The rail has no button.
- Connection: a lamp and `Page updated 2 s ago`, or `Reconnecting…` in amber.

The rail answers "is it working and on track?" on every screen. Where it is too narrow for the engine's words (below 1100 px), its title carries them and the read-only line is hidden. The narrow rail names every screen under its icon and keeps, in a failure, the word `Offline` or `Unsynced`.

**Header**: a kicker with the screen's name, a title that states the situation in words ("212 cards left", "3 decisions wait", "Nothing needs you"), one line of supporting text, then the find button and help. No screen has a primary button.

**Find** (`⌘K`, `Ctrl K`): one input over a short list. It finds cards by number or words, tags, agents and rules, and opens what it finds on Work or Rules; it also offers `Show all keys` and the five screens. It runs no act. Arrow keys move, Enter opens, Esc closes.

**Keys**: `g` then `w`, `t`, `r` or `h` goes to Work, For you, Rules or Health. `j` and `k` move in the focused list. `Enter` opens what is focused; on an empty For you it opens who is at work on Work. `Esc` closes the details, a dialog, the find box. `/` focuses the field of Work or of Rules. `?` shows all keys.

**Notes**: a short note at the bottom centre says what came of pausing or resuming the engine and of `Copy link`. It holds no button and hides by itself after a few seconds. The page has no `Undo`: the engine's switch asks the counted question again the other way.

## 4. Screens

### 4.1 Work

All the work as a tree of tags, with who is at work above it. It answers "what is planned, where does it stand, who works on it and which rules reach it?", and it is the screen the owner keeps open while an agent reshapes the backlog with him: the agent changes the board, the screen shows the change, and he sees when it is right. The bare address opens it.

- **Header**: `WORK` · "212 cards left" (`No cards left`, `No cards yet`) · `3 wait on you` (a link to For you) or `Nothing waits on you`, and how many cards are done. With a focus (below), the kicker is the path back (`All work › release:1 ›`), the title is the tag, and the line under it says its title, `12 of 40 done`, `2 wait on you here` and `Its rules and details`.
- **The line of who is at work** stands under the header, one line high, on every size. It reads, as the board stands:

| The board | The line |
|---|---|
| the engine leads | `Engine on` · `5 agents at work: 3 workers, 1 reviewer, 1 lead` · `1 came back` · `4 start next` |
| a session leads | `Led by the session <name>` · the same counts |
| inside a focus | `2 of 8 agents work here: 1 worker, 1 reviewer` · `1 start next` |
| nobody is at work | `Engine on` · `Nobody is at work` · `what is left waits: 3 on you, 1 on someone outside` |
| the engine is off | `Engine off` · `nothing new starts` · `3 agents finish what they hold` |
| agents cannot run | in amber, what holds them (`Agents cannot run: the usage limit is reached`) and when the board tries again |
| nobody leads | `Nobody leads this board` · `nothing starts` |

  A press on the line (or `&now` in the address) opens it in place, under the line, and a second press closes it. Opened, it shows:
  - **At work**: one tile per agent, the same shape for each: a lamp, its kind (`Worker`, `Reviewer`, `Lead`), its time, the card it carries with its plain line (`and 2 more cards` when it carries more), and its last line in quotes. An agent with no card says `no card` and what it does (`A decision for the lead · L14`). Work a session handed out has a tile of its own that says `led by the session <name>`. Work that came back has a tile with a red cross and why (`Came back: the check was red · attempt 1 of 3`). A press on a tile chooses its card on Work, or, with no card, opens the agent's details.
  - **Starts next**, with `2 of 3 workers at work`: the first five cards the engine starts next, each with what it waits for (`waits for a free slot`, `starts next`, `waits to be handed out`), and a button for the rest.
  - `Pause…` on the right of the line while the engine leads, `Resume…` while it is off. It asks first (`Pause the engine?`, `Pause · 3 agents finish, nothing new starts`) and records the engine's state as the owner's act. While a session leads, the line has no switch. On a phone the button stays on the line.

- **Toolbar**: three views, one at a time: `All`, `Waiting 6`, `Changed 4`, and one field, `Number, words, ticket, area or branch` (`/` focuses it). There are no filters, no grouping and no choice of label.
  - **Waiting** holds the work that was taken in and does not move, and what is the owner's to decide. Four toggles, one per reason, each with its count, limit it further: `on you`, `on another card`, `on a free slot`, `on someone outside`. An idea nobody took in is not in Waiting. When one card holds three or more others, the line names it: `card 41 holds 3 others`, a link to it.
  - **Changed** holds what changed since the moment of 4.1 of the specification: here, when the page was last on the owner's screen in that browser, or the start of today when he asks (`Count from the start of today`). It shows what was done, filed, reworded, moved, dropped or came back, each with its mark. The board records nothing for it.
  - **The field** finds a card by its number, its words and its ticket, done cards too. From two letters it offers what matches: `AREA` (cards in it), `TICKET` (cards that name it) and `BRANCH` (a focus on it).
  - **The line under the toolbar** says what limits the tree, each part with `×`: the branch in focus, the view and its reasons, the area, the ticket, the words; then how many cards match and `Clear`.
  - **A limited tree** shows only the branches with a match, joins a chain of branches that each hold only one matching branch into one row (`release:1 › feature:a › part:a1`), and lists the matching done cards in place. With forty cards or fewer it opens by itself; above that its branches stay closed with their counts until he opens one.
- **The tree**: the roots are the tags with no parent, in the order of their first card that is not done, then by name. Under the roots stand three branches of their own, each only when it holds something: `No tag` (the cards with no tag), `Put away` (the tags and cards put away, each tag with its cards) and `Finished` (the closed roots). Every card that is not done, dropped or put away stands in the tree. On a board where no tag has a parent the roots are the flat list of tags, under the line `No tag has a parent yet, so this is a flat list. Ask an agent to arrange them: a release, its features, their parts.` An empty board says `No cards yet.`
- **A branch row** is one line, closed by default: a chevron, the tag, its title in grey, then three marks that count everything below it, each shown only when it is not zero: a gold count of the cards that wait on the owner, a red `✕ n` of the agents whose work came back, and a pulsing dot with the agents at work. Then a bar and `done/all`. A card with two tags counts once in every branch above both. A press opens and closes the branch and chooses it; which branches are open is kept per board in that browser, so a reload shows the same tree.
- **Focus**: `#/work/<tag>` makes one branch the whole tree: its own branches and cards, with the path above it in the header. The focus holds on Work and on Rules alike, and moving between the two keeps it; it never reaches For you. The line of who is at work counts the agents of that branch, and its tiles are theirs. A focus on a tag that is gone says `The branch <tag> is gone. Showing everything.` and shows everything.
- **Inside a branch**: first its own branches, then its cards in the order work would be taken (work in hand first, then the whole order, 6.1 of the specification). Twelve cards show, then `Show 36 more`. Every card shows its evidence. The done cards are behind one line `5 done · show`, each with its landing (the commit, or `declared`) and its proof. A card with two tags stands under each and says `also under` the other.
- **A card row** is its number in mono, its plain line (its title when it has none) and its state in words: `in work · 12 min`, `in review · 3 min`, `the lead decides · 2 min`, `came back · attempt 2 of 3`, `your answer to Q31`, `your tick`, `idea · yours to accept`, `your merge of B12`, `in pull request #40 · checks running`, `next · waits for the free slot`, `ready · waits for card 12`, `ready · waits for the answer to Q3`, or the column's word (`idea`, `being considered`, `agreed`, `ready`, `changed since agreed`). A card that just got done reads `done · just now` until it leaves the tree. A card that holds two or more others says so. A requirement is a row with a chevron of its own, and the cards cut from it stand under it.
- **Marks of change**: a row that changed since the moment of 4.1 of the specification carries a mark in gold beside its state: `new`, `reworded: title, plain line`, `moved: was after card 111`, `accepted · was idea`, and `dropped` in red. In the view `Changed` a card done since then says `done` in green, and one whose work came back says `came back` in red.
- **The details** stand beside the tree from 1440 px, over it from 1000 px, and as a page with `Back` below that.
  - **A card**: `Card 61` and its state, its plain line, where it hangs (the path of each tag, its area, its references), `Now` (who works it, for how long, its last line, its attempt, `Open its thread` and `What it was told`; or what it waits for, with a link to For you when it waits on the owner; and which cards it holds), `Changed since you last looked`, `Rules that reach it` with where each hangs, done when, `For agents`, its links, exhibits, document and history. A done card shows `Rules it was built under` instead: the rules its worker was told, and one that has ended since is marked.
  - **A branch**: the tag, its title, the path above it, `12 of 40 done` and what is left counted by state, `Left in it` (the first eight, or `At work in it`), its done-when criteria, the rules that hang on it (`They end when the branch closes.`), the ones that reach it from above, and how many rules hang below it, with `Show them in Rules`.
  - **An agent** (`?agent=A12`): what it does, for how long, its last line, and links to its thread and its brief.
  - `Open its thread` opens what the agent said and did as plain text; `What it was told` opens its brief.
  - Every detail ends in `Read only. To change it, tell an agent: card 61.` with `Copy link`.
- **Rules in the details** come from the tool in the order a brief prints them and show nearest first, grouped by where they hang: `Boundary`, `On this card`, `From piece:a1x`, `From feature:a`, `From release:1`, `From area print`, `Everywhere` (folded when it holds more than two). Each rule shows its text, its label and who made it (`your words`, `by the lead`); opened, it shows the words behind it, where it hangs and `Show it in Rules`. The line above says `Nearest first. When two disagree, the nearer one holds. A boundary always holds.`
- **Live and calm**: an agent that starts, ends or comes back shows on the line and on its card's row without a reload, and the words of every row change in place. While the pointer is over the tree or a card, branch or agent is chosen, a row that would appear, leave or move waits behind `n updates · show`; a press on it shows them all. On a touch screen nothing redraws while a finger is down.
- **Keys**: `j` and `k` move through the rows, `Enter` opens what is focused, `Esc` lets the chosen card, branch or agent go and returns to its row.
- **On a phone** (below 760 px) the branch rows hide their titles and bars and keep the marks and `done/all`; a card row puts its state under its line; the tiles of who is at work stand one under another. Every control is 44 by 44 px or more, nothing needs hover, text fields are 16 px, and at 320 px nothing is wider than the screen.

### 4.2 For you

The screen of what waits on the owner. It holds what he can decide or answer, as one list, the day line above it and two folded lines under it. It is read only: he answers to an agent in the chat, by the name each thing carries, and the agent records it and says back what it recorded. It has no focus, no view and no field, and a focus, a view or words set on another screen do not reach it.

- **The day line** (only when the lead took, put away or dropped a card in the last 24 hours): a heading in English (`the lead's intake of the last day`), then one row per card (`Taken into Ready · card 12 · <title>`, `Put away …`, `Dropped …`) with what to tell an agent to undo it (`to undo: 12: drop`, `14: bring back`) where the card still stands as the line says, then the plain sentences the lead gave for that day, in his language and shown as written. The one-line form of the same intake (`2 cards taken into Ready (12 13) · 1 card dropped (14)`) is what `minions owner` prints, not the page. It is not counted in the header or the rail, and it is not an item to answer.
- **Header**: `FOR YOU` · "3 decisions wait" (`1 decision waits`, `Nothing needs you`), and under it `Read here. Answer to an agent in the chat, by the name on each one.` No account of what happened since his last visit, no pager. The heading and the gold count in the rail are one number, the count of the whole board.
- **Names**: every item starts with the name he says. A question is its label (`Q31`); a tick, an idea (a proposed requirement too) and his own task are the card's number (`157`); a pull request is its batch (`B12`); a change above is its label (`C1`). Options are numbered from 1 in the order of the record, so `Q31: 2` is the second option.
- **The list** (one column, at most 760 px wide, the same on every screen size): the first item is open, every other one is folded to one row: its name, its question or title, its kind and how much work waits on it (`2 cards wait` in gold, `nothing waits` in gray, `all work waits` for what stopped all work); under a question the decision model read, its reading with the `sifted` chip (`yours and hard to undo · outward: it goes out or cannot be taken back`). A tap or `Enter` on a row opens that item in place and folds the one that was open. `J` and `K` open the next and the previous item.
- **Order**: first the questions the decision model read as his and hard to undo, then what has stopped all work, then what holds the most cards, then what has run longest on an assumed answer (a default or what goes on meanwhile), then the oldest.
- **An open item** shows, in this order and nothing else: its name, kind and since when; what there is to look at first (an exhibit or an address, each a link; a branch of Work and the changes of Work open in place, with a link to them on Work); the question or the title; its context; under `Sifted`, the reading of the decision model with its caption and chip, when it read the question; every option whole, numbered, with what it leads to; the recommended option marked, with `Recommended because …`; what happens meanwhile (`Meanwhile. The work goes on with “…”`, or which cards wait); and one box, `Tell an agent`, with each thing he can say (`Q31: 1`, `Q31: <your words>`, `Q31: later`) and what it does. Options are text: no hover, no pointer, no button.
- **What each kind can be told**: a question its option numbers, his own words or `later`; a tick (a card waiting on his `[owner]` line, also when the lead asked it as a question) `tick`, `back <what is wrong>` or `later`; an idea `accept`, `put away` or `drop` (for a proposed requirement, `accept` agrees it); a change above that only his words apply `yes` (it is applied), `drop` or `later`; his own task `done` (or `accept` while proposed), `not mine` or `later`. A pull request that waits only on his merge shows its address as a link: he merges it where it is hosted, and the board lands the work when it sees the merge. What stopped all work says what lifts it: `turn the engine on` when the engine is off while cards wait, and for credit or a usage limit since when it stopped and when the board tries again by itself. A daily budget that is used up comes as the engine's question and stands first as well.
- **Under the list**, two folded lines: `Put off` (what he put off: its name, until when, his words and `to bring it back, tell an agent Q3: now`) and `Answered today` (each sentence agents recorded in his name today, newest first: his words, who relayed them and when, and what they became: an answer, a card filed, a card ticked, a rule).
- **Empty**: "Nothing needs you." and one link, `3 agents are at work` (`Nobody is working right now`), that opens who is at work on Work; `Enter` opens it too. The two folded lines stay.
- **On a phone** the list is the same single column; an open item reads at 320 px without scrolling sideways and without cutting a line.
- **On the hub** (`minions hub`) the first screen is this screen across every board: the same list, layout, order, names, keys and folded lines, with the board's name on each row and over the open item. It has no board filter and no act. The second screen, `Boards`, holds the line of what the machine stands on with the stale work and its moves, every board, and what he put off, with `Bring back`.
- **What is not here**: where the work stands is in the rail and on the line of who is at work; a pull request in care and a question waiting outside are in the state of the card they hold on Work; the holds, the facts and the trace of an item are in its card's details.

### 4.3 Rules

Every rule where it hangs, in the same tree as Work. It answers "which rules hold, where, and whom do they reach now?". It is read only: a rule is recorded, replaced, narrowed or ended by an agent, and the owner says it to an agent by its label.

- **Opens from**: the menu. No dot or count calls the owner here.
- **Header**: `RULES` · `20 rules in force` (`No rules yet`) · the legend with its counts: `“ your words 11 · ○ an agent’s 9 · ◇ boundary 1`. With a focus, the kicker is the path back (`All rules › release:1 ›`), the title is the tag, and the line under it says `The rules that hang on this branch and below it, and the ones that reach it from above` and `Its details`.
- **Views**: `All`, `By agents 9` (rules an agent made without his words), `Reach nobody 1` (in force, with no open card under them now), `Changed 2` (new, narrowed, replaced or ended since the same moment the marks of Work count from).
- **The field**: `Words, D-number, area, kind of agent`. Typing offers `AREA` (rules that hang on the area or reach its cards), `BRANCH` (a focus on it) and `AGENT` (rules that reach that kind of agent, shown in the line as `Reach reviewers ×`). What limits the tree stands in one line under the toolbar, each with `×`, and `Clear`. While a limit holds and forty rules or fewer match, the branches open by themselves, and a tap still folds one.
- **The tree**, top to bottom:
  1. `BOUNDARIES` · `always hold, whatever hangs below`: the boundaries as rows.
  2. `Everywhere` · `reach every agent on every card`: a branch that starts open.
  3. `PARTS OF THE PRODUCT` · `they stay when a release ends`: one closed branch per area that has rules, flat, with its count.
  4. `THE TREE OF WORK` · `a rule reaches everything below the branch it hangs on`: the tag tree, holding only branches with a rule on them or below. A branch says `3 here · 9 below`. Open, it shows the rules that hang on it, then its child branches, then one folded line, `+ 3 on single cards · show`, where each rule of a card reads `card 152 · …`. A card with no tag holds its rules under `No tag`.
  5. `70 ended with their card or branch · show`: rules whose card is done or dropped, or whose tag closed, each with `ended: card 131 is done`.
  6. `rulings recorded once: N · show`: rulings that reach nobody, such as an answer to a question. A ruling about a card also shows in the history of that card, with its label, which opens it here (`#/rules/-/<label>`).
- **A rule row**: the mark (`“` his words, `○` an agent's, `◇` a boundary) · the text, two lines at most · chips: `reviewers only`, `area payments`, `on 2 branches`, `holds over D22` · the mark of change (`new`, `narrowed`, `replaced by D40`) · `reaches nobody now` in amber · the label `D34`.
- **A chosen rule** (the details, as on Work): `RULE D34` or `BOUNDARY D2` and the text as the heading; `YOUR WORDS` with the quote, the day and how they arrived, or `BY AN AGENT`: `Recorded by the lead on 1 Dec, without your words.`; `WHERE IT HANGS`: `any of release:2.2.0, release:2.3.0 · and area payments · and reviewers only`, or `Everywhere`; `WHOM IT REACHES NOW`: `4 open cards · 1 agent at work on them` and the first five cards, or in amber `Nobody now. It is in force and will reach the next card that fits.`; `AGAINST OTHER RULES`: `Holds over D22 wherever both reach.` or `Gives way to D34 under tag classic-layout:1.0.0.`; `CHANGED SINCE YOU LAST LOOKED`: `narrowed · 2 h ago by the lead` and `before: reached area payments`. It ends in `Read only. To change it, tell an agent: rule D34.` with `Copy link`.
- **A chosen branch** shows the same details as on Work; its `Show them in Rules` opens Rules with the focus on it.
- **In a focus** the tree holds two parts: `Reach it from above`, a folded branch with the nearest first, each row saying where it comes from; and `HANG HERE AND BELOW`.
- An area is a property of a card and a place a rule can hang. It never becomes a second tree: it is a flat list on Rules, a chip in the line, and a group in a card's rules.
- **Empty**: `No rules yet.` · `A rule shows here when you tell an agent how you want something done.` A limit that matches nothing: `No rule matches.` · `Clear`.
- What was recorded in the owner's name is on Health (4.4).

### 4.5 Requirements

The tree of what the product must do, and what was pruned from it. It answers "what is agreed, what waits on me, what is broken inside what is agreed, and what did I cut and why?". It is read only: the owner prunes, agrees or changes a requirement by telling an agent, by the name the details end with.

- **Opens from**: the menu, `G Q`. It carries no count in the menu.
- **Header**: `REQUIREMENTS` · `3 requirements` (`No requirements yet`) · `2 agreed · 1 proposed` · `1 waits on you` (a link to For you) · `15 defects inside what is agreed` · `2 prunings in force`. With a branch chosen, the kicker is the path back (`All requirements › release:0.4.0 ›`), the title the branch and the line under it its title.
- **The tree**: tags hold the requirements tagged with them, a requirement holds the requirements that came from it, and a branch shows only when a requirement or a pruning stands in it. A row: the tag or the requirement's number, the stage of a requirement (`proposed`, `proposed by a finding`, `agreed`, `delivered`, `pruned`), the plain line or the tag's title, and its marks: in gold how many things in it wait on the owner, `✕ 4` the defects inside what is agreed, `pruned 1` the prunings in force in it, and the count of requirements under it. The first level starts open; a tap chooses a row and opens it, a second tap on the chosen row folds it. Under the tree, one line says how many cards came from no requirement: each is its own requirement and shows on Work.
- **A chosen branch** (the details, as on Work): `REQUIREMENT 1152` or `TAG`, its stage and title, how many requirements and cards stand in it, and for a requirement the setting of its branch and `Open it on Work`. Then:
  - `WAITS ON YOU`: each thing in the branch that waits on him, by the name he answers by, as a link to it on For you, and for a proposal why it reached him.
  - `PRUNED HERE`: each pruning in force in the branch with what is out, whether the whole branch is out or only this situation, where it hangs, whose words and the day, until when, `Why:` and `Knocked on 3 times`, with the last findings closed under it; then `Pruned from above`, the prunings that reach the branch from higher up.
  - `DEFECTS INSIDE WHAT IS AGREED`: the open accepted defects in the branch, each with its state and what it breaks, quoted.
  - `REQUIREMENTS`: the branch's requirements, itself first, each with its stage and where it comes from: his words and the day, or the agent and the review or batch whose finding filed it, what that finding said it breaks, who agreed it, what it came from and the references it carries.
  - `IF THIS BRANCH WERE PRUNED`: the requirements withdrawn, the cards in work that stop, the waiting cards that never start and the checks that retire, counted from the record; `Nothing happens from this page.`
  - It ends in `Read only. To change it, tell an agent: requirement 1152.` with `Copy link`.
- **Empty**: `No requirements yet.` · `Tell an agent what the product must do. Its requirements and their prunings show here as a tree.`

### 4.4 Health

- **Opens from**: the menu. It carries no dot and no count: the owner looks when he chooses to.
- **Header**: `HEALTH` · "1 thing to look at", or "No signs of drift".
- **Indicators**: eight tiles in two rows: work outside the board; changes to what protects; review debt (with its distance to the threshold as a meter); standing probes; cards let in without the owner; defaults in force; red landings, conflicts and reverts; stalled work. A tile shows the number, one line, and a level. A tile that needs a look is outlined in amber.
- **Detail** (420 px): the selected tile's items. For "changes to what protects": the batch, the file, the lines removed, shown in mono, `Open the card`, and the words that clear the flag, said to an agent: `To clear it, tell an agent: B12 is fine`.
- **Under the tiles**:
  - `The engine`: its state and since when, the worker slots taken (`2 of 3`), the reviews running, the attempts per batch, the review mode, the landing check and where landed work is pushed.
  - `Budget today`: the agents started, as a meter against its daily limit, or `no limit`.
  - `Today`: batches landed, cards done, red landings.
  - `The last landings`: the last ten, each a dot, what landed, the batch, its cards, the commit, the check, and whether the engine or a session started it.
  - `Events on the board`: the board's last events as lines.
  - `Recorded in your name`: everything recorded as the owner's since the moment of 4.1 of the specification: the words, what they became, how they arrived, when, and the rulings agents decided without asking. This is the audit against invented quotes, so it lists acts from chat and from the command line alike.

## 5. Shared parts

- **Evidence vocabulary**, the same everywhere: `seen` (a filled green dot: the tool observed it), `failed` (a red cross: the tool observed it fail), `said` (a gold quote mark: someone stated it), `pending` (a ring: still missing), and `sifted` (a dashed bone diamond: what the decision model a project turned on answered; never green or red, never a proof, and never in a criterion's place). Each chip has its word next to the shape.
- **Times** are relative ("40 min ago") with the exact time on hover.
- **Numbers of things** are mono: card numbers, batches, runs, commits.
- **Dialogs** trap focus and return it to what opened them.
- **Loading** shows the shell at once and skeleton lines in panes; the shell never jumps.
- **Disconnected**: the rail's lamp turns amber (the narrow rail says `Offline`), the data stays on screen and is marked as "as of 12:41".

## 6. Sizes

| Width | Layout |
|---|---|
| 1440 px and more | full rail; the details beside the tree |
| 1100 to 1439 px | full rail; the details lie over the tree |
| 1000 to 1099 px | the rail narrows (92 px), each screen named under its icon, and its state is in its titles; the details lie over the tree |
| 760 to 999 px | compact, as below 760 px, with the narrow named rail in place of the bottom bar |
| below 760 px | compact; the rail becomes a bar at the bottom with four entries: Work, For you, Rules and Health |

From 1000 px up the window itself does not scroll; each pane, panel and dialog scrolls on its own. The opened line of who is at work takes at most 44 % of the height and scrolls inside.

**Compact** (below 1000 px, a phone or a tablet held upright):

- The document scrolls, so the browser's bars can shrink and the page header leaves with the page. One pane at a time.
- The details of a card, a branch or an agent open as a full page with `Back` at the top. The page header and the bottom bar of screens are not shown there.
- `Back` returns the tree to where it was scrolled to.

**On a touch screen** (a coarse pointer, at any width):

- A swipe that starts on a row scrolls.
- Every control is at least 44 by 44 px, except a link inside a sentence.
- No text meant to be read is smaller than 12 px. Long words wrap or end in an ellipsis.
- Nothing appears only on hover.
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

A kicker in gold mono capitals with a short gold rule before it. Titles in Inter 700 with tight tracking. Labels in mono capitals with wide tracking, in gray. Panels on ink with a one-pixel warm border and 14 px corners. A primary button is gold with ink text; a screen has one at most. The open item of For you carries a soft shadow and a gold rule on its left edge; each name stands in gold mono. Two faint radial glows in the corners of the window, nothing else decorative.

Motion: 150 to 250 ms, ease-out, for entering and leaving; none for data that only changes value. `prefers-reduced-motion` turns all of it off.

## 8. Reach

Contrast of text on its ground is 4.5:1 or more; gray2 is used only for text of 12 px and larger that is not needed to act. Every control has a visible focus ring in gold-dim and a name a screen reader can say. Lists are lists, tables are tables, the rail is a navigation landmark, dialogs are dialogs. The line of who is at work is a button that says whether it is open. The count of For you announces when it grows.

## 9. Addresses

Every screen and every choice has an address. A reload and a new window show the same thing, and Back works. A colon in a tag stays a colon, so a person can read and write the address.

| Address | Shows |
|---|---|
| `#/work` | Work, everything |
| `#/work/<tag>` | Work with the focus on a branch |
| `#/work/<tag>/<card>`, `#/work/-/<card>` | a card chosen, inside a focus or without one |
| `?branch=<tag>` | a branch chosen without a focus |
| `?agent=<label>` | an agent's details |
| `?view=waiting`, `changed` · `&reason=owner,card,slot,outside` · `&area=<area>` · `&ref=<ticket>` · `&q=<words>` · `&since=today` | the views of Work, the reasons of Waiting, the limits of the field, and Changed counted from the start of today |
| `&now` | who is at work, open |
| `#/turn`, `#/turn/<name>` | For you, a thing open |
| `#/rules`, `#/rules/<tag>`, `#/rules/<tag>/<D-number>`, `#/rules/-/<D-number>` | Rules, a focus, a rule chosen; `#/rules/<D-number>` opens the rule too |
| `?view=agents`, `idle`, `changed` · `&area=<area>` · `&agent-kind=worker`, `reviewer`, `lead` · `&q=<words>` · `?branch=<tag>` | the views, the limits and a chosen branch on Rules |
| `#/requirements`, `#/requirements/<tag>`, `#/requirements/-/<card>` | Requirements, a tag or a requirement chosen |
| `#/health`, `#/health/<indicator>` | Health |

The bare address opens `#/work`. The address holds everything that limits Work, so a copied link opens the same tree in another window.

**Old addresses** open the same thing on Work:

| Old | New |
|---|---|
| `#/board`, `#/plan`, `#/series` | `#/work` |
| `#/live` | `#/work?now` |
| `#/board/<card>`, `#/plan/<group>/<card>`, `#/series/<group>/<card>` | `#/work/-/<card>` |
| `#/plan/changes/<card>` | `#/work/-/<card>?view=changed` |
| `#/plan/<tag>`, `#/series/<tag>` | `#/work/<tag>` |
| `#/plan/changes` | `#/work?view=changed` |
| `#/live/<agent>` | `#/work?agent=<label>&now` |
| `#/live/card/<card>` | `#/work/-/<card>?now` |
| `#/board/around` | `#/work?view=waiting` |
| `?by=…` | dropped |

An agent gives the owner a link when the talk turns to a branch or a card: the address the server printed, then `#/work/<tag>` or `#/work/-/<card>`.

## 10. What left the page in release 0.4.0, and where each fact went

Board, Plan and Live became Work. Every act of those three screens and of the rail went: the owner says it to an agent, by the card's number, the tag, the agent's label or the batch, and the commands stay.

| Was on | Act | Now |
|---|---|---|
| rail, palette | `Pause…`, `Resume…`, `New card`, `New rule` in the palette | `Pause…` and `Resume…` on the line of who is at work, asking first; the rest to an agent |
| Board | `New card`, `Edit`, `Accept`, `Take into consideration`, `Put away`, `Drop`, `Bring back`, `Move up`, `Move down`, `Move to top`, dragging in Ready | to an agent: the card's number and what he wants |
| Board | `Around the board`: `Bring back`, `Undo`, `Done here today` | `Q27: now` to an agent; For you lists what was answered today |
| Plan | `Close tag…`, `Reopen tag…`, `Put away…`, `Bring back…` | to an agent: the tag's name |
| Plan, Rules, Health | `I have seen these…` | nothing: what changed counts from the moment of 4.1 of the specification, which nobody records |
| Live | `Stop worker…` | to an agent: the agent's label or its card |

| Was on | Fact | Now |
|---|---|---|
| rail | the engine's state, who leads, agents and slots | the rail, and the line of who is at work on Work |
| rail | the budget meter | `Budget today` on Health |
| rail | the connection | the rail; in the kicker when it is lost |
| Board | the count of ready, doing and checking | the title of Work and the details of a branch |
| Board | the columns Ready, Doing, Checking | the state on each row |
| Board | the column Done, the newest thirty | `n done · show` in each branch; `?view=changed` |
| Board | the lane Put away | the branch `Put away` at the end of the tree |
| Board | the order in Ready | the order inside a branch; `Starts next` |
| Board | a batch's worker, model, timer and last line | its tile in who is at work; `Now` in the card's details |
| Board | filters Tag, Area, Reference; search | the field on Work, which offers the area, the ticket and the branch |
| Board | the label shown on cards | gone: the tree says the tag, the details say the area and the references |
| Board | the inspector: Overview, History, Batch | the card's details |
| Around the board | pull requests in care | the state of the card (`in pull request #40 · checks running`) |
| Around the board | questions waiting outside | the state of the card they hold (`waits for the answer to Q3`) |
| Around the board | duties owed outside | `minions owed`, until the details of a card show them |
| Around the board | what he put off | `Put off` on For you |
| Plan | `304 cards not done` | the title of Work |
| Plan | the strip of changes and its counts | the marks of change and `?view=changed` |
| Plan | `Also in your name since then` | `Recorded in your name` on Health |
| Plan | `Group by` a tag family, Request, Area | the tree, and a focus on a branch |
| Plan | a group's head and the register of a tag | the branch row and the branch's details; the rows under `n done · show` |
| Plan | requirements with the cards cut from them | the same, in the tree |
| Plan | marks of change, before and after | the same marks; `Changed since …` in the card |
| Live | `3 agents at work · 2 of 3 slots · 1 review` | the line of who is at work |
| Live | Running, Open reviews, Up next | `At work` and `Starts next` when the line is open |
| Live | Finished today | the marks of change on Work; landings on Health |
| Live | an agent's Output and Brief | `Open its thread` and `What it was told` in the details |
| Live | Events, the board's feed | `Events on the board` on Health |
| Live | the Engine pane: slots, attempts, meters, today's counts, landings | `The engine`, `Budget today`, `Today` and `The last landings` on Health |
| Rules | In your name | `Recorded in your name` on Health; `Answered today` on For you |

### Release 0.4.0, last: the page changes nothing but the engine's switch

| Was on | Act | Now |
|---|---|---|
| Health | `It is fine…` on a change to what protects | to an agent: `B12 is fine`, as the detail says |
| Health | `I have seen these…` | nothing: what changed counts from the moment of 4.1 of the specification |
| every screen | `Undo`, held acts, the notes of acts, `Done here today` | nothing: the page records no act but the engine's switch |
| hub | `Bring back` under `Put off by you` | to an agent: `Q27: now`, as the row says |
| Work | the filters `Tag`, `Area`, `Reference` and the `Filters` sheet | the field and the views `Waiting` and `Changed` |
