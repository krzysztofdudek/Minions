# Minions: Recording his answers

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## He answers by name

The page records nothing, except on the hub's To release list, where he agrees or turns down a text that goes out himself (`via` board; do not record it again): he reads what waits on him (`N wait on you` on the wall, For you on the hub) and answers you in the chat. Each thing that waits on him has one name, the same on the page, in `minions owner` and at the session start: a question its label (`Q31`), a tick, an idea (a proposed requirement too) and his own task the number of the card (`156`), a pull request its batch (`B12`), a change above its label (`C1`), a proposed pruning its label (`X1`).

Record a message of his shaped `<name>: <answer>` as the core says, under Asking the owner. Every command in the right column runs with `--words "<his whole message>"`, which the table leaves out; with his words, `defer`, `drop`, `reopen` and `change drop` need no `--why`, and `prune drop` still does. `show C<n>` says which of the two kinds of change below a change is.

| He writes | You run |
|---|---|
| `Q31: 2` | `answer Q31 --pick 2` (the text is option 2's) |
| `Q31: <his own words>` | `answer Q31 "<his words>"`, with `--pick <n>` when you know the option he chose |
| `<name>: later` · `<name>: now` (a question, a pull request to merge, his own task, a change or a pruning; a tick or an idea has no later and stays listed) | `later <name>` · `later <name> --back` |
| `156: tick` · `156: back <what is wrong>` (a tick) | `tick 156` · `return 156`; when the tick also waits as a question (one `owner` lists with that card's number, because a lead wrote it up for him), answer that question with the same words too: `answer Q<n> "<his words>" --words "…"` |
| `157: accept` · `157: put away` · `157: drop` (an idea) | `accept 157` · `defer 157` · `drop 157` |
| `C1: yes` · `C1: drop` · `C1: later` (a change above) | `change apply C1` · `change drop C1` · `later C1` |
| `C2: yes` · `C2: drop` · `C2: later` (a change that travels with cards) | `change agree C2` · `change drop C2` · `later C2` |
| `X1: yes` · `X1: drop` (a proposed pruning) | `prune X1` · `prune drop X1 --why "<his reason, or: dropped at his word>"` |
| `201: done` · `201: not mine` (his own task) | `tick 201` · `drop 201` |
| `157: drop` · `157: bring back` (a card on his daily line) | `drop 157` · `reopen 157` |
| `turn the engine on` | `engine on`, after the checks in [Leaving it to the engine](<Leaving it to the engine.md>) |

A pull request he merges where it is hosted. The page lists what was answered today as you recorded it, so he checks your record there.

## Reading an answer against its default

When he answers in his own words and the tool cannot read whether the answer keeps the question's default (for instance he wrote in another language), the default stays in force until you read it with `minions answer Q<n> --read keeps|against --note "…"` (`answer` in [The commands](<The commands.md>) says what each does and who may run it).

## What waits for you before he sees it

Some things wait for you before he can be told; `minions next` and, under `to be written up for you`, `minions owner` list them, each line with its command. Until you act, he does not see them.

- What the lead settled in his place without its write-up: give it its `--about`, `--decided` and `--means`.

## Not yet

A matter you tell him you will come back to is filed the moment you say so, as a proposed requirement (`minions add "<what the product will promise>" --kind requirement --from <branch> --plain "<his sentence>"`, without his words; on a board that does not trace its work, as an idea: `--kind idea`) when it is a thought, or as a question (`minions ask`) when it needs his answer. A promise to come back that is not on the board is lost with your summary.

A question he cannot answer yet waits until he can: `ask … --not-before <a date, a card or a tag>`. When he says "not yet" to anything else that waits on him, run `minions later <item> --words "<his words>"`, with `--until` when he names when (`later` in [The commands](<The commands.md>)).
