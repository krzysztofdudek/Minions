# Minions: Recording his answers

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## He answers by name

The page records nothing: he reads what waits on him (`N wait on you` on the wall, For you on the hub) and answers you in the chat. Each thing that waits on him has one name, the same on the page, in `minions owner` and at the session start: a question its label (`Q31`), a tick, an idea (a proposed requirement too) and his own task the number of the card (`156`), a pull request its batch (`B12`), a change above its label (`C1`), a proposed pruning its label (`X1`).

A message of his shaped `<name>: <answer>` is his answer to that thing. Record it at once, then say back in one line what you recorded. Every command in the right column runs with `--words "<his whole message>"`, which the table leaves out; with his words, `defer`, `drop`, `reopen`, `return` and `change drop` need no `--why`, and `prune drop` still does.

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

When he answers in his own words and the tool cannot read whether the answer keeps the question's default (for instance he wrote in another language), the default stays in force until you read it, with his words: `minions answer Q<n> --read keeps --note "…" --words "<his message>"` sends nothing back, `--read against …` holds the work built under the default and prints the line that files what must be undone. The lead (you, while the engine is off) may read it without words.

## Questions that wait for you, not him

`minions next` lists, with the `ask … --rewrites Q<n>` that replaces it, two kinds of open question that wait for you before he sees them: one asked without its five parts (an agent's question from before the tool asked for them), and the tool's own English question while he writes in another language. The tool's own he sees in English when nobody rewrites it in time, so rewrite it first. Any open question an agent or the tool asked him may be rewritten the same way, for instance into his language: a default in force keeps running and nothing is sent back.

## What waits to be written up for him

`minions owner` lists, under `to be written up for you`, what he cannot be told yet: a question without its five parts, what the lead settled in his place without its write-up, and things whose sentences wait for his language. Each line ends with its command: rewrite the question (`ask … --rewrites Q<n>`), give the settlement its `--about`, `--decided` and `--means`, or write the phrase (`phrase`). Until then he does not see it.

## Not yet

A question he cannot answer yet waits until he can: `ask … --not-before <a date, a card or a tag>`. When he says "not yet" to anything that waits on him, `minions later <item> [--until <a date, a card or a tag>] --words "<his words>"` hides it until then, or until the next day. What he put off is listed in `minions owner`; when he wants one back sooner, `minions later <item> --back --words "<his words>"`.
