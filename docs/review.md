# How much review

Review is the dearest part of running agents, so Minions spends it by risk. Two things decide it: the class of a card and the mode of the board.

## The class of a card

Your agent proposes a class for each card and you confirm or correct it in your own words. A card with no class is `standard`.

| Class | Use it when |
|---|---|
| `routine` | Your check catches a mistake: a function with tests, a rename, a fix that a failing command decides. |
| `standard` | Everything else. |
| `critical` | Security, a file format, a contract with other code, or anything that cannot be undone. |

On a card you agreed to, the class changes only when you say so.

## The mode of the board

Tell your agent how careful to be: `fast`, `balanced` or `strict`. A new board is `balanced`.

| Mode | Reviewed before it lands | Reviewed later, all together | Not reviewed |
|---|---|---|---|
| `fast` | critical | nothing | routine, standard |
| `balanced` | critical | standard | routine |
| `strict` | standard, critical | routine | nothing |

- **Before it lands:** the batch waits. A reviewer who did not write it reads the change, and the batch lands only when the review found nothing that blocks.
- **Later, all together:** the batch lands at once and joins the review debt. One review then reads everything that landed since the last one. It is opened when the debt grows, when a card has waited for a look longer than `checkpoint.look` (1440 minutes by default), or when nothing else is left to do. It also takes every other finished card that waits for a look, such as one finished by hand.
- A line marked `[see]` always needs someone other than the author, whatever the class.
- A batch that replaces a probe is always reviewed before it lands, whatever the class and the mode: a faulty probe of its own card.

## What a review can do

- A finding stops a batch only when something shows it: a named result of one of your checks that fails now, or one command that fails while the defect exists. The tool runs either one itself. If it shows nothing, the tool refuses the verdict and the reviewer mends it, so the batch does not land on a finding that nobody could check. In a batch with a critical card, or one that replaces a probe of its own card, a blocking finding may come with a description alone.
- When everything that showed the findings passes on the mended work, the batch lands with no second review, and the landing looks at each of them once more on the merged result. A look that was cut off or did not run counts as neither passed nor failed: nothing lands on it, and the tool says which it was. A finding that came with a description alone always needs another look.
- A finding belongs to the work, not to the card it is about. Leaving the card out, or putting it away, does not get the rest of the batch past it: the tool runs what showed the fault on every new version of the work, whatever happened to the commits, and the batch waits while it fails there. A fault that your main line has by itself does not hold the batch: it goes to the list you read before a release, once, and what you drop there does not come back. A card that goes back takes its finding along to whoever carries it next.
- A reviewer can be wrong too. The worker says why in its report, and a second reviewer who judges only that finding, or whoever leads the board, can end it, also while its test still fails. The reason stays on the finding: `minions show V<n>`. A finding that breaks something you said or agreed ends that way only with your words, and whatever was ended without them, or called wrong by that second reviewer, is on the list you read before a release.
- A batch goes back to its worker at most twice. After that the tool asks a lead agent, or you.
- Every other remark becomes a card, and it waits in Ideas, even with a failing probe. The lead takes into Ready only what a person using the product would really hit, and says who hits it and when. A defect found in the fix of a defect waits for your yes even with a probe, so that reviews cannot keep the work going forever.
- Every remark, a reviewer's or a worker's, quotes what it breaks: a requirement, a criterion of a card you accepted, or your own words. A remark that breaks nothing written says so. The tool refuses one that does neither.
- A reviewer hands in its verdict with a one-time code. The tool prints the code into the reviewer's prompt and keeps only a hash of it, so the worker of the batch cannot hand in a verdict on its own work.
