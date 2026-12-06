# The Minions board: interface design

This design starts from who opens the board and why. It is the contract for the page the plugin ships.

## 1. Who opens it and why

One person: the owner of the loop. He opens the board between other work, on a wide screen most of the time, sometimes on a phone. He stays for seconds or for a few minutes. Six jobs bring him there, in this order of frequency:

| Job | What he needs | Screen |
|---|---|---|
| "Is it working and on track?" | an answer in three seconds, without reading | the rail, on every screen |
| "What needs me?" | one thing at a time, with everything needed to decide, and one obvious action | Your turn |
| "What happened while I was away?" | a short account since his last visit | Your turn, header |
| "Steer the work" | add a card, change the order, accept or put away ideas | Board |
| "Look closer" | one card, one agent, one run, with the evidence | inspector, Live |
| "Is it drifting?" | the signals of drift and what was recorded in his name | Health, Rules |

A second reader exists and matters less: an agent session asked "show me the board". It gets the same data as text from the command line, not this page.

## 2. Principles

1. **An application, not a page.** The window never scrolls as a whole. A fixed shell fills the viewport; only panes scroll, each on its own.
2. **One screen, one job, one primary action.** Each screen has its own composition. At most one button on it is the primary one. `Enter` triggers it only where that opens something; on a question, a tick or ideas it changes nothing.
3. **Overview first, detail on demand.** A card on the board shows its number, its title and the one fact that matters now. Everything else is one click away in the inspector, which opens beside the list and never hides it on a wide screen.
4. **Colour carries meaning, never decoration.** Green and red appear only on what the tool observed: a run, a probe, a landing. Gold marks what a person said and what waits on the owner. Everything else is bone and warm gray. No fact is told by colour alone: each state also has a shape (filled dot seen, ring pending, cross failed, quote mark said).
5. **Live and calm.** The board updates by itself. Nothing moves under the pointer: while the owner hovers or has something selected in a list, new items wait behind a small "2 updates" pill, and no change redraws a lane while a finger is on it or its scroll still coasts. Timers tick. Nothing flashes.
6. **A tap opens, a button acts.** A tap or a click on a card, a row or a tile only opens it; the buttons that change something are in what opens. A weighty act (one that touches many cards, the engine, a series or a rule, or cannot be taken back) asks first and says what it touches. Undo shows no countdown (section 3).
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
- Navigation, six items, each with an icon, a label and one indicator:
  1. **Your turn**: a gold count when something waits.
  2. **Board**
  3. **Live**: the number of running agents with a slow pulse.
  4. **Series**
  5. **Rules**
  6. **Health**: an amber dot when an indicator needs a look, a red one when a landing or a standing probe is red right now.
- Engine: a lamp and one of `Engine driving`, `Engine paused`, `Engine off`; under it `3 agents · 2 of 3 slots`; one button, `Pause…` or `Resume…`, which asks first and is absent while a session leads the board.
- Budget: `Tokens used today`, `1.9M of 6M` and a thin meter. Hidden when no budget is set.
- Connection: a lamp and `Page updated 2 s ago`, or `Reconnecting…` in amber.

The rail answers "is it working and on track?" on every screen. It is the only place for global state. Over the engine's state it says who leads the board now (`Leads now: The engine`, `A session` with its name, or `Nobody`); on a phone the same line is in `More`.

Where the rail is too narrow for the engine's words (below 1100 px) and on a phone, `Where the work stands` on Your turn lists the same facts in full: who leads, the engine, the day's budget, an unsynced record and the connection. The narrow rail names every screen under its icon and keeps the engine button, the link to what waits on the owner and, in a failure, the word `Offline` or `Unsynced`.

**Header**: a kicker with the screen's name, a title that states the situation in words ("3 things wait on you", "Nothing waits on you"), one line of supporting text, the screen's primary action at the right where the screen has one, then the command button and help.

**Command palette** (`⌘K`, `Ctrl K` or `/`): one input over a short list. It finds cards by number or words, series, agents and rules, and runs actions: New card, Pause or Resume the engine (asks first), New rule, Show all keys, Go to a screen. Arrow keys move, Enter runs, Esc closes.

