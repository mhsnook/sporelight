# The trust model

This is a proposal for issue #125. Nothing in it is built. What is built today is in [trust.md](trust.md), and every state in the app is in [state-machines.md](state-machines.md).

It follows what the owner has decided:

- A report gathers credibility from those who vouch for it, and is published when it has enough.
- Today's rule becomes one setting.
- Changing how far someone is trusted does not change what was already published.
- An editor's decision stands over everything else.
- Every report needs a source link.
- A report that would change a position an editor set by hand always waits.

## 1. The model

**A voice** is an account: a member, an editor, the news reader, another agent, and later a partner instance. It has a **trust factor** from 0 to 90, set by editors.

**A vouch** is one voice saying what one act shows on one question, or that it says nothing there. It is a row in `reviews`. Today's rows map onto it like this:

| Row | What it is in the model |
|---|---|
| A member's review (`OwnReview`) | A vouch |
| The review `propose` writes for whoever sent a report in | The sender's vouch |
| The news reader's review, and any agent's | A vouch, with that agent's factor |
| A review made by confirming another (`based_on`) | A vouch. The person is taken to have read the source themselves |
| An editor's decision (`decisions`) | Not a vouch. It is a ruling, and needs no credibility |
| A proposal (`proposals`, `proposal_items`) | Not a vouch. It records what came in from which source, and by whom |
| A search lead (an item with no act) | Not a vouch, and nobody has vouched for it yet |

**Credibility** belongs to one act on one question. It is worked out from the vouches given there, following same-act marks, with one vouch per voice. A vouch carried up from a sub-question adds nothing to the question above: the sub-question is published, and the published reading carries up as decisions do now.

### The formula

For the voices that agree, with factors *f* as fractions and *m* the highest of them:

> credibility = 1 − the larger of: (1 − f₁)(1 − f₂)…, and (1 − m)²

The first part is the demo's formula. The second is the bound: however many agree, together they count for at most two voices as strong as the strongest one. For one or two voices the bound never applies, so the result is always the demo's. It first applies at three. Results are rounded to a whole number.

| Voices that agree | Demo's formula | Proposed |
|---|---|---|
| Staff 80 | 80 | 80 |
| Member 50 | 50 | 50 |
| News reader 30 | 30 | 30 |
| Member 50 and news reader 30 | 65 | 65 |
| Partner at 60 who sends 80 (60% of 80) | 48 | 48 |
| Two members at 50 | 75 | 75 |
| Three members at 50 | 88 | 75 |
| Ten members at 50 | 100 | 75 |
| Three agents at 30 | 66 | 51 |
| A hundred agents at 30 | 100 | 51 |
| Member 50 and ten agents at 30 | 99 | 75 |
| Editor 80 and member 50 | 90 | 90 |

The first five rows are the demo's five reports, and all five come out as the demo shows them.

There is a factor below which no number of accounts can publish: at a threshold of 60 it is 36, and at 80 it is 55. This replaces the separate ceiling per kind of account that `trust.md` lists as open.

**Disagreement.** Vouches are grouped into four sides: for, against, mixed, and says nothing. The side with the highest credibility leads. Its credibility is then multiplied by one minus the credibility of all the other voices together. A tie leads nowhere and waits.

| For | Against | Result |
|---|---|---|
| Member 50 | News reader 30 | 35 |
| Editor 80 | Member 50 | 40 |
| Two members at 50 | Member 50 | 38 |
| Editor 80 | News reader 30 | 56 |

The published direction and weight are the average of the leading side's, by `average` in `shared/standing.ts`, as now.

### When it is computed, and what is stored

A reader's browser works out positions from public tables, and it cannot see factors. So the sync room does this part:

- **When a review is written**, the room records the author's factor at that moment in a table only editors read. A later change of trust does not touch it. Changing one's review is writing it again, with the factor of that day.
- **In the same commit**, the room works out the credibility. If it reaches the threshold and the settings allow it, the room adds a row to `decisions`.
- **For a report that is still waiting**, credibility is not stored. Editors' pages work it out from the recorded factors.

