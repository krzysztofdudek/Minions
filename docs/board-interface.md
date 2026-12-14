# The Minions board: interface design

This design starts from who opens the board and why. It is the contract for the page the plugin ships.

## 1. Who opens it and why

One person: the owner of the loop. He glances at the page between other work, most often on his phone, and stays for seconds or for a few minutes. When something is off, he tells an agent a correction. Six jobs bring him there:

| Job | What he needs | Where |
|---|---|---|
| "Is it working and on track?" | an answer in three seconds, without reading | the header: the period's counts, the pills, the tiles |
| "What needs me?" | only what he can decide or answer, with what to tell an agent | the pill `N wait on you` and its sheet |
| "What happened while I was away?" | what was done, what is new, what went red, what was decided without him | the header's counts, `Decided without you`, the history of each branch |
| "Where does the work go?" | each part of the product with its agent time, what grew from other work and how it is proven | the tiles, a branch, a branch under it |
| "Who is at work, and on what?" | every agent at work now, its card, its thread and its brief | the pill `N at work` and its sheet |
| "Is it drifting?" | every health indicator with its level, what the engine runs with, the last landings and events | the board sheet |

He steers the work by telling an agent, by the name or number the page shows. The page changes nothing on the board except the engine's switch in the board sheet, `Pause the engine` and `Resume the engine`, which ask first.

A second reader exists and matters less: an agent session asked "show me the board". It gets the same data as text from the command line, not this page.

## 2. Principles

1. **Ink follows what matters now; the past is counted, not drawn.**
2. **One page.** The wall is the page. A branch opens as a page of its own, and every detail opens as a sheet that leaves the header in sight. There is no menu of screens.
3. **Read only.** A tap opens. `Enter` opens what is focused and never answers, ticks or accepts. Every sheet ends by saying what to tell an agent.
4. **Colour carries meaning.** Green and red appear only on what the tool observed. Gold marks what a person said and what waits on the owner. Amber marks what grew from other work and what is hard to undo. Everything else is bone and warm gray.
5. **Live and calm.** The page updates by itself, and nothing redraws while a finger is on the screen or a scroll still coasts.
6. **Every place has an address**, and the address of an old screen opens the nearest place of the wall.

## 3. The wall

- **Header, first row.** The board's name, which opens the board sheet. Under it one line: how many of the requirements are delivered out of all of them, how many checks went red in the chosen period, and the period's name; a thin bar along the foot of the header fills with the delivered share. While the page is offline it says so here, with the time of its data. A field opens a card or a branch by its number or label.
- **Header, second row.** The period: the last 24 hours, the last 7 days, or everything, kept by the browser. A pill `N at work` that opens who is at work. A pill `N wait on you` that opens what waits on the owner. Each open tag with a title (a release) is a pill with its progress, which opens the cards it still waits for; the open tags the engine does not take are one more pill. The pills that do not fit the width wrap onto further rows, so none is cut at the edge of the screen.
- **A pinned row**, only when the period has one: `N matters decided without you · M hard to undo`.
- **Look here**: at most three rows, each a branch and its name. The reasons they are here stay behind one click, `Why these`.
- **The tiles**: one per top branch of the requirement tree, all of one height, then one tile for the cards with no place yet. A tile shows the branch's number and its name, the requirement's title; how many of its requirements are delivered out of how many, with a bar for that share (`done` when all are delivered, dimmed `not started` when none is); and the marks that count something, each a short word: `N waits on you`, `N at work`, `N red`. Its agent time, the share that grew from other cards, its time per day and its line for the owner show only after a click on it, on its branch's page. A board with no requirement tree says so in one line, and all its cards stand in the tile of the cards with no place; an empty board says `No cards yet.`
- **Decided without you**, **What grew the most** and **How to read this page** close the wall. The sentence that sums up what was decided without you stays behind one click, `What this means`, as does **How to read this page**: the wall shows names, numbers and marks, and its explanatory sentences wait for a click.

## 4. A branch, and a branch under it

A tile opens its branch as a page: its line for the owner, one sentence for the period, its agent time per day, the tiles of the branches under it, or for a branch under a top branch its requirements with how each is proven, then what waits on him, who is at work, what went red, what was decided without him, what grew, the open defects, the ready cards, what is pruned here, the rules that hang here and one line of history. A section with nothing in it is not shown.

## 5. Sheets

A row opens its details as a sheet under the header.

- **A card**: its plain line, its title for agents, its state, who filed it and from what, where it hangs, `Built to the earlier text of requirement N` while it was built to a text of its requirement that has changed since and nobody confirmed it, and the family that grew from it.
- **A requirement**: as a card, with why and how it is proven, and which of its cards were built to its earlier text.
- **A matter decided without him**: the write-up for the owner, how the decision model read it, the questions it was asked as, and how it was decided.
- **What waits on you**: every thing that waits on the owner in the sentences the tool builds for him, those read as his and hard to undo first, each with the reading of the decision model, `hard to follow` where the decision model could not understand it, a question's options, each with what it leads to and what picking it does, the one its agent recommends marked with why, what happens meanwhile, and what to tell an agent; then what he put off, the day line and what was answered today.
- **The day line**, in that sheet (only when the lead took, put away or dropped a card in the last 24 hours): a heading in English (`the lead's intake of the last day`), then one row per card (`Taken into Ready · card 12 · <title>`, `Put away …`, `Dropped …`) with what to tell an agent to undo it (`to undo: 12: drop`, `14: bring back`) where the card still stands as the line says, then the plain sentences the lead gave with `--line`.
- **At work now**: each agent at work with its card, role, model, since when and what it works on, a link to its branch, `Open its thread` and `What it was told`.
- **A tag**: its progress and the cards it still waits for.
- **What grew the most**: the cards the owner ordered, ranked by the agent time of everything that grew from them.
- **The board sheet**, opened from the board's name:
  - its root, its goal, and whether the page or the record is behind;
  - **The engine**: its state and since when, `Pause the engine` or `Resume the engine` (absent while a session leads), and what it runs with: the engine tags, the worker slots, the reviews running, the attempts per batch, the review mode, the landing check, the push after landing, the agents started today and today's counts;
  - **Health**: every indicator with its value, its level in a word and one line; a row opens its detail, with its own address;
  - **The last landings** and **Events on the board**;
  - **Rules that hang on no branch**: a rule of the whole board, a role, an area or a tag outside the tree, with whose words are behind it; a rule of a card hangs in that card's branch;
  - **Recorded in your name**, and the rulings agents made.

