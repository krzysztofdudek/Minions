## 6. The board

### 6.1 Cards

Fields: `title`, `why`, `plain`, `criteria`, `class` (`routine`, `standard`, `critical`; default `standard`), `difficulty` (`mechanical`, `ordinary`, `hard`, `hardest`; default `ordinary`; how hard the work is, which chooses the agent to start (11.2), while `class` is the risk, which chooses the review), `kind` (`task`, `defect`, `idea`, `requirement`; default `task`), `area` (free text, the territory key), `tags` (any number, several of one family included; their form is in 6.5), `after` (cards that must be done first), `caused_by` (cards whose work caused this defect), `from` (the decision, review, batch, run or question it comes from), `from_cards` (the cards it came from: an analysis from the idea it analyses, a task from a meeting item), `related` (cards linked with no direction: an issue from a meeting hung on a task), `repo` (name; default the record's own repository), `rank` (the card's place in the one order of all cards; lower is earlier, and a column lists its cards in that order), `refs` (the things outside the card is about, 6.7), `for` (`owner`: the owner's own task, below), `needs` (names of what a machine must reach to work the card, below), `doc` (a document in markdown, at most 20 000 characters: what an analysed item says beyond its title, its why and its criteria, such as the examples that make a requirement checkable), `pick` (who works the card: `worker` and `reviewer`, each `{model, provider, options, why, data}`, written by `pick`, 11.2; absent is none).

The **whole order** is one line through every card not started, whatever its column: an idea, a requirement not delivered, a card in Ready, the owner's own task, a card put away.
A card in work, landed, declared done or dropped has no place in it, and neither has a delivered requirement.
A card's place counts from 1.
`move` sets it (7.2), and `board --json` gives it (10.2).
Ready is taken from in this order, so moving a card that is not accepted leaves the order of Ready as it was.

`plain` is the line for the owner; `title` and `why` are for agents.
It is one to three sentences in the language of the owner's own words on this board: what goes wrong or what he gains, when he would meet it, and what he loses if it is not done; no file, function or setting names, no card or batch numbers, none of the tool's own terms.
A card filed without the owner's words needs one (`add --plain`, key `plain` in a list), and so does every `found` entry of a report (7.5) and every finding of a verdict (7.6), since any of them can become a card.
Without it, or with one that holds what the owner does not read (a backtick; a card or batch number, also one after the word for a card, a batch or a task in his language, such as `karcie 1482`; a label of the board such as `B12`, for a batch, a check, a decision, a question, a review, a pruning, a change or a run; a file name; a command, such as `minions report` or `git push`; a command flag; a setting name, such as `review.clears`; a function call), or longer than 500 characters, the call is refused, records nothing, and prints the corrected command or what to add to the file.
The refusal lists every one of them it found, each with its words.
The owner's own cards need none.
Anybody may set `--plain` alone on a card that exists, without the owner's words, even the worker of the card's open batch.
The cards the tool files by itself, such as a flaky check or a red CI run, carry no plain line of the tool's own. The tool writes none in any language, since the repository names none for the owner. A lead writes each one's line (below, or 7.3 for an idea).
A card without one is shown as before.

A question to the owner is read by him too, and he gets only what he can decide: could he answer it from knowing the product alone?
It is written for a person stopped in the street, who has read nothing of the board, the code, the files or earlier questions: it says what the thing is before it asks about it, why it has to be decided now, and what each option gives him or costs him; it names no card, batch, check, decision, question or file by number, label or name, and it does not send him elsewhere to understand it.
The briefs of the lead, the worker and the reviewer hold this rule, with one question that fails it and the same question written right.
What needs the code, the tool or the board to answer is the agent's or the lead's.
A question to him has five parts, each a field of the `question` event (3.4): the question itself, ending with one question mark and holding no other; its context (`--context`), what he needs to know to answer; two to four options (`--option "<choice> => <what it leads to>"`); the option recommended (`--recommend <n>`) with its reason (`--because`); and what happens meanwhile: the cards it is about wait (`--blocks`, or `--tag` for a line of work), or it is about no card and nothing waits (`--nothing-waits`), or a sentence of the owner lets such work go on (`--allowed-by`) and it goes on with option `<n>` (`--meanwhile <n>`; its choice is the question's default, 7.2), with no card waiting.
It may name things to look at (`--look`, several): an exhibit of a card, written `<card>/<file>` as `show` lists it, an http or https address, a tag's cards (`plan:<tag>`, a tag that is on the board) or the cards changed since he last looked (`plan-changes`); anything else, or an exhibit the card does not have, is refused.
`show` and the state give such a look with what it opens: the cards of the tag as the plan lists them now (`cards` with `no`, `title`, `plain`, `word`, and `accepted`, how many are past ideas), or the cards the plan marks as changed (`cards` with their `kinds`, and `counts`, `since`, `start`).
When `ask` to the owner comes without his words, it is refused when a part is missing, when there are fewer than two or more than four options, when an option does not say what it leads to, when the question does not end with a question mark or holds two, when the recommendation or `--meanwhile` names no option, when `--default` stands in place of `--meanwhile`, and when any part fails the check above.
The refusal names the part, records nothing, and prints the `ask` command to complete, with what was given filled in and placeholders for the rest. When parts hold what the owner does not read, the refusal names every such part, each with all it found there, so that one rewrite settles them all.
Each `drift` entry of a verdict carries the same parts and is checked the same way (7.6).
A question to the lead or to someone outside is not checked; one the owner asks with his words is recorded with whatever parts he gives.
With the decision model on, a question an agent asks the lead is read as one to the owner is (4.2): when it reads as his, whoever settles it in his place writes it up for him in three parts that pass the check above, what it was about, what was decided and what it means for him, so that he learns what was decided without him (7.2, 7.3).

An open question to the owner asked before this rule, without the five parts, is shown to him as it stands, with what it has; nothing asks for it to be rewritten.
One the owner asked himself, and one to the lead or outside, is refused.

The tool asks the owner no question of its own: at the takeover limit the batch waits for the lead, who cancels it, and only the owner raises `takeovers` (11.1).
A stop the engine cannot move by itself (a reached daily budget, a runner that cannot start, a refused push, a pull request its last visit left as it found it, a batch that used its tries) asks him nothing: it is a named wait (11.4) in `next`, in the board's state, and the watch reports it to whoever leads the board.
The repository names no language for the owner; the tool tells only English from the rest, by two short lists: words that are hardly ever a word of another language (`the`, `add`, `soon`), and English words that other languages also have or borrow (`to`, `on`, `it`, `fix`).
His words are English when at least one is from the first list, at least one in four is from either, and those are at least twice as many as the words with a letter outside a to z; so one `café` changes nothing. <!-- lawcheck-waive english-only -- the example word shows a letter outside a to z -->
What he quotes is left out when he wrote anything beside it; without words of his, English is assumed.

What waits on him beside the questions (an idea or a proposed requirement, a change above, a proposed pruning, a pull request to merge, a shown result) is told in the tool's own sentences around the lines written for him, each saying what the thing is, what changed and what each answer does.
For an owner whose words are not English, each sentence is told as the board's phrase for it in his language when the board holds one, written before this rule: a sentence is fixed English with places for its values (`A new idea, not agreed yet: {1}`, `It reaches {1} requirement(s)`, `If you say "{1}", it is dropped and the earlier text holds.`).
A thing is told all in phrases when every one of its sentences has one, and all in English otherwise; it is never held back for a phrase, and nothing asks for one.
Labels, card numbers and a runner's error stay out of the text: the question keeps them as `detail`, which `show Q<n>` prints as `for agents: …` and the engine's log shows.

A defect the tool files (a red test, a CI run that fails, a flaky check) carries its title as the owner's line, and nothing asks for another; a lead or the console may write a better one with `edit <card> --plain "…"`. A defect that lands in ideas gets its line with the other ideas that lack one (7.3).

The worker's, the reviewer's and the lead's briefs say how to write it and quote the owner's latest words of four words or more (`His words: "…"`, cut to 140 characters; words that did not come from an act through the board first), so the agent sees his language; with no such words the quote is left out.

Column of a card, derived:

| Column | When |
|---|---|
| `ideas` | not accepted |
| `ready` | accepted, in no open batch, not landed and not declared done. It is **blocked** while a card in `after` is not done or an open question names it in `blocks`. It is **unshaped** while it has no criterion and no probe |
| `doing` | in an open batch that has not landed |
| `checking` | landed or declared done, and something is still missing: a criterion, a probe, or a review the policy requires before the card counts |
| `done` | landed or declared done, and every criterion and probe is satisfied |
| `owner` | the owner's own task (`for: owner`), not done: proposed while not accepted, his once accepted |
| `agreed` | a requirement (below) that is accepted and not delivered |
| `delivered` | a requirement that is accepted, not changed since agreed, and whose own criteria are each proven on the target, an `[owner]` criterion by his tick (below), or one that only holds others with every agreed requirement under it delivered (below) |
| `parked` | marked deferred, or under a tag that is put away |
| `dropped` | marked so |

A **requirement** (`--kind requirement`) is something to agree on, never work for a worker: the tasks cut from it are (`add --under <requirement>.<n>`, 7.2).
It waits in `ideas` as an idea does; accepting it, by the same means that let a card into Ready (the owner's words, or a decision whose `accepts` matches it), puts it in `agreed` instead of Ready.
It is never in a batch: `dispatch` and `land --here` refuse it with `card 12 is a requirement: it is agreed, never worked; the cards cut from it are worked` and the move `add --under 12.<n>` (on a board that does not trace its work `add "<a task cut from it>" --from 12`); `done` refuses it (`it is delivered once each of its own criteria is proven on the target, an [owner] criterion by the owner's tick`, with the move `show 12`); no proposal of `next` holds it, so the engine never takes it.
A card that waits `after` a requirement waits until it is delivered; a delivered requirement counts as done in a tag.

Agreeing a requirement **pins its text**: the record keeps what it was agreed on, which is its title, its plain line, its criteria (with the check of each `[run]` one) and its document.
Any of them may change later (`edit 12 --title`, `--plain`, `--c`, `--doc`).
An agent's change to a requirement that has anything under it is a change above, and it waits as a proposal (below).
An agent's change to a requirement with nothing under it makes the requirement **changed since agreed**: its line says so, `show` prints `changed since agreed: its cards not started wait until the owner agrees it again (minions accept 12 --words "…")` and under it the difference, line by line (`- ` the agreed line, `+ ` the line now, each part as `title: …`, `for the owner: …`, `criterion: [run:fast] …` and the lines of the document after `document:`, 40 lines at most, then `minions show 12 --doc`), and the board state carries `changed` and `diff`.
While it is changed, every card cut from it that is not in a batch, landed or done is held (`blocked by: requirement 12, changed since agreed`): `dispatch` and `land --here` refuse it, as they refuse a card that waits for an answer.
A change of the agreed text marks no card, and nobody confirms one: whether the product meets the changed text is told by the requirement's own criteria alone (below, **A criterion whose text changed**).
`accept 12 --words "…"` on a changed requirement agrees it again: the text as it reads now becomes the agreed text and its held cards are free.
A requirement's new title reaches every card that names it by its title, at once and with nothing for anyone to agree: in a document, a plain line or a why, `<number> <title>` and the name of its exported file (`requirements export`, 7.2), written plain or as a link's address with its spaces as `%20` or escaped, become the new ones, and so does the text of a link to that file that is the bare title. Each such card stays as agreed and as proposed on as it was: its agreed text and a waiting change on it follow the same words. The edit that renames, the change it applies or the import that files it prints `the 2 cards that name requirement 12 by its title name it by the new one, and stay as agreed as they were: 14 15`. A rename that waits as a change reaches them once it is applied.
A change the owner makes himself (`edit 12 … --words "…"`) is agreed at once, and only that change: the parts he set (title, plain line, criteria or document) become agreed as he set them, while a change an agent made to another part still waits, shown with its difference, until he agrees it (`accept`).
His change still takes back the cut mark.
`next` shows a changed requirement (`requirement 12 changed since agreed: …`, the owner's move) and each `[run]` criterion of an agreed requirement whose text changed and on which no result is named yet (`the text of [run] 1 of requirement 12 changed, and "tax", named on its earlier text, proves it no longer: …`, `probe 12 --test "<test name>" --criterion 1`); the engine takes neither.

A **change above** is a change, made without the owner's words, to something that has requirements, cards or checks under it.
There are three kinds: an agent's edit of the agreed text of a requirement with anything under it; a pruning or the lift of one (`prune`, `prune lift`); a rule replaced by anyone, or ended by the session that leads the board (`decide --replaces`, `overturn`), whatever it reaches, a smaller reach included.
The tool records a change above as a proposal `C<n>`, and nothing of it holds: the earlier text, the branch as it stands and the rule as it reads hold until it is applied.
The proposal lists what it touches: `requirements under it: 2 (agreed)`, `cards in work under it: 3 (B2)`, `checks of those cards: card 3: [run] … · P1 of card 3`.
One line counts them: `C1 touches 1 requirement, 1 card in work and 2 checks; 2 other cards hang under it`.
It then lists its candidates, what it must account for, found with no model: every agreed requirement under a text that changes (`under a text that changes: 5 (partial refunds)`); the agreed requirements whose text names the same commands, settings or screens, read from words in backticks, flags, dotted setting keys and the word after the tool's name (`naming the same commands, settings or screens: 4 (refund.currency)`); the changes on their way to the same criterion, another proposed change to the same part of the same requirement or to the same rule (`changes on their way to the same criterion: C2 (…)`); and the owner's rules in force whose cards or tags stand on the requirement, one above it or a card under it (`rules of the owner that reach its cards or branch: D1 (…)`). With a decision model on, each of them, and the likeliest criteria it offers, gets one pick (4.2). Candidates and picks change no link and apply nothing; `show C1` repeats them and `--json` gives `candidates` (`under`, `named`, `changes`, `rules`).
A change that travels with cards looks up the candidates of each of its parts.
**Its account** says what happens to each candidate, and to each requirement or rule the decision model picked as anything but unrelated, with no number and no setting: changed, narrowed, retired, or untouched with why.
Its own parts answer what they change, narrow or retire (`D2 (…): changed: a part of C1 replaces it with D3`), and the order of two changes on their way answers each for the other (`untouched: C2 is written onto the text C1 leaves, and comes into force after it`).
The rest is answered by the one who drafted it, the session, the lead or the owner: `change account C1 4 5 D1 --as untouched --why "…"`, one reason for a group; `--as changed`, `narrowed` or `retired` only where another change does that to it (`, by C2`), and otherwise is refused (`nothing changes requirement 2: C1 answers it changed once a change does, as a part of C1 (edit 2 … --in C1) or as a change of its own; otherwise it is untouched, with why`); a name that is no candidate, and one its parts answer, are refused.
`show C1` lists the account (`its account: 2 candidates answered, 1 unanswered: …`, each candidate with its answer, or `unanswered · ` and where it was found), and `--json` gives `account`.
Nothing is agreed while a candidate stands unanswered: `change agree`, `change apply` and the acceptance of a requirement a change brings are refused (`C1 cannot be agreed while its account leaves 2 candidates unanswered: requirement 2, requirement 3; …`), and `next` says so.
A change filed with the owner's words while its account is open is held, not agreed (`C1 is not agreed yet: its account leaves 3 candidates unanswered (…); the owner's words it was filed with are kept, and they agree it in the write that answers the last one`): it waits on whoever drafted it, not on him, and the write that answers the last candidate agrees it with those words. A part that joins it without his words drops them, as it drops his yes.
`show C1` reads it back, with the difference it would make to a requirement's text; `list changes` lists those that wait. A change above, a change on its way that waits for his yes and a change that brings a new requirement each wait on him as **one item** under the name `C1`, which he answers with `C1: yes`, `C1: drop` or `C1: later`: what the product promises today (`today`, none for a new requirement), what it will promise (`will`), what else the change alters (`alters`, each other part, told as `It also changes 1 other promise and 1 rule of yours`), and the cards under it (`builds`, told as `The work that builds it: …`). A requirement a change brings is in that item and never an idea of its own; one at the two top levels of the tree that holds others is a new branch (`branches`, told as `It starts a new part of your requirements near the top, which only your words agree: …`), and only his words agree it, as every requirement; a pruning filed without his words is a proposal `X1` that waits the same way, answered `X1: yes` (`prune X1 --words "…"`) or `X1: drop` (`prune drop X1 --why "…" --words "…"`), and it prunes nothing until his words put it in force.
No change above is applied without the owner's words, a clearer wording of the same promise and a smaller reach of a rule included: each is one question to him with what it touches, applied on his yes (`change apply C1 --words "…"`).
A lift, and a change that only his words make on an accepted card or a rule, are always his; a pruning is his too, and holds only once his words put it in force.
A worker, a reviewer or the lead proposes and never applies.
The one who proposed it, the session or the owner drops it (`change drop C1 --why "…"`), and the earlier text holds.
An edit applies only to the text it was proposed on: when the requirement changed since, the apply is refused, so an old proposal never undoes a newer change.
The owner's own words make the same change at once, and the answer names what it touched (`the change touches …`).

A change of what a requirement promises may **travel with the cards that build it**: `edit 12 --add-c "…" --with 14` files a change of the agreed text of requirement 12, and `add "…" --kind requirement … --with 14` files a new requirement, each as a change `C<n>` with its cards (`--with` repeats).
Each card stands under the requirement, by the link it came from, and builds that change: `show 14` says `builds C1, on its way: …`, and its tense is `builds a change on its way`.
A card builds one change at a time; a card that has landed or is done, a requirement and a dropped card are refused.
Filed with the owner's words the change is agreed at once; filed without them it waits for his yes, `change agree C1 --words "…"` (for a new requirement, his acceptance of it, `accept 13 --words "…"`), and his list shows it as `C1`.
Until it comes into force the earlier text holds, and it is what reviewers, proofs and findings read: the requirement keeps its criteria and its proof, the cards of the change are not cards of the text in force, a finding that quotes the text on its way is refused (`its quote is in C1, a change on its way, not in the text in force`), and a new requirement on its way holds no text in force, so nothing breaks it.
It **comes into force** by itself, in the write that lands the last card that names a criterion it adds or rewords (a landing, or `done`), once each of those criteria is named by a landed card or is already met on the target. No hand marks that moment. A criterion a requirement takes over word for word from one the change retires into it is not added. A card with words of its own names no criterion, so it stands for every one of the requirement it came from, and in a change whose cards all have words of their own, for all the change brings; a card of the change that names none of these criteria holds nothing back.
A criterion no card names is met on the target by the tests named on it: on the requirement itself for a new one (`probe 13 --test "<test name>" --criterion 1`), and for a changed text by `probe 12 --test "<test name>" --criterion 3 --in C1`, with its number in the text the change leaves. When such a proof is the last thing the change waits for, the write of that proof brings it into force. `show C1` and the requirement's line name what is missing (`no card names the criterion "…" of requirement 12, and nothing proves it on the target yet`), with the moves that give it. `edit 12 --with 15`, with no text, puts card 15 into the change on its way.
A change that adds and rewords no criterion, one that only takes criteria away or changes a title, a plain line or a document, comes into force with the owner's yes, whatever its cards. Filed with his words, it waits until its account is answered.
The write that brings a change into force turns the text: the requirement reads the new text, agreed under the owner's yes, and the tests the cards of the change named on a criterion it brings stand on that criterion, in place of any the requirement had there; so do the tests named on it before. A requirement under it that its account answers keeps its agreement, and one it does not (a change agreed before accounts) is stale, as when a change is applied.
It is proven as a requirement is delivered: by each of its own criteria.
`change apply` is refused on a change that travels with cards, with when it comes into force.
While some of its cards have landed the requirement reads `being changed, 1 of 2 cards of C1 landed: the earlier text holds` (`a change on its way: C1, 0 of 2 cards landed` before), and a criterion of the text in force that the change changes or takes away does not read not met: `show` gives it as pending (`· being changed by C1, 1 of 2 cards landed: not read as not met until it comes into force`), and the release gate does not list it as no longer proven.
A revert of a landing that brought a card of a change in force takes the change out of force in the revert's own write: the earlier text, its agreement and its proof hold again, and `show C1` lists when it was in force; for a change not yet in force the count goes back by one, and the card returns to Ready with its change.
Dropping the last card drops the change only when none of its cards has landed (`C1 dropped with it: its last card 14 was dropped while none of its cards had landed`).
When some have landed, dropping a card still open is refused, and `change drop` too, unless the owner's words choose one of two ways the refusal names: narrow the promise to what landed, `drop 15 --why "…" --words "…" --narrow --replace-c "<each criterion as it reads with what landed>"` (also `--plain`, `--title`, `--doc`), which comes into force once the cards left have landed; or revert what landed, `drop 15 --why "…" --words "…" --revert`: the earlier text holds, the change never comes into force, and it drops in the write of the revert that takes out the last of what landed.

A change that travels with cards is a **set of parts**: the part it was filed with, then each part that joins it with `--in C1`.
A part brings a new requirement (`add "…" --kind requirement … --in C1`), changes or narrows the text of an agreed requirement (`edit 12 --replace-c "…" --in C1`), retires an agreed requirement (`retire 12 --in C1 [--into 13]… [--place 15:13]…`), replaces or ends a rule in force (`decide "…" --scope … --replaces D4 --in C1`, `overturn D4 --in C1`), or prunes (`prune 12 "…" --why "…" --in C1`).
A requirement takes one part of a change; the requirement a change was filed on takes no second part of it.
Each part is answered as `C1 takes a part: <what it does>; it holds nothing until C1 comes into force, and then all <n> of its parts turn in that one write`, and `show C1` lists them in order (`its 3 parts, which turn together in the write that brings it into force:`).
One yes agrees the whole change: `change agree C1 --words "…"` (`C1 agreed, all 3 of its parts with one yes: …`), or for a change filed on a new requirement the owner's acceptance of it; a new requirement brought as a part is agreed in the write of that yes (its acceptance names the change), never by words it was filed with.
A change he agreed takes another part only with his words, which agree the part too.
Until the change comes into force nothing of it holds: a requirement it brings holds no text in force, a requirement it changes or retires keeps its text and its proof (`to be retired by C1, replaced by requirement 13, …: its text holds until then`), a rule it brings holds nothing and ends nothing it replaces, and a pruning it brings prunes nothing, is not on his list of prunings that wait, and is refused to `prune X2 --words "…"` (`X2 is a part of C1: it comes into force with that change, … and never alone`).
So every other card reads the rules as written; the brief of a worker whose card builds the change shows them as they will be, under `Rules as your change will make them`.
The write that brings the change into force turns every part: each text, each retirement, each rule and each pruning. A retired requirement is dropped with the pointer `retired by C1, replaced by requirement 13`, stays in the record and points at the change (`show 12`: `retired by C1 on <day>, replaced by requirement 13: it promises nothing, nobody judges work against it, and it stays in the record with that change`). Retired with nothing in its place, `show 12` also lists the code that served only it, as a proposal to look through: its files and lines on the target as they stand, read as `impact 12 --lines` reads them, or `no line is left by it` when none is. The board removes nothing by itself, and showing it records nothing.
A revert of a landing that brought the change into force turns every part back in its own write; dropping the change drops the rules and prunings it brought with it.
**Several changes on their way to one requirement** keep their order and never overwrite each other.
Each change of a text holds the text it was written on.
A change of a criterion, the title, the line for the owner or the document that another change on its way also changes is refused unless it is written onto the text that one leaves, `--onto C1` on `edit 12 … --with 15` and `edit 12 … --in C2` (`C1 is on its way to requirement 12 and changes the criterion "[run:fast] …" too: a change on the same criterion is written onto the text C1 will leave, and comes into force after it; nothing is recorded`); two changes that only add criteria meet nothing.
A change written onto C1 comes into force after it, landed or not (`comes into force after C1`), and `show C1` names it (`written onto the text of requirement 12 it leaves: C2, which comes into force after it`).
Changes to different parts of the text come into force in either order: whenever a text of the requirement comes into force, or the owner edits it, every change still on its way to it is rewritten on the new text, keeping what it changed and nothing else, and `show C2` records each rewriting with its difference (`rewritten on the text in force of requirement 12, as C1 came into force first: …`).
A requirement a change retires takes no other change while that one is on its way.
When an earlier change is dropped, or taken out of force by a revert, a change written onto it is rewritten on the text in force when that goes cleanly.
When it does not, the change is **to be read again**: the answer and `show C2` say why (`on requirement 12, C1, which it was written onto, was dropped, and its text does not go cleanly onto the text it now stands on`), it does not come into force, its cards not started are held (`C2, to be read again: …`), a card in work is told under What came back in its brief, and `edit 12 … --in C2` writes it again on the text in force and frees them; a change the owner agreed is then agreed again with his words.
A revert that takes a change out of force keeps what a later change brought since, when that goes cleanly onto the earlier text; otherwise the requirement reads `to be read again: C1 was taken out of force, …` until the session writes what the product does now.
The brief of a card that builds a change of a text holds three texts under `Texts of the requirements your change changes`: the text in force, the changes on their way ahead of its own, and its own.
Retiring a requirement into others splits it (two or more in `--into`) or merges several into one (each retired into the same one).
A card still to land under the retired requirement, other than the change's own, needs a place under one that replaces it: with one requirement in `--into` every such card goes under it; otherwise `retire` is refused while one has no `--place` (`a split of requirement 12 into requirement 13 14 would leave card 15, still to land, under a requirement that promises nothing: …`), and so is `change agree`. The places are taken in the write that brings the change into force; a card done or landed stays with the retired requirement.
The tests named on a criterion of the retired requirement (a probe of that criterion, or the tests of a check named on it) go in the same write to the criterion of a requirement that replaces it and carries the criterion word for word; `retire` says which go where and which stay because nothing carries their criterion.

A requirement agreed under an earlier text of a requirement above it is **stale** where that text changed and nobody said what happens to it: the owner changed the text with his own words after the requirement under it was agreed. A change applied or come into force says it in its account, so a requirement under it that the account answers keeps its agreement (`answered in its account, so not stale: 5`). Taking every criterion off a holder (below) makes nothing stale.
A requirement that quotes a line its source no longer holds is stale too (`source`, 7.2).
A stale requirement is **suspended** until it is agreed again (`accept 13 --words "…"`), rewritten with his words, or pruned; when its source changed, until it quotes the newest copy again, is rewritten or pruned.
While suspended, no card is built toward it and no reviewer enforces it.
`show` says `stale: agreed under the earlier text of requirement 12; suspended: …`, and `requirements` gives it the stage `stale`.
Every card cut from it that is not in a batch, landed or done is held (`blocked by: requirement 13, stale: suspended until it is agreed again, rewritten or pruned`).
A branch pruning in force (`prune --branch`) holds the same way every card it reaches that is not in a batch, landed or done (`blocked by: requirement 12, pruned by X1`), until it is lifted or ends; a situation pruning holds nothing, and the cards it reaches carry its sentence in their briefs.
A worker's brief marks it where the card came from it, and says the card's own criteria are what the worker delivers.
A reviewer's brief lists it under `Suspended, not yours to enforce`, and a finding that names it as what the work breaks is refused.
`next` shows each stale requirement and each change that waits (`C1 waits: …`); the engine takes neither.

A requirement is **delivered** only on its own proof, never by a count of the cards cut from it.
It is delivered once each of its own criteria is proven on the target since that criterion was agreed to read as it does, or since the owner returned the requirement: a `[run]` criterion by its own test (below) green on the target, a `[see]` criterion by a look, an `[owner]` criterion by his tick, given after the criteria or the document last changed. Which cards were cut for it, and how many of them are done, changes nothing in that. A card finished with no commit of its own stands on work others brought: once a batch that was on the target at a look at it (or at a look or a tick at a requirement only such cards bring) is reverted, that look counts no more until somebody looks again. Work taken back does: after a revert of the landing of a card that names a criterion, only a proof given since the revert counts for it, and after the owner's return of such a card it reads not met until that card lands again, whatever its results say (`not met until card 14, which the owner returned, lands again`), and then counts only what was given to the new work. A returned card that is put away still waits for its landing; dropped, it leaves the criterion to a proof given after that; and a revert of the landing that mended it brings the wait back. A look at a card whose work was taken back counts again once it is given to the new work, after its landing or by the review of the batch that lands it. A run is told by the code it ran at, not by when it ended: one begun at code from before the revert, the new landing, or the landing that brought the criterion's text into force proves nothing here, and one at older code takes nothing from what a run at newer code proved. The text of the requirement is then no longer in force either (7.3). A card with words of its own counts here as naming every criterion of the requirement, and one that built a change of the text, only what the change brought: the earlier text keeps its proof. A look is a `see` of the requirement, or a look at a finished card that names the criterion (a `see` of the card, or a review that covers it), by someone who worked or declared done no card cut from the requirement; one given before the card's work was in counts from the moment that work went in. A change of the title, the line for the owner or the document ends no proof of a `[run]` or `[see]` criterion. A new requirement on its way is not delivered before its change comes into force.
A tick given to the requirement as a whole (`tick 12 --words "…"`) meets its `[owner]` criteria and no other; on a requirement with none it is refused. A requirement with no criterion at all that holds no other is never delivered, and its line says so.
A requirement with no criteria of its own that has an agreed requirement under it only **holds** them, as a branch of the tree does: it has nothing of its own to prove, and what is under it carries the proof. A requirement under it that is not agreed yet does not make it a holder and changes nothing.
It is delivered when every requirement under it that is agreed, and not pruned, put away or dropped, is delivered, whatever other cards were cut from it; it is not delivered while one of them is not, and not while nothing agreed stands under it.
Nobody ticks it: a tick on it is refused.
A requirement agreed under it later takes delivered away until that one is delivered too.
A requirement with criteria of its own that has an agreed requirement under it becomes a holder when the owner takes every criterion off on his words (`edit 12 --replace-c "" --words "…"`) and changes nothing else it agrees to: the requirements under it carry what the criteria said, so nothing under it is stale.
Its line says `by the requirements under it on <day> at <commit>` (the moment the last of them was delivered) and `holds 2 agreed requirements: 1 delivered`, and while it is agreed `delivered when every requirement under it is: waits for 13 14`; its `delivery` carries `by: under`.

The check that lands a card that brings a criterion's new text into force runs before the write that brings it in: it counts for that criterion when it ran at the commit that landed and lists every test named on it as passed, so no second run is needed.

A `[run]` criterion of a requirement is proven only by its **own test**: a probe attached to the requirement for that criterion, `probe 12 "<command>" --criterion 1`, whose command runs exactly the test or tests that stand for it, a single test file or a filtered test name, or the **names of its tests** in a check's run, `probe 12 --test "<test name>" [--test "<another>"] [--check <check>] --criterion 1`.
Named tests are tests of one configured check that reads the outcome of each test (`checks.<name>.outcomes`, 4): the check the criterion names, else the one given with `--check`, else the landing check; a check that reads no outcomes is refused, and so is another check than the one the criterion names. Naming them again replaces the names (`criterion.tests`, 3.4).
**A criterion whose text changed** starts again. Results and looks follow a criterion by its words: one whose words did not change keeps them, also under another number. When the agreed text of a `[run]` criterion changes, the results named on the earlier text (tests by name, tests by command, a measure over a scope) are set aside and prove nothing, and the criterion reads not met until a result is named on the new text: another one, or the same one with why it still covers it (`probe 12 --test "tax" --criterion 1 --why "<why>"`, in a report `"tests": {"14.1": [{"test": "tax", "why": "…"}]}`); the same one without the word is refused, and nothing is recorded. The same holds for a test a card named on the text of a change that was dropped or written again before it came into force: it stays with the words it was named on. A report whose card brings a criterion with results only on its earlier text is refused until it names one on the new text; when several open cards of one change bring that criterion, the last of them names it. `show` says so with both commands (`its text changed, and "tax", named on the earlier text, no longer proves it: …`), its line says `text changed, no result named on it yet: [run] 1`, and `next` gives the move. When the earlier words come back, the results named on them come back too. A look given to the earlier text of a `[see]` criterion does not count once the text is agreed anew, also when the earlier words come back.
They are settled from a run of that check on the target, after the moment its proof counts from (above), that speaks for all of them: a run of the whole check, or a run of chosen tests asked for each of them (`run <check> --test`, 7.5). A name meets a test the run records under that name, or one whose recorded name ends with it after ` > ` (a report's suite or class before the name); one run that lists every named test as passed proves the criterion, whatever the run's exit code says of other tests. Until one does, the last such run says how they went: one failed makes the criterion red, one the run does not list or lists as skipped leaves it not proven. `show` says which test and which run (`its tests "tax", "gone" of fast: "gone" not listed in R41 on the target at abc1234`, `… passed in R42 …`); its `delivery.tests` entry carries `named` (`check`, `tests`, `run`, `commit`, `verdict`: `green`, `red`, `unproven` or `unrun`, and `outcomes`, each named test with `passed`, `failed`, `skipped` or `missing`).
A requirement whose named tests proved it is **in force, not met** once a later run of their check on the target lists one of them as failed or does not list it: an older green run no longer keeps it delivered, a skipped one changes nothing. It reads so in `show` and `list cards` (`agreed: in force, not met: [run] 1: "tax" failed in R42 at abc1234`, `"tax" gone` for one the run does not list), in `requirements` (`requirement, in force, not met: …`); its `delivery` carries `notMet`, one entry per such criterion (`criterion`, `check`, `run`, `commit`, `tests` with each name and `failed` or `missing`), and so do the requirement rows of the board's state. The next run there that lists them all as passed delivers it again, with nothing done by hand. A criterion a change partly landed is changing does not read not met meanwhile (below), and the release gate still lists the requirement as no longer proven when its tip says so.
Naming tests checks one thing: the tool runs only those tests on the target at once, through the check's command for chosen tests (`checks.<name>.only`), and says how they went (`R41 on the target: its tests "tax" of fast passed in R41`); a check without that command runs nothing (`nothing runs now: check fast has no command for chosen tests (checks.fast.only): [run] 1 of requirement 12 waits for its next whole run`). When the whole suite runs (a check run on the target, a landing's run of its check, a gate), the criterion is settled from that run and nothing more is started for it. A criterion may have tests by command and named tests both; it is proven when both are.
A non-functional requirement holds over a **scope**: every read-only command, every module, every requirement that names a test. Its `[run]` criterion says the scope in words and is measured by one check, `probe 12 --every [--check <check>] --criterion 1`. The check reads outcomes (4), and each result a whole run of it lists is one item of the scope, under the name the check gives it. The scope need not be a branch of the tree.
Such a criterion is met when that run lists at least one item and every item passed; a failed or skipped item takes it back. A run of chosen tests says nothing of the scope. An item that joins the scope is measured by the next whole run. `show` and `requirements` say how many items meet it: `1 not met, 12 of 14 items meet it`, and in the tree `[run] 1: 12 of 14 items meet it` (`items` in JSON, with `criterion`, `met`, `all` and `check`); before the first whole run they say that none has listed its items yet.
A card in the scope names the criterion and says which items it is about, by the names the check gives them: `add --under 12.1 --about "show" --about "next"`. For that card the items stand as named tests do: it is done once they pass where a run of the check counts for it, however the rest of the scope stands, and a report on which one of them fails sends its batch back. A card that names no item is about every item. A defect whose failing test is an item of the scope is about that item. The items are in the title of the card and in the brief of its worker and its reviewer.
A report that puts a test on a measured criterion is refused, since no single test stands for it.
A green run of the whole suite says nothing about which test stands for the requirement, and may hold none, so it proves no such criterion; a command that is a configured check is refused (`the command is the check fast, which runs the whole suite: …`).
`--criterion` names the `[run]` criterion by its number; it may be left out when the requirement has one `[run]` criterion, or one without a test.
The tool runs the test once on the target and records it (`probe.add` with `criterion`), green or red, since the work may or may not be there yet: `P3 is the test of [run] 1 of requirement 12: red on the target now (R40)`; a test that can neither pass nor fail (another exit than 0 or 1) is refused.
A criterion may have several tests; it is proven when each of them is green on the target after the moment its proof counts from (above).
The test of an agreed requirement whose cards are done, or that has none, runs where a card's waiting probes run: after a landing once nothing else waits to land, on an engine pass that finds the record changed, and at the release gate (7.7); once the requirement is delivered its tests prove it and stand guard over nothing: no landing, gate or release runs them again (6.4).
Agreeing a requirement (`add`, `accept`, the owner's edit, an applied change) asks for the test of each `[run]` criterion that has none (`[run] 1 of requirement 12 has no test of its own: … minions probe 12 "<a command that runs only that test file or test name>" --criterion 1`); the lead or the worker who cuts it may attach it.
A probe on a requirement with no `[run]` criterion stays what it is on any card (6.4).
A requirement agreed before this rule (its agreement in the record carries no `tests: own`) keeps the earlier one for a `[run]` criterion with no test of its own: a green run of its check proves it, so a requirement delivered that way is not silently taken back, and its line says `proven by the whole suite only: [run] 1` until a test of its own is attached; agreeing it again puts it under this rule.
Cards with text of their own keep their own rule (6.3); a card that names criteria follows this one (6.1).
A change since agreed takes delivered away until it is agreed again.
Its line in `add`, `accept`, `show` (`requirement: agreed · …`), `list cards` and `board` gives, in this order: `changed since agreed` when it is; how it was delivered (`its own criteria proven on the target`); beside it, never instead, how many cards came from it, how many of them are done and how many have a proof the tool saw (a green run of a `[run]` criterion or a green probe): `2 cards came from it: 1 done, 1 with a proof the tool saw`, `nothing cut from it yet`, or `2 cards came from it, all done`; and, while it is agreed and not changed, what it still lacks: `its own criteria not proven on the target: 1 of 3 met (not met: 2, 3)`, `waits for the owner's tick: 2 of 3 met (his: 3)` when only his criteria are left (and only then does anything say it waits for him), or `no criterion of its own: nothing says when it is delivered`; last, `text changed, no result named on it yet: [run] 1` for one whose results stand on its earlier text, `no test of its own: [run] 1` for every other `[run]` criterion with no test of its own, and `proven by the whole suite only: [run] 1` for one of these still proven by a run of its check. `show` of an agreed requirement whose own criteria lack proof, with no card that brings its criteria open and no change on its way, adds the line `waits for …`, with the move that gives the proof: `waits for a test named on criterion 1 → minions probe 12 --test "<test name>" --criterion 1`, `waits for a run of fast that lists "totals" as passed on main → minions run fast`, a result named on the text as it reads now, a look, or `the owner, whose tick it waits for` when his tick is all it lacks. A card that waits behind the requirement says the same. A requirement under one with criteria of its own never holds it; one with no criteria of its own waits for the agreed requirements under it. A requirement with no criteria of its own that has an agreed change on its way never says `nothing cut from it yet`. While it is agreed, not changed and not delivered, it says `waits for 2`: 2 are the cards of that change that have not landed, and they hold the requirement.
`show` gives under `done when:` the test of each `[run]` criterion (`its test P3 green on the target at abc1234 (R41)`), or `no test of its own` with the command that attaches one; `requirements` adds `no test of its own: [run] 1` to the line of each requirement concerned.
`show` gives its own criteria under `done when:` with what proves each, then each one met or not (`met on the target: 1 of 2 · 1 met · 2 not met`; `met` on each entry of `evidence` in JSON). A criterion is met when its proof on the target since the text was agreed stands and its tests passed in their last run there; no card cut or landed later takes anything from that, and the requirement is delivered once each of them is met. A `[run]` criterion of a requirement nobody agreed yet is met only by a test of its own, never by a green run of the whole suite.
The board state carries `delivered_by` (`proof`, `under`), and for each card cut from it `earlier`.
`show` also gives its places: the files changed by the commits of the cards that delivered it, one a line under `places: <n> files, changed by the commits of cards <numbers>`, or `places: none yet`. A card's commits are those the record keeps for its landed batches: what the landing says each commit serves, else the last report that names commits; commits an earlier report named are replaced. A commit whose parent a shallow clone does not hold is unread. Only for a landing that kept no commits are they those whose subject starts with the card's number, or has it after a `; `. When git cannot read such a commit, or the history it reads by subjects, `show` says `places: unread, git could not read the commits of card <numbers>: <git's reason>`, lists what it could read under `places git could read:`, and never says `places: none yet`. `show --json` gives them as `places`, with `files` and `cards`, and `unread` and `unreadCards` when some are unread.
Its line in `show`, `list cards`, `board` and `requirements` says when and at which target commit it was delivered: `its own criteria proven on the target on 2026-12-11 at abc1234` (the moment the last of its own criteria was first proven: the commit of that green run, or the target's tip at that look or tick; for a moment recorded before the tool kept the tip, the last landing before it).
`show --json`, the board state's requirements and the nodes of `requirements --json` carry `delivery`: `by`, `delivered` (`day`, `at`, `commit`), `notMet` and `tests`, one entry per `[run]` criterion (`criterion`, `tests`, `proven`, `wholeSuiteOnly`).

A landing marks no delivered requirement to re-prove, and a record that carries such marks from before (`reprove` on `batch.land`) loads as if it did not: a delivered requirement stays delivered until the owner takes it back or its text changes.
The release gate reads the `[run]` criteria of every delivered requirement against the runs already at the tip, of their tests and of the checks whose runs list their named tests (a named test that failed there: `[run] 1: "tax" failed (R40)`), and, for a criterion agreed before tests of their own, of its checks; it runs none of them: `delivered requirements proven again at abc1234 by the runs of this gate: 12 14`; one whose test or check is red there is listed as no longer proven (`no longer proven at abc1234: 1, a test or check of their own red there`, then `12 · <title> · [run] 1: P3 red (R40)`); a requirement with work in the product that reads not proven so holds the release as built and not proven (7.3, `gate`).
It lists each agreed or delivered requirement with a `[run]` criterion that has no test of its own (`requirements with a [run] criterion that has no test of its own: 1 (…)`, then `12 · <title> · [run] 1`, with `· proven by the whole suite only: [run] 1` where that holds); the list holds nothing by itself. It runs nothing else for them: on a board of hundreds that is load nobody asked for.

Every card has a **place in the requirement tree**, which says which branch counts it (10.2).
A **top branch** is an agreed requirement, not dropped or put away, that hangs under no agreed requirement and holds at least one; every agreed requirement under it, at any depth, belongs to it, and to the branch right under the top that leads to it (a requirement reached by two ways belongs to the first top branch by number).
A requirement of the tree is its own place.
A requirement a hand placed under another requirement, in a record an older tool wrote, hangs under it as a requirement does by what it came from.
A card that came from requirements, directly or through the cards it came from, belongs to the nearest of them that is in the tree, and that requirement is **behind it**: the card is among its cards, so it counts in what the requirement has built and is proven again with it.
**One link puts a card behind a requirement**, the link it came from: filed with `--from`, or later by hand with `home <card> <requirement>` (7.2), which anybody runs, an agent too.
`home` takes only an agreed requirement of the tree with criteria of its own, not pruned, stale, put away or retired (dropped); it refuses one that only holds others or has no criteria, and one that is proposed, pruned, stale or retired, records nothing and names up to three requirements the card could stand under, nearest first (those under the one named, then those under each requirement above it): `requirement 1 only holds others: it has no criteria of its own: a card stands only under an agreed requirement of the tree with criteria of its own, not proposed, pruned, stale or retired; nothing is recorded`, then `do: put it under one of requirement 2 (invoices add up), requirement 3 (receipts come out), requirement 5 (doors open): minions home 6 2`.
A card that came from a requirement of the tree already is refused too (`card 7 came from requirement 3: it stands under it already; nothing is recorded`, with the `edit 7 --unfrom 3` that takes that link back first).
The record keeps who made each link; `home` marks the ones it made.
A card behind a requirement says its **tense**: it **restores a text in force** when it was put under the requirement after that text was built (each of its own criteria, as it reads now, had been proven on the target before), and otherwise it **builds a change on its way**.
**A card the tool files stands behind what the record says it is about**, with no person and no model: the card of a red run (7.7, 11.1) comes from every requirement or card whose `[run]` criterion names one of its failed tests (a recorded test meets a named one by its whole name, or by the part after the suite written before it, `s > tax`), counting only those that are agreed and not dropped, put away, pruned or stale; the card of a red probe comes from what each card the probe guards comes from, or from the requirement it guards itself; a finding that quotes a criterion it breaks (`"breaks": {"requirement": 3, …}` or `{"card": 41, "criterion": 2, …}`) comes from that requirement or card.
A failed test that no criterion names backs nothing, and the card of its run lists it (`1 failing test no requirement names: s > other`).
The items of a measured criterion (6.1) get no card each: a run of its check that is red files the one card of that check, under every requirement the check measures, and the card lists the items not met (`2 items of the scope of [run] 1 of requirement 12 (…) not met: show; next`).
**One card per red or gone test**: each failed test a criterion names gets a card of its own (a CI run files it on its second red run in a row, 11.1), behind every criterion that names it. Where a requirement's criterion names it, the card is a defect with no words of its own: it names those criteria and the failed test (`brings`, `red_test`), reads as they do (`invoices show the tax (criterion 1): the test "s > tax" fails`), and enters Ready as a defect under an agreed criterion does (6.2), unless intake is `closed`. Where only a card's own criterion names it, the tool titles it `Test "s > tax" fails in fast on main` (`… fails in the CI of next`), done when `[run:fast] the test "s > tax" passes in fast on main`, which names that test so its runs prove it. A named test that a whole run of the check no longer lists gets a card the same way (`… the test "tax" is gone`), but only when the target's last whole run of that check listed it and this run lists no fewer tests, so a run cut short files nothing for the tests it never reached.
While such a card is open, under either name of the test, the test is held by it. A defect an agent filed for it that still waits on the list of findings enters Ready when the result is red on the target, unless intake is `closed` (a CI run, on the second red run in a row). So a later red run files nothing more for it, as a check known red on the target keeps one defect (7.7); the card is filed again only once it is closed.
A check whose every failed test has a card of its own gets no card for itself, and the first such test card holds it as known red; one with a failed test nobody names, or with no failed test listed at all, keeps its own card beside them.
Any other card (most cards: a finding, a defect, a card filed from nothing) has no requirement behind it. The decision model may still place it:
with it on (4.2), the tool asks under which branch the card belongs as it files the card, through every way a card is filed, and records the place as sifted with its probability (`card.home`, 3.4), or no place when the model reads it as fitting none (`sifted, card 6: it belongs under requirement 2 (0.80), "invoices add up" (1,005 tokens; not proof: …)`).
A place the model gave, or one a hand set before `home` made the link, only says which branch counts the card; it is never a requirement behind it, and such a card reads `no requirement behind it` in `show`, in `list cards` (`6 · … · ready · no requirement behind it`) and in the state (`76 ready (… 4 with no requirement behind it)`). The model is not asked again about a card a hand placed.
A card with no place is counted on its own, as `no place yet`, after the top branches.
A place moves no card and holds nothing: it only says which branch counts the card; the link `home` makes is the card's origin, as `--from` is.
`show <card>` gives it while the tree has a branch: `place in the tree: requirement 3 (receipts come out), in the branch of 1 (money is right) · put under it by w2 · restores a text in force` (or `a requirement of the tree`, `it came from it, linked by lead · builds a change on its way`), `place in the tree: no requirement behind it · the decision model reads it under requirement 2 (invoices add up), in the branch of 1 (money is right) (0.80)` (or `· set by hand (w1) under …`), or `place in the tree: none yet (minions home 8 <requirement>)`; a requirement outside the tree is not sent to the model and reads `place in the tree: none, it is outside the tree (minions edit 8 --from <requirement> hangs it under one)`; a card in the JSON carries `home` (10.2).
`home --all` asks the model about every card with no place yet, for a board that turned it on after its cards were filed (7.2).

The **owner's own task** (`--for owner`) is work only he can do (only he reaches production) or an action an agent proposes to him.
It is never dispatched (`card 12 is the owner's own task: he does it himself, and nobody is sent to it`, with the move `tick 12 --words "…"`) and no proposal holds it, so the engine never takes it.
Filed with his words it is his at once.
An agent may file one without his words: it carries its plain line (6.1) and what it is about (its `why`, a card in `from` or `related`, or a reference), otherwise it is refused and nothing is recorded; it is then **proposed** and waits in the column `owner` until he takes it (`accept`) or drops it (`drop … --words`; dropping or putting away an owner's task is his, accepted or not).
It is a matter (below): only his words, or a rule of his own words that selects it, let it in.
The agent that filed a proposed task hands it back with `edit <card> --for agents` while nobody has taken it: the card leaves the column `owner`, waits as an idea until he takes it or drops it, and the lead's intake of the last day lists it as given back to the agents (10.2).
Only that agent may do it; another agent is refused and the refusal names who filed the task.
A task he ticked stays his, and once he has accepted it only his own words give it back (`edit <card> --for agents --words "…"`).
`tick 12 --words "…"` closes it: it records his acceptance when it was proposed, the tick of its `[owner]` criteria when it has any, and `card.done`; `done 12` closes it only with his words.
A card that waits `after` it is held until it is closed.
`owner` lists these under `what you do yourself:`, apart from the questions and the ideas, one line each with the cards it holds and the move (`take it: … accept 12 · not yours: … drop 12` while proposed, `when it is done: … tick 12` once his), and under it its plain line; `next` counts them in `on the owner` (`2 tasks of your own`); the board state carries them as `own`.

A card **needs** what a machine must reach to work it (`--needs <name>`, several; a name is one word of letters, digits, `.`, `-` and `_`): the test environment that only one virtual machine reaches.
What a machine reaches is said on that machine and kept in its own `local/reach.json` (`{ "reach": ["test-vm"] }`), never in the record, since a shared record is read on machines that reach different things: `reach <name>…` adds, `reach --drop <name>` removes, `reach` lists.
`dispatch` refuses a card whose needs this machine lacks (`this machine cannot reach test-vm: card 21 stays in Ready`, with the move `reach test-vm` for a machine that does), proposals keep cards with different needs apart, the engine skips such a proposal, `next` names what is missing (`card 21 stays in Ready: it needs test-vm, which this machine cannot reach → minions reach test-vm`; a batch that came back after this machine stopped reaching its need: `B4 came back: …; it waits for a machine that reaches test-vm`, a move the engine does not take), the engine's plan shows it waiting for `a machine that reaches test-vm`, and `show` marks each need this machine cannot reach.
Such a card does not hold its area: proposals set it apart before they keep one group per area, so the other cards of that area are still offered and dispatched.
`takeover` refuses a batch whose cards need what this machine does not reach, or hold a card no worker may carry (a requirement, the owner's own task), and the engine starts no worker again on such a batch; its plan shows that worker waiting for `a machine that reaches test-vm`.
A card in an open batch becomes a requirement or the owner's own task, changes what it needs, or changes where its result goes only after the batch is cancelled: `edit` refuses it with the `cancel` move.
`land --here` refuses a card whose needs this machine lacks, as `dispatch` does.
An agent does not file the owner's own task as done (`add --done`): only his words close it.

A `found` entry of a report (7.5) on a board with no requirement tree, and a finding of a verdict (7.6), carries `kind`, `for`, `needs`, `result` and `on` as a card does (a confirmed blocker of a debt review stays a defect); a value a card would refuse refuses the report, and nothing is recorded.
An owner's task found this way comes from the batch, which says what it is about, and is proposed.

A card says where its **result** goes (`--result`): `merge` (the default: the work lands on the target, 7.7), `show` (what was made is looked at by someone, and nothing is merged) or `record` (only what the report hands in is recorded: a document, an exhibit, a found card).
A batch never mixes them: `dispatch` refuses cards whose results differ, and proposals keep them apart.
`--on <branch>` names a branch a record reads (`--on` goes only with `record`; all cards of one batch name the same).
Changing where an accepted card's result goes, what it needs, or whether it is the owner's own task is the owner's, as changing its kind is.

A **matter** is work that does not change the product: the owner's own task, or work for an agent whose result is shown or recorded. A board with a product repository and a board without one file it the same way.
It has its own title, plain line, criteria and document, and names no requirement. `add`, `edit`, `home`, `accept --under`, a `found` entry and a finding of a verdict refuse one that does, in `from`, `related` or what it breaks (`card 6 is a matter, work that does not change the product (…), and names requirement 3: a matter names no requirement and stands outside the tree; nothing is recorded`). `--with` refuses a matter, since a change of a requirement travels only with cards that build it.
It has no place in the requirement tree, whatever card it came from: `requirements`, its export and the branches of the state leave it out, the decision model is not asked where it hangs, and `show` says `place in the tree: none, it is a matter: work that does not change the product stands outside the tree`.
It gives no requirement a line in a version's section of the changelog, also when it came from a card that builds one, and `release` names it neither in the release note nor among the cards that went out with the version.

A **card that changes the product** is a task, a defect or an idea that is no matter.
On a board that traces its work (6.2.1) it holds no text of its own. It names what it brings the code to: one or more criteria of requirements (`--under 12.3`, 7.2), which the card keeps as `brings`. A defect names the criterion it breaks, and the failing test (`red_test`) or the probe that shows it broken. It is done when every criterion it names is met: a `[run]` one by the tests that stand on the criterion of the requirement, named or by command, green for the card's work; one no test stands on keeps the card in Checking (`no test stands on it`), since a green run of the whole check proves it no more than it proves the requirement, except under a requirement agreed before tests of their own.
Its title, plain line, criteria and document are read from those requirements. The title is the requirement's with the numbers of the criteria (`Invoices add up (criterion 3)`). The criteria are the requirement's own, with the tests named on them, so one test proves the criterion on both.
The title of a defect ends in what shows it broken (`: the test "totals round" fails`, or `: broken` with a probe), and a failing test adds one criterion: that test passes.
A card that travels with a change of the requirement reads as that change leaves it. A card that names the requirement and no criterion takes the criteria the change brings. Until a change brings one it has none, and its title ends in `(no criterion yet)`.
When a requirement is edited, each criterion a card names is followed by its words, under whatever number it now stands. Once the work of a card is in (landed or declared done), the card keeps the text it was built to.
A card filed before this rule keeps its own text. So does a card on a board that does not trace its work.

A requirement marked as being about the form of the code (`form`; his words alone set the mark and take it off) gives no line in a version's section or in the release note, whether it was added, changed, fixed or retired. Its cards go out with the version as any other card does, and `release` names the requirements it left out, so he sees what the mark holds back.
Product work becomes a matter once its links to requirements are taken back in the same edit (`edit 7 --result record --unfrom 3`). When it went into Ready without the owner's words, that edit needs his words, or a rule of his that selects the matter.
6.2 says who lets a matter into work.
A matter from which something goes out to people or to another system holds that as its items, and they decide when it closes (6.8).
An agent on a matter gets no copy of the product: `dispatch`, by hand or by the engine, opens no branch and no worktree of a product repository for it. A T3 runner starts the agent of a matter, and of its review, in the project's own folder, with no worktree. It works in the board's folder; where that folder lies in a repository that does not carry the record, among the files of a product, it works in `.minions/matters/<card>`. What it writes there lies there at once, with no side copy and no commit. `show` and `record` are not attached with `land --here`.
The tool takes no change of the product from it: a report that carries `commits`, `landing_message`, `test_rewrites` or `probe_twins` is refused whole, with the command that files the change as a proposal to the tree, which waits for the owner.
A matter runs no check of the product, and its report meets its `[run]` criteria that no test stands on; a `[see]` criterion still waits for a look by someone else, and an `[owner]` one for his tick.

- **show.**
  Its report is refused when it hands in no exhibit that is a file where it was worked and no address in `links` (`B3 is shown, not merged, and its report gives nothing to look at`), and nothing is recorded.
  When it would land, the tool merges nothing, runs no landing check and answers `B3 shown: its work stays where it was done, to look at: <links>; nothing was merged into main · 21 checking`.
  Its cards wait in Checking until someone who is not their author looks (`see` by another, or a review of the batch that found no confirmed blocker about the card), and for the owner's tick where a criterion is his. Until the owner has looked, it stands on his list.
- **record.**
  Its report is refused when it holds no document, no exhibit and no found card.
  A card's entry in the report may carry `doc` (markdown, the same limits as 6.1), which the tool records as the card's document; a report of a batch with another result that carries one is refused.
  When it would land, the tool merges nothing, runs no landing check and answers `B3 recorded: nothing was merged into main · 21 checking` (`nothing lands` where the board has no repository).
- A show or a record stands on no pull request of another batch (7.7.1).
- The landing check does not run for either, and neither moves the target, whatever any check says.
  Reviews follow the card's class as for any batch (6.6): `before` holds the batch until a review of its branch passes; neither joins the review debt, since nothing of them reaches the target, so a `[see]` criterion of theirs needs a `see` or a review of the batch.

### 6.2 Acceptance: what lets a card into Ready

A card of kind `idea` is never accepted at `card.add`: it waits in `ideas` whatever the words, the intake or a decision say, and only `accept` lets it in. A requirement is agreed at `card.add` only by the owner's words: no decision and no intake agrees one an agent files (7.3, `accept`). A finding (below) is accepted only by rule 3, and only by a decision of the owner's own words. A matter (6.1) is accepted only by rule 1, or by rule 3 with a decision of the owner's own words: an open intake, a decision of the lead and the work it came from let none in. Any other card is accepted at `card.add` when one of these holds:

1. the owner filed it (`--words`);
2. its kind is `defect`, it names where it was found in work the owner asked for, and the tool saw it: it carries a probe that failed when it was registered.
   Where it was found is one of: `from` a review that has handed in its verdict; `from` a batch that holds an accepted card and has reported; `from` a red run of a configured check or of a probe on the target (that run is then what the tool saw, and no probe is needed); or `caused_by` a card that is accepted and has landed.
   The work must be work the owner let in himself: the card the defect is charged to (`caused_by`) was accepted under rule 1, 3 or 4 or by `accept`, not under this rule, and a defect charged to no card needs that of every card in the scope of the review or batch it comes `from`.
   So a defect found in the fix of a defect waits in `ideas`, however well it is shown: work the owner did not ask for makes no more work by itself.
   A red run of a configured check or of a probe on the target is exempt, because that is the owner's own guard failing.
   A defect that nobody could show with a failing command waits in `ideas` like any other proposal: a reviewer or a worker can always find one more thing, and only the owner decides whether it is worked;
3. a decision in force has an `accepts` selector that matches it (selectors: `kind:<k>`, `area:<a>`, `tag:<t>`, `by:<name or prefix*>`, `class:<c>`, `ref:<system>` (a card that carries a reference of that system, 6.7; `ref:<system>:<key>` names one), `from:remark` (a card filed from a remark on a pull request, 7.7.1 item 12), `from:review` (a card filed from a review's verdict: a reviewer's remark, 7.6), joined by spaces meaning "and");
4. intake is `open` and its kind is not `idea` or `requirement`.

Otherwise it waits in `ideas`.

A defect the session that leads the board files with `add --kind defect --under <requirement>.<n>`, under a criterion of a requirement the owner agreed, is accepted at `card.add` with no words of his, unless intake is `closed`: his agreement of the requirement is the authority, and the card stands under that criterion as one `accept --under` puts there.
The event carries `under`, and the replay takes the card in only while that requirement is agreed and holds that criterion.
The same defect filed by any agent of the board is a finding and waits like any other, and one filed under a requirement that is not agreed, that is put away or that is on its way waits in `ideas`; the answer says why (`7 breaks criterion 1 of requirement 3, and waits in Ideas: requirement 3 is proposed, not agreed`).
Filed with the owner's words, it goes in by them whoever files it, and the answer says so (`9 breaks criterion 1 of requirement 2, and is in ready: the owner's words took it in`).

A **finding** is every card that neither the owner's words nor the session that leads the board file: every card a worker, a reviewer or any other agent files, whatever it is about (a `found` entry of a report, 7.5; a finding of a verdict, 7.6, a blocker of a debt review included; an `add` in its own name), and every card filed from a remark on a pull request, whoever files it.
Only the owner's words and the session that leads the board make a card work.
A finding is not work unless the owner said so: no intake and no decision of the lead accepts it, it carries no release tag and no engine tag (the tags its filer names lose those, 6.5), it goes to the lead as no matter (11.5), and it does not reach the owner's list of what is his (7.3).
It waits in `ideas` on one list, `list findings`, which the owner reads at the release: `release` names them (7.10), and `accept` with his words takes one into Ready.
The lead's `accept` of a finding is refused with nothing recorded, except for a card filed from a remark on a pull request, and a finding whose named test (6.1) failed in a run of its check at the tip of the target: the target shows the fault itself, so the console takes it in without his words, as any other card it accepts.
A decision recorded with his words whose `accepts` selects a finding lets it into Ready as it is filed (`by:r* tag:release:0.6.0` lets in what reviewers find in the work of that release).
Its `by:` matches an agent of the board only under the name the engine or the tool gave it: the worker or reviewer of the report or verdict the tool files it from, or the agent the engine started (its environment) or whose checkout the call comes from. A name a caller gives itself with `--by` or `MINIONS_BY` is matched by no `by:` when it is not the name the tool gave that caller, or when the tool did not raise the caller and the name is one of its agents' (a name of the forms `w<n>`, `r<n>`, `B<n>`, `V<n>`, `A<n>`, `L<n>`, or of a worker or reviewer of the board); the card's event then carries `self_named`. So `--by r9` from a caller the tool did not raise as `r9` is matched by no `by:r*`, while a session beside the board keeps the name it files under (`by:jira-pass`).
For that selection the finding counts the release and engine tags of the work it was found in (the cards of its batch, or of the review's scope), and it keeps them when the rule lets it in; one no rule selects loses them as above.
The event of such a card names the rule (`let_in`), so a rule recorded later takes in no finding that waited before it.
The session that leads the board files no finding but a remark's card: what it files is the owner's work and its cuts.
A card filed from a remark on a pull request (7.7.1 item 12) is a finding whoever files it, since anyone who can comment there, a bot included, wrote it: it waits in `ideas` unless a decision of the owner's with `from:remark` selects it, or the session that leads the board accepts it. It is not on the list read at the release: `next` names it for the session (`2 cards in Ideas wait for the word of the session that leads the board or the owner's: 12 13`), the owner's list holds it (`12 · asked on a pull request · <title>: <plain line>`), and `show` says the session or his rule lets it in.
A session beside the board that a decision of the owner names, such as a pass over a tracker, files findings, and that decision lets them in by its `accepts` (`by:jira-pass ref:jira`).
The tool's own card for a check red on the target is no finding either: it is filed by rule 2 as before, one card per check.
A finding that breaks nothing written (`beyond`), or that says what is written is wrong (`argues`), is filed as a task, or as the kind its filer names.
It hangs under its branch: the requirement or card it argues with; else the requirement the entry names; else the requirements the work it was found in came from.
When a pruning in force reaches that branch, it is not filed: it is closed under the pruning and counted there (7.6).
Filed as a task or a defect, it arrives ready to decide: it carries the `[run]` or `[see]` criteria its filer wrote (a finding without one is refused, 7.6), and `accept` with the owner's words takes it into Ready with no further command, one that argues with a text included.
An agent files no requirement with `add`: `--kind requirement` from a worker or a reviewer is refused. What a worker finds that no requirement says is filed from its report as a proposed requirement (7.5), which waits on the list of findings; a finding of a verdict that is `beyond` or `argues`, or names the kind `requirement`, is filed as a task. Such a proposed requirement, or one filed by the session that leads the board, is what the rest of this paragraph is about.
It is no work and no question by itself: no lead is called on it, the owner is not asked, it carries no probe and no criterion of its own making, and it counts neither among the cards cut from the requirement it hangs under nor in a tag's progress.
Its branch counts it: `show <requirement or card>` gives `proposed under it: 2 proposals that findings left, no work until agreed: 31 34`, `show tag:<t>` the same for every proposal under the tag, and `--json` gives `proposed`.
A finding with the same title as an open proposal, or as a task or defect filed from such a finding and not accepted yet, compared without case and punctuation, or one that names it in `adds_to`, comes back to it instead of filing another.
It waits on the list of findings like any other; his `accept` agrees it as a requirement, and `drop` puts it away.
An idea with a plain line that is no finding is the owner's to accept or put away (`owner` lists it; `accept` and `drop` take his words). An idea about work he commissioned that is no finding (the session that leads the board filed it from a batch or from a review of one, or its `caused_by` or `from_cards` names an accepted card, 7.3) is the session's to decide, never a call's: `accept --note` takes it into Ready as the lead's decision, and `defer` or `drop --why` puts it away; no agent is raised on it, and `next` names it while it waits (`1 card in Ideas waits for the word of the session that leads the board or the owner's: 12`). An idea with no plain line is never offered to the session, since only his words take an idea in: `next` asks for its plain line (`1 idea in Ideas has no plain line, and only the owner's words take it in: give it one so that he can read it: 12 → edit 12 --plain "…"`), after which his list holds it.
Under `closed` intake rules 2 and 3 do not apply either.

A matter the session that leads the board filed stands on the owner's list, with `accept` and `drop` in his words. The lead's `accept` of it is refused and records nothing (`card 5 is a matter, work that does not change the product, filed by an agent: only the owner's yes, or a rule of his own words that selects it, takes it in`).
A rule of his recorded after the matter was filed does not take it in by itself. It lets the lead accept it, and the record names that rule.
A matter another agent filed is a finding too and waits on that list.

Acceptance is decided when the card is filed.
A later `edit` of its kind, `from` or `caused_by` does not accept it.

#### 6.2.1 No work without an agreed requirement behind it

A board traces its work from its `init` on: his words that make it are its answer to the board's first question (7.1), so no question is asked.
A board written before that traces its work once it has a requirement tree (a requirement that holds an agreed requirement under it), or once the owner started one from the goal (`trace start`, 7.1).
There a task or an idea goes into Ready only with an agreed requirement behind it: among the requirements it came from, the nearest through the cards between, one that can back work (agreed, with criteria of its own, in the tree, not a holder, not proposed, put away, pruned, stale or dropped), or a change on its way that it travels with (`--with`, 7.2).
The decision model's place is never backing.
The rules above still decide acceptance at `card.add`, but only for a card already backed. A card filed without the owner's words and not backed waits in `ideas`, whatever rule or intake it came with. Its filing line says so (`13 ideas, held: the owner's accept is refused until an agreed requirement stands behind it`), with what the decision model offers and the three ways to mend it (7.2, `accept`). With his words on the command line (`add --words`), the same card is refused instead, as `accept` refuses it, and nothing is recorded (7.2).
A card filed for a check red on the target is the one exception: it goes to work at once.
A defect is backed when it also names what it breaks (a criterion, a red test, or a probe), or when `accept --under <requirement>.<n>` names the criterion of a text in force it breaks.
When nothing written covers a fault, only the session leading the board brings the missing criterion or requirement, with the defect for the owner's one yes, and only when a person using the product would plausibly meet the fault (7.2, `accept`); otherwise the finding stays a proposal: no work and no question.
A defect that says a text is wrong is a proposed change to that text, never work.
Exempt is a matter (6.1): the owner's own task (`--for owner`) and a card whose result is shown or recorded (`--result show` or `record`).

Backing is read from the record each time it is needed, never stamped at the door, so the rule holds on every path into work.
`dispatch` (also `--here`, `--bring` and `--force`), the engine and the lead hold an accepted card in Ready or put away with one blocker, `no agreed requirement behind it`, while the door would refuse it; a requirement that is changed since agreed, stale or pruned holds it under its own name instead.
`land --here`, `done --note`, `add --done` and `carry` refuse such a card and record nothing (`card <n> is blocked by: no agreed requirement behind it: <act> is refused; nothing is recorded`), with the ways to mend it.
A card that comes back by `reopen`, `return`, `cancel` or `revert`, or that `requirements import` or a sync from a clone on an older tool brings with an acceptance, meets the same blocker until this board's tree backs it.
`edit --unfrom` that would take away the last link that backs an accepted card not done is refused, and names `home <card> <requirement>` to put its replacement first.
`accept <defect> --under <requirement>.<n>` on a defect accepted already records only what it breaks: a link, which takes nobody's words.
A card in work (in a batch, or carried) finishes as it is.
A fix for a check red on the target goes to work at once; once landed it stays in Checking until a requirement backs it.
With the decision model on, a card with a requirement behind it is also read against that requirement at `accept`, `dispatch` and the engine's hand-out (4.2): a card is a cut of its requirement, so one whose line for the owner or a criterion the model reads as promising beyond or against it, at `sift.beyond` or more, is refused by `accept` and held in Ready with the blocker `the decision model, which reads it beyond its requirement: …`, until an edit keeps it within (the edit asks again) or the change the requirement needs is brought with it for his one yes.
`owner` shows one line with how many accepted cards wait for a requirement (`<k> cards wait for a requirement before anyone works them: the lead puts each under one, in rank order`), and `next` lists them in rank order with the command that backs the first.

The engine's first start or round under this rule, on a board that traces its work, records `door.start` with the target's tip.
From then on, first-parent commits of the target that no batch brought (the side work of 9) read `not integrated` at each landing and at `gate`, which names them and the `land --here <card> --since <commit>` that adopts them; `land --here` takes only a card with a requirement behind it.
A requirement agreed before that moment is in force when every `[run]` criterion of its own names its tests, the newest run of their check on the target that lists them all passed them, and no accepted card cut from it is open; `show` says so (`first day: …`).
The others are listed for the lead a branch at a time, under the branch right below the top: `requirements --first-day [<branch>]`.
A listed requirement still backs work.

A board written before `init` began tracing its work, with no tree, enforces nothing until the owner answers its first question: once the board holds open work, `owner` shows it apart from what waits on him (`the board's first question, which holds nothing until you answer: …`), `next` says the board's work cannot be traced and how a tree is started, and the board's state says it in `trace`.
On such a board, `trace start --words "…"` starts the tree from the board's goal: a top requirement agreed by his words, under which the session proposes what the product already does for his yes, and from then on the rule holds.
`trace out --words "…"` takes the board out: it goes on as before, says so in `next`, and does not ask again; a board he took out stays out, also when a tree grows on it later.

A defect accepted under rule 2 and filed with no class is `routine`: the probe or the check that showed it decides whether it is fixed, so below `strict` its landing is not reviewed again (6.6).
It is `critical` when a card it is charged to is critical.
A finding that rule 2 would let in takes the same class, though it waits for the owner's `accept`: the class follows the work the defect is in, not who lets it in.

### 6.3 Criteria

A criterion is one line with a marker that says who or what proves it:

| Marker | Proved by | Satisfied when |
|---|---|---|
| `[run]`, `[run:<check>]` (aliases `[test]`, `[check]`) | an observed run | on a card, a run of that check (the landing check when none is named) with exit 0, `expect: pass`, on a clean tree, at the landing commit of the card or at a later commit of the target that contains it. A tree is clean when no tracked file has an uncommitted change; files git does not track do not count. A run with no commit proves nothing. When the criterion names its tests (below), a run of that check there that lists every one of them as passed, whatever its exit code. On a requirement, a green run on the target of its own test for that criterion, or a run listing its named tests as passed, never the whole suite's exit code (6.1) |
| `[see]` (aliases `[read]`, `[review]`) | judgement by someone who is not the author | a review whose scope contains the card's landing ended with no confirmed blocking finding about the card, or a `card.see` by someone other than the worker of its batch |
| `[owner]` | the owner | a `tick` |

A line with no marker reads as `[run]` when a landing check is configured and as `[see]` otherwise, and the tool says so (`read as:`).

`[owner]` is only for what needs the owner's eyes or his judgement.
What a check, a command or someone's look can observe is a `[run]` or a `[see]` criterion.
An `[owner]` criterion also says what he looks at and where.

`[run:<check>]` names a configured check.
On a card declared done with `done`, which has no landing commit, `[run]` is satisfied by a green run of that check on a clean tree at the tip of the target of the card's repository, made after the declaration.

A `[run]` criterion of a card, as of a requirement (6.1), may name the tests that prove it instead: `probe 30 --test "<test name>" [--test "<another>"] [--check <check>] [--criterion <n>]`, tests of a check that reads the outcome of each test; `--criterion` may be left out when the card has one `[run]` criterion, or one without tests.
Such a criterion is settled from the runs of its check that speak for all of its tests, where a run of the check would count for it (above): one there that lists every named test as passed proves it; until one does, the last one there says how they went, red when one failed, not proven when one is not listed or skipped; `show` says which test and which run (`its tests "pin" of fast passed in R52 at abc1234`).
One thing checked runs only the named tests, through the check's command for chosen tests (`checks.<name>.only`); a check without one runs nothing, and the criterion waits for its next whole run:
naming them runs them in the checkout of the card's open batch, or on the target once the card landed or was declared done, and nothing before it is built;
a report runs the named tests of its cards in the batch's checkout, unless a whole run of their check at the reported tip lists them already, and a named test that failed sends the batch back to its worker (`B5 back to you: the named tests of [run] 1 of card 30 fail: "pin" (R51)`, `batch.fail` of kind `tests`);
a landing settles them from its own run of their check when it ran one that lists them, else runs only them on the merged commit, and a named test that failed there sends the batch back the same way.
A criterion whose test is a command, or that names none, works as before.

An edit that changes the criteria, the title or the why of a card whose batch is open (one that has not landed) sends that batch back to its worker (`edit`, 7.2): the batch's brief lists each change under `What came back` (8.1), with the criteria, the title and the why as they read now. A changed text of a criterion a card names does this whichever write brought it, another batch's landing among them, and the brief gives the criteria as the worker was sent them beside them as they read now. A batch sent back while its landing is being checked does not land.
The report must answer each change: `"criteria"` for the criteria and `"wording"` for the title and the why, each saying how the work meets it now, and a report that leaves one out is refused with nothing recorded.
An edit that leaves the criteria, the title and the why as they were sends nothing back.
A card that names requirement criteria reads other criteria when an edit changes what it names (`edit 30 --under 12.4`), when the text of the requirement changes, and when it comes to build a change on its way or that change is written again or dropped. Each of these sends its open batch back the same way, for the criteria alone; a new title, plain line or document of the requirement sends nothing back.
When a change comes into force with the landing of its last card, a card in work outside the change keeps its batch.

### 6.4 Probes

A probe is one shell command that exits 1 while the thing its card describes is wrong.
Any other failure (another exit code, a timeout, a changed file, an error the probe does not catch) says the probe could not look: its setup broke, the code it runs lacks an option it needs, it was stopped.
Such a run is red wherever a probe must pass, but it shows no fault: registering a probe, showing a defect's fault before work (7.4), a twin's red run at its `at` and a reviewer's probe that confirms a finding (7.6) count only exit 1.
A probe written as a script exits 2 when its setup fails, so a fault it cannot reach is never taken for the fault it looks for.

- `probe <card> "<command>"` registers one.
  The tool runs it at once in the target checkout (or in the current checkout when the call runs inside a checkout of the card's repository) and requires exit 1.
  A probe that passes is refused: `the probe passes already: it shows nothing`.
  A probe that fails with another code is refused too: `the probe shows nothing (R12): it exits 2, not 1: a probe exits 1 to show its fault, and any other failure says it could not run`; filed with a card (`add --probe`, a `found` entry, a gate's defect), the card is filed without it and the answer says why.
  When the fix of the card is in already (a card reopened after it landed), `--at <commit>` runs the probe in a checkout of that commit, made for the run and removed after it, and requires exit 1 there; `probe.add` keeps the commit as `at`.
  Timeout 300 s.
- A probe of a checkout with a dev container runs in the dev container of that checkout, which `scripts/test.sh` of this repository finds and makes with the same code.
  - Working copies share one container only when the settings need nothing of a single checkout: every setting is one an image carries whole, and none is a setup command (`onCreateCommand`, `updateContentCommand`, `postCreateCommand`, `postStartCommand`, `postAttachCommand`, also one a base image or a feature brings), a port, or a value that names the checkout's folder. `lib/box-settings.mjs` is the one place that says so, and a setting it does not know keeps the containers apart. Then the main checkout and the copies that lie in one folder of their own share one container for each content of `.devcontainer`.
  - Every other working copy, a clone, and a copy in a folder that also holds the main checkout, the home folder or the temporary folder have a container of their own, brought up in their own folder with its setup.
  - Both start from the image named by the content, `minions-dev-box:<hash>`, built only when the machine has none. Settings the image cannot stand for (`initializeCommand`, `dockerComposeFile`, `runArgs`, a build that reads outside `.devcontainer`, a value that names the checkout, an unknown setting) bring the container up from the checkout's own settings.
  - The checkout, the board and the git folder are in it at the paths they have on the machine. A container that lacks one of them, or was made for an earlier content of the settings, is made again, never while a run or a process of its user is in it: then the probe does not run. Each run leaves a note of its own while it goes, so a container is kept for a run whoever the user of its processes is.
  - A build that gives no sign for five minutes is ended and tried once more, and ends after 30 minutes at the latest; a start, its setup commands included, ends after 10 minutes, or 30 when it builds from the checkout's own settings, and a wait for another run's build or start after 30. A build or a start ends with the run it is for. A container whose start failed or was cut off is removed and never entered. In each of these cases the probe reads as not run.
  - Each probe has a temporary folder, a home folder and a tag of its own there. What the image put into the home is copied into it; a folder of more than 5 MB is linked. When the probe ends or is stopped, the processes with that tag end with their children, and the folders, containers and images it made there go; what a run killed outright left ends with the next run.
- A probe that `add` files in a checkout with a dev container is recorded with no run, so filing starts no container, unless `probes.container` is off: then the probe runs at once, on the machine.
  Its first run goes through that container and must exit 1, as a probe filed with its run must.
  Dispatch makes that first run before any work, in the batch's checkout, and says in a line whether the probe passes or shows nothing.
  `probe <card>` with no command makes the first run of each such probe of the card.
  A first run that does not show the fault is refused by `probe <card>`, and the probe stays recorded.
- The worker of the open batch that holds the card cannot register a probe for it.
- `probe <card> --test "<test name>"…` registers no probe: it names the tests of a check that prove a `[run]` criterion of the card or requirement (6.1, 6.3), read from the check's runs. Nothing is hashed or run as a probe for it; the runs of its check settle it, at every gate that runs that check.
- A probe command names its files with the placeholder `{probes}` (`node {probes}/V2-k3f9a0qz/back-pin.mjs`), which the tool replaces with the record's `probes` directory on the machine that runs it.
  Those files are hashed (sha256) at registration.
  A file the command names there must exist at registration; a missing one is refused.
  Before every run the tool compares the hashes; a changed file makes the run `tampered`, which counts as red and names the file.
  A change made in place is listed as a change to what protects, for the review of the batch that made it and for the next debt review, until a review clears it or the owner says it is fine. A cleared change is registered as the file's text, so the next run reads it as unchanged; a change not yet judged stays `tampered`.
- A probe command that names a file of the board's folder by a path from its own folder (`.minions/probes/…`) runs from the board root, where that folder is: the folder is not in git, so no batch or target checkout has it.
  Every other probe runs in the checkout it is given, and a probe twin follows the same rule.
- A probe command that names the main checkout by its absolute path, outside `{probes}`, is refused on a card not yet landed.
  The refusal says to write the command against `{dir}`, the checkout the probe runs in: the main checkout gets the change only when the batch lands.
  A probe in a worker's report is not refused, since the report is already recorded: its card is filed without the probe, and the report says why.
- A probe command that names an existing file by its absolute path outside the board's folder and outside the checkout the probe runs in (a script in a temporary folder, a folder beside the checkout) is refused on any card: nothing records that file, so it can change unseen, and once its folder is emptied the probe fails at every run.
  The refusal says to write the file under the record's `probes` directory and name it as `{probes}/<its path there>`.
  A file in a folder on `PATH` (a tool such as `node` named by its full path) is taken.
  A probe in a worker's report is filed the same way as one that names the main checkout: its card without the probe, and the report says why.
- A probe command that runs a recording command of the tool (any command but the reads, such as `ask`, `add`, `decide` or `answer`) is refused unless that command names a board of its own with `--root` (or `--record`): a folder other than the probe's board, made for the run and removed when the run ends. Without one, the command writes to the board the probe belongs to, since the tool finds it from the folder the probe runs in; so does one that names that board.
  The refusal says to write the command against a board made for the run, with `--root <a new temporary folder>` on every command. A probe in a worker's report or a reviewer's finding is filed without it, and the report or the review says why; a probe twin refuses the report.
- A review keeps its probe files in `probes/V<n>-<writer>/`: its number, then the writer id of the clone that opened it, taken from the id of its `review.open` event.
  Two clones of a shared record can each open a review V2 before their records meet; their folders differ, so neither writes over the other's files.
  The reviewer brief names the folder.
- A card with a probe is satisfied on that probe when a run of it with exit 0 exists at the card's landing commit or a later commit of the target that contains it.
- A probe proves its own card and stands guard over nothing once that card is done: no landing, gate or release runs it again, it holds no card, and no command makes one standing. A probe a record made standing before loads the same way: it neither gates a landing nor holds a release.
  The probes of one landing run several at once, up to `land.parallel`, and are recorded in their order as if they ran one after another: each run with its output and exit, the first red the last one recorded, and no probe started after a red.
  A probe that cannot run beside others is marked with `probe exclusive <P> --why "…"` and runs alone; `--off` takes the mark away.
- `probe retire <P> --why "…"` takes one off guard. It needs no words: a probe of a done card guards nothing.
  An option of a question to him can carry the retirement as its act (`--act "<n> retire <P>…"`); picking it retires the probes it names, with the words of his answer.
- `probe move <P> <new path>` points a probe at its script's new file. The new path lies below `{probes}`, with or without that prefix, and holds only letters, digits, dots, dashes, underscores and slashes. The file there must hold the text the probe was recorded with. Then the command names the new path, the probe keeps its number and its card, and the record holds `probe.move` and no retirement. No owner's words are needed. A probe that names more than one file is refused. So are a missing file, a path outside the folder, the path the probe already names, and a file with other text: a changed check goes through `probe retire` with the owner's words, and its new file is registered as a new probe.
- A probe of a card of the batch is replaced by that card's worker, when it is faulty or cannot pass as written (below), in its report, under `probe_twins`: `{"replaces": "P7", "cmd": "node {probes}/B3/<file>", "files": ["<path of each file, outside the checkout>"], "at": "<a commit before the fix P7 guards>", "why": "…"}`.
  The tool copies each file into `probes/B<n>/` (the batch's first number), runs the twin in a checkout of `at` made for the run and removed after it, where it must exit 1, and in the batch's worktree, where it must pass; otherwise the report is refused.  It refuses a probe that is not on guard on a card of the batch (a probe guards nothing once its card is done, so only a probe of the batch's own cards is replaced), one of a card of the batch that the report does not hand in as done, one named twice, a file that does not exist, an `at` that is no commit, a command that names a file under `{probes}` that is not there, a command that names the board's folder by its absolute path, and a command that names an existing file by its absolute path outside the board's folder and outside the batch's worktree (give it under `files` and name it as `{probes}/B<n>/<its file name>`).
  At the landing the replaced probe does not run and the twin runs in its place, on `M`; red, the batch goes back (`the twin of P7 fails after the merge`).
  When the batch lands the twin is registered on the card the old probe guards, with its red run, `at` and its green run at the landing, and the old probe is retired by the batch's worker: `replaced by its twin P12 in B3: <why>`; the answer says `P7 retired: its twin P12 guards card 41 now`.
  A later report of the batch keeps each replacement an earlier one named, until a report names its probe again or withdraws it under `withdraw_twins` (a list of probe labels, `["P7"]`): the withdrawn probe stays as it was, and the landing does not retire it. A replacement of a card's own probe is kept only while the later report hands that card in as done.
  After each report the tool prints every twin the batch holds, the ones an earlier report named marked as kept, and the ones it withdraws; the worker's brief lists the twins the batch holds too.
  A probe of the batch's cards that turns red and is not named there still sends the batch back.
  The retired probe is a change to what protects (9); every review of the batch lists the replacement to judge (8.2).
  Such a batch waits for a review before it lands, whatever the class of its cards and the mode of the board.
- A probe of a card of the batch itself must pass.
  Its worker may replace it the same way, under `probe_twins`, only when the probe is faulty or cannot pass as written, and only with one that guards the same act, never less.
  A check that would guard less, or retiring one with nothing in its place, is the owner's.
  Such a batch needs a review before it lands, whatever the class of its cards and the mode of the board, because the worker chooses the check its own work is judged by.
  The approval holds for the replacement the reviewer saw: one whose command, files or `at` changed since waits for a review again (7.6).
  The replaced probe runs neither at the report nor at the landing; the twin runs in its place.
  A batch whose result is `show` or `record` registers the twin of its own card's probe when it is settled.
- A batch that only replaces a probe of its own card may have no commit.
  It is reported, reviewed and landed like any other: the checks and the twin run on the target, the target does not move, and the answer says `B3 brought no commit of its own`.
  Its branch, or the checkout it is worked in, may have moved forward over the work of other batches; its review leaves those commits out, and `revert` undoes it in the record only (7.7).
  A commit on the target counts as another batch's only when the record shows it: a landing or a revert of that batch brought it, or its subject names a card of that batch and the batch has landed.
  Every other commit since the batch's base counts as its own work, whatever its subject says, except one that changes only the record: work in place, or merged before the report, is on the target too.
- A recorded revert of a batch (`batch.revert`, 7.7) undoes each twin that batch registered and that retired the probe it replaced: the twin leaves guard and the probe is on guard again, unless the batch that registered that probe is reverted too.
  The answer says `P1 guards card 1 again: its twin P2 is retired`; the record holds `probe.unretire` for P1 and `probe.retire` for P2.
  A twin that did not retire the probe it replaced stays on guard, and the answer says so: `P2 stays on guard: the probe it replaced was retired without it`.
  A revert that waits for its pull request changes no probe until it is recorded (7.7.1, item 7).
  A revert runs no probe it brings back: each guards a card that is done, and a probe stands guard over nothing once its card is done.
  A revert files no defect for a probe it brings back; a landing or an interval run that finds the probe red names that card instead of a landing made while the probe was off guard.
- `add … --probe "<command>"` files a card and registers its probe in one call. A defect that names the criterion it breaks needs this probe or a failing test (`--test`, 7.2).
  In a checkout with a dev container the probe is filed without its run (6.4), unless `probes.container` is off.
  Finders of defects (testers, reviewers) are expected to file that way.

### 6.5 Tags

A tag exists when a card carries it or when it has a title, criteria or a state of its own.
A card can carry any number of the tags that exist, several of one family included: the tool sets no limit of one `release:` tag per card.

A tag is `<name>` or `<family>:<name>`, such as `ux`, `release:0.3.0`, `epic:plan` or `client:jb`.
Families are free.
A family is one word of letters, digits, dots, dashes and underscores that starts with a letter, and is recorded in lower case; the name is everything after the first colon, with its case kept.
A tag with an empty family or an empty name is refused, and nothing is recorded.
`tag:` in front of a tag is the prefix that says a tag follows, never a family: it is taken off wherever a tag is given.
Every command, list of cards, report and file that gives a tag follows these rules.
A tag the record holds already is also found as it is written there, so a tag filed before families existed keeps working.

A new tag is the console's (4.1).
`add`, bulk `add`, `edit` and the `found` entries of a report refuse a tag that the board does not have yet unless the session that leads the board makes the call, or the call carries his words.
The refusal lists the tags that exist, grouped by family when any has one (`the tags that exist, by family: release (release:0.3.0) · no family (ux)`), and says to use one of them or none.
A refused list or report records nothing.
A new tag starts with the card that carries it and needs no title or criteria.
The tags the tool sets itself, `blocker` (7.6) and `flaky` (7.5), need nobody's words.

- `tag <tag> [--title "…"] [--c "<criterion>"]… --words "…"` gives a tag the owner cares about as a whole a title and criteria of its own.
  While it is not closed it has a progress line in the digest, and the owner closes it (`tag <tag> --close --words "…"`) or reopens it (`--reopen`).
  Agents can do neither.
  Closing a tag while one of its cards, its own or one of a tag under it at any depth, is neither done nor dropped is refused, naming each such card with its tags in the branch, and nothing is recorded.
  Closing ends every rule scoped to the tag or to a tag under it, and every rule that lasts until it: the close lists them, each with the command that moves it to an area (`decide "<its text>" --scope area:<area> --replaces D<n> --words "…"`), which keeps it reaching briefs after the release.
  Reopening the tag brings its rules back.
  A card cannot be filed into a closed tag, or into a tag under one.
  `add`, bulk `add`, `edit` and the `found` entries of a report refuse it and record nothing; the refusal names the tag to reopen.
  Other moves that would put unfinished work under a closed tag are refused too.
  `tag <tag> --parent <parent>` is refused while a card of `<tag>`, or of a tag under it, is neither done nor dropped.
  `reopen` of a dropped card and `return` of a done card are refused while the card carries a closed tag or a tag under one.
  A release is a tag of the family `release` with criteria.
- `tag <tag> --park [--why "…"]` puts the whole tag away: its cards that are not done show as parked and nobody works them.
  `--unpark` brings it back.
- `tag <tag>` with nothing else prints what `show <tag>` prints (7.3).
  `tag` alone lists the tags that have a title, criteria or a state of their own.
  The commands that earlier versions had for this are refused with the command to run in their place, and record nothing.
- A tag's own `[owner]` criterion is its closing question, and it comes only when its cards are: while a card of the tag that is not dropped has neither landed nor been declared done, the criterion is listed neither for the owner nor for whoever leads the board (7.3).
  `gate` still counts it under `ticks`.
  He may tick it earlier on his own (`tick <tag>`).
- `tag <tag> --parent <parent> --words "…"` puts a tag under another, and `tag <tag> --unparent --words "…"` takes it out of the tree.
  A tag has at most one parent, which it records itself: a parent is never read from a tag's name, so `release:2.2.0` may hold `feature:x`, `bugfixes:2.2.0` and `refactor-cache`, and `feature:x` may hold `ecom-template:1.0.0`, at any depth.
  A parent is set, changed or taken away by the session that leads the board, as a new tag is; a parent the board does not have yet starts with the same call.
  A tag that would become its own ancestor is refused with the path that would close the loop, and nothing is recorded.
  When two copies of the record each set one half of a loop and meet, the half that comes later in the record's order is not taken, on every copy alike, and the tag's history, the board's activity feed and `filed` say so.
  A card still carries any number of tags; its tags are the ones it names, and a tag's parents are not added to it.
  The cards of a tag are those that carry it or a tag under it, at any depth, so moving a tag under another release is one change: the tag's progress in the digest and the cards `show <tag>` and `list tags` count, `tag:<t>` in a card list and `list cards --tag <t>`, its closing question, closing it, putting it away, a question or an item put off until it (`--not-before`, `later --until`) and `gate --tag` all read the cards of the tags under it too, each card once.
  A rule scoped to a tag reaches the briefs of the cards of the tag, so also those of the tags under it, at any depth, and never those of a sibling (7.4 `decide`); it reaches nobody while the tag or a tag above it is closed.
  A record without parents reads as before.
- A decision can be scoped to a tag (`--scope tag:<t>`): it reaches every brief that holds a card of the tag or of a tag under it.
- A card can be filed as already done, as a register entry: `add "<title>" --done [--note "…"] --tag <t>`, and on a board that traces its work `add --under <requirement>.<n> --done`.
- `list tags [--family <f>]` shows the tags by family (7.3).

### 6.6 Review policy

| Mode | routine | standard | critical |
|---|---|---|---|
| `fast` | none | none | before |
| `balanced` | none | checkpoint | before |
| `strict` | checkpoint | before | before |

- `before`: the batch does not land until a review of it has ended with no confirmed blocking finding, or every blocking finding had a probe and every probe now passes.
- `checkpoint`: the batch lands at once and joins the **review debt**.
  A debt review (7.6) pays the debt.
  It starts when the debt passes a threshold the owner set (`checkpoint.cards`, `checkpoint.lines`, 4), or, with none set, as on a fresh board, at the release: once no Ready card in the engine's tags can start while a batch is open and every open batch waits on the owner or on the debt, or once a Ready card waits behind a card the debt holds; with no batch open it starts none, and the release's gate asks for the review.
  A card whose `[see]` criterion has waited longer than `checkpoint.look`, when it is set, starts one as well, whatever the count; until then `show` says it waits for `the review of the debt, which comes at the release`.
- `none`: no review.
  A `[see]` criterion on such a card still needs a `card.see` or a review, so a landed batch that holds an unsatisfied `[see]` criterion is in the debt too.

Every other card in Checking that waits for a look is in the debt by itself, whatever its batch: one finished by hand (`done`), one whose batch was cancelled, one whose batch an earlier review covered without giving the look, and one whose result is only recorded (6.1).
A card whose result is shown is left out: its look removes the branch it is kept on, so it stays with whoever it is shown to.
It counts as one card and no lines, its age runs from when it was finished, and the next debt review of its repository (and area) takes it.
A card that a confirmed blocking finding is about waits for the card filed for that finding instead (7.6, rule 8); when that card is dropped, the next debt review takes it.

A batch takes the strictest requirement among its cards.
While the debt of an area is over twice a threshold, no new batch is proposed or dispatched in that area.

### 6.7 References to things outside

A card can say which things outside the board it is about: a ticket of a tracker, a meeting, a mail.
A reference is a name and a key, `<system>:<key>`, such as `jira:ABC-12` or `meet:2026-12-01-planning`.
The tool never contacts the system (1.1): it records the reference, answers what the board holds for it, and keeps nothing else about the thing outside.

- The system is one word that starts with a letter (letters, digits, `.`, `-`, `_`), recorded in lower case; the key is everything after the first `:`, spaces at its ends set aside.
  A reference with no system or no key is refused, and the call records nothing.
- A card carries any number of references, and one reference is carried by any number of cards: one ticket gives many cards, and one card can come from several tickets.
- `add --ref`, the key `refs` (or `ref`) of a card in a list and of a `found` entry of a report (7.5), set them at filing.
  `edit <card> --ref …` adds references to the card's list and keeps the others; `edit <card> --unref …` takes one away; `edit <card> --replace-ref …` sets the whole list, and `--replace-ref ""` empties it. `--ref ""` is refused while the card holds references, and the refusal names the flags that do it.
  A reference is not a gate: changing one needs nobody's words, and the worker of the card's open batch still does not edit its cards (7.2).
- Where the whole of one thing outside stands, from the cards that carry it, dropped cards set aside: `nothing accepted` while none of them is accepted, `all done` when every one is done, `in work` otherwise; `all dropped` when only dropped cards carry it, `no card carries it` when none does.
- A pass that feeds the board from outside (a schedule of the owner's, 1.1) asks the board before it files: `filed --ref` (7.3) names the cards already filed for a reference, in any column, dropped included.
  `add --once` refuses a card that has the same title (6.1's comparison of titles) and shares a reference with a card in any column, dropped and done included; a list that holds one such card, or two such cards, files nothing.
- A card goes out under one reference.
  With one reference, it is that one.
  With several, `--out` of `add` or `edit` (the key `out` of a card in a list) names one of them; naming any other is refused, and a choice that is no longer among the card's references counts for nothing.
  Once any card that is not dropped carries a reference, the cards in `ready` and `doing` whose result is merged and that would go out under none, or under one of two or more with none chosen, are one item for the owner in `owner`, `next`, the session start and `board --json`.
  The item stops no work.
- A question holds references as it holds cards: `ask --blocks <system>:<key>` holds every card that carries the reference, those that come to carry it later included, until it is answered.
- A held card is neither started nor merged; a result that is only shown or recorded is not a merge.
  A batch with a card that an open question holds does not land: `land` and the automatic landing refuse and name the question, and with `deliver pr` the tool makes no check for a pull request.
  A batch that stands on a held one (7.7.1, item 8) is held with it.
  Work the remote target holds already is recorded as landed.

### 6.8 What is owed outside

When cards move, a system outside may owe a change that the tool does not make (1.1): a ticket moved to In Progress, closed, opened again.
The owner's table says when such a change is owed and in what words; the board records it as a duty and keeps it until a caller that has access to that system marks it.

- A line of the table names a system, a moment and a text: `owed <system> <moment> "<text>" --words "…"`.
  The moments: `enter:<column>`, the first card that carries a reference enters the column while none of its cards was in it; `leave:<column>`, the last one leaves it; `done`, every card that carries it is done, dropped cards set aside (the stand `all done` of 6.7); `back`, a card that carries it goes back, by `return` or by a `revert` of its batch.
  A system has one line for each moment; setting it again replaces the text, `--off` takes it off.
  In the text `{ref}`, `{key}` and `{system}` are replaced with the reference, its key and its system.
  The table is a protection: every change of it needs the owner's words (4.1).
  `owed` alone prints it.
- After every command that records something, after every act through the board and at every pass of the engine, the tool compares where each reference of a system in the table stands, the columns its cards occupy and whether all of them are done, with where it stood at the last comparison, and and works out what the system should be in now.
  A reference holds one open duty at most, never a queue: when a moment comes, its duty replaces the open one, which the tool closes as skipped; a duty with the same text as the open one is not recorded again.
  When several moments come at once, `done` wins over `back`, `back` over `enter:`, `enter:` over `leave:`, and of two columns the further one (`ideas`, `ready`, `doing`, `checking`, `done`).
  A line for entering or leaving a column owes nothing while cards still stand in a further column that has an `enter:` line.
  An open duty of a `done` line is withdrawn when the cards are no longer all done.
  A change of which cards carry a reference (`edit --ref`) records no duty: the tool only notes where the reference stands afterwards, and withdraws the open duty of a `done` line when the cards are no longer all done, as for any other change.
  A line owes again only after its state was left and reached again: a reference whose cards go back to `ready` and enter `doing` again owes the move again, once its earlier duty is closed or replaced.
  A reference that no card carries any more owes nothing for leaving.
- A new line does not reach back: a reference that stands in the line's state when it is set owes nothing until it leaves that state and reaches it again, and the command names those references.
  A reference filed later starts from nothing, so its first card entering a column is that column's moment.
- `duties [--all]` lists the open duties, the oldest first, one line each: `O3 jira:ABC-12: "Move ABC-12 to In Progress" · the first card entered doing · since <time> · cards 12 14`; `--all` adds the closed ones with who closed them.
  `duty done <n> --note "<what was done outside>"` and `duty skip <n> --why "…"` close one; anybody may, with no words, since the one who has access does it.
  The tool closes a duty by itself only to replace or withdraw it, as above, and never contacts the system.
  An open duty stays open when its line is taken off.
- An open duty of the table never waits on the owner: `next`, `owner`, the session start and `board --json` show the duties apart from what waits on him (7.3, 10.2, 10.3, 12).

**What goes out from a matter.** A matter (6.1) from which something goes out, such as a message, a comment or a post, holds one item for each thing. An item is a duty too, with a number of the same kind (`O3`), and the tool sends none of them.

- `duty add <matter> "<the exact text>" --place "<where it goes>" --to "<whom it goes to>"` files one, and anybody may, when they find one is needed. The text is kept as given, with every line and space of it; `-` reads it from standard input.
  An item on a card that changes the product, or on a requirement, is refused with nothing recorded, and so is one on a matter that is done or dropped. An edit that would turn a matter with items into product work is refused.
- An item is in one stage: it waits for the owner's yes; it is agreed and not out; or it is out, with when and where.
- `duty agree <n> --read <mark> --words "…"` records his yes, and nothing else does: an item filed or changed with his words waits all the same.
  The mark stands for the text, the place and whom it goes to, as `show O<n>` and `duties` give it. A missing mark, and one of an earlier text, is refused, and the refusal prints the item as it reads now.
- `duty edit <n> ["<the new text>"] [--place "…"] [--to "…"]` changes an item that is not out. Any change takes his yes back. An edit that changes nothing records nothing.
- `duty done <n> --where "<its link or place>" [--at "<yyyy-mm-dd hh:mm>"]` records an agreed item as out, by whoever sent it, or by an agent the owner told that he sent it himself. Without `--at` it went out now. An item that waits for his yes is refused.
- `duty skip <n> --why "…" [--read <mark>]` turns an item down or gives it up, and it is no item of the matter any more. Once he agreed it, that takes his words. With `--read` it is refused when the item reads otherwise than the mark says.
- The hub gives the items of every board of the machine in one list, `release`, and takes his yes or no to each (10.1.1).
- An act on an item that another process changed since it was read is refused.
- A matter with items closes by itself in the write that leaves all of them out, one or more, whatever its criteria and its batch still wait for. That is the write that records the last one as out, or that turns down the last one left beside those out.
  It never closes before: its report and its criteria leave it in `checking`, and `done` and the tick that closes the owner's own task are refused while an item is still to go out.
  When every item was turned down nothing went out, and the matter closes as any other does. One he sent back (`return`) is open again; what went out before does not close it.
- The items of a dropped matter are listed nowhere and cannot be agreed.
- `duties` lists the items still to go out beside the duties, each with its stage and the command that moves it. `next` and `owner` print them in a block of their own (`to go out: 1 item for the owner's yes, 1 agreed, for a caller with access to the place`), and `show <matter>` prints all of them.