The room also works it out again when an editor marks two acts as the same, or gives an act its missing date. Changing a factor or a setting publishes nothing by itself. A waiting report that already reaches the threshold is marked so in the editors' queue, and an editor can publish it there.

Two actions change factors already recorded, on reports still waiting only: accepting a new account gives its earlier reviews the factor it now has, and deactivating someone with "count for less" lowers theirs.

The room does not publish by credibility, and the report waits for an editor, when:

- an editor's decision already stands there;
- the answer sits across from a position set by hand, on that question or on one above it that the reading would carry to;
- the act has no date;
- no source on file for it has a link;
- it was published this way before and still stands. A second answer needs an editor.

### What "published" means, and how `decisions` fits

An act is published on a question when a row in `decisions` with a direction stands there. That is already what `editorsVerdict` in `src/lib/build-tracker.ts` asks, and `/news`, the Atom feed and `storyTimes` in `src/lib/feed.ts` already take their times from those rows. Publishing by credibility writes the same kind of row, with a new column, `basis`, that says how it came about:

| `basis` | Meaning | `decided_by` |
|---|---|---|
| `decision` | An editor ruled on it. Every row today | The editor |
| `editor_vouch` | It reached the threshold with an editor among those who vouch | That editor |
| `trust` | It reached the threshold without one | A fixed identity, like the news reader's |

One rule changes in `standingAmong`: a `decision` row stands over the other two whatever their times. This matters when an editor's work is stopped and later restored.

A decision row, of any basis, is never edited to say something else. The feed's times therefore never move back.

## 2. States of a report

A report here is one act on one question, with its source.

| State | In rows |
|---|---|
| Lead | An item with no act. An article was found and nobody has read an act out of it |
| Waiting | An act and at least one review. No decision stands |
| Published on trust | The standing decision has a direction, and `basis` is `trust` or `editor_vouch` |
| Published by an editor | The standing decision has a direction, and `basis` is `decision` |
| Turned down | The standing decision says the act says nothing there, whatever its `basis` |

Two marks can sit on top of a state. They are worked out for editors and put the report first in the queue:

- **Across a set position**: the report's answer is on the other side of a position set by hand.
- **Needs another look**: it was published on trust, and with the reviews as they are now it would not reach the threshold it was published at. Someone disagreed, or changed or removed their review. A change of factors or settings never causes this mark.

| From | What happens | Who | To | Written |
|---|---|---|---|---|
| Nothing | A report is sent in or found | Member, editor, agent, news reader | Waiting, or Published on trust if it reaches the threshold | Act, report, review, proposal; a decision if published |
| Nothing | An article is found that could not be read | News search | Lead | Proposal and item |
| Lead | Someone reads the act out of it | Member (piece 6) or editor | Waiting for a member's; Published by an editor for an editor's | Act, report, and a review or a decision |
| Waiting | Someone vouches, below the threshold | Member, agent, editor | Waiting | Review |
| Waiting | Someone vouches and it reaches the threshold | Member, agent, editor | Published on trust, or Turned down if the leading side is "says nothing" | Review, and a decision by the room |
| Waiting | An editor publishes or dismisses | Editor | Published by an editor, or Turned down | Decision |
| Published on trust | Someone disagrees, or a review is changed or removed | Member, agent, editor | The same state, marked as needing another look | Review |
| Published on trust | An editor decides | Editor | Published by an editor, or Turned down | Decision |
| Published by an editor, or Turned down | An editor decides again | Editor | Published by an editor, or Turned down | Decision |
| Published by an editor, or Turned down | Someone reviews it | Member, agent | No change | Review, listed as not counting |
| Any published or turned down | The work of an account it rested on is stopped | Editor | See question 5 | `reviews_stopped_at`, and `stopped_at` on a trust row |
| Any | A factor or a setting changes | Editor | No change | The factor or the setting |

When nothing in a proposal is waiting any more, the room marks it `reviewed`. The queue can then come from the decisions alone, which also settles F32 in #110.

## 3. The settings

