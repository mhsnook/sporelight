# Trust: who decides what an act shows

This is the design for epic #53. It says what is built, what was agreed and is not built yet, and what is still open. The inventory of every state in the app is in [state-machines.md](state-machines.md). A proposal for trust factors and publishing by them is in [trust-model.md](trust-model.md).

## Three separate things

- **Permission** is what a signed-in person may write. It is their role in Better Auth, read from their session by the sync room. A role says what someone may do from now on. It says nothing about what they did before. A request made with an API key acts as an agent, whoever the key belongs to: it never has the editor role, and the sync room does not take a key (`carriesKey` and `roleIn` in `worker/auth.ts`, `auth` in `worker/tracker.ts`).
- **A decision** is an editor's ruling on what one act shows on one question. It is a stored row with its author's id and a time. The table takes inserts from editors only, in their own signed-in session, so a row shows its author held the role when they wrote it.
- **Weight** is how much a review counts. Today it is the reviewer's kind: a person's review counts before an agent's. A trust factor per person replaces this in a later slice.

Before this design, "checked by an editor" was worked out from the role a review's author had on the day the page was read. Making a member an editor published everything they had ever sent in, and making an editor a member took their work off the record, including what they had turned down.

## What a reading is

For one act on one question:

1. If an editor's decision stands, the reading is that decision. A decision that the act says nothing on the question leaves it off the record there.
2. Otherwise the reviews of people count, averaged.
3. If no person has reviewed it, the reviews of agents count the same way.

On a question with sub-questions, a decision or review that an act is aligned with a sub-question, with a clear or concrete weight, also counts as aligned with every question above it. A decision carries up until the first question above that has a decision of its own, and a decision made on a question stands over one carried up to it. Several decisions carried up to one question are averaged. A review carries up until the first question above that its author reviewed directly or that an editor has decided, and not at all from a sub-question an editor has decided. Being against a sub-question says nothing above it.

`checked` on a record entry is true when rule 1 gave the reading.

## Which decision stands

- Decisions are added and never changed or removed. Deciding again is a new row.
- The latest decision on an act and a question stands. Two decisions are not averaged. Two with the same time are ordered by id.
- Where acts are marked as the same act, a decision made on the act shown stands over one made on an act shown as it. Otherwise the latest stands.
- The sync room sets who made a decision, from their session, and when, from the Worker's clock, whatever the browser sent. Where the latest decision on that act and question is dated ahead of the clock, the new one is dated one millisecond after it, so the decision an editor just made is the one that stands. The page shows its own values until the room answers. The room sets `same_acts.marked_by` and `proposals.reviewed_by` from the session too.
- A decision is not affected by its author's role changing. Nothing in the working-out reads a role.

## Deactivation

Deactivating someone asks whether their work keeps counting (#57). When it stops, their decisions stop with their reviews: a stopped decision is as if it had not been made, so an earlier decision by someone else stands again, or the reviews decide. Reactivating with the work restored brings the decisions back.

## What editors write

- Publishing a card in `/q/<slug>/review` writes one decision per act and question. Dismissing an entry writes a decision that the act says nothing on each of its questions. No decision is written where the one that stands is the same editor's and says the same. An editor who agrees with another editor's decision adds their own, so it stands if the other's work is stopped.
- An editor's own proposal is their review, like anyone's. It is not checked until an editor decides on it.
- Editors do not have the member's card or review form yet. That comes with trust factors, when an editor's review gets its own weight.

## What members write

- A member reviews waiting reports in `/q/<slug>/review`, or an act on the record from the person's page. Either writes their own reviews and nothing else: the proposal stays waiting, and the editors' card shows what they said. Their review counts at once by rule 2 where no editor has decided.
- The sync room refuses a new review on a question that does not take evidence or is not put to the act's person, and more than 200 new ones from one person in an hour (`checkReviews` in `worker/signed-writes.ts`). A review on file can still be changed or removed.
- A report leaves the queue only when an editor publishes or dismisses it.

## What the migrations did

`0031_decisions.sql` created the table and copied every review whose author was an editor that day into a decision with the same id. `0032_decision_alignment.sql` rebuilt the table so that a decision gives its direction as alignment with the question, the name reviews took in `0030_framed_questions.sql`. It copies no review: on the Preview database, where 0031 ran earlier, an editor's review written since is no longer their decision. The review rows stayed, because code deployed before the migration reads them. `buildTracker` leaves out a review that has a decision's id and the decision's time, which is how the migration copied it. A copied review its author changes afterwards is their review again. Someone who decided as an editor and is a member now reviews such an act by changing that row, since the unique index allows them one review of an act on a question. Those rows can be deleted once no deployed code reads them, and once the two lookups that still read them go to the decision with the same id: the review a member's review was made by confirming (`based_on`), and the reading a proposal's sender gave (`reviewBy`). Until then the unique index on reviews refuses an editor's new review of the same act and question.

A review by someone who had been an editor and was a member by then was not copied. Their role at the time each review was written is not on file.

## Limits

- A decision made by code deployed before the migration is written as a review: production until its deploy finishes, a Preview of a branch that has not merged `main`, and a browser tab opened before the deploy. It counts as a member's review until an editor decides again. Where it changed a review the migration had copied, the copied decision still stands and the change shows under it as a review that does not count.

## Agreed, not built

Agreed with the owner on 24 December 2026:

- Editors write their own reviews, weighed with their own trust factor, as well as decisions.
- A role change does not re-weigh the past: a review keeps the trust factor its author had when they wrote it.
- Disagreement among reviewers lowers certainty about a reading and raises the item's priority for review.
- A bounded curve: any number of low-trust accounts agreeing cannot add up past a ceiling.
- Nothing promotes anyone automatically.

## Open

- The ceiling per kind of account, and whether to record who runs each agent.
- Whether review work is routed by trust or stays one editors' queue sorted by priority.
- Which overrides of a score to build: per person, or also per topic or question list.
- The labels for staff, partner organisations, and internal and external agents.
- Positions set by hand record no author, and a contradiction is tied to a review card.
- A proposal's status is a second answer to "has an editor looked at this", beside the decisions.