**Keys**: `g` then `t`, `b`, `l`, `s`, `r`, `h` go to a screen. `n` opens New card. `j` and `k` move in the focused list. `Enter` opens what is focused; with nothing focused it opens the screen's dialog (New card, Close series, New rule) or what the item of Your turn is about, and it never answers, ticks or accepts. `Esc` closes the inspector, a dialog, the palette. `?` shows all keys. What a person typed is sent from its field or dialog with `⌘ Enter`; `⌘ Z` takes back the last act while its Undo stands.

**Addresses**: every screen and every selection has a hash address (`#/turn/2`, `#/board/176`, `#/live/A12`, `#/series/ux-fixes`, `#/health/protection`), so a link opens the same view and Back works.

**Toasts** appear at the bottom centre: what happened, and `Undo` where it applies. A note with `Undo` never covers a button. It hides 10 seconds after it appears (not while the pointer or the focus is on it) and when the owner leaves its screen; the Undo itself stays until his next act, under `Done here today` and on `⌘ Z`. The note of a held act is the one place its Undo can be tapped, so it stays until the act is sent or the note is closed; it hides on another screen and is back when he returns.

- **Held, then sent.** An answer, a kept default, a tick, a returned card, the acceptance of one card, taking one into consideration and `Done` on his own task are not sent at once: the page sends the act at his next act, when he closes the note, or once the page has been shown and untouched for 20 seconds, and `Undo` before that records nothing. Any tap, key, scroll or pointer move starts the 20 seconds again. If the page is hidden or left first (another tab, a locked screen), the act is not sent, and the page says so when he returns.
- **Sent at once, with Undo.** Putting away one card, dropping one card (after a question), bringing a card back, a move in Ready and a new card are recorded at once; `Undo` posts the act that takes it back.
- **Sent after a question.** Where `Undo` follows a weighty act (pausing or resuming the engine; putting away, bringing back, closing or reopening a series; putting away or dropping several cards), it asks the counted question of the opposite act instead of reversing it on one tap.

## 4. Screens

### 4.1 Your turn

The home screen whenever something waits. One thing in the middle, the queue on the left, its context on the right.