| Setting | Choices | Default |
|---|---|---|
| What publishes a report | **An editor's decision** only; **an editor's vouch**: it reaches the threshold and an editor is among those who vouch; **trust**: it reaches the threshold | An editor's decision |
| What a waiting report does | **Counts** toward positions at once, marked as waiting; **waits**: it is listed on `/news` as waiting and is on nobody's record | Counts |
| Threshold | 10 to 95 | 60 |
| Factors | 0 to 90 for each kind, below | Below |

**The defaults for the first two settings reproduce today's behaviour exactly.** Only a decision publishes, and until then a waiting report counts by today's order: people's reviews averaged, then agents'. The threshold and the factors then change nothing the public sees, and editors can look at what they would do before turning them on.

The demo is "trust" with "waits". Its "Always wait for an editor" is "an editor's decision" with "waits".

With "an editor's vouch", an editor's own submission publishes at once: 80 passes 60, and they are an editor. It would not pass a threshold above 80.

| Kind | Default factor | Notes |
|---|---|---|
| Editor | 80 | Signed in as themselves. A request with an API key never counts as an editor's |
| Staff | 80 | A person an editor has marked as staff. This is a kind for trust and not a role in Better Auth, since they may do what a member may |
| Member | 50 | A person an editor has accepted. See question 1 |
| News reader | 30 | The built-in one |
| Partner | 60 | Applied to the confidence they send. Not used until instances can connect |
| New account | 0 | Someone who signed in and has not been accepted, and any agent that signed itself up. An editor accepts a person as a member or staff, and gives an agent a factor of its own |
| Deactivated | 20 | Used when an editor picks "count for less" on deactivating someone |

At 0, a review is kept and listed, adds nothing to credibility, and takes nothing away. Zero is needed because anyone can make accounts. At 20 each, one accepted member and a second account of their own reach 60.

An editor can set a person's factor for everything, or for one question and everything under it. The closest one applies: the question itself, then the question above it, then the person's own, then their kind's. An override for a cohort of members is left out, since the owner decided against cohorts.

## 4. The schema

Three migrations, in pieces 2, 3 and 4. Open pull requests already use the next numbers, so none are given here.

**Public, synced**

| Change | Why |
|---|---|
| `decisions.basis`, `TEXT NOT NULL DEFAULT 'decision'` | How the row came about |
| `decisions.stopped_at`, nullable | Set by the Worker on a trust row whose vouches were stopped, cleared if they are restored |
| `site.publishes_on`, `TEXT NOT NULL DEFAULT 'decision'` | The pages have to describe the rule in force |
| `site.waiting_reports`, `TEXT NOT NULL DEFAULT 'counts'` | A browser needs it to work out positions |
| `reports.words_found`, nullable | Whether the quote was found in the fetched page. Only if question 4 is answered with (b) or (c) |
| One row in `people` | The fixed identity for `trust` rows, which `decided_by` has to point at |

**Synced, read by editors only**

| Table | Holds | Who writes it |
|---|---|---|
| `trust_settings` | One row: the threshold and a factor for each kind | Editors |
| `trust_people` | `person_id`, `question_id` or null, a kind or a factor, `reason`, `set_by`, `set_at`. Rows are added and never changed, and the latest stands, as in `decisions`. This is also the record of who changed someone's standing and why | Editors. The room sets `set_by` and `set_at` |
| `review_trust` | `review_id`, the kind and the factor when it was written | The room only |
| `publication_trust` | `decision_id`, the credibility and the threshold it was published at | The room only |

**Read by the Worker only**: nothing yet. Partners' keys will need such a table.

A reason about a person never goes in a public table. Neither does a factor, since `reviews`, `people` and `decisions` are all public.

**Safe for the code already deployed**

- Every new column has a default or may be null, so code that does not know it can still insert. A row it adds to `decisions` gets the basis `decision`, which is what it is.
- Code that does not know `basis` shows a trust row as "Checked by an editor". No such row exists until an editor changes the setting, which only the new code offers. After that it can still show on a Preview of an older branch and in a tab opened before the deploy.
- `standingAmong` in older code picks the latest row. The room writes no trust row where an editor's decision stands, so both give the same answer, except after stopped work is restored.
- Older code writes a review with no row in `review_trust`. Such a review takes the factor its author's kind has when credibility is next worked out, and the room records it then.
- Reviews already on file are given a factor by the first migration, from their author's kind on that day. Their authors' standing when they wrote them is not on file. Members already on file start as new accounts if question 1 is answered with (b), and an editor accepts them.
- The room sets `basis` on any decision a browser sends, so nobody can send in a trust row.

