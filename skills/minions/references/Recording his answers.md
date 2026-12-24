# Minions: Recording his answers

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## He answers by name

He reads what waits on him in the chat, from `minions owner`, and answers you there. Each thing that waits on him has one name, the same in `minions owner` and at the session start: a question its label (`Q31`), a tick, an idea (a proposed requirement too) and his own task the number of the card (`156`), a pull request its batch (`B12`), a change above its label (`C1`), a proposed pruning its label (`X1`).

Record a message of his shaped `<name>: <answer>` as the core says, under Asking the owner. A number is the option of that number, in the order `owner` prints the answers and `owner --json` gives the options; the words of an answer count the same. Every command in the right column runs with `--words "<his whole message>"`, which the table leaves out; with his words, `reopen` and `change drop` need no `--why`; `defer`, `drop` and `prune drop` still do, with his reason, or with `put away at his word` or `dropped at his word` when he gave none. `show C<n>` says which of the two kinds of change below a change is.

| He writes | You run |
|---|---|
| `Q31: 2` | `answer Q31 --pick 2` (the text is option 2's) |
| `Q31: <his own words>` | `answer Q31 "<his words>"`, with `--pick <n>` when you know the option he chose |
| `<name>: later` · `<name>: now` (a question, a pull request to merge, his own task, a finished result, a change or a pruning; a tick or an idea has no later) | `later <name>` · `later <name> --back` |
| `156: tick` · `156: back <what is wrong>` (a tick) | `tick 156` · `return 156`; when the tick also waits as a question (one `owner` lists with that card's number, because a lead wrote it up for him), answer that question with the same words too: `answer Q<n> "<his words>" --words "…"` |
| `157: 1` · `157: 2` · `157: 3` (a matter or an idea: take it, put it off, drop it; a proposed requirement: agree it, put it off, no) | `accept 157 --read <mark>` (the command `owner` prints) · `defer 157 --why "<reason>"` · `drop 157 --why "<reason>"` |
| `157: 1` · `157: 2` (the same, where `owner` offers no taking: put it off, drop it) | `defer 157 --why "<reason>"` · `drop 157 --why "<reason>"` |
| `C1: 1` · `C1: 2` · `C1: 3` (a change above: approve it, put it off, drop it) | `change apply C1 --read <mark>` (the command `owner` prints) · `later C1` · `change drop C1` |
| `C2: 1` · `C2: 2` · `C2: 3` (a change that travels with cards: the same) | `change agree C2 --read <mark>`, or `accept <n> --read <mark>` for one that brings a new requirement (the command `owner` prints) · `later C2` · `change drop C2` |
| `X1: 1` · `X1: 2` · `X1: 3` (a proposed pruning: approve it, put it off, drop it) | `prune X1 --read <mark>` (the command `owner` prints) · `later X1` · `prune drop X1 --why "<his reason, or: dropped at his word>"` |
| `160: 1` · `160: 2` (a finished result: he has looked, put it off) | `see 160 --note "<what he said of it>"` · `later 160` |
| `B12: 1` (a pull request he merges: put it off) | `later B12` |
| `201: 1` · `201: 2` (his own task: done, not mine; one he has not taken yet: take it, not mine) | `tick 201` (`accept 201 --read <mark>` for one not taken) · `drop 201 --why "<reason>"` |
| `O3: 1` · `O3: 2` (a text to go out: approve it, drop it) | `duty agree O3 --read <mark>` (the command `owner` prints) · `duty skip O3 --why "<reason>"` |
| `157: drop` · `157: bring back` (a card he names by its number) | `drop 157 --why "<reason>"` · `reopen 157` |
| `turn the engine on` | `engine on`, after the checks in [Leaving it to the engine](<Leaving it to the engine.md>) |

A pull request he merges where it is hosted. `minions owner` and the state of the board list what was answered today as you recorded it, so your record is checked there.

What he answers in another program that shows his list is in the record already, sent with `say`: never record it again. When the act of the option he picked was not done, `next` lists it as after your own `answer`.

## Reading an answer against its default

When the work went on while the question was open, name the option his words mean in `--pick <n>`, or `--pick none`: the tool never guesses it, and refuses the answer without it (`answer` in [The commands](<The commands.md>)).

## What his answer still leaves to do

`next` keeps a move for each answer that somebody has something left to do about, and the question stays on the board exactly that long. What holds already, whoever did it, is nothing left to do:

- The act of the option he picked was refused, or nothing says it was done: run the command the move prints.
- His words did not tick what you asked him about: file a card for what is missing with `--from Q<n>`. When nothing is missing, run `answer Q<n> --pick none`, and ask him for the tick anew.
- He picked against what the work went on with: file a card for what must be undone with `--from Q<n>`. When nothing must be undone, run `answer Q<n> --pick none`.
- The question came from a remark on a pull request that is open: see that the remark is answered there.

## What waits for you before he sees it

Some things wait for you before he can be told; `minions next` and, under `to be written up for you`, `minions owner` list them, each line with its command. Until you act, he does not see them.


## Not yet

A matter you tell him you will come back to is filed the moment you say so, as a proposed requirement (`minions add "<what the product will promise>" --kind requirement --from <branch> --plain "<his sentence>"`, without his words; on a board that changes no product, as an idea: `--kind idea`) when it is a thought, or as a question (`minions ask`) when it needs his answer. A promise to come back that is not on the board is lost with your summary.

A question he cannot answer yet waits until he can: `ask … --not-before <a date, a card or a tag>`. When he says "not yet" to anything else that waits on him, run `minions later <item> --words "<his words>"`, with `--until` when he names when (`later` in [The commands](<The commands.md>)).
