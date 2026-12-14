# Minions: Cutting a release

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## Cutting a release

A release is a tag of the family `release` with criteria. In this order:

1. **List the release.** `minions tag release:<version> --title "…" --c "[owner] …" --words "<his words>"` gives it its title and closing criteria. While it is open, its line shows in the digest, and the cards filed under it count toward it. The tag goes on the engine's list too (`minions next` prints `engine tags:` with the list): `minions set engine.tags "<the list plus release:<version>>" --words "<his words>"`. The list changes with his words, so get them before the tag goes on it. Until then the release's Ready cards wait outside the engine's tags.
2. **Work.** File the cards and accept them with his words. The engine works them while it is on (`engine on --words "<his words>"`); otherwise dispatch them by hand.
3. **Gate.** `minions gate --tag release:<version>` ends with `ready` or `not ready: <reasons>`. Each reason names what holds the release: an open card (work it, or with his words put it away), a red check or probe (file a defect for it under the release's tag, which is on the engine's list), a review not done (while the engine is off, `minions review --debt`; while it is on, the engine opens it and raises its reviewer), a tick or a question of his (relay it). Settle them, then run the gate again.
4. **Release.** The changelog lives on the cards: each worker gives its card's line in its report, and no batch edits `CHANGELOG.md` (the landing refuses one that does, except the batch that carries the section under `deliver pr`, below).
   1. `minions release <version>` prints the version's section from those lines, with what `CHANGELOG.md` already holds under `Unreleased`, and writes nothing.
   2. Have that text read by an agent that wrote none of it: a fresh agent of your platform, given the section and the user's changelog rules (on the owner's machines the skill `changelog`). Where you cannot raise one, ask him to read it. Mend each line the reader faulted on its card with `minions changelog <card> "<group>: <line>"`, or `--none`.
   3. A landed card with no line is left out of the section without a warning: compare the section's card list with the release's cards (`minions list --tag release:<version>`) and give each missing one a line or `--none`.
   4. Show him the final section whole. With his yes, write it, by the way the board delivers (the setting `deliver`, which `minions config` shows):
      - **`local`** (the default): `minions release <version> --write --words "<his yes>"` writes it and runs the probes of the cards that waited for the release; a red one names its card: fix it and write again. Then commit it on the target with the version, and tag that commit the way the project tags its versions.
      - **`pr`**: `CHANGELOG.md` may change only through a batch. Dispatch a card of the release, run the write with `--batch <B>` (`release` in [The commands](<The commands.md>) says where from), and that batch lands the section with its work, through its pull request. Once the landing is recorded, tag the commit that batch landed.

   The tool never commits, tags or pushes. The commit that adds the section is the release's own: `health` and `gate` do not count it as side work. Pushing the release out (to the remote's main line, or anywhere) is his word.
5. **Close the tag.** Every tag closes this way. Closing ends the rules hung on it, so before he closes it list them (`minions rules tag:<tag>`), show them to him, and move each he wants kept to an area. Then `minions tag <tag> --close --words "<his words>"`. When it is refused for cards neither done nor dropped, finish them, or with his words drop them or move them to another tag, then close again.
6. **Take it off the list.** When the tag was on the engine's list, `minions set engine.tags "<the list without release:<version>>" --words "<his words>"` takes it off (`none` when nothing else is on it). A closed release also leaves the open tags of the digest: `minions list tags --family release` still shows it, with its state `closed`.

Who runs these steps: the console, every one of them. With the engine on, the engine dispatches, lands and reviews the work of step 2, and a decision that comes up there as a lead call goes to the lead it raises; `release`, the reader, `changelog`, the commit and the tag stay the console's, and every act that needs his words stays his.
