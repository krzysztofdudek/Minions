# Minions: Cutting a release

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## Cutting a release

A release is a tag of the family `release` with criteria. In this order:

1. **List the release.** `minions tag release:<version> --title "…" --c "[owner] …" --words "<his words>"` gives it its title and closing criteria. While it is open, its line shows in the digest, and the cards filed under it count toward it. The tag goes on the engine's list too (`minions next` prints `engine tags:` with the list): `minions set engine.tags "<the list plus release:<version>>" --words "<his words>"`. The list changes with his words, so get them before the tag goes on it. Until then the release's Ready cards wait outside the engine's tags.
2. **Work.** File the cards and accept them with his words. The engine works them while it is on (`engine on --words "<his words>"`); otherwise dispatch them by hand.
3. **Gate.** `minions gate --tag release:<version>` ends with `ready` or `not ready: <reasons>`. Each reason names what holds the release: an open card (work it, or with his words put it away), a red check or probe (file a defect for it, which goes into work), a review not done (`minions review --debt`), a tick or a question of his (relay it). Settle them, then run the gate again.
4. **Release.** The changelog lives on the cards: each worker gives its card's line in its report, and no batch edits `CHANGELOG.md` (the landing refuses one that does). `minions release <version>` prints the version's section from those lines, with what `CHANGELOG.md` already holds under `Unreleased`, and writes nothing. A reviewer who wrote none of it judges that text by the changelog rules, and a line is mended on its card with `minions changelog <card> "<group>: <line>"`, or `--none`. Show him the final section whole. With his yes, `minions release <version> --write --words "<his yes>"` writes it. The tool never commits, tags or pushes: commit it with the version and tag it; pushing the release out (to the remote's main line, or anywhere) is his word.
5. **Close the tag.** `minions tag release:<version> --close --words "<his words>"`. It is refused while a card under the release is neither done nor dropped, and names those cards: finish them, or with his words drop them or move them to another tag, then close again. Closing ends the rules hung on the release; the close lists each one with the command that moves it to an area, which keeps it reaching the work after the release.
6. **Take it off the list.** When the tag was on the engine's list, `minions set engine.tags "<the list without release:<version>>" --words "<his words>"` takes it off (`none` when nothing else is on it). A closed release also leaves the open tags of the digest: `minions list tags --family release` still shows it, with its state `closed`.

Who leads: the engine's lead, while the engine runs with a `lead` runner; otherwise the console.
