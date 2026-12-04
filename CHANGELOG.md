# Changelog

What changed between versions of Minions, for the person who runs one version and thinks about the next.

## Unreleased

The first version. There is no earlier one to compare with, so this section lists what it brings.

### Added

- A board of cards kept in `.minions/`, started with `minions init "<goal>"`. A card carries a why and lines that say how each is proved: `[run]` by a check the tool runs, `[see]` by someone who is not the author, `[owner]` by your tick. `minions add` refuses a title that a card on the board has already and prints the command that adds to that card; `--again` files it anyway.
- Batches: `minions dispatch <cards>` gives neighbouring cards to one worker on one branch, in its own worktree, and prints the prompt that raises it. With `--bring` the batch lives in the checkout the worker's platform made, for platforms such as T3 Code that give every agent its own.
- Proof the tool observes: `minions run <check>` records the command, the commit, the exit code and the end of the output.
- Landing by the tool: a reported batch is merged and checked in its own worktree, and your branch moves only when the check and the probes are green.
- Probes: `minions probe <card> "<command>"` registers a command that fails while the card's defect exists. It must fail when registered and pass before the card is done, and it runs again at every later landing.
- Review by risk: `minions mode fast|balanced|strict`, `minions review <batch>` before a landing, and `minions review --debt` over everything landed since the last review.
- Acceptance: cards you file, defects that a failing probe shows in work you asked for, and cards your rules let in go to Ready. Every other card waits for `minions accept`, a defect found in the fix of a defect included.
- Decisions with a scope (`minions decide`) and questions that carry a default (`minions ask`).
- Series: a tag with a progress line, a shelf (`minions series <tag> --park`) and a register (`minions add … --done`). A new series needs your words: without them an agent can use only the series that exist.
- What exists: `minions list series` and `minions list areas` show each series and area with its cards per column, so a new card can be filed beside its neighbours.
- What one sentence of yours put on the board: `minions filed` lists the cards, rules and card changes recorded under your latest words. `--words` picks an earlier sentence, `--all` shows every sentence since you last pressed seen.
- The board page: `minions serve` starts a local server for one board. Its Your turn screen holds what waits on you, including a review whose reviewer never hands in a verdict and a card whose repository has no checkout on this machine.
- The engine: `minions serve --drive` runs a board without a session, within a daily budget. It needs a runner, the command that starts an agent: `minions runner preset <platform>` writes one and `minions runner test <role>` tries it.
- A plugin for Claude Code, Codex, GitHub Copilot CLI and Cursor: the skill, a session-start hook that prints the board's state, and three agent definitions.
- Windows, Linux and macOS.