- **Header**: `YOUR TURN` · "3 things wait on you" · "Since your last visit 2 h ago: 9 cards landed · 1 landing came back red and was fixed · 3 acts were recorded in your name (review)". At the right: `1 of 3` with previous and next. The heading, the count over the queue and the `of` of this pager are one number.
- **Queue** (280 px): ordered by how many cards each item holds, then by age. Each item: an icon for its kind, the title in two lines, and one line of consequence: `holds 2 cards` in gold, or `holds nothing` in gray, and `on its default for 40 min` where a default is in force.
- **Not yet…** stands beside the kind of every item, and on every task under `What you do yourself`. It opens a sheet with a day, or a card number or a tag, and the owner's words. The item leaves the queue until that day, until that card is done, or until that tag's cards are done; with nothing named it is back the next day. It is held with Undo like an answer. The hub offers the same on every item of its two queues.
- **Waiting outside** (under the queue, read-only; not in the queue, its count or the header, and shown under the empty state too): the questions to someone outside, each with who it waits on, its default and since when, and the command that records the answer. The owner answers nothing here.
- **Owed outside** (under Waiting outside, read-only, under the same rules: not in the queue, its count or the header, and shown under the empty state too): the duties owed to a system outside, each with its reference, its text, the moment that made it, since when and its cards. An agent with access to that system does each and marks it; the owner does nothing here.
- **Stage** (the middle, at most 760 px wide): one item, composed for its kind.

  *Question*: kind, reference, who asks and about what, since when. The question as the title. "Asked because" in one or two lines. A block **Default in force**: what the agents do meanwhile, and since when. The options the asker listed, as large choices with keys `1`, `2`. A text field for the owner's own words. Primary `Answer` (`⌘ Enter`). Secondary `Keep the default`. Tertiary `Open the card` (`O`).

  *Tick*: the exhibit first and large, with tabs when there are several and `Open in a new tab`. Then "Done when": the card's criteria, each with its evidence. Primary `This is it`. Secondary `Not this` (`X`), which opens a field "What is wrong, in your words" and sends the card back to Ready with them.

  *Ideas*: a table of the proposed cards, each with a checkbox, its title, who proposed it, its series, its plain line for the owner under the title, and under that its why in small grey, marked `for agents`. A card without a plain line shows its title and its why as before. None is selected at the start. Primary `Accept selected`, with the number. Secondary `Put away` and `Drop`. Dropping asks first, also one idea; accepting or putting away more than one asks first. The question lists them.

  *Stalled review* (the engine's reviewer ended as often as `attempts` allows without a verdict): who reviews and since when. What happened, and which batch cannot land without a verdict. The commands to type in a terminal; the page cannot restart a reviewer. Primary `Open the batch` (`Enter` or `O`), `Open the card` for a debt review.

  *No checkout* (cards in Ready whose repository has no checkout on this machine, one item per repository): the cards, the repository, and the command that tells the board where it is checked out. Primary `Open the card` (`Enter` or `O`).

  *References* (one item for all the ready cards and cards in work that would go out under no reference or under two, once the board's cards use references): the cards, and the two commands to type in a terminal, `edit --ref` and `edit --out`. It holds nothing. Primary `Open the card` (`Enter` or `O`).

  *Conflict markers* (a batch that came back for them and waits for the owner's word, one item per batch): the batch, its worker, since when and where the markers are. Two commands to type in a terminal: `fine` when they are meant to be there, `takeover` when they are leftovers (`cancel` once no takeover is left). Primary `Open the batch` (`Enter` or `O`).

  *To merge* (a pull request that waits only on the owner's merge, one item per batch): titled with the pull request's number, the batch, its cards, a link, and the last look with who made it and how long ago. One command to type in a terminal: `land`, for after the merge; with the engine on the board finds the merge itself. Primary `Open pull request #<n>`, secondary `Open the batch` (`Enter`). Such a pull request is counted and shown once, as this item.

  *Pull request* (one of the owner's that is still in care, one item per batch, after everything that waits): titled with its number, the batch, its cards, a link, and the last look with who made it and how long ago. Primary `Open the batch` (`Enter`). When nothing else waits, these are not items: the screen says how many pull requests wait for the owner's merge and lists them in one block.

  *Sent back to you by a reviewer or the lead* (a drift note, a budget reached, a protection changed): the fact, the two or three choices as buttons, the first one primary.
- **Context** (320 px): **Holds**, the cards that wait on this item; **About**, the card, batch and agent involved; **Trace**, the related events in small mono type.
- After an act the item leaves, the next one takes the stage, the count in the rail drops.
- **Empty**: "Nothing waits on you." and what is happening instead: "3 agents are working. B7 is running its checks." One button: `Open the board`.

### 4.2 Board

- **Header**: `BOARD` · the loop's name · "12 ready · 4 doing · 3 checking". Primary `New card` (`N`).
- **Toolbar**: one bar that wraps onto a second line when the screen is narrow. It holds the filters `Series`, `Area` and `Reference` (the last one only when a card carries a reference), a search field (`/` focuses it), `Clear filters` while one is set, a selector for the label shown on cards (`Series`, `Area`, `Reference`, `None`), and a toggle `Put away (6)` that opens the sixth lane. Below 1000 px the filters fold behind a `Filters` button that counts the active ones.
- **Filters and selectors**: every one of them, here, on the hub and in the rule sheet (`Whom it reaches`), is the same picker. A tap or click opens it once. It holds a search field, the values to tick, the chosen ones as chips that a tap removes, `Clear all` and `Done`. It stays open until a tap outside, `Esc` or `Done`; a change on the board that redraws the page leaves it open with its choice. A filter takes several values at once: a card shows when it matches any of them. A selector of one value closes when the value is picked. Below 760 px the picker opens as a sheet from the bottom. The page keeps the filters and the label after a reload, per board, in that browser.
- **Five columns** share the width and fill the height. Each has a fixed head with its name and count, and its own scroll.

| Column | What a card shows | What a tap or click does |
|---|---|---|
| Ideas | dashed outline, title, who proposed it | opens the card; `Accept`, `Take into consideration`, `Put away` and `Drop` are there |
| Ready | its place in the order, title, one badge when blocked, unshaped, a blocker, or carrying a red probe | opens the card, with `Move up`, `Move down` and `Move to top` (the first card has only `Move down`); a mouse can also drag a card within the column (not on a phone). The order is the owner's and the engine takes from the top |
| Doing | grouped by batch: batch, worker, model, a ticking timer, the agent's last line, `Open pull request #<n>` while it waits in one; under it the batch's cards | the batch head opens its agent in Live; a card opens |
| Checking | the one thing it waits for: `your tick`, `review`, `probe still red` | opens the card; `Open your tick` goes to the item in Your turn |
| Done | the newest thirty, each with what the tool saw | opens the card; a link under the column opens the register in Series |

- **A card** is two lines of title at most, the number in mono before it, its state line, and the label chosen for cards. Critical cards carry a small red label; the label is text, not only colour.
- **The state line** is one sentence made in one place and printed the same on the tile, in the card, on Live, in the series register and in the palette: `Ready · waits for a worker`, `Being reviewed`, `Landed · waits for your tick`. A card whose batch waits in a pull request reads `In pull request #<n> · checks running` (`passed`, `failed`, `not seen yet`) and offers `Open pull request #<n>`. The address itself is not printed.
- **Inspector** (400 px): opens at the right when a card is selected. From 1440 px up the columns make room for it; below that it lies over the last columns. `Esc` closes it; `j` and `k` move the selection within the column while it stays open.
  - Head: number, title, state, class, series, area, and the buttons that fit the state (`Accept`, `Take into consideration`, `Put away`, `Drop`, `Move up`, `Move down`, `Move to top`, `Edit`, `Open your tick`, `Bring back`, `Watch the worker`).
  - `Overview`: `For you`, the card's plain line, first; under it `Why, for agents`, the technical why, in grey. A card without a plain line shows `Why` as before. Then the owner's words where the card came from them. Done when: each criterion with who or what proves it and the evidence. Probes: the command in mono, red before, green after, when. Exhibits as thumbnails. A card that was taken from another board, or that another board has answered about, has `Another board`: where it came from, and each board's state, proof and note with `This board did not see it.` and when it was taken.
  - `History`: the card's events, newest first.
  - `Batch`: worker, runs and reviews, each a link into Live.
- **New card** (a dialog, 560 px): Title. Why. Done when, one line per criterion, each with a picker `test`, `see`, `owner`. Class as three choices with one line each of what it means. Series with suggestions. Area. `Add to the top of Ready`. Primary `Add card` (`⌘ Enter`). Under the button: "Filed by you: it goes straight to Ready."

### 4.3 Live

The control room. It answers "what is running right now, and what is it doing?"

- **Header**: `LIVE` · "3 agents at work" · "2 of 3 slots · 1 review". No primary action: the engine is paused and resumed from the rail (on a phone, `More`) or the palette.
- **A tile** shows the card's title, its state line, the last line its agent said and since when. A running reviewer's tile reads `Being reviewed` and a lead's `The lead decides`: their cards' own state says nothing about their work. Below 1000 px a tap on a running agent opens its output as a full page with `Output`, `Brief` and `Events`; a tile of work a session handed out opens its card, as there is no output to show.
- **Agents** (320 px), these groups: **Running** (role and name, what it is on, model, a ticking timer, tokens so far, a lamp); **Open reviews** (each with its cards and reviewer, and `stalled:` with the reason in amber when the engine has stopped starting its reviewer); **Up next** (what the engine starts next, and what it waits for: "B9 · 2 cards in ui/fields · waits for a free slot"); **Finished today** (the last ones with their outcome: `landed`, `came back`, `escalated`, each saying whether the engine or a session started it).
- **Work a session handed out** is in **Running** beside the engine's agents (card title, worker and batch, `led by the session <name>`, the timer), counts in the header and the rail, and is not repeated in **Up next**. It has no output to select. While a session leads, the Ready column and its cards say they wait to be handed out.
- **Output** (the middle), for the selected agent, with three tabs: `Output` (its lines as they arrive, in mono; it follows the end until the owner scrolls up, then a pill `Jump to live` appears; rows that carry no message, such as the start of a session or a rate-limit event, are hidden, and a quiet control at the right of the tabs, `3 service rows hidden`, shows them and then reads `Hide 3 service rows`), `Brief` (the brief the agent was given), `Events` (the board-wide feed).
- **Engine** (320 px): state, slots, the limit of attempts, the three budget meters, today's counts (batches landed, cards done, red landings), and **Landings**: the last ten, each a dot, the batch, the commit, the check result.
- Stopping one agent (`Stop worker…`, `S`) is the one act on this screen, and it asks first: its commits stay and the batch goes to the next attempt.

### 4.4 Series

The register. It answers "where does this line of work stand?" and "did this happen?"

- **Header**: `SERIES` · the selected series' title · its own line ("release · closes on your word"). Primary `Close series…`, enabled only when its cards are done and its criteria hold; when disabled it says what is missing; a closed series offers `Reopen series…` instead. Secondary `Put away…` or `Bring back…`. Each asks first and says how many cards it touches.
- **List** (300 px): every declared series, then plain tags. Each: name, a meter, `22 of 28`, its state (`open`, `put away`, `closed`), and `1 rule` when a rule is pinned to it.
- **Register** (the rest): on top, the series' description, its criteria and the rules pinned to it with the owner's words. Under it a table with a fixed head: `#`, `Card`, `State`, `Evidence`, `Landed` (commit and time), `Proof` (the run or probe). A filter `All`, `Open`, `Done`. A row opens the inspector.

### 4.5 Rules

- **Header**: `RULES` · "What you decided" · "7 in force · 2 boundaries". Primary `New rule`.
- **Rules** (the main pane): **Boundaries** first, then groups by whom the rule reaches: Everyone, Lead, Workers, Reviewers, a series, a card. Each rule: its text; the owner's words under it, in quotes, with the day and how they arrived (`from the board`, `relayed by the lead in chat`); whom it reaches right now ("in the briefs of 2 open batches"). A rule opens a sheet with its text, words and reach; `Replace…` and `End…` are there, and ending asks first. Both say that the work built under the rule is kept.
- **In your name** (360 px): everything recorded as the owner's since his last visit: the words, what they became, how they arrived, when. One button `I have seen these…`, which asks first. This is the audit against invented quotes, so it lists acts from chat and acts from the board alike.

### 4.6 Health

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
| 1000 to 1099 px | the rail narrows (92 px), each screen named under its icon, and its state moves to Your turn; two panes at most; board columns keep a minimum of 232 px and the board pane scrolls sideways, snapping to columns |
| 760 to 999 px | compact, as below 760 px, with the narrow named rail in place of the bottom bar |
| below 760 px | compact; the rail becomes a bar at the bottom with five icons (Rules and Health share "More") |

From 1000 px up the board's window itself does not scroll; each lane, pane, panel and dialog scrolls on its own. No button floats over the columns to move between them.

**Compact** (below 1000 px, a phone or a tablet held upright):

- The document scrolls, so the browser's bars can shrink and the page header leaves with the page. One pane at a time.
- The board shows one lane, picked from the tab row, which stays at the top; a swipe sideways goes to the next lane. The filters open in a sheet.
- A card, an item of Your turn and an agent's output open as full pages: `Back` at the top, and one bar at the bottom with one main button and `More`, which lists the rest. The page header and the bottom bar of screens are not shown there.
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

A kicker in gold mono capitals with a short gold rule before it. Titles in Inter 700 with tight tracking. Labels in mono capitals with wide tracking, in gray. Panels on ink with a one-pixel warm border and 14 px corners. The primary button is gold with ink text; there is one per screen. The stage of Your turn carries a soft shadow and a gold rule on its left edge. Two faint radial glows in the corners of the window, nothing else decorative.

Motion: 150 to 250 ms, ease-out, for entering and leaving; none for data that only changes value. `prefers-reduced-motion` turns all of it off.

## 8. Reach

Contrast of text on its ground is 4.5:1 or more; gray2 is used only for text of 12 px and larger that is not needed to act. Every control has a visible focus ring in gold-dim and a name a screen reader can say. Lists are lists, tables are tables, the rail is a navigation landmark, dialogs are dialogs. The live feed is a polite live region; the count of Your turn announces when it grows.