The engine's switch asks first, names how many agents finish what they hold, and posts nothing until the owner confirms; `Cancel` sends nothing.

## 6. Sizes

Every measure is for a phone 390 px wide; a wider screen gets more columns, never another layout. The document scrolls; the header stays in sight.

- Every control is at least 44 by 44 px, except a link inside a sentence.
- No text meant to be read is smaller than 12 px on a touch screen. Long words wrap.
- Nothing appears only on hover, and no keyboard hint shows on a touch screen.
- Text fields are 16 px on a touch screen, so that Safari on a phone does not zoom in on them.
- At 320 px nothing is wider than the screen.

A new part of the page keeps these. It never takes touch scrolling away: no `touch-action: none` and no handler that stops a touch move.

## 7. Look

Golden Dusk:

```
--ink #0B0B0D   --panel #16151A   --panel2 #1B1A1F   --border #211F1A   --lit #332F26
--gold #F8D794  --gold-dim #C9A95F  --bone #E7DECB   --gray #8C8678    --gray2 #6B665C
--proof #45D483 --fail #E5675C     --amber #E6A15C
sans: Inter      mono: JetBrains Mono
```

Panels on ink with a one-pixel warm border and rounded corners. Numbers of things are mono. Motion is short and eases out; `prefers-reduced-motion` turns it off.

## 8. Reach

Contrast of text on its ground is 4.5:1 or more. Every control has a visible focus ring and a name a screen reader can say. The page heading is the board's name, and a screen reader hears when more things wait on the owner. Dialogs trap focus and return it to what opened them.

## 9. Addresses

Every place and every sheet has an address. A reload and a new window show the same thing, and Back works. A colon stays a colon, so a person can read and write the address.

| Address | Shows |
|---|---|
| `#/wall` | the wall; the bare address opens it |
| `#/wall/<number>` | a branch, or a branch under it |
| `#/wall/none` | the cards with no place yet |
| `?open=card:<card>` | the sheet of a card or a requirement, inside the branch the card hangs in |
| `?open=matter:<label>` | a matter decided without him |
| `?open=wait` | what waits on the owner |
| `?open=live` | who is at work now |
| `?open=tag:<tag>` · `?open=tags` | a tag, the other open tags |
| `?open=grew` | what grew the most |
| `?open=board` · `?open=board:<indicator>` | the board sheet, an indicator open |

**The addresses of the old screens** open the nearest place of the wall:

| Old | Opens |
|---|---|
| `#/work`, `#/requirements`, `#/plan`, `#/series`, `#/board` | `#/wall` |
| `#/work/-/<card>`, `#/work/<tag>/<card>`, `#/requirements/-/<card>`, `#/board/<card>`, `#/plan/<group>/<card>`, `#/live/card/<card>` | the card's sheet in its branch; a requirement of the tree opens its branch |
| `#/work/<tag>`, `?branch=<tag>`, `#/requirements/<tag>`, `#/plan/<tag>`, `#/series/<tag>` | `?open=tag:<tag>` |
| `?view=waiting`, `#/turn`, `#/turn/<name>`, `#/board/around` | `?open=wait` |
| `&now`, `?agent=<label>`, `#/live`, `#/live/<agent>` | `?open=live` |
| `#/rules/-/<D-number>`, `#/rules/<D-number>` | the branch the rule hangs in, or the board sheet |
| `#/rules`, `#/health` | `?open=board` |
| `#/health/<indicator>` | `?open=board:<indicator>` |
| `?view=changed`, `#/plan/changes`, any other address | `#/wall` |

An agent gives the owner a link when the talk turns to a branch or a card: the address the server printed, then `#/wall/<number>` or `#/wall?open=card:<card>`.

## 10. What left the page in release 0.5.0, and where each fact went

The five screens Work, For you, Rules, Requirements and Health were removed. Nothing they showed is lost:

| The old screen showed | Now |
|---|---|
| Work: unfinished cards in a tree of tags | the sections of each branch: at work, ready, open faults, history; releases are the pills of the header |
| Work: what changed since he last looked | the header's counts for the period, `Decided without you`, and the history of each branch |
| Work: the line of who is at work | the pill `N at work` and its sheet, with each agent's thread and brief |
| For you | the pill `N wait on you` and its sheet, with the lead's intake of the last day and what was answered today |
| Rules | each rule where it hangs, in its branch; a rule that hangs on no branch in the board sheet |
| Requirements | the wall itself |
| Health | the board sheet: every indicator with its level, what the engine runs with, the last landings, the last events and what was recorded in his name |
| the engine's pause and resume | the board sheet, asking first; it stays the only thing the page records |

A board opened inside the hub shows its wall; the hub's own two screens stay as they are.
