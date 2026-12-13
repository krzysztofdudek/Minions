# Minions: Keeping the requirements

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## The requirement tree

A requirement is a card of kind `requirement`: something to agree on, never worked itself. The tasks cut from it (`add … --from <requirement>`) are the work. It hangs under the requirements it came from, else under its tags: that is the tree. `minions requirements [<card or tag>]` prints it; `--undelivered` lists what is agreed and not delivered, with the cards cut from each.

- **Agreed.** It is `proposed` until agreed. His words agree it: `minions accept <requirement> --words "…"`. In a branch he set to `decide` (`minions branch <card or tag> decide --words "…"`) you may agree one without words; `written`, the default, and `ask` keep it his, and under `ask` every proposal of the branch reaches him. Workers, reviewers and the lead only propose: a finding that argues with what is written or goes beyond it becomes a proposed requirement under its branch.
- **Delivered.** By his tick (`tick <requirement> --words "…"`), or when all of these hold: `minions cut <requirement> --finished --note "…"` says nothing more comes from it; every card cut from it that is not dropped is done (a card built to an earlier text needs `minions confirm <card> --note "…"` from someone who did not work it); and after that, each of its own criteria is proven: a `[run]` criterion by its own test green on the target (`probe <requirement> "<command>" --criterion <n>`, or `--test "<name>"`), a `[see]` criterion by a `see` from someone who worked no card of it, an `[owner]` criterion by his tick. One with no `[run]` or `[see]` criterion of its own is delivered only by his tick.
- **Behind work.** On a board that traces its work, a task or an idea goes into Ready only under an agreed requirement with criteria of its own in the tree, or with a change on its way (item 8 of [Shaping the board](<Shaping the board.md>)). A defect names the criterion it breaks (`accept <defect> --under <requirement>.<n>`). When none covers a fault a person using the product would plausibly meet, bring the missing criterion or requirement yourself only in a branch set to `decide`, with the write-up he reads under what was decided without him (`--about "…" --decided "…" --means "…"`); `requirements` counts those apart from what his words agreed.
- **Back.** A change to its text takes delivered away; his `return` sends a delivered one back to agreed.
- **Pruned and stale.** A requirement is `pruned` when a pruning of its whole branch reaches it. It is `stale` when it was agreed under an earlier text of a requirement above it, or quotes a source line that changed since: nobody builds toward a stale one until it is agreed again with `accept`, rewritten, or pruned.

## Changing what is agreed

- An agent's edit of an agreed requirement, a pruning or a rule with work under it does not happen at once: it is held as a change above, `C<n>`, and the earlier text holds. Shaping a plan with him, in [Shaping the board](<Shaping the board.md>), says who applies it.
- A change of what is promised that work builds travels with that work: `minions edit <requirement> --add-c "…" --with <card>`, or a new requirement with `minions add "…" --kind requirement … --with <card>`. His yes agrees it, and it comes into force by itself when cutting it is finished and the last of its cards lands; until then the earlier text holds, and the requirement reads `being changed, k of n`. A revert takes it out of force again.
- When one change reaches several requirements or rules, give it all of them as parts before his yes, each with `--in C<n>`: a new requirement (`add … --kind requirement --in C<n>`), a changed text (`edit <requirement> … --in C<n>`), a retired one (`retire <requirement> --in C<n> --into <requirement>`), a rule replaced, ended or narrowed (`decide … --replaces <D> --in C<n>`, `overturn <D> --in C<n>`, `narrow <D> --scope … --in C<n>`) and a pruning (`prune … --in C<n>`). He answers one item with one yes, and every part turns in the write that brings the change into force. A split or a merge places each card still to land under the old requirement with `--place <card>:<requirement>`.
- Before you ask him, answer every candidate of the change's account, as `minions show C<n>` lists them: `minions change account C<n> <requirement, D<n> or C<n>>… --as untouched --why "…"`. Nothing is agreed while one stands unanswered, and a requirement the account answers does not turn stale when the change comes into force.
- A second change of a requirement that another change on its way also changes, on the same criterion, title, line or document, is written onto the text that one leaves: `--onto C<n>`. Changes to different parts need nothing: each is rewritten on the new text when the other comes into force first.
- A pruning says what is out of a branch. `minions prune <card or tag> "<what is out>" --why "…"` puts one situation out: the branch stays at work, the briefs it reaches carry the sentence, and a finding about that situation closes under it. With `--branch` the whole branch is out: its requirements are `pruned` and its cards held. Without his words it is a proposal, `X<n>`, that prunes nothing until he says yes ([Recording his answers](<Recording his answers.md>)); `--group <name>` lets one sentence of his put several in force, `--until` ends one, and `prune lift <X> --words "…"` takes one back.

## Sources

When requirements come from text outside the board (a ticket, meeting notes, a comment), keep that text and tie each requirement to its lines:

1. `minions source <system>:<key> --file <path>` keeps a dated copy (`--day <date>` for an older one). The tool reads no outside system: you bring the text.
2. `minions show source <system>:<key>` lists each line as quoted, pruned, proposed, context or not decomposed yet.
3. Tie each requirement to the lines it rests on: `minions quote <card> <system>:<key>#<lines>` (lines as `3`, `3-5` or `2,7-9`), or for one numbered criterion `quote <card>.<point> …`. Mark lines that ask for nothing: `quote context <system>:<key>#<lines>`.
4. Go on until no line is left not decomposed yet. A later copy whose quoted line changed makes the requirement stale.

A later source that overrides lines of an earlier one: `source <system>:<key>#<lines> --overrides <system>:<key>#<lines>`. A comment under its ticket: `source <system>:<key> --under <system>:<key>`.

## Files and the decision model

- `minions requirements export <folder>` writes one file per requirement. After edits there, `minions requirements import <folder> --dry` lists what would be filed, and the same without `--dry` files it: an edited agreed requirement as a change above, a new one into consideration. An import agrees and drops nothing. To move a tree and its open cards from one board to another, export it on the old board and import that folder on the new one with his words: they arrive under the new board's numbers in the stage they had (The commands, under `requirements`).
- With a decision model on, `minions sift <requirement>` reads it against its places in code, and `minions home` places cards in the tree; neither is proof.