The room can do this in `SignedWrites.write` in `worker/signed-writes.ts`. party-db sends browsers what the adapter returns, after applying each table's access rule, so rows added there go in the same commit and factors reach editors only. Checked by reading party-db 0.2.0, not by running it.

A submission made with a person's API key is stored under that person's id. `propose` has to be told when a request carried a key, so the vouch gets a new account's factor and not the person's. Whether people may make keys at all is open in #140.

## 5. What members can do, and what pages say

| Step | A new account | An accepted member |
|---|---|---|
| Sign in | A person on file, shown under the name they choose | The same |
| See the queue | Every waiting report, with its source, words, passage and notes | The same |
| Review a waiting report | Says what it shows, or that it says nothing. Listed under their name. With "counts", it moves the reading at once, as a review from a person's page does today | The same, and it adds credibility |
| Publish | Cannot | Not alone at 50 with a threshold of 60. Their review can be the one that reaches it |
| Send in a report | Waits | Waits, or publishes if another voice already vouches for the same act |
| Read an act out of a lead | From piece 6 | From piece 6 |
| Review something published | Listed, and does not count | The same. On a trust row, it can mark it as needing another look |
| Change or remove their own review | Yes | Yes. Something already published stays |
| Correct an act's words, date or kind, mark two acts as the same, set a position, dismiss a proposal | No. The controls are hidden and the server refuses the write | No, the same |
| See factors, overrides and reasons | No | No |

An editor uses the same queue with their controls added. What they publish there is a decision, as now.

Labels:

| State | Today | Becomes |
|---|---|---|
| Waiting, with "counts" | Not checked by an editor | Waiting for review · counts for now |
| Waiting, with "waits" | Does not exist | Waiting for review · not on the record yet |
| Published on trust, `trust` | Does not exist | Published on the word of a member and the news reader |
| Published on trust, `editor_vouch` | Does not exist | Published on an editor's word |
| Published by an editor | Checked by an editor | Checked by an editor |
| Needs another look, to editors | Does not exist | Needs another look, with the reason |

Who vouched is already public, from the reviews. The number is not shown.

The places that change are:

- `UncheckedTag` in `src/components/RecordItem.tsx`, `src/components/Story.tsx`, and `reviewedByLine`, `readingFromLine` and `ORDER_NOTE` in `src/lib/reviewers.ts`;
- the text of `/`, `/news`, `/editors/news-reader`, `/profile` and `/about`, which say a report counts at once and an editor checks it afterwards;
- `get_record` and `submit_evidence` in `worker/mcp.ts`. `checked` keeps meaning an editor's decision, and a new field says how the reading was published.

What a speaker's followers are presumed to think (`speakerPosition` in `src/lib/build-tracker.ts`) keeps needing an editor's decision, because one report about a speaker moves everyone they speak for.

## 6. Order of work

Sizes are guesses, given against merged pull requests, with tests counted. Small is like #139 (about 300 changed lines, 13 files). Medium is like #134 (about 600 lines, 27 files). Large is like #130 (about 1,700 lines, 26 files).

