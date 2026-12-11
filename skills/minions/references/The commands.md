# Minions: The commands

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## The commands

| To | Run |
|---|---|
| see the state and the moves | `next` · `show <label or tag>` · `show ref <system>:<key>` · `list cards`, `batches`, `runs`, `probes`, `reviews`, `decisions`, `prunings`, `questions`, `agents`, `tags`, `areas` or `refs` · `board` · `plan` and `plan --changes` · `rules <card>`, `rules tag:<t>` or `rules area:<a>` · `filed` · `log` |
| see what waits on the owner | `owner` · `later` (puts a question, a batch or a card off until a date, a card or a tag; `--back` brings it back) · `health` · `stats` |
| decide and ask | `decide` · `narrow` · `overturn` · `prune` (his words put one situation out of a branch, which stays at work, or with `--branch` the whole branch, whose cards are held; without his words it is a proposal `X<n>` that prunes nothing until his words put it in force, `prune X<n> --words "…"`, or it is dropped, `prune drop X<n> --why "…" --words "…"`, or it is put off, `later X<n> --words "…"`; `prune lift` takes it back; one sentence puts several in force as one act, `prune X<n> X<m> --words "…"`, or a named group, filed with `--group <name>`, `prune --group <name> --words "…"`) · `change` (a change above that waits: his yes applies it) · `branch` (his words say who agrees a requirement in a branch: written only, the session decides, or ask me) · `requirements` (the tree, with its prunings; `--undelivered`: what is agreed and not delivered; `export <folder>` writes it as one file per requirement, and `import <folder> [--dry]` files what the files change: an edit of an agreed requirement as a change above, a new one into consideration) · `source` (keeps the copy of a source's text the session brings; `show source` gives each line quoted, pruned, proposed, context or not decomposed yet, and overridden by another source; `source <ref>[#<lines>] --overrides <ref>#<lines>` records that a later source overrides lines of an earlier one, and `--under <ref>` puts a source, such as a comment, under another with its own copy and day) · `quote` (a requirement or a pruning quotes lines of that copy; a changed line makes it stale; `quote context` marks lines that ask for nothing, and a new mark adds to the ones already marked) · `sift` (asks the decision model a project turned on; its answers are sifted, never proof) · `ask` · `answer` · `lead` (closes a drift or doubt call the console takes; `brief <L>` shows it) |
| file and shape | `add` · `edit` · `accept` (a list, a range, `all` or `--select "<selector>"`: one act of the owner for the set) · `consider` · `mark` · `drop` · `defer` · `reopen` · `move` · `tag` · `probe` · `probes` · `exhibit` · `cut` (a requirement: nothing more comes from it) · `pick` · `goal` · `repo` · `reach` |
| work | `dispatch` · `brief` · `run` · `report` · `done` · `land` · `pr` · `revert` · `takeover` · `cancel` · `ended` |
| hand over | `send` · `take` |
| review | `review` · `verdict` · `see` · `tick` (a list, a range or `--select "<selector>"` ticks a set as one act of the owner) · `return` · `confirm` (a card built to a requirement's earlier text) |
| owed outside | `owed` · `duties` · `duty done` · `duty skip` |
| watch and steer | `engine` · `serve` · `hub` · `sync` · `tidy` · `fine` · `stop` · `pause` and `resume` (his words stop every agent at work and let them go on later where they stopped) · `keep` (his words keep a finished batch's branch) |
| release | `gate` · `changelog` (a card's line) · `release` (the version's section of `CHANGELOG.md`) |
| set up | `init` · `set` · `mode` · `config` · `runner` · `doctor` · `close` · `renumber` (gives a duplicate number its next free one; `--take`, with his words, makes this clone number the cards) |
| bring a Jarl loop over | `import jarl <loop folder> --dry`, then the same with `--kind <jarl kind>=<card kind>` and his words; run again, it also brings the cards up to date with the loop |

`minions help <command>` prints one command's usage. A refusal ends with `try:` and the corrected command, or with `do:` and what to do when no single command sets it right.
