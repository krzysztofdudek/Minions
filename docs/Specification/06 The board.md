## 6. The board

### 6.1 Cards

Fields: `title`, `why`, `plain`, `criteria`, `class` (`routine`, `standard`, `critical`; default `standard`), `difficulty` (`mechanical`, `ordinary`, `hard`, `hardest`; default `ordinary`; how hard the work is, which chooses the agent to start (11.2), while `class` is the risk, which chooses the review), `kind` (`task`, `defect`, `idea`, `requirement`; default `task`), `area` (free text, the territory key), `tags` (any number, several of one family included; their form is in 6.5), `after` (cards that must be done first), `caused_by` (cards whose work caused this defect), `from` (the decision, review, batch, run or question it comes from), `from_cards` (the cards it came from: an analysis from the idea it analyses, a task from a meeting item), `related` (cards linked with no direction: an issue from a meeting hung on a task), `repo` (name; default the record's own repository), `rank` (the card's place in the one order of all cards; lower is earlier, and a column lists its cards in that order), `refs` (the things outside the card is about, 6.7), `for` (`owner`: the owner's own task, below), `needs` (names of what a machine must reach to work the card, below), `doc` (a document in markdown, at most 20 000 characters: what an analysed item says beyond its title, its why and its criteria, such as the examples that make a requirement checkable), `pick` (who works the card: `worker` and `reviewer`, each `{model, provider, options, why, data}`, written by `pick`, 11.2; absent is none).

The **whole order** is one line through every card not started, whatever its column: an idea, a card in consideration, a requirement not delivered, a card in Ready, the owner's own task, a card put away.
A card in work, landed, declared done or dropped has no place in it, and neither has a delivered requirement.
A card's place counts from 1.
`move` sets it (7.2), and `board --json` gives it (10.2).
Ready is taken from in this order, so moving a card that is not accepted leaves the order of Ready as it was.

`plain` is the line for the owner; `title` and `why` are for agents.
It is one to three sentences in the language of the owner's own words on this board: what goes wrong or what he gains, when he would meet it, and what he loses if it is not done; no file, function or setting names, no card or batch numbers, none of the tool's own terms.
A card filed without the owner's words needs one (`add --plain`, key `plain` in a list), and so does every `found` entry of a report (7.5) and every finding of a verdict (7.6), since any of them can become a card.
Without it, or with one that holds what the owner does not read (a backtick; a card or batch number, also one after the word for a card, a batch or a task in his language, such as `karcie 1482`; a label of the board such as `B12`, for a batch, a check, a decision, a question, a review, a pruning, a change, a run or a lead call; a file name; a command, such as `minions report` or `git push`; a command flag; a setting name, such as `review.clears`; a function call), or longer than 500 characters, the call is refused, records nothing, and prints the corrected command or what to add to the file.
The refusal lists every one of them it found, each with its words.
The owner's own cards need none.
Anybody may set `--plain` alone on a card that exists, without the owner's words, even the worker of the card's open batch.
The cards the tool files by itself, such as a flaky check or a red CI run, carry no plain line of the tool's own. The tool writes none in any language, since the repository names none for the owner. A lead writes each one's line (below, or 7.3 for an idea).
A card without one is shown as before.

A question to the owner is read by him too, and he gets only what he can decide: could he answer it from knowing the product alone?
It is written for a person stopped in the street, who has read nothing of the board, the code, the files or earlier questions: it says what the thing is before it asks about it, why it has to be decided now, and what each option gives him or costs him; it names no card, batch, check, decision, question or file by number, label or name, and it does not send him elsewhere to understand it.
The briefs of the lead, the worker and the reviewer hold this rule, with one question that fails it and the same question written right.
What needs the code, the tool or the board to answer is the agent's or the lead's.
A question to him has five parts, each a field of the `question` event (3.4): the question itself, ending with one question mark and holding no other; its context (`--context`), what he needs to know to answer; two to four options (`--option "<choice> => <what it leads to>"`); the option recommended (`--recommend <n>`) with its reason (`--because`); and what happens meanwhile, exactly one of: the work goes on with option `<n>` (`--meanwhile <n>`; its choice is the question's default, 7.2), the named cards or references wait (`--blocks`), or nothing waits (`--nothing-waits`).
It may name things to look at (`--look`, several): an exhibit of a card, written `<card>/<file>` as `show` lists it, an http or https address, a tag's cards (`plan:<tag>`, a tag that is on the board) or the cards changed since he last looked (`plan-changes`); anything else, or an exhibit the card does not have, is refused.
`show` and the state give such a look with what it opens: the cards of the tag as the plan lists them now (`cards` with `no`, `title`, `plain`, `word`, and `accepted`, how many are past ideas), or the cards the plan marks as changed (`cards` with their `kinds`, and `counts`, `since`, `start`).
When `ask` to the owner comes without his words, it is refused when a part is missing, when there are fewer than two or more than four options, when an option does not say what it leads to, when the question does not end with a question mark or holds two, when the recommendation or `--meanwhile` names no option, when `--default` stands in place of `--meanwhile`, and when any part fails the check above.
The refusal names the part, records nothing, and prints the `ask` command to complete, with what was given filled in and placeholders for the rest. When parts hold what the owner does not read, the refusal names every such part, each with all it found there, so that one rewrite settles them all.
Each `drift` entry of a verdict carries the same parts and is checked the same way (7.6).
A question to the lead or to someone outside is not checked; one the owner asks with his words is recorded with whatever parts he gives.
With the decision model on, a question an agent asks the lead is read as one to the owner is (4.2): when it reads as his, whoever settles it in his place writes it up for him in three parts that pass the check above, what it was about, what was decided and what it means for him, so that he learns what was decided without him (7.2, 7.3).

An open question to the owner that an agent or the tool asked without the five parts (one asked before this rule), or one the tool asked itself while the owner writes in a language other than English (below), is not shown to him: the page, the hub, the count of questions on the `on the owner` line and what waits on him in `owner` leave it out; `owner` and that line count it among what is still to be written up.
`next` lists it for the console as a move: `Q<n> was asked without its five parts: the owner does not see it until it is rewritten`, with the `ask … --rewrites Q<n>` command filled in with its text, its default as the first option and what it holds; or `Q<n> is the tool's own question, in English, and the owner's words on this board are in another language: he does not see it until it is written in his`, with the command filled in with all five parts, to be written in his language.
`ask --rewrites Q<n>` asks the new question and closes the old one with the answer `rewritten as Q<m>`; the new question keeps the old one's card, lead call, cause and review, and `show` names the question it rewrites.
Any open question to the owner that an agent or the tool asked may be rewritten, also one with its five parts, for instance into the owner's language: a default in force keeps running, the batches built under the old question count as built under the new one, and an answer against the new one's default prints the time the first of them was asked; so a rewrite holds nothing and sends nothing back, and an answer recorded as `rewritten` never counts as an answer against a default.
One the owner asked himself, and one to the lead or outside, is refused.
`list questions` marks such a question `to rewrite: asked without its five parts` or `to rewrite: the tool's own question, in English, while the owner writes in another language`, and `show` says that the owner does not see it.

The tool's own questions to the owner have the same five parts: a reached daily budget, a runner that cannot start, a lead call that no lead decides (no lead runner, or `attempts` leads ended without a decision; never one on a drift entry, 8.4), a thing that still stands after `attempts` lead calls (11.1, step 6a), and the takeover limit (the engine asks it, and `takeover` prints the whole `ask` command for it).
Each is fixed wording in English, the tool's own language: the question says what he decides, the context says why it comes to him and quotes the plain line of one of its cards (its title when it has none and the title passes the check; nothing when neither passes), each option says where it leads, and one is recommended with its reason.
A takeover question and a lead call on a stuck worker hold their cards.
The others hold no card, but work waits on them all the same, so each names the option that stands meanwhile: waiting for tomorrow, leaving the work of the helper that cannot start where it is, leaving work that failed as it is, leaving finished work unchecked, or leaving work without criteria unstarted (a third option of the last two).
That option is not a default: the question has none, no batch is built under it, and an answer against it sends no work back.
A test checks that each passes the check an agent's question passes.
The English budget question is `Today's limit on helpers started is reached: raise it, or wait for tomorrow?`.
The repository names no language for the owner: when his latest words, the ones `His words` quotes, are not English, the question is not shown to him until it is written in the language of those words (above).
The tool tells only English from the rest, by two short lists: words that are hardly ever a word of another language (`the`, `add`, `soon`), and English words that other languages also have or borrow (`to`, `on`, `it`, `fix`).
His words are English when at least one is from the first list, at least one in four is from either, and those are at least twice as many as the words with a letter outside a to z; so one `café` changes nothing. <!-- lawcheck-waive english-only -- the example word shows a letter outside a to z -->
What he quotes is left out when he wrote anything beside it; without words of his, English is assumed.
With a `lead` runner the engine opens a lead call `word` on each such question and starts its lead even past a reached daily budget, since the budget question is one of them; the lead writes it with `ask … --rewrites Q<n>` and closes the call with `--made <Q>`.
A call whose question no longer waits (answered, withdrawn or rewritten) is closed by the engine.
Without a lead runner the move above waits for the console.
The question is never hidden for good: he sees the English one when its `word` call ended without a rewrite (closed, or `attempts` leads ended), when the lead runner cannot start (that question too), and in any case `stale` minutes after it was asked.
The move then stays for the console and says `nobody wrote it in his, so he sees it in English until it is`, `show` says the same, and the question counts as one on him, no longer as one to be written up.
A budget question rewritten so is withdrawn like the one it replaced.

What waits on him beside the questions (a delivered requirement to prove again, an idea or a proposed requirement, a change above, a proposed pruning, a pull request to merge, a shown result) is told in the tool's own sentences around the lines written for him, each saying what the thing is, what changed and what each answer does.
For an owner whose words are not English, each sentence is told as the board's phrase for it in his language: a sentence is fixed English with places for its values (`A new idea, not agreed yet: {1}`, `It reaches {1} requirement(s)`, `If you say "{1}", it is dropped and the earlier text holds.`), and a phrase written once serves every thing told in it.
A thing told in a sentence that has no phrase yet is not shown to him; `owner` lists it under what to write up (`… has no phrase in his language yet: he does not see it until it has, or until it has waited too long and is told in English`) with `minions phrase`.
With a `lead` runner the engine opens one lead call `phrase` for the sentences that wait, even past a reached daily budget, and closes it once none waits; its lead writes each with `phrase` and closes the call with `lead L<n> --note "…"`, a failed call while a sentence still waits. A call closed while a sentence it listed has no phrase, because what used it no longer waits on the owner, says how many stay without one, and is not recorded as phrased.
A new call opens only for another set of sentences.
He sees the thing in English when the last `phrase` call failed or its leads ran out of attempts, and in any case `stale` minutes after it began to wait.
Labels, card numbers and a runner's error stay out of the text: the question keeps them as `detail`, which `show Q<n>` prints as `for agents: …` and the engine's log shows.
The engine asks once for each runner failure (its batch or review and its error) and once for each takeover limit reached, whatever the words of the question.

A defect the tool files without a line, and that lands in Ready, gets its line from a lead. The record opens a `plain` call on it as the tool files it. With a `lead` runner the engine starts that lead within the daily budget. A `word` call starts past it. The lead writes the line with `edit <card> --plain "…"` and closes the call with `--made <card>`. The engine closes a call whose card has a line. Without a lead runner the call waits. Until then the card shows its title, and nothing asks the owner for it. A defect that lands in ideas gets its line with the other ideas that lack one (7.3).

The worker's, the reviewer's and the lead's briefs say how to write it and quote the owner's latest words of four words or more (`His words: "…"`, cut to 140 characters; words that did not come from the page's buttons first), so the agent sees his language; with no such words the quote is left out.

Column of a card, derived:

| Column | When |
|---|---|
| `ideas` | not accepted, and not in consideration |
| `considering` | not accepted, and taken into consideration with `consider`, or a card that came from it (`from_cards`) is in Doing; or accepted and taken out of Ready with `consider`. An idea is taken in to be analysed before the owner lets it in; it holds nothing and nobody works it. A card taken out of Ready is analysed the same way and is not worked until it is back in Ready |
| `ready` | accepted, in no open batch, not landed, not declared done, and not in consideration. It is **blocked** while a card in `after` is not done or an open question names it in `blocks`. It is **unshaped** while it has no criterion and no probe |
| `doing` | in an open batch that has not landed |
| `checking` | landed or declared done, and something is still missing: a criterion, a probe, or a review the policy requires before the card counts |
| `done` | landed or declared done, and every criterion and probe is satisfied |
| `owner` | the owner's own task (`for: owner`), not done: proposed while not accepted, his once accepted |
| `agreed` | a requirement (below) that is accepted and not delivered |
| `delivered` | a requirement that is accepted, not changed since agreed, and either ticked by the owner since its agreed text last changed, or cut to the end (`cut --finished`) with every card that came from it (`from_cards`) and is not dropped done and its own `[run]` and `[see]` criteria proven on the target (below), or one that only holds others with every agreed requirement under it delivered (below) |
| `parked` | marked deferred, or under a tag that is put away |
| `dropped` | marked so |

A **requirement** (`--kind requirement`) is something to agree on, never work for a worker: the tasks cut from it are (`add "<task>" --from <requirement>`).
It moves through `ideas` and `considering` as an idea does; accepting it, by the same means that let a card into Ready (the owner's words, or a decision whose `accepts` matches it), puts it in `agreed` instead of Ready.
It is never in a batch: `dispatch` and `land --here` refuse it with `card 12 is a requirement: it is agreed, never worked; the cards cut from it are worked` and the move `add "<a task cut from it>" --from 12`; `done` refuses it (`it is delivered when cutting it is finished and its own criteria are proven on the target, or by the owner's tick`, with the move `cut 12 --finished --note "…"`); no proposal of `next` holds it, so the engine never takes it.
A card that waits `after` a requirement waits until it is delivered; a delivered requirement counts as done in a tag.

Agreeing a requirement **pins its text**: the record keeps what it was agreed on, which is its title, its plain line, its criteria (with the check of each `[run]` one) and its document.
Any of them may change later (`edit 12 --title`, `--plain`, `--c`, `--doc`).
An agent's change to a requirement that has anything under it is a change above, and it waits as a proposal (below).
An agent's change to a requirement with nothing under it makes the requirement **changed since agreed**: its line says so, `show` prints `changed since agreed: its cards not started wait until the owner agrees it again (minions accept 12 --words "…")` and under it the difference, line by line (`- ` the agreed line, `+ ` the line now, each part as `title: …`, `for the owner: …`, `criterion: [run:fast] …` and the lines of the document after `document:`, 40 lines at most, then `minions show 12 --doc`), and the board state carries `changed` and `diff`.
While it is changed, every card cut from it that is not in a batch, landed or done is held (`blocked by: requirement 12, changed since agreed`): `dispatch` and `land --here` refuse it, as they refuse a card that waits for an answer.
Every card cut from it that was in a batch, landed or done when the text changed is **built to the earlier text** (`show 14`: `built to the earlier text of requirement 12: someone confirms it holds to the text as it reads now (minions confirm 14 --note "…")`) until someone who did not work it confirms it (`confirm 14 --note "<what you compared>"`); a card that comes back to Ready loses the mark, since it is built again: returned by the owner, its batch cancelled, reported missing, left out of a merged pull request, or its landing reverted. Taking every criterion off a holder (below) marks nothing.
Every change of the agreed text also takes back the mark that cutting it is finished, since that mark was given for the earlier text.
`accept 12 --words "…"` on a changed requirement agrees it again: the text as it reads now becomes the agreed text and its held cards are free; its line names `cut 12 --finished` when the mark is gone.
A requirement's new title reaches every card that names it by its title, at once and with nothing for anyone to agree: in a document, a plain line or a why, `<number> <title>` and the name of its exported file (`requirements export`, 7.2), written plain or as a link's address with its spaces as `%20` or escaped, become the new ones, and so does the text of a link to that file that is the bare title. Each such card stays as agreed, as built to and as proposed on as it was: its agreed text, the text a card was built to and a waiting change on it follow the same words. The edit that renames, the change it applies or the import that files it prints `the 2 cards that name requirement 12 by its title name it by the new one, and stay as agreed as they were: 14 15`. A rename that waits as a change reaches them once it is applied.
A change the owner makes himself (`edit 12 … --words "…"`) is agreed at once, and only that change: the parts he set (title, plain line, criteria or document) become agreed as he set them, while a change an agent made to another part still waits, shown with its difference, until he agrees it (`accept`).
His change still marks the started cards built to the earlier text and takes back the cut mark.
`next` shows a changed requirement (`requirement 12 changed since agreed: …`, the owner's move) and each card built to an earlier text (`card 14 was built to the earlier text of requirement 12: …`, `confirm 14`), also once the owner's tick delivered the requirement; the engine takes neither.

A **change above** is a change, made without the owner's words, to something that has requirements, cards or checks under it.
There are three kinds: an agent's edit of the agreed text of a requirement with anything under it; a pruning or the lift of one (`prune`, `prune lift`); a rule replaced, overturned or narrowed (`decide --replaces`, `overturn`, `narrow`) when its tags or cards have a requirement under them.
A rule on roles, areas or the whole board stands outside the tree and changes as before.
The tool records a change above as a proposal `C<n>`, and nothing of it holds: the earlier text, the branch as it stands and the rule as it reads hold until it is applied.
The proposal lists what it touches: `requirements under it: 2 (agreed)`, `cards in work under it: 3 (B2)`, `checks of those cards: card 3: [run] … · P1 of card 3`.
One line counts them: `C1 touches 1 requirement, 1 card in work and 2 checks; 2 other cards hang under it`.
It then lists its candidates, what it must account for, found with no model: every agreed requirement under a text that changes (`under a text that changes: 5 (partial refunds)`); the agreed requirements whose text names the same commands, settings or screens, read from words in backticks, flags, dotted setting keys and the word after the tool's name (`naming the same commands, settings or screens: 4 (refund.currency)`); the changes on their way to the same criterion, another proposed change to the same part of the same requirement (`changes on their way to the same criterion: C2 (…)`); and the owner's rules in force whose cards or tags stand on the requirement, one above it or a card under it (`rules of the owner that reach its cards or branch: D1 (…)`). With a decision model on, each of them, and the likeliest criteria it offers, gets one pick (4.2). Candidates and picks change no link and apply nothing; `show C1` repeats them and `--json` gives `candidates` (`under`, `named`, `changes`, `rules`).
A change that travels with cards looks up the candidates of each of its parts.
**Its account** says what happens to each candidate, and to each requirement or rule the decision model picked as anything but unrelated, with no number and no setting: changed, narrowed, retired, or untouched with why.
Its own parts answer what they change, narrow or retire (`D2 (…): changed: a part of C1 replaces it with D3`), and the order of two changes on their way answers each for the other (`untouched: C2 is written onto the text C1 leaves, and comes into force after it`).
The rest is answered by the one who drafted it, the session, the lead or the owner: `change account C1 4 5 D1 --as untouched --why "…"`, one reason for a group; `--as changed`, `narrowed` or `retired` only where another change does that to it (`, by C2`), and otherwise is refused (`nothing changes requirement 2: C1 answers it changed once a change does, as a part of C1 (edit 2 … --in C1) or as a change of its own; otherwise it is untouched, with why`); a name that is no candidate, and one its parts answer, are refused.
`show C1` lists the account (`its account: 2 candidates answered, 1 unanswered: …`, each candidate with its answer, or `unanswered · ` and where it was found), and `--json` gives `account`.
Nothing is agreed while a candidate stands unanswered: `change agree`, `change apply` and the acceptance of a requirement a change brings are refused (`C1 cannot be agreed while its account leaves 2 candidates unanswered: requirement 2, requirement 3; …`), and `next` says so.
A change filed with the owner's words while its account is open is held, not agreed (`C1 is not agreed yet: its account leaves 3 candidates unanswered (…); the owner's words it was filed with are kept, and they agree it in the write that answers the last one`): it waits on whoever drafted it, not on him, and the write that answers the last candidate agrees it with those words. A part that joins it without his words drops them, as it drops his yes.
The session's apply of a change that alters nothing he gets answers every candidate left untouched, with its note as why.
`show C1` reads it back, with the difference it would make to a requirement's text; `list changes` lists those that wait. A change that only his words apply (a lift, or one his words alone make), a change on its way that waits for his yes and a change that brings a new requirement each wait on him as **one item** under the name `C1`, which he answers with `C1: yes`, `C1: drop` or `C1: later`: what the product promises today (`today`, none for a new requirement), what it will promise (`will`), what else the change alters (`alters`, each other part, told as `It also changes 1 other promise and 1 rule of yours`), and the cards under it (`builds`, told as `The work that builds it: …`). A requirement a change brings is in that item and never an idea of its own; one at the two top levels of the tree that holds others is a new branch (`branches`, told as `It starts a new part of your requirements near the top, which only your words agree: …`), and the session never agrees it, even in a branch set to decide (`requirement 8 is a new branch at the two top levels of the tree, holding others: only the owner's words agree it, in the one item of the change that brings it; nothing is recorded`); a pruning filed without his words is a proposal `X1` that waits the same way, answered `X1: yes` (`prune X1 --words "…"`) or `X1: drop` (`prune drop X1 --why "…" --words "…"`), and it prunes nothing until his words put it in force; the session's own changes wait on the session, and reach him only as one question.
The session applies a change that alters nothing the owner gets: `change apply C1 --note "<why it alters nothing he gets>"`.
Such a change keeps the requirement agreed, and nothing under it turns stale.
Any other change is one question to the owner with what it touches, applied on his yes (`change apply C1 --words "…"`).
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
It **comes into force** by itself, in the write after which cutting it is finished and every card of it has landed (a landing, or `done`): the last landing, or `cut 12 --finished` (or `cut C1 --finished`) when that comes last. That write turns the text: the requirement reads the new text, agreed under the owner's yes, its cutting is finished, the started cards of the earlier text are built to the earlier text and the cards of the change are not; a requirement under it that its account answers keeps its agreement, and one it does not (a change agreed before accounts) is stale, as when a change is applied. A change filed with its cards counts as cut; `edit 12 --with 15`, with no text, puts card 15 into the change on its way and opens its cutting again, and whoever adds the last card marks it finished.
It is proven as a requirement is delivered: its cards done and its own criteria proven after their landings, or his tick.
`change apply` is refused on a change that travels with cards, with when it comes into force.
While some of its cards have landed the requirement reads `being changed, 1 of 2 cards of C1 landed: the earlier text holds` (`a change on its way: C1, 0 of 2 cards landed` before), and a criterion of the text in force that the change changes or takes away does not read not met: `show` gives it as pending (`· being changed by C1, 1 of 2 cards landed: not read as not met until it comes into force`), and the release gate does not list it as no longer proven.
A revert of a landing that brought a card of a change in force takes the change out of force in the revert's own write: the earlier text, its agreement, its cutting and its proof hold again, and `show C1` lists when it was in force; for a change not yet in force the count goes back by one, and the card returns to Ready with its change.
Dropping the last card drops the change only when none of its cards has landed (`C1 dropped with it: its last card 14 was dropped while none of its cards had landed`).
When some have landed, dropping a card still open is refused, and `change drop` too, unless the owner's words choose one of two ways the refusal names: narrow the promise to what landed, `drop 15 --why "…" --words "…" --narrow --replace-c "<each criterion as it reads with what landed>"` (also `--plain`, `--title`, `--doc`), which comes into force once the cards left have landed; or revert what landed, `drop 15 --why "…" --words "…" --revert`: the earlier text holds, the change never comes into force, and it drops in the write of the revert that takes out the last of what landed.

A change that travels with cards is a **set of parts**: the part it was filed with, then each part that joins it with `--in C1`.
A part brings a new requirement (`add "…" --kind requirement … --in C1`), changes or narrows the text of an agreed requirement (`edit 12 --replace-c "…" --in C1`), retires an agreed requirement (`retire 12 --in C1 [--into 13]… [--place 15:13]…`), replaces, ends or narrows a rule in force (`decide "…" --scope … --replaces D4 --in C1`, `overturn D4 --in C1`, `narrow D4 --scope … --in C1`), or prunes (`prune 12 "…" --why "…" --in C1`).
A requirement takes one part of a change; the requirement a change was filed on takes no second part of it.
Each part is answered as `C1 takes a part: <what it does>; it holds nothing until C1 comes into force, and then all <n> of its parts turn in that one write`, and `show C1` lists them in order (`its 3 parts, which turn together in the write that brings it into force:`).
One yes agrees the whole change: `change agree C1 --words "…"` (`C1 agreed, all 3 of its parts with one yes: …`), or for a change filed on a new requirement the owner's acceptance of it; a new requirement brought as a part is agreed in the write of that yes (its acceptance names the change), never by words it was filed with.
A change he agreed takes another part only with his words, which agree the part too.
Until the change comes into force nothing of it holds: a requirement it brings holds no text in force, a requirement it changes or retires keeps its text and its proof (`to be retired by C1, replaced by requirement 13, …: its text holds until then`), a rule it brings holds nothing and ends nothing it replaces, a rule it narrows keeps its reach, and a pruning it brings prunes nothing, is not on his list of prunings that wait, and is refused to `prune X2 --words "…"` (`X2 is a part of C1: it comes into force with that change, … and never alone`).
So every other card reads the rules as written; the brief of a worker whose card builds the change shows them as they will be, under `Rules as your change will make them`.
The write that brings the change into force turns every part: each text, each retirement, each rule and each pruning. A retired requirement is dropped with the pointer `retired by C1, replaced by requirement 13`, stays in the record and points at the change (`show 12`: `retired by C1 on <day>, replaced by requirement 13: it promises nothing, nobody judges work against it, and it stays in the record with that change`).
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
It is delivered when the owner ticks it (`tick 12 --words "…"`, after its agreed text last changed: agreed again with the same text, as when a change above made it stale, it keeps his tick), or when all of these hold: cutting it is marked finished (`cut 12 --finished --note "<why nothing more is cut from it>"`; `cut 12 --open --why "…"` takes the mark back), every card cut from it that is not dropped is done and none is built to the earlier text, and each of its own criteria is proven after the last of these moments (its agreement, the mark, the landing or `done` of each card cut from it, the owner's return of it): a `[run]` criterion by its own test (below) green on the target, a `[see]` criterion by a `see` of the requirement by someone who worked or declared done no card cut from it, an `[owner]` criterion by his tick.
A requirement with no `[run]` or `[see]` criterion of its own is delivered only by the owner's tick, unless it only holds others (next).
A requirement with no criteria of its own that has an agreed requirement under it only **holds** them, as a branch of the tree does: it has nothing of its own to prove, and what is under it carries the proof. A requirement under it that is not agreed yet does not make it a holder: the owner's tick on it stands, and it stays delivered when that requirement is dropped, until one under it is agreed.
It is delivered when every requirement under it that is agreed, and not pruned, put away or dropped, is delivered, and every card cut from it that is not a requirement is done; it is not delivered while one of them is not, and not while nothing agreed stands under it.
Nobody ticks it: the owner's tick neither delivers it nor keeps it delivered.
A requirement agreed under it later takes delivered away until that one is delivered too.
A requirement with criteria of its own that has an agreed requirement under it becomes a holder when the owner takes every criterion off on his words (`edit 12 --replace-c "" --words "…"`) and changes nothing else it agrees to: the requirements under it carry what the criteria said, so nothing built under it is marked, and nothing under it is stale.
Its line says `by the requirements under it on <day> at <commit>` (the moment the last of them was delivered) and `holds 2 agreed requirements: 1 delivered`, and while it is agreed `delivered when every requirement under it is: waits for 13 14`; its `delivery` carries `by: under`.

A `[run]` criterion of a requirement is proven only by its **own test**: a probe attached to the requirement for that criterion, `probe 12 "<command>" --criterion 1`, whose command runs exactly the test or tests that stand for it, a single test file or a filtered test name, or the **names of its tests** in a check's run, `probe 12 --test "<test name>" [--test "<another>"] [--check <check>] --criterion 1`.
Named tests are tests of one configured check that reads the outcome of each test (`checks.<name>.outcomes`, 4): the check the criterion names, else the one given with `--check`, else the landing check; a check that reads no outcomes is refused, and so is another check than the one the criterion names. Naming them again replaces the names (`criterion.tests`, 3.4).
They are settled from a run of that check on the target, after the moment its proof counts from (above), that speaks for all of them: a run of the whole check, or a run of chosen tests asked for each of them (`run <check> --test`, 7.5). A name meets a test the run records under that name, or one whose recorded name ends with it after ` > ` (a report's suite or class before the name); one run that lists every named test as passed proves the criterion, whatever the run's exit code says of other tests. Until one does, the last such run says how they went: one failed makes the criterion red, one the run does not list or lists as skipped leaves it not proven. `show` says which test and which run (`its tests "tax", "gone" of fast: "gone" not listed in R41 on the target at abc1234`, `… passed in R42 …`); its `delivery.tests` entry carries `named` (`check`, `tests`, `run`, `commit`, `verdict`: `green`, `red`, `unproven` or `unrun`, and `outcomes`, each named test with `passed`, `failed`, `skipped` or `missing`).
A requirement whose named tests proved it, or that the owner ticked, is **in force, not met** once a later run of their check on the target, at a commit that holds its landing, lists one of them as failed or does not list it: an older green run no longer keeps it delivered, a skipped one changes nothing. It reads so in `show` and `list cards` (`agreed: in force, not met: [run] 1: "tax" failed in R42 at abc1234`, `"tax" gone` for one the run does not list), in `requirements` (`requirement, in force, not met: …`) and on the wall and its sheet (`not met: "tax" failed in R42`); its `delivery` carries `notMet`, one entry per such criterion (`criterion`, `check`, `run`, `commit`, `tests` with each name and `failed` or `missing`), and so do the wall's requirement rows and sheets. The next run there that lists them all as passed delivers it again, with nothing done by hand. A criterion a change partly landed is changing does not read not met meanwhile (below), and the release gate still lists the requirement as no longer proven when its tip says so.
Naming tests checks one thing: the tool runs only those tests on the target at once, through the check's command for chosen tests (`checks.<name>.only`), and says how they went (`R41 on the target: its tests "tax" of fast passed in R41`); a check without that command runs nothing (`nothing runs now: check fast has no command for chosen tests (checks.fast.only): [run] 1 of requirement 12 waits for its next whole run`). When the whole suite runs (a check run on the target, a landing's run of its check, a gate), the criterion is settled from that run and nothing more is started for it. A criterion may have tests by command and named tests both; it is proven when both are.
A green run of the whole suite says nothing about which test stands for the requirement, and may hold none, so it proves no such criterion; a command that is a configured check is refused (`the command is the check fast, which runs the whole suite: …`).
`--criterion` names the `[run]` criterion by its number; it may be left out when the requirement has one `[run]` criterion, or one without a test.
The tool runs the test once on the target and records it (`probe.add` with `criterion`), green or red, since the work may or may not be there yet: `P3 is the test of [run] 1 of requirement 12: red on the target now (R40)`; a test that can neither pass nor fail (another exit than 0 or 1) is refused.
A criterion may have several tests; it is proven when each of them is green on the target after the moment its proof counts from (above).
The test of an agreed requirement whose cutting is finished and whose cards are done runs where a card's waiting probes run: after a landing when probes run at each landing, at the gates on an interval and at the release gate (7.7); once the requirement is delivered its tests are standing probes (6.4).
Agreeing a requirement (`add`, `accept`, the owner's edit, an applied change) asks for the test of each `[run]` criterion that has none (`[run] 1 of requirement 12 has no test of its own: … minions probe 12 "<a command that runs only that test file or test name>" --criterion 1`); the lead or the worker who cuts it may attach it.
A probe on a requirement with no `[run]` criterion stays what it is on any card (6.4).
A requirement agreed before this rule (its agreement in the record carries no `tests: own`) keeps the earlier one for a `[run]` criterion with no test of its own: a green run of its check proves it, so a requirement delivered that way is not silently taken back, and its line says `proven by the whole suite only: [run] 1` until a test of its own is attached; agreeing it again puts it under this rule.
Cards keep their own rule (6.3).
A change since agreed takes delivered away until it is agreed again.
Its line in `add`, `accept`, `show` (`requirement: agreed · …`), `list cards` and `board` gives, in this order: `changed since agreed` when it is; how it was delivered (`by the owner's tick` or `its own criteria proven on the target`); beside it, never instead, how many cards came from it, how many of them are done and how many have a proof the tool saw (a green run of a `[run]` criterion or a green probe): `2 cards came from it: 1 done, 1 with a proof the tool saw`, `nothing cut from it yet`, or `2 cards came from it, all done`; how many are built to the earlier text; and, while it is agreed and not changed, what it still lacks: `cutting not finished`, `its own criteria not proven on the target`, or `no [run] or [see] criterion of its own: only the owner's tick delivers it`; last, `no test of its own: [run] 1` for every `[run]` criterion with no test of its own, and `proven by the whole suite only: [run] 1` for one of these still proven by a run of its check. A requirement with no criteria of its own, whose agreed change on its way has its cutting finished, never says `nothing cut from it yet`. While it is agreed, not changed and not delivered, it says `waits for 2` in place of `cutting not finished`: 2 are the cards of that change that have not landed, and they hold the requirement.
`show` gives under `done when:` the test of each `[run]` criterion (`its test P3 green on the target at abc1234 (R41)`), or `no test of its own` with the command that attaches one; `requirements` adds `no test of its own: [run] 1` to the line of each requirement concerned.
`show` gives its own criteria under `done when:` with what proves each, and `cutting finished: <who>: <note>`; the board state carries `delivered_by` (`proof`, `tick`), `cut_finished`, and for each card cut from it `earlier`.
`show` also gives its places: the files changed by the commits of the cards that delivered it, one a line under `places: <n> files, changed by the commits of cards <numbers>`, or `places: none yet`. A card's commits are those whose subject starts with its number, or has it after a `; `, as a commit that serves two cards does; a merge is no card's. `show --json` gives them as `places`, with `files` and `cards`.
Its line in `show`, `list cards`, `board` and `requirements` says when and at which target commit it was delivered: `by the owner's tick on 2026-12-11 at abc1234` (the target's tip when he ticked, his first tick since it was last agreed), or `its own criteria proven on the target on 2026-12-11 at abc1234` (the moment the last of its own criteria was first proven: the commit of that green run, or the target's tip at that look or tick; for a moment recorded before the tool kept the tip, the last landing before it).
`show --json`, the board state's requirements and the nodes of `requirements --json` carry `delivery`: `by`, `delivered` (`day`, `at`, `commit`), `notMet`, `reprove`, `reproven` and `tests`, one entry per `[run]` criterion (`criterion`, `tests`, `proven`, `wholeSuiteOnly`).

A delivered requirement is **to re-prove** once a landing of other work reaches it: the commits of the landed cards change one of its places, or, for a requirement with no places, any landing does.
A card cut from it is not other work: its landing already counts in its proof.
A requirement that only holds others is never marked by a landing: it reads to re-prove while a requirement under it does (`to re-prove: requirements 13 14 under it are to re-prove on <day> at <commit>; waits for requirements 13 14 under it proven again`, `reprove.under` in its `delivery`), and it waits on nobody, so it is not on the owner's list; it is proven again when they are.
The landing records it (`reprove` on `batch.land`, with the files of its places it changed) and its answer names it: `delivered requirements to re-prove: 12 (it changed its places); 14 (no places in code: every landing reaches it)`.
It stays delivered, and it is proven again by the owner's tick after that landing or by each of its own criteria proven after it: a `[run]` criterion by a green run of its test on the target at the landed commit or later (for a requirement agreed before tests of their own, of its check; the landing's own run counts, since that commit holds the change), one that names tests by the next run of their check on the target that lists them all as passed (`waits for the next run of fast on the target that lists "tax" as passed`; it waits on nobody, so it is not on the owner's list), a `[see]` criterion by a fresh look, an `[owner]` criterion by a fresh tick.
Its line says `to re-prove: B5 (card 30) changed a.txt, one of its places on <day> at <commit>; waits for a fresh look ([see] 1)`, and once proven again `proven again on <day> at <commit>`.
The release gate lists each one and is not ready while one is left (7.7), never a requirement that only holds others, whose requirements under it are listed instead; the reviewer of work that reaches one finds it in the brief (8.2).
The release gate proves the `[run]` criteria of every delivered requirement again with the runs at the tip of their tests, which it runs as standing probes, of the checks whose runs list their named tests (a named test that failed there: `[run] 1: "tax" failed (R40)`), and, for a criterion agreed before tests of their own, of its checks; it adds no run of a check for them: `delivered requirements proven again at abc1234 by the runs of this gate: 12 14`; one whose test or check is red there is listed as no longer proven (`no longer proven at abc1234: 1, a test or check of their own red there`, then `12 · <title> · [run] 1: P3 red (R40)`) and holds the release.
It lists each agreed or delivered requirement with a `[run]` criterion that has no test of its own (`requirements with a [run] criterion that has no test of its own: 1 (…)`, then `12 · <title> · [run] 1`, with `· proven by the whole suite only: [run] 1` where that holds); the list holds nothing by itself. It runs nothing else for them: on a board of hundreds that is load nobody asked for.

Every card has a **place in the requirement tree**, which says which branch counts it on the board page (10.2).
A **top branch** is an agreed requirement, not dropped or put away, that hangs under no agreed requirement and holds at least one; every agreed requirement under it, at any depth, belongs to it, and to the branch right under the top that leads to it (a requirement reached by two ways belongs to the first top branch by number).
A requirement of the tree is its own place.
A card that came from requirements, directly or through the cards it came from, belongs to the nearest of them that is in the tree, and that requirement is **behind it**: the card is among its cards, so it counts in what the requirement has built and is proven again with it.
**One link puts a card behind a requirement**, the link it came from: filed with `--from`, or later by hand with `home <card> <requirement>` (7.2), which anybody runs, an agent too.
`home` takes only an agreed requirement of the tree with criteria of its own, not pruned, stale, put away or retired (dropped); it refuses one that only holds others or has no criteria, and one that is proposed, pruned, stale or retired, records nothing and names up to three requirements the card could stand under, nearest first (those under the one named, then those under each requirement above it): `requirement 1 only holds others: it has no criteria of its own: a card stands only under an agreed requirement of the tree with criteria of its own, not proposed, pruned, stale or retired; nothing is recorded`, then `do: put it under one of requirement 2 (invoices add up), requirement 3 (receipts come out), requirement 5 (doors open): minions home 6 2`.
A card that came from a requirement of the tree already is refused too (`card 7 came from requirement 3: it stands under it already; nothing is recorded`, with the `edit 7 --unfrom 3` that takes that link back first).
The record keeps who made each link; `home` marks the ones it made.
A card behind a requirement says its **tense**: it **restores a text in force** when it was put under the requirement after that text was built (the owner ticked the requirement delivered before, or its cutting was finished before and every card cut before that is done), and otherwise it **builds a change on its way**.
**A card the tool files stands behind what the record says it is about**, with no person and no model: the card of a red run (7.7, 11.1) comes from every requirement or card whose `[run]` criterion names one of its failed tests (a recorded test meets a named one by its whole name, or by the part after the suite written before it, `s > tax`), counting only those that are agreed and not dropped, put away, pruned or stale; the card of a red standing probe comes from what each card the probe guards comes from, or from the requirement it guards itself; a finding that quotes a criterion it breaks (`"breaks": {"requirement": 3, …}` or `{"card": 41, "criterion": 2, …}`) comes from that requirement or card.
A failed test that no criterion names backs nothing, and the card of its run lists it (`1 failing test no requirement names: s > other`).
**One card per red or gone test**: each failed test a criterion names gets a card of its own, `Test "s > tax" fails in fast on main` (`… fails in the CI of next` for a CI run), behind every criterion that names it and done when `[run:fast] the test "s > tax" passes in fast on main`, which names that test so its runs prove it; a named test that a whole run of the check no longer lists gets `Test "tax" is gone from fast on main`, but only when the target's last whole run of that check listed it and this run lists no fewer tests, so a run cut short files nothing for the tests it never reached.
While such a card is open, the test is held by it: a later red run files nothing more for it, as a check known red on the target keeps one defect (7.7); the card is filed again only once it is closed.
A check whose every failed test has a card of its own gets no card for itself, and the first such test card holds it as known red; one with a failed test nobody names, or with no failed test listed at all, keeps its own card beside them.
Any other card (most cards: a finding, a defect, a card filed from nothing, a requirement outside the tree) has no requirement behind it. The decision model may still place it:
with it on (4.2), the tool asks under which branch the card belongs as it files the card, through every way a card is filed, and records the place as sifted with its probability (`card.home`, 3.4), or no place when the model reads it as fitting none (`sifted, card 6: it belongs under requirement 2 (0.80), "invoices add up" (1,005 tokens; not proof: …)`).
A place the model gave, or one a hand set before `home` made the link, only says which branch counts the card on the wall; it is never a requirement behind it, and such a card reads `no requirement behind it` in `show`, in `list cards` (`6 · … · ready · no requirement behind it`) and in the state (`76 ready (… 4 with no requirement behind it)`). The model is not asked again about a card a hand placed.
A card with no place is counted on its own, as `no place yet`, after the top branches.
A place moves no card and holds nothing: it only says which branch counts the card; the link `home` makes is the card's origin, as `--from` is.
`show <card>` gives it while the tree has a branch: `place in the tree: requirement 3 (receipts come out), in the branch of 1 (money is right) · put under it by w2 · restores a text in force` (or `a requirement of the tree`, `it came from it, linked by lead · builds a change on its way`), `place in the tree: no requirement behind it · the decision model reads it under requirement 2 (invoices add up), in the branch of 1 (money is right) (0.80)` (or `· set by hand (w1) under …`), or `place in the tree: none yet (minions home 8 <requirement>)`; a card in the JSON carries `home` (10.2).
`home --all` asks the model about every card with no place yet, for a board that turned it on after its cards were filed (7.2).

The **owner's own task** (`--for owner`) is work only he can do (only he reaches production) or an action an agent proposes to him.
It is never dispatched (`card 12 is the owner's own task: he does it himself, and nobody is sent to it`, with the move `tick 12 --words "…"`) and no proposal holds it, so the engine never takes it.
Filed with his words it is his at once.
An agent may file one without his words: it carries its plain line (6.1) and what it is about (its `why`, a card in `from` or `related`, or a reference), otherwise it is refused and nothing is recorded; it is then **proposed** and waits in the column `owner` until he takes it (`accept`) or drops it (`drop … --words`; dropping or putting away an owner's task is his, accepted or not).
No rule of 6.2 but his words or `accept` lets it in.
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

A `found` entry of a report (7.5), and a finding of a verdict (7.6), carries `kind`, `for`, `needs`, `result` and `on` as a card does (a confirmed blocker of a debt review stays a defect); a value a card would refuse refuses the report, and nothing is recorded.
An owner's task found this way comes from the batch, which says what it is about, and is proposed.

A card says where its **result** goes (`--result`): `merge` (the default: the work lands on the target, 7.7), `show` (the work is kept on a branch for someone to look at, and nothing is merged) or `record` (only what the report hands in is recorded: a document, an exhibit, a found card).
A batch never mixes them: `dispatch` refuses cards whose results differ, and proposals keep them apart.
A record is made from a copy of the target as it stands, or of the branch `--on <branch>` names (`--on` goes only with `record`; all cards of one batch name the same).
Changing where an accepted card's result goes, what it needs, or whether it is the owner's own task is the owner's, as changing its kind is.
Neither `show` nor `record` is worked in place (`--here`) or attached with `land --here`.

- **show.**
  The batch works on a branch of its own as a merging one does.
  Its report is refused when it hands in no exhibit that is a file in its worktree and no address in `links` (`B3 is shown, not merged, and its report gives nothing to look at`), and nothing is recorded.
  When it would land, the tool keeps the reported tip under a branch named by the `branches` setting (4), with `{name}` `show-<slug of the first card's title>`, removes the worktree and the batch's own branch as a landing does, merges nothing, runs no landing check, and answers `B3 shown: its work is kept on the branch <name>, to look at: <links>; nothing was merged into main · 21 checking`.
  `show` of the card names the branch.
  Its cards wait in Checking until someone who is not their author looks (`see` by another, or a review of the batch that found no confirmed blocker about the card), and for the owner's tick where a criterion is his; a `[run]` criterion is satisfied by a green run of its check in the batch at the reported tip.
  When every card of the batch is done or dropped, the next command that writes removes the kept branch and records `batch.sweep`, unless the owner said `keep B3 --words "…"` first.
- **record.**
  The batch's worktree is a detached copy of the target's tip, or of the `--on` branch; a worker who brings its own checkout (7.4.1) makes its branch from that branch.
  Its report is taken with uncommitted files, since nothing of it lands, and is refused when it holds no document, no exhibit and no found card.
  A card's entry in the report may carry `doc` (markdown, the same limits as 6.1), which the tool records as the card's document; a report of a batch with another result that carries one is refused.
  When it would land, the tool merges nothing, runs no landing check, removes the copy (it leaves a checkout that holds commits beyond its base, and says so) and answers `B3 recorded: nothing was merged into main · 21 checking`.
- With `deliver pr`, a show or a record whose cards wait on a card in an open pull request stands on that batch as a merging one does (7.7.1): the show's branch and the record's copy start from that pull request's branch, and the brief and `dispatch` say it makes no pull request of its own.
  A record that names `--on` and also waits on an open pull request is refused, since one copy cannot be both.
- The landing check does not run for either, and neither moves the target, whatever any check says.
  Reviews follow the card's class as for any batch (6.6): `before` holds the batch until a review of its branch passes; neither joins the review debt, since nothing of them reaches the target, so a `[see]` criterion of theirs needs a `see` or a review of the batch.

### 6.2 Acceptance: what lets a card into Ready

A card of kind `idea` is never accepted at `card.add`: it waits in `ideas` whatever the words, the intake or a decision say, and only `accept` lets it in. A requirement is agreed at `card.add` only by the owner's words: no decision and no intake agrees one an agent files (7.3, `accept`). A finding (below) is accepted by none of the rules that follow. Any other card is accepted at `card.add` when one of these holds:

1. the owner filed it (`--words`, or the board page);
2. its kind is `defect`, it names where it was found in work the owner asked for, and the tool saw it: it carries a probe that failed when it was registered.
   Where it was found is one of: `from` a review that has handed in its verdict; `from` a batch that holds an accepted card and has reported; `from` a red run of a configured check or of a standing probe on the target (that run is then what the tool saw, and no probe is needed); or `caused_by` a card that is accepted and has landed.
   The work must be work the owner let in himself: the card the defect is charged to (`caused_by`) was accepted under rule 1, 3 or 4 or by `accept`, not under this rule, and a defect charged to no card needs that of every card in the scope of the review or batch it comes `from`.
   So a defect found in the fix of a defect waits in `ideas`, however well it is shown: work the owner did not ask for makes no more work by itself.
   A red run of a configured check or of a standing probe on the target is exempt, because that is the owner's own guard failing.
   A defect that nobody could show with a failing command waits in `ideas` like any other proposal: a reviewer or a worker can always find one more thing, and only the owner decides whether it is worked;
3. a decision in force has an `accepts` selector that matches it (selectors: `kind:<k>`, `area:<a>`, `tag:<t>`, `by:<name or prefix*>`, `class:<c>`, `ref:<system>` (a card that carries a reference of that system, 6.7; `ref:<system>:<key>` names one), `from:remark` (a card filed from a remark on a pull request, 7.7.1 item 12), joined by spaces meaning "and");
4. intake is `open` and its kind is not `idea` or `requirement`.

Otherwise it waits in `ideas`.

A **finding** is a card an agent files beside the work it was given: every card a worker or a reviewer files (a `found` entry of a report, 7.5; a finding of a verdict, 7.6, a blocker of a debt review included; an `add` in its own name), and a defect any other agent files (a lead call, the engine, a session beside the board).
A worker or a reviewer is known by its checkout, its environment or its name: a batch's worker, a review's reviewer, or a name of the board's own form (`w<n>`, `B<n>`, `r<n>`, `V<n>`), whose batch or review may be over.
A finding is not work: no rule, no intake, no decision and no lead call accepts it, it carries no release tag and no engine tag (the tags its filer names lose those, 6.5), no lead call is raised on it (neither for ideas nor for its plain line), and it does not reach the owner's list of what is his (7.3).
It waits in `ideas` on one list, `list findings`, which the owner reads at the release: `release` names them (7.10), and only `accept` with his words takes one into Ready (the lead's `accept` is refused with nothing recorded).
The session that leads the board files no finding: what it files is the owner's work and its cuts.
A card filed from a remark on a pull request (7.7.1 item 12) is no finding: it writes down what a person asked there, and a decision with `from:remark` lets it in.
A session beside the board that a decision of the owner names, such as a pass over a tracker, files what that decision lets in; only a defect it files is a finding.
The tool's own card for a check red on the target is no finding either: it is filed by rule 2 as before, one card per check.
A finding that breaks nothing written (`beyond`), or that says what is written is wrong (`argues`), is filed as a task, or as the kind its filer names.
It hangs under its branch: the requirement or card it argues with; else the requirement the entry names; else the requirements the work it was found in came from.
When a pruning in force reaches that branch, it is not filed: it is closed under the pruning and counted there (7.6).
Filed as a task or a defect, it arrives ready to decide: it carries the `[run]` or `[see]` criteria its filer wrote (a finding without one is refused, 7.6), and `accept` with the owner's words takes it into Ready with no further command, one that argues with a text included.
A finding whose filer names the kind `requirement` is a proposed requirement, and the rest of this paragraph is about it.
It is no work and no question by itself: no lead is called on it, the owner is not asked, it carries no probe and no criterion of its own making, and it counts neither among the cards cut from the requirement it hangs under nor in a tag's progress.
Its branch counts it: `show <requirement or card>` gives `proposed under it: 2 proposals that findings left, no work until agreed: 31 34`, `show tag:<t>` the same for every proposal under the tag, and `--json` gives `proposed`.
A finding with the same title as an open proposal, or as a task or defect filed from such a finding and not accepted yet, compared without case and punctuation, or one that names it in `adds_to`, comes back to it instead of filing another.
It waits on the list of findings like any other; his `accept` agrees it as a requirement, and `drop` puts it away.
An idea with a plain line that is no finding is the owner's to accept or put away (`owner` lists it; `accept` and `drop` take his words). An idea about work he commissioned that is no finding (it came from a batch or from a review of one, or its `caused_by` or `from_cards` names an accepted card, 7.3) is the lead's to decide: `accept --note` takes it into Ready as the lead's decision, and `defer` or `drop --why` puts it away.
A card in `considering` waits the same way: it leaves by `accept`, `defer` or `drop`, exactly as an idea does.
A card taken out of Ready for analysis leaves by `accept` with the owner's words, which puts it back in Ready with what the analysis changed, or by `consider --back`, which needs no words. Until then no lead call, no batch and no worker's report brings it back to work.
Under `closed` intake rules 2 and 3 do not apply either.

Acceptance is decided when the card is filed.
A later `edit` of its kind, `from` or `caused_by` does not accept it.

#### 6.2.1 No work without an agreed requirement behind it

A board traces its work once it has a requirement tree (a requirement that holds an agreed requirement under it), or once the owner started one from the goal (`trace start`, 7.1).
There a task or an idea goes into Ready only with an agreed requirement behind it: among the requirements it came from, the nearest through the cards between, one that can back work (agreed, with criteria of its own, in the tree, not a holder, not proposed, put away, pruned, stale or dropped), or a change on its way that it travels with (`--with`, 7.2).
The decision model's place is never backing.
The rules above still decide acceptance at `card.add`, but only for a card already backed. A card filed without the owner's words and not backed waits in `ideas`, whatever rule or intake it came with. Its filing line says so (`13 ideas, held: the owner's accept is refused until an agreed requirement stands behind it`), with what the decision model offers and the three ways to mend it (7.2, `accept`). With his words on the command line (`add --words`), the same card is refused instead, as `accept` refuses it, and nothing is recorded (7.2).
A card filed for a check red on the target is the one exception: it goes to work at once.
A defect is backed when it also names what it breaks (a criterion, a red test, or a probe), or when `accept --under <requirement>.<n>` names the criterion of a text in force it breaks.
When nothing written covers a fault, only the session leading the board brings the missing criterion or requirement, in a branch set to `decide`, with a write-up, and only when a person using the product would plausibly meet the fault (7.2, `accept`); otherwise the finding stays a proposal: no work and no question.
A defect that says a text is wrong is a proposed change to that text, never work.
Exempt are the owner's own task (`--for owner`) and a card whose result is shown or recorded (`--result show` or `record`); setting either on an accepted card takes his words.

Backing is read from the record each time it is needed, never stamped at the door, so the rule holds on every path into work.
`dispatch` (also `--here`, `--bring` and `--force`), the engine and the lead hold an accepted card in Ready or put away with one blocker, `no agreed requirement behind it`, while the door would refuse it; a requirement that is changed since agreed, stale or pruned holds it under its own name instead.
`land --here`, `done --note`, `add --done`, `carry` and `send` refuse such a card and record nothing (`card <n> is blocked by: no agreed requirement behind it: <act> is refused; nothing is recorded`), with the ways to mend it.
A card that comes back by `consider --back`, `reopen`, `return`, `cancel` or `revert`, or that `import jarl`, `take`, `requirements import` or a sync from a clone on an older tool brings with an acceptance, meets the same blocker until this board's tree backs it.
`edit --unfrom` that would take away the last link that backs an accepted card not done is refused, and names `home <card> <requirement>` to put its replacement first.
`accept <defect> --under <requirement>.<n>` on a defect accepted already records only what it breaks: a link, which takes nobody's words.
A card in work (in a batch, or carried) finishes as it is.
A fix for a check red on the target goes to work at once; once landed it stays in Checking until a requirement backs it.
`owner` shows one line with how many accepted cards wait for a requirement (`<k> cards wait for a requirement before anyone works them: the lead puts each under one, in rank order`), and `next` lists them in rank order with the command that backs the first.

The engine's first start or round under this rule, on a board that traces its work, records `door.start` with the target's tip.
From then on, first-parent commits of the target that no batch brought (the side work of 9) read `not integrated` at each landing and at `gate`, which names them and the `land --here <card> --since <commit>` that adopts them; `land --here` takes only a card with a requirement behind it.
A requirement agreed before that moment is in force when every `[run]` criterion of its own names its tests, the newest run of their check on the target that lists them all passed them, and no accepted card cut from it is open; `show` says so (`first day: …`).
The others are listed for the lead a branch at a time, under the branch right below the top: `requirements --first-day [<branch>]` and one line in `next`.
A listed requirement still backs work.

A board with no tree enforces nothing until the owner answers its first question: once the board holds open work, `owner` shows it apart from what waits on him (`the board's first question, which holds nothing until you answer: …`), `next` says the board's work cannot be traced and how a tree is started, and the board page says it where the tree would be.
`trace start --words "…"` starts the tree from the board's goal: a top requirement agreed by his words, its branch set to `decide`, and from then on the rule holds.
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

An edit that changes the criteria, the title or the why of a card whose batch is open (one that has not landed) sends that batch back to its worker (`edit`, 7.2): the batch's brief lists each change under `What came back` (8.1), with the criteria, the title and the why as they read now.
The report must answer each change: `"criteria"` for the criteria and `"wording"` for the title and the why, each saying how the work meets it now, and a report that leaves one out is refused with nothing recorded.
An edit that leaves the criteria, the title and the why as they were sends nothing back.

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
- A probe that `add` files in a checkout with a dev container is recorded with no run, so filing starts no container, unless `probes.container` is off: then the probe runs at once, on the machine.
  Its first run goes through that container and must exit 1, as a probe filed with its run must.
  Dispatch makes that first run before any work, in the batch's checkout, and says in a line whether the probe passes or shows nothing.
  `probe <card>` with no command makes the first run of each such probe of the card.
  A first run that does not show the fault is refused by `probe <card>`, and the probe stays recorded.
- The worker of the open batch that holds the card cannot register a probe for it.
- `probe <card> --test "<test name>"…` registers no probe: it names the tests of a check that prove a `[run]` criterion of the card or requirement (6.1, 6.3), read from the check's runs. Nothing is hashed or run as a standing probe for it; the runs of its check settle it, at every gate that runs that check.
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
- A probe of a done card is **standing**.
  Standing probes run as one gate, when `probes.when` says (4): every 5 landings on the target's tip unless the owner set otherwise, before every landing, or only before a release (7.7, Gates on an interval). A sweep every N landings runs the standing probes of the cards landed in the last `probes.recent` landings (50 unless the owner set it), the probes added to an older card for the next `probes.recent` landings after their addition, and any probe red on the target within them; the release gate runs every standing probe.
  The probes of one landing run several at once, up to `land.parallel`, and are recorded in their order as if they ran one after another: each run with its output and exit, the first red the last one recorded, and no probe started after a red; a standing probe red on the target's own tip too is known (7.7, step 4), and the rest run after it.
  The probes of a gate on an interval run at once, as many as the machine has cores less one, and a new one starts only while the machine's load is under its cores; a red one does not end the run: the probes after it run too, so that the gate knows each one that is red.
  A probe that cannot run beside others is marked with `probe exclusive <P> --why "…"` and runs alone; `--off` takes the mark away.
  Run before every landing, a standing probe that turns red makes the landing red and the answer names the card it guards: `P7 (card 41: <title>) fails after this change`; unless it is red on the target's own tip too, or already known red there, and then it charges nobody (7.7, step 4).
  Run on an interval, one that turns red stops no landing: the engine finds the landing that broke it and files a defect (7.7, Gates on an interval).
- `probe retire <P> --why "…" --words "…"` takes one off guard.
  Owner only. An option of a question to him can carry the retirement as its act (`--act "<n> retire <P>…"`); picking it retires the probes it names, with the words of his answer.
- `probe retire <P> --decision <D> --why "…"` takes one off guard under a standing decision of his, when the lead records it: the record cites that decision, and the owner is not asked again.
- `probe move <P> <new path>` points a probe at its script's new file. The new path lies below `{probes}`, with or without that prefix, and holds only letters, digits, dots, dashes, underscores and slashes. The file there must hold the text the probe was recorded with. Then the command names the new path, the probe keeps its number and its card, and the record holds `probe.move` and no retirement. No owner's words are needed. A probe that names more than one file is refused. So are a missing file, a path outside the folder, the path the probe already names, and a file with other text: a changed check goes through `probe retire` with the owner's words, and its new file is registered as a new probe.
- A standing probe whose act a card deliberately changes is replaced by that card's worker, in its report, under `probe_twins`: `{"replaces": "P7", "cmd": "node {probes}/B3/<file>", "files": ["<path of each file, outside the checkout>"], "at": "<a commit before the fix P7 guards>", "why": "…"}`.
  The tool copies each file into `probes/B<n>/` (the batch's first number), runs the twin in a checkout of `at` made for the run and removed after it, where it must exit 1, and in the batch's worktree, where it must pass; otherwise the report is refused. For a batch with a card under a tag that `twins.unproven` lists (4), the tool makes no run in the checkout of `at` and records no red run for the twin: its red-before is not proven, the report and the review brief say so, and a reviewer judges the twin by reading it. Nothing runs here for such a twin before it lands: no run in the batch's worktree, none at the landing; GitHub's test run is its only green until then. Once it has landed it is a standing probe like any other: the sweep every N landings and the release gate run it here.
  It refuses a probe that is neither standing in the batch's repository nor on guard on a card of the batch, one of a card of the batch that the report does not hand in as done, one named twice, a file that does not exist, an `at` that is no commit, a command that names a file under `{probes}` that is not there, a command that names the board's folder by its absolute path, and a command that names an existing file by its absolute path outside the board's folder and outside the batch's worktree (give it under `files` and name it as `{probes}/B<n>/<its file name>`).
  At the landing the replaced probe is left out of the standing probes and the twin runs in its place, on `M`; red, the batch goes back (`the twin of P7 fails after the merge`).
  When the batch lands the twin is registered on the card the old probe guards, with its red run, `at` and its green run at the landing (a twin whose red-before is not proven has none), and the old probe is retired by the batch's worker: `replaced by its twin P12 in B3: <why>`; the answer says `P7 retired: its twin P12 guards card 41 now`, and adds `(red-before not proven)` when the red-before is not proven.
  A later report of the batch keeps each replacement an earlier one named, until a report names its probe again or withdraws it under `withdraw_twins` (a list of probe labels, `["P7"]`): the withdrawn probe stays as it was, and the landing does not retire it. A replacement of a card's own probe is kept only while the later report hands that card in as done.
  After each report the tool prints every twin the batch holds, the ones an earlier report named marked as kept, and the ones it withdraws; the worker's brief lists the twins the batch holds too.
  A standing probe that turns red and is not named there still sends the batch back.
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
  A revert runs each probe it brings back on the target's tip before it is recorded, whether the batch brought a commit or not, and whenever the standing probes run (`probes.when`): a probe brought back unrun and red would be found by the next interval run, which would charge it to a landing made while the probe was off guard.
  A probe that fails refuses the revert: the answer names the probe, and nothing is recorded: `B2 not reverted: P1 (card 1: about page) fails on the target; nothing was recorded`.
  A probe whose card waits in Ready is left out, since that card's work is undone.
  A revert merged through its pull request is in the target already when it is recorded, so nothing can refuse it: the probes it brings back run on the fetched target's tip right after it is recorded (7.7.1, item 7), and each red one is known red, charged to the undo: `P1 (card 1: about page) fails on origin/main at abc1234 after the undo of B2 (R16); filed 4 ready (defect from R16); it charges no landing until it is green on main again`.
  The defect filed carries the probe's command, and a landing or an interval run that finds the probe red names that card instead of a landing made while the probe was off guard.
- `add … --probe "<command>"` files a card and registers its probe in one call.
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

A new tag is the owner's.
`add`, bulk `add`, `edit` and the `found` entries of a report refuse a tag that the board does not have yet unless the call carries his words.
The refusal lists the tags that exist, grouped by family when any has one (`the tags that exist, by family: release (release:0.3.0) · no family (ux)`), and says to ask him.
A refused list or report records nothing.
With his words a new tag starts and needs no title or criteria.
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
  A card taken new from a file (`take`) is not refused: it leaves off each tag that is closed here, and the take says which tags it left off.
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
  A parent is set, changed or taken away only with the owner's words, as a new tag is his; a parent the board does not have yet starts with the same words.
  A tag that would become its own ancestor is refused with the path that would close the loop, and nothing is recorded.
  When two copies of the record each set one half of a loop and meet, the half that comes later in the record's order is not taken, on every copy alike, and the tag's history, the board's activity feed and `filed` say so.
  A card still carries any number of tags; its tags are the ones it names, and a tag's parents are not added to it.
  The cards of a tag are those that carry it or a tag under it, at any depth, so moving a tag under another release is one change: the tag's progress in the digest and the cards `show <tag>` and `list tags` count, `tag:<t>` in a card list and `list cards --tag <t>`, its closing question, closing it, putting it away, a question or an item put off until it (`--not-before`, `later --until`) and `gate --tag` all read the cards of the tags under it too, each card once.
  A rule scoped to a tag reaches the briefs of the cards of the tag, so also those of the tags under it, at any depth, and never those of a sibling (7.4 `decide`); it reaches nobody while the tag or a tag above it is closed.
  A record without parents reads as before.
- A decision can be scoped to a tag (`--scope tag:<t>`): it reaches every brief that holds a card of the tag or of a tag under it.
- A card can be filed as already done, as a register entry: `add "<title>" --done [--note "…"] --tag <t>`.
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
  It starts when the debt passes a threshold the owner set (`checkpoint.cards`, `checkpoint.lines`, 4), or, with none set, as on a fresh board, at the release: once no Ready card in the engine's tags can start, which is when the release's work is done and its gate asks for the review.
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
  Once any card that is not dropped carries a reference, the cards in `ready` and `doing` whose result is merged and that would go out under none, or under one of two or more with none chosen, are one item for the owner in `owner`, `next`, the session start, `board --json` and the page.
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
- After every command that records something, after every act on the board page and at every pass of the engine, the tool compares where each reference of a system in the table stands, the columns its cards occupy and whether all of them are done, with where it stood at the last comparison, and and works out what the system should be in now.
  A reference holds one open duty at most, never a queue: when a moment comes, its duty replaces the open one, which the tool closes as skipped; a duty with the same text as the open one is not recorded again.
  When several moments come at once, `done` wins over `back`, `back` over `enter:`, `enter:` over `leave:`, and of two columns the further one (`ideas`, `considering`, `ready`, `doing`, `checking`, `done`).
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
- An open duty never waits on the owner: `next`, `owner`, the session start, `board --json` and the page show the duties apart from what waits on him (7.3, 10.2, 10.3, 12).