1. **Members review in the queue.** Medium to large. No migration.
   - `/news/review` and `/q/<slug>/review` move out of the `_editor` layout, and anyone signed in can open them.
   - A member sees each waiting report they have not reviewed, and answers with a direction and a weight, or that it says nothing. That is their review. It counts at once, by today's rule, and comes before the news reader's.
   - The report stays in the editors' queue, showing who has reviewed it.
   - Editors' controls sit inside one wrapper. Each has a test that the server refuses a member's write.
   - The room refuses a new review on a question that is not taking evidence or is not put to that person (F02 in #110), and more than a set number from one person in an hour.
   - Leads are left out for members.
   - It does not shorten the editors' queue. Nothing leaves that queue without an editor until piece 4, and the daily news search still pauses when no editor has reviewed anything for a day (`queueState` in `worker/news.ts`).
2. **Factors, recorded and shown to editors.** Large, with a migration. `trust_settings`, `trust_people` and `review_trust`; the formula as one tested function; the room recording a factor with each review. `/editors/trust` has the defaults, the contributors, accepting someone and marking them as staff, and a preview of what the settings would do to the reports really waiting. Nothing public changes.
3. **Publishing on an editor's vouch.** Large, with a migration, and the one with the most risk, since it touches what every page shows. `basis`, the two columns on `site`, `publication_trust`, the room writing the row, the setting with its first two choices, and the labels. It ships set to today's rule. Turning on "an editor's vouch" makes an editor's own submission publish at once.
4. **Publishing on trust.** Medium to large, with a migration. The third choice in the setting, the fixed identity, `stopped_at`, the mark for another look, and the check on typed quotes if question 4 asks for it. The page is fetched after a report is stored, so such a report would publish a little after it is sent.
5. **The setting that waiting reports wait.** Small to medium. One condition in `buildTracker`, and the texts that describe it. Its column comes with piece 3.
6. **Members read acts out of leads.** Medium. A Worker route that fills in the lead with an act, a report and the member's review in one commit.
7. **Overrides for a question, and "count for less" on deactivating.** Medium. The table exists from piece 2, so no migration.
8. **Loose ends the model makes easier.** Small each: the queue from decisions and not from a proposal's status (F32), who set a position by hand, and the priority of reports people disagree on.
9. **Partners as voices.** After instances can connect (#73), and not sized here. One partner is one voice, at their factor times the confidence they send. Their agents are counted through them.

Pieces 1 and 2 do not depend on each other. Piece 3 needs 2. Pieces 4, 5 and 7 need 3, and piece 6 needs 1.

Not in this plan: weighing two people reading the same article differently from two separate articles. The formula treats both as two voices.

## 7. Questions for the owner

1. **How far is someone trusted when they first sign in?** Anyone with an email address can.
   - (a) As a member, at 50. One person with two addresses can then publish at a threshold of 60, and one person can do it alone by agreeing with the news reader.
   - (b) At 0 until an editor accepts them with one click. They can still review, and under today's rule their review still moves the reading.
   - Recommendation: (b).
2. **What should the threshold be?**
   - (a) 60, as in the demo. A member and the news reader publish together, and so do two members.
   - (b) 80. An editor or staff alone, or a member with staff or an editor. Members and the news reader never publish on their own, however many agree.
   - Recommendation: (a), given 1(b). With 1(a), choose (b).
3. **Which settings should the live site run, once they exist?**
   - (a) Stay on today's rule.
   - (b) "An editor's vouch" as soon as piece 3 is merged. "Trust" after piece 4, once the preview on `/editors/trust` has looked right for a few weeks. Waiting reports keep counting.
   - (c) The demo's settings at once, where waiting reports also stop counting. Everything on the record that no editor has checked would leave it that day.
   - Recommendation: (b).
4. **Must a quote that a person types be found in the page before their report can publish without a decision?** The news reader's quotes are checked today, and people's are not. Some pages cannot be fetched.
   - (a) No, as today.
   - (b) Yes for members and agents. An editor's word is enough for their own.
   - (c) Yes for everyone, editors included. An editor's report from a page that cannot be fetched then waits.
   - Recommendation: (b).
5. **When an editor stops someone's work counting, what happens to what was published on their word?** Lowering their factor changes nothing published. This is about the stronger choice, made when deactivating someone.
   - (a) It stays published and is marked as needing another look.
   - (b) It goes back to waiting where the vouches left no longer reach the threshold it was published at. This matches what stopping an editor's decisions does today.
   - Recommendation: (b).
6. **Does the public see any numbers?**
   - (a) No. `/about` states the rule in words, and each report says who vouched for it.
   - (b) The threshold and the default factors are on `/about`. Anything about a person stays private.
   - Recommendation: (a) first. Opening this later is one access rule, and a number once published cannot be taken back.
