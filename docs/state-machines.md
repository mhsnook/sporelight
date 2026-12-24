# State machines in Sporelight

An inventory of every state machine, explicit or implicit, found by reading `main` at commit `bf651e6` on 19 December 2026. Line numbers are for that commit and will drift. Nothing in the repository was changed and nothing was run.

Sections 10, 11 and 24 describe editors' reviews as they were at that commit. Since `migrations/0028_decisions.sql`, what an editor publishes or turns down is a row in `decisions`, and no reading depends on anyone's role. Each of those sections carries a note saying what changed. The design is in [trust.md](trust.md).

## How to read this

- A reference such as `worker/tracker.ts:71` is a path and line in that checkout. Every reference was checked against the file after this was written.
- "Stored" means a column holds the state. "Derived" means it is worked out from other rows or from a date each time it is needed.
- "Who" uses five actors: a signed-out reader, a member (any signed-in person who is not an editor), an agent (a `people.kind = 'agent'` account using an API key), an editor, and the Worker on a schedule.
- "Enforced" names the layer that refuses a bad transition: a database constraint, the Worker, the sync room's access rules, or only the browser. Editors write to the public collections straight through the sync room (`shared/schema.ts:508-532`), so a rule that lives only in a form does not bind an editor's write made any other way.
- "Confirmed" means the code path was read end to end. "Suspected" means the code allows it but the outcome depends on something not read or not run. "Not verified" marks a claim whose proof lies outside what was read.

### What was not read, and what could not be determined

- `party-db` is not installed in the checkout (`node_modules` is absent). Its server behaviour is **not verified** for the pinned version 0.2.0. A copy of 0.1.0 was read for orientation: its write handler checks the channel, the access policy and the owner column, commits one POST as one transaction, re-reads the writer's identity on each POST, and does not validate a row against the collection's zod schema. Where this document relies on that, it says so.
- Better Auth's internals (how a ban ends sessions, whether `banExpires` is ever set, how an API key becomes a session) were not read.
- Read only by search, not in full: `src/routes/index.tsx`, `src/routes/questions.tsx`, `src/routes/p.$slug.tsx`, `src/routes/_editor.admin.people.new.tsx`, `src/components/QuestionCard.tsx`, `src/components/Hemicycle.tsx`, `src/lib/hemicycle.ts`, `scripts/build-seed.ts`. Test files were read by test name only, and the Playwright flows not at all.

### Contents

Part A, the body and its dates: 1 Dated-row stage · 2 Role and seat · 3 Office holding and asks · 4 The viewed day

Part B, questions: 5 Status and closing · 6 Archiving and news eligibility · 7 What kind of question a row is

Part C, the record: 8 Act · 9 Same-act marks · 10 Review · 11 Reading and the editors' verdict · 12 Weight and direction scales · 13 Standing · 14 Footing · 15 Position set by hand

Part D, what comes in: 16 Proposal · 17 Proposal item and claim · 18 Source · 19 Archive attempt · 20 News run · 21 Article read · 22 Tool run · 23 News feed entry

Part E, people who sign in: 24 Account role and deactivation · 25 Sign-in code and session · 26 Agent sign-up and key · 27 Display name · 28 Sync room connection and access · 29 Comment · 30 The Worker's built record and feed cache

Part F, UI flows: 31 Review queue and desk · 32 Review entry draft · 33 The /setup page · 34 Small component flows

Then: ranking, error-prone interactions, pure versus concurrent.

Sections 1 to 34 describe 33 machines and one shared rule set (section 12). Section 34 groups nine small component flows.

---

# Part A. The body and its dates

## 1. Dated-row stage

Governs whether a row with `starts_on` and `ends_on` holds on a given day. Roles and office holdings both use it, so it is one machine with two users.

**Where.** `roles.starts_on`, `roles.ends_on` (`migrations/0005_offices_and_terms.sql:7-8`), `office_holders.starts_on`, `office_holders.ends_on` (`migrations/0005_offices_and_terms.sql:29-30`). Predicates: `inEffect` (`shared/schema.ts:104-105`), `stillAhead` (`shared/schema.ts:109-110`), `neverHeld` (`shared/schema.ts:113`). Ordering by stage: `stage` and `byClaim` (`src/lib/build-tracker.ts:406-413`). A second implementation in words: `claimLabel`, `claimTag`, `spanOf` (`src/lib/position.ts:136-166`). A third in SQL: `worker/reader.ts:49` and `worker/reader.ts:59`.

**States.** All derived from the two dates and a day.

| State | Rule |
| --- | --- |
| in effect | `starts_on` is null or `<= day`, and `ends_on` is null or `day < ends_on` |
| ahead | `starts_on > day`, and `ends_on` is null or `day < ends_on` |
| ended | neither of the above |
| never held (a kind of ended, and before that a kind of ahead) | `ends_on <= starts_on`, both set |

A null start means "since before we kept track"; a null end means "no end known". The end day is excluded.

**Transitions.** The passage of time moves a row from ahead to in effect to ended. An editor changes the dates (section 2). Nothing else.

**Invariants.**
- `ends_on > starts_on` for a row that is ever in effect. Enforced only in the browser, and only for a new role (`src/lib/role-form.ts:60`). An edit may set an end on or before the start on purpose, which is the "never held" state.
- Dates are `YYYY-MM-DD` strings compared as text. The role form checks the format (`src/lib/role-form.ts:57-58`); nothing in the database or the Worker does.

**Gaps.**
- The predicates exist three times: TypeScript, the English labels, and SQL in the article reader. They agree today. A change to one does not change the others. Confirmed.
- `claimLabel` treats `ends_on <= day` before it looks at `starts_on`, as `stage` does, but it is written separately and has no shared test with `stage`.

**Interactions.** Feeds sections 2 and 3. The day comes from section 4.

## 2. Role: a claim on a seat, and who a seat shows as its holder

Governs who is shown as holding, possibly holding, or due to hold each seat.

**Where.** `roles` (`migrations/0001_init.sql:32-39`, dates from 0005, `certainty` from `migrations/0008_certainty.sql:10`, `contest` from `migrations/0009_one_kind_of_claim.sql:23`). Schema `shared/schema.ts:78-98`. Seat rows: `board` (`src/lib/build-tracker.ts:501-515`), `rolesInEffect` and `upcomingBySeat` (`src/lib/build-tracker.ts:234-239`), `roleIn` (`src/lib/build-tracker.ts:521-526`), `claimsOn` (`src/lib/build-tracker.ts:417-427`). Writes: `roleInserts`, `roleEdits`, `endRole` (`src/lib/role-form.ts:102-113`), the form `src/components/RoleForm.tsx:73-86`, ending and deleting `src/routes/_editor.admin.roles.$roleId.tsx:57-131`, defaults for someone running `runningFor` (`src/lib/role-form.ts:77-83`).

**States.**
- Stored per role: `certainty` (certain, likely, possible), `contest` (primary, general, runoff, recount, or null), the two dates.
- Derived per role: its stage (section 1).
- Derived per seat on the viewed day (`src/lib/build-tracker.ts:510-512`): `incumbent` is the first in-effect role, surest first, whose certainty is not `possible`; `alternates` are the other in-effect roles; `upcoming` are roles ahead. The question page then splits seats into held, undecided (no incumbent, some alternates) and vacant (neither) (`src/routes/q.$slug.index.tsx:38-42`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → role | "Add the role", "Add someone running" | editor | sync room (editor role); field checks in the browser only |
| change certainty, contest, dates, affiliation | role form | editor | same |
| open-ended → ended | "End the role" writes `ends_on` | editor | same; the date is not compared with the start |
| ended → open-ended | clear the end date in the form | editor | same |
| role → deleted | "Delete this role" | editor | sync room only. The guard that refuses a delete while anything depends on the role is computed in the browser (`roleDependents`, `src/lib/role-form.ts:141-166`). No table has a foreign key to `roles`, so the database never refuses. |
| ahead → in effect → ended | time | nobody | derived |

**Invariants.**
- A certain claim names no contest. Browser only (`src/lib/role-form.ts:61`). The CHECK constraints allow any pair.
- At most one certain or likely holder of a seat on a day. Not enforced anywhere for roles made on the site. A seed test checks the seeded data only (`scripts/migrations.test.ts:500`). With two, the first in sort order is the incumbent and the other is listed as someone who may hold the seat.
- A person has at most one seat in a body at a time. Not enforced. `roleIn` takes the first match.
- A role's seat and person never change. The form does not offer it (`src/lib/role-form.ts:106`); the sync room would accept it from an editor.

**Gaps.**
- Deleting a role through any path but the page skips the dependents check. A person's page under a question is reached through a role (`src/routes/q.$slug.$decider.tsx:37`), so their record, comments and set position become unreachable, though the rows stay. Confirmed that the guard is browser-only.
- The dependents check reads proposal items, mentions and comments as loaded at that moment (`src/routes/_editor.admin.roles.$roleId.tsx:96-101`). A proposal arriving between the check and the click is not seen. Suspected.
- `runningFor` uses the site's day to choose the next term's start (`src/routes/_editor.admin.roles.new.tsx:64`).

**Interactions.** Seat rows carry each person's standing (13) and footing (14). The roster for a question (who can be read on it, who the news search looks for) is everyone with any role, past or future, on a seat the question is put to (`src/lib/build-tracker.ts:392-401`). Office holders appear in a body only through a role there (section 3).

## 3. Office holding, and who an ask is put to

Governs who holds each key office on a day, and so who an ask of that office is put to.

**Where.** `offices` and `office_holders` (`migrations/0005_offices_and_terms.sql:16-33`, `source_id` from `migrations/0006_shared_questions_and_roles_at_large.sql:16`, `certainty` from `migrations/0008_certainty.sql:11`), `question_offices` (`migrations/0005_offices_and_terms.sql:37-42`), `question_deciders` (`migrations/0004_evidence_model.sql:17-23`). Readers: `sittingByOffice` (`src/lib/build-tracker.ts:247-250`), `sittingFor` (`src/lib/build-tracker.ts:477-480`), `appliesTo` (`src/lib/build-tracker.ts:482-483`), `tenuresOn` (`src/lib/build-tracker.ts:487-490`), `keyPerson` and `peopleOf` (`src/lib/build-tracker.ts:529-542`), `questionsOf` (`src/lib/build-tracker.ts:557-610`). The same rule in SQL for the article reader: `worker/reader.ts:54-59`.

**States.** Stored: the holding's dates and certainty. Derived: its stage; "sitting" (in effect on the viewed day); whether an ask applies to a person (named in `question_deciders`, or sitting in an office in `question_offices`).

**Transitions.** No page writes `offices` or `office_holders`: a search of `src/` for writes to those collections finds none. They come from the seed (`seed/data/us-congress-asks.json`). The sync room would accept an editor's write. `question_offices` and `question_deciders` are written by the question form (`src/lib/question-form.ts:214-224`).

**Invariants.**
- One holder of an office on a day. Not enforced. Unlike seats, every in-effect holder is listed, including `possible` ones, each with a certainty tag (`src/lib/build-tracker.ts:539`).
- An office holder has a seat in the body the ask is viewed through. Not enforced, and relied on: `keyPerson` returns nothing for a holder with no role in that body (`src/lib/build-tracker.ts:529-534`), so someone holding an at-large office with no seat is not shown as asked.
- A person's record on an ask stays theirs outside their tenure (`src/lib/build-tracker.ts:485-490`).

**Gaps.**
- An ask whose office has nobody sitting on the viewed day is put to nobody; the page says so (`src/routes/q.$slug.index.tsx:237`). Reviews and proposals on that ask are still accepted (sections 10 and 17).
- The question form lists an office's holders on the browser's real date, not the viewed day (`src/components/QuestionForm.tsx:56`), while the rest of the page uses the viewed day.

**Interactions.** Decides `isAsk` (section 7). Time-shifted by section 4.

## 4. The viewed day (`as`) and the next-term view

Governs which day every dated row and closing date is evaluated on in the browser.

**Where.** The `as` search parameter (`src/routes/__root.tsx:17-21`), `TrackerProvider` (`src/lib/tracker.tsx:17-68`, the day at `src/lib/tracker.tsx:40`), `today` (`src/lib/tracker.tsx:10`), `TermToggle` (`src/components/QuestionHeader.tsx:61-85`), the banner `ViewedDay` (`src/routes/__root.tsx:91-102`, shown at `src/routes/__root.tsx:112`). `bodies.next_term_on` and `next_term_label` (`migrations/0005_offices_and_terms.sql:12-13`).

**States.** Not stored. Two views: today (no `as`), or a named day. "Next term" is the named day equal to the body's `next_term_on`, offered only while that day is after the browser's date (`src/components/QuestionHeader.tsx:65`).

**Transitions.** Any reader presses "Now" or the next-term button, follows a link that carries `as`, or types one. `as` is kept on every link by `retainSearchParams` (`src/routes/__root.tsx:21`), including links into editor pages.

**What follows the viewed day.** Sections 1, 2, 3 and 5; a commitment's lapse (section 8); footing's clock (section 14, `src/lib/build-tracker.ts:471`).

**What does not.** Acts are not filtered by the viewed day, so a past day still counts acts dated after it. The banner says only seats, key roles and closing dates follow the day (`src/routes/__root.tsx:95`).

**Invariants.**
- `as` is a real date. Only the pattern `\d{4}-\d{2}-\d{2}` is checked (`src/routes/__root.tsx:18`). `2026-02-31` passes. `new Date('2026-02-31')` is an invalid date, which `footingOf` then compares with (`shared/standing.ts:35-40`) and `formatDate` formats (`src/lib/position.ts:95`). Suspected: the banner throws; not run.

**Gaps.**
- "Today" is the day in the site's time zone, one setting in the `site` table that editors change on `/admin` (`dayIn`, `shared/schema.ts`; `today`, `src/lib/tracker.tsx`; `siteDay`, `worker/record.ts`). The browser and the Worker still take it at different moments: the news search from the cron's scheduled time, MCP per call, the Atom feed per build and then cached for five minutes.
- The provider reads `today()` when it renders. A tab left open across the site's midnight keeps yesterday until something re-renders the provider. Suspected.
- An editor who opens the review queue with `as` set reviews against the viewed day: which related questions are offered as open (`src/lib/review-form.ts:188`), which seat a person resolves to, and the "then listed as" preview. The banner is shown. What is written does not depend on the day. Confirmed.
- Three places in the browser use the real date beside values computed on the viewed day: `src/components/QuestionForm.tsx:56`, `src/components/Asks.tsx:90` (beside `src/components/Asks.tsx:148`), `src/components/QuestionHeader.tsx:64-66`.

**Interactions.** A time-shifted view of sections 1, 2, 3, 5, 8, 13 and 14. It is not a second set of machines.

---

# Part B. Questions

## 5. Question status and closing

Governs whether a question is open on a day.

**Where.** `questions.status`, `closed_on`, `closed_note` (`migrations/0004_evidence_model.sql:6-8`), schema `shared/schema.ts:173-175`. `isOpenOn` (`shared/schema.ts:456-457`). Writes: `CloseQuestion` (`src/components/Asks.tsx:63-141`), a new measure's "Closes on" (`src/lib/question-form.ts:117`, `src/lib/question-form.ts:133-134`). Readers: `isOpen` (`src/lib/build-tracker.ts:276`), `entryOf` (`src/lib/build-tracker.ts:305-307`), `questionsOf` (`src/lib/build-tracker.ts:566-582`), `ClosedNote` and `AskStatus` (`src/components/Asks.tsx:14-23`, `src/components/Asks.tsx:145-163`). The same rule in SQL, three times: `worker/news.ts:115`, `worker/reader.ts:41`, `worker/reader.ts:66`.

**States.**
- Stored: `status` in open, resolved, lapsed (CHECK at `migrations/0004_evidence_model.sql:6`); `closed_on`; `closed_note`.
- Derived on a day: open if `status = 'open'`, or if `closed_on` is set and after the day. So there are four effective states: open; open with a closing date ahead; closed as resolved; closed as lapsed.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| open → resolved or lapsed, with a date | "Close this question/measure/ask" | editor | sync room. The date is required by the input's `required` attribute only (`src/components/Asks.tsx:122`) |
| new measure → lapsed with a date ahead | "Closes on" when a measure is made | editor | sync room |
| closed, or closing ahead → open | "Reopen" / "Remove the closing date" clears all three fields (`src/components/Asks.tsx:89`) | editor | sync room |
| closing ahead → closed | time | nobody | derived |

There is no control to change a closing date or note in place: the editor reopens and closes again.

**Invariants.**
- A status other than open has a `closed_on`. Not enforced by a constraint or the schema (`closed_on` is nullable in both). With a null date, `isOpenOn` reads the question as closed on every day, and `entryOf` falls back to the viewed day for its lapse rules (`src/lib/build-tracker.ts:305`).
- `status = 'open'` has no `closed_on`. Not enforced; a date there is ignored.
- A closed question is read as it stood on its closing day (`src/lib/build-tracker.ts:303-305`).

**Gaps.**
- Closing a question does not close what is under it. A measure or ask can be open under a closed parent. On a person's page `questionsOf` then lists the closed parent under "former" and lists nothing beneath it, open or not (`src/lib/build-tracker.ts:572-577`); the sub-question's own page still works and still takes proposals. Confirmed.
- "Resolved" with a date ahead is accepted by the form and shows as "Closes" until the day comes.
- A closed question still accepts proposals and reviews: neither `propose` (`worker/tracker.ts:71-169`) nor the review access rule looks at status. The MCP listing and the article reader's context leave closed questions out, so the model path is the only one that respects it.
- The label on the reopen button uses the real date (`src/components/Asks.tsx:90`); the note beside it uses the viewed day (`src/components/Asks.tsx:148`).

**Interactions.** Decides a commitment's "closed" lapse on the parent (section 8). Decides news eligibility with section 6. Time-shifted by section 4.

## 6. Question archiving, and news-search eligibility

Governs whether a question is listed and searched for.

**Where.** `questions.archived_at` (`migrations/0023_editor_roles.sql:32`), `questions.is_hot` (`migrations/0001_init.sql:54`). Write: `src/routes/_editor.admin.index.tsx:338-341`; `is_hot` through the question form (`src/lib/question-form.ts:188`). Readers: `questionsIn` (`src/lib/build-tracker.ts:273`), `questionsOf` (`src/lib/build-tracker.ts:560`), MCP `list_questions` (`worker/mcp.ts:73`), the news search (`worker/news.ts:112-116`).

**States.** Stored: archived or not (a timestamp or null); in the news or not. Derived: "searched by the daily run" = in the news, not archived, body not a demo, open today.

**Transitions.** Editor presses Archive or Unarchive on `/admin`; editor ticks "In the news". Sync room enforces the editor role.

**Invariants.** An archived question's page still works. Archiving is independent of status: any combination is allowed.

**Gaps.**
- An archived question still takes proposals and reviews, and still counts in every standing. Only lists and the search leave it out.
- The news query has no `parent_id` filter (`worker/news.ts:112-116`) and the form offers "In the news" on any question (`src/components/QuestionForm.tsx:238`), so a measure or ask marked as in the news is searched as a question of its own, with the roster of its body (section 20).

**Interactions.** Section 20 reads eligibility. Section 5 supplies "open".

## 7. What kind of question a row is

Governs how a question is counted and who it is put to.

**Where.** `questions.kind` (`migrations/0001_init.sql:48`), `parent_id`, `chamber`, `implies_on_parent` (`migrations/0007_act_nature.sql:38`), `question_bodies`, `question_deciders`, `question_offices`, `question_relations` (`migrations/0012_review_model.sql:61-68`). Derivations: `isAsk` (`src/lib/build-tracker.ts:275`), `measuresOf` and `asksOf` (`src/lib/build-tracker.ts:280-287`), `seatsPutTo` (`src/lib/build-tracker.ts:386-389`), `appliesTo` (`src/lib/build-tracker.ts:482-483`), `relatedTo` (`src/lib/build-tracker.ts:451-463`). Writes: `newQuestionRows` (`src/lib/question-form.ts:109-157`), `questionEdits` (`src/lib/question-form.ts:193-226`), the review card's "Add a related question" (`src/components/review/ReviewEntry.tsx:753-772`).

**States.**
- Stored: `kind` is `position` or `formal_act`.
- Derived: top-level (no parent); measure (a parent, and no rows in `question_deciders` or `question_offices`); ask (a parent, and at least one such row); smaller step or related (a row in `question_relations`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| made as question, measure, ask or step | the question form, or the review card | editor | sync room |
| position ↔ formal_act | the form's "What it asks" | editor | sync room; the form warns when readings exist (`src/components/QuestionForm.tsx:142-146`) |
| measure ↔ ask | adding the first, or removing the last, link row | editor | The form refuses to save an ask with nobody to put it to (`src/lib/question-form.ts:87`), and edits the links only when the question is already an ask (`src/lib/question-form.ts:199`, `src/lib/question-form.ts:213`). So the form cannot turn one into the other. A direct write can. |
| slug, body, parent | never, by the form | — | browser only (`src/lib/question-form.ts:190-192`) |

**Invariants.**
- `isAsk` does not look at `parent_id`. A top-level question with a link row would count as an ask. The form never makes one.
- `implies_on_parent` is set only on a question with a parent (`src/lib/question-form.ts:138`, `src/lib/question-form.ts:203`). Browser only.
- Sub-questions are one level deep. `rootOf` goes up one level (`src/lib/build-tracker.ts:383`); implied readings go up one level (section 11). Nothing prevents a deeper tree; `questionFamily` walks any depth (`src/lib/feed.ts:61-70`).
- `question_relations` is unique per pair (`migrations/0012_review_model.sql:67`); nothing prevents a question being related to itself or a cycle.

**Gaps.**
- Changing `kind` on a question with a record changes every standing on it at once: a formal-act question reads only acts that bind (section 13) and ignores any position set by hand (`src/lib/build-tracker.ts:366-369`). The set-position rows stay. Confirmed.
- The review card's new question is committed at once and is not undone if the card is abandoned (`src/components/review/ReviewEntry.tsx:795`).

**Interactions.** Decides which rule section 13 applies, whether section 15 is honoured, and what section 11 carries to a parent.

---

# Part C. The record

## 8. Act: date, kind, withdrawal, lapse and "on the record"

Governs what one act is and whether it still binds.

**Where.** `acts` (`migrations/0004_evidence_model.sql:40-50`; `kind` CHECK at `migrations/0007_act_nature.sql:15`; `withdrawn_on` at `migrations/0007_act_nature.sql:27`; `occurred_on` made nullable at `migrations/0022_reviews_come_in.sql:52-55`). Schema `shared/schema.ts:256-269`. Derivation: `entryOf` (`src/lib/build-tracker.ts:300-312`), `dated` (`src/lib/build-tracker.ts:350`). Writes: `propose` (`worker/tracker.ts:120`), `planReview` (`src/lib/review-plan.ts:166-177`), `WithdrawAct` (`src/components/MergeAct.tsx:62-90`).

**States.**
- Stored: `kind` in says, commits, does; `occurred_on` or null; `withdrawn_on` or null.
- Derived per act and question on a day:
  - undated: `occurred_on` is null. Shown, counted toward nothing.
  - `lapse`: `withdrawn` if the act is a commitment and `withdrawn_on <= day`; else `closed` if it is a commitment read through a sub-question that is closed on that day; else none. The day is the question's closing day if it has closed, otherwise the viewed day.
  - `onRecord`: dated, the reading's weight is concrete, and the act is a use of office, or a commitment with no lapse.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → act | a proposal with a reading comes in | member, agent, the Worker's news reader | the Worker (`worker/tracker.ts:117-126`) |
| none → act | publishing a lead or an added entry | editor | sync room |
| facts changed (kind, date, words) | publishing a card whose entry differs from the act that came in | editor | sync room (`src/lib/review-plan.ts:167-168`) |
| in force → withdrawn | "Withdrawn on" with a date | editor | sync room; the control is offered only for a commitment (`src/components/MergeAct.tsx:64`) |
| withdrawn → in force | "Undo the withdrawal" | editor | sync room |
| in force → closed (on the parent) | the sub-question closes | time or editor | derived |

No page deletes an act.

**Invariants.**
- Only a commitment can be withdrawn. The control enforces it; the database and the schema do not. `entryOf` ignores `withdrawn_on` on other kinds, but the Atom feed and the story card print "withdrawn" for any act that has the date (`worker/atom.ts:42`, `src/components/Story.tsx:156`).
- `withdrawn_on` is on or after `occurred_on`. Not enforced anywhere.
- An act's person never changes. No page offers it.
- A concrete reading belongs to a commitment or a use of office. See section 12: not enforced.

**Gaps.**
- An editor who changes an act's kind from commits to says on a card leaves `withdrawn_on` in place. The record stops treating it as withdrawn; the feed still says it was. Confirmed by reading; needs that sequence.
- A lapse of `closed` stops `onRecord` but not the position: `calculate` passes `inForce: e.lapse !== 'withdrawn'` (`src/lib/build-tracker.ts:354`), so a commitment on a measure that has closed still decides the parent's standing as a concrete act. This matches the README ("stay as dated history") only if dated history is meant to decide. Confirmed.
- An act dated in the future is accepted from a reader or an editor (`shared/schema.ts:411`; the review form has no upper bound at `src/components/review/ReviewEntry.tsx:416`). The model path drops future dates (`worker/reader.ts:361`). A future act is the most recent act.

**Interactions.** Sections 11, 13 and 14 read it. Section 9 can show it as another act. Section 5 decides the `closed` lapse.

## 9. Same-act marks

Governs which acts are shown as one.

**Where.** `same_acts` (`migrations/0021_reviews.sql:31-37`), schema `shared/schema.ts:307-312`. Derivation: `asShown` (`src/lib/build-tracker.ts:110-155`). Writes: `MergeAct` (`src/components/MergeAct.tsx:20-30`), `planReview` (`src/lib/review-plan.ts:159-165`).

**States.** Stored: a mark from one act to another, or none. Derived: the act an act is shown as (the end of its chain); for a loop, every act in it is shown as itself (`src/lib/build-tracker.ts:112-120`).

**Transitions.** Editor chooses "Same act as" on a person's page, or picks an act on file in a review card (insert, or update if a mark already exists). Editor presses "Separate" (delete). Sync room enforces the editor role (`shared/schema.ts:531`).

**Precedence when acts are shown as one.**
- Reports: one per source; the shown act's own report wins (`src/lib/build-tracker.ts:130-139`).
- Reviews: one per reviewer and question; the reviewer's review of the shown act wins, otherwise their most recently updated (`src/lib/build-tracker.ts:141-153`).
- Primary source: the shown act's, else the first found among the acts shown as it (`src/lib/build-tracker.ts:128`).

**Invariants.**
- An act is not marked as itself. Database CHECK (`migrations/0021_reviews.sql:36`).
- An act has at most one mark. Primary key on `act_id`.
- Both acts belong to the same person. Browser only: both pickers list one person's acts (`src/components/MergeAct.tsx:17`, `src/components/review/ReviewEntry.tsx:149`). Across people, the reviews of one person's act would count on another's.
- No loops. Not enforced; handled when read.

**Gaps.**
- A mark changes which reviews count without touching any review. Marking an act with only a member's review as the same as one the editors published makes the first read as published (section 11) while its proposal is still pending (section 16). The code expects this (`src/lib/review-plan.ts:162`).
- Separating restores each act's own reviews; an editor's review written on the shown act while they were merged stays there.

**Interactions.** Sits in front of sections 10, 11, 17 and 23.

## 10. Review: one reviewer's judgement

Governs what one identity says an act shows on one question.

**Changed since this was written.** Publishing or dismissing a card no longer writes the editor's review. It adds a row to `decisions` (`migrations/0028_decisions.sql`; schema and access in `shared/schema.ts`): an act, a question, a position and weight or neither, `decided_by` and `decided_at`. The sync room takes an insert from an editor only and refuses every update and delete, so deciding again adds a row and the latest stands. The room does not check which person an editor names in `decided_by`. The last row of the table below describes the code before that migration.

**Where.** `reviews` (`migrations/0021_reviews.sql:12-24`; nullable answers at `migrations/0022_reviews_come_in.sql:60-66`; `based_on` at `migrations/0024_review_based_on.sql:4`). Schema `shared/schema.ts:290-302`. Access `shared/schema.ts:530`. Writes: `propose` (`worker/tracker.ts:124`), `planReview` (`src/lib/review-plan.ts:134-144`), `OwnReview` (`src/components/OwnReview.tsx:44-58`).

**States.** Stored, per reviewer, act and question: no row; a row giving a direction and a weight; a row with both null ("says nothing on this question"). `based_on` points at the review it was confirmed from, or null.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → gives a reading | sending a proposal | member, agent, news reader | the Worker |
| none → gives a reading, copied | "Confirm" on a person's page | member | sync room: owner only |
| none → gives a reading or says nothing | "Review it yourself" | member | sync room: owner only |
| change, or remove | "Change", "Remove" | the author | sync room: owner only. The owner check on update and delete compares the stored row's `reviewer_id` (party-db; not verified for 0.2.0) |
| none or any → editor's reading or says-nothing | publishing or dismissing a card | editor | sync room: owner only, so an editor writes only their own |

**Invariants.**
- One review per reviewer, act and question. Database UNIQUE (`migrations/0021_reviews.sql:23`), tested (`test/worker/sync.test.ts:313`).
- Direction and weight are both set or both null. A zod refinement (`shared/schema.ts:302`). No database CHECK: each column is independently nullable (`migrations/0022_reviews_come_in.sql:60-61`). Whether the sync room applies the schema on a write is not verified. `summarize` skips a review with only one of the two (`shared/standing.ts:120`).
- Only the author changes a review. Sync room, tested (`test/worker/sync.test.ts:304`).
- The reviewed act is by a person the question is put to, and the question is open. **Not enforced.** The foreign keys only require that the act and the question exist.

**Gaps.**
- A member can review any act on any question. With no review from a higher tier on that pair, it becomes a reading there (section 11) and so a standing for the act's person on that question (section 13). The page offers the control only on a record entry or a "says nothing" entry (`src/routes/q.$slug.$decider.tsx:171`, `src/routes/q.$slug.$decider.tsx:188`), but the access rule is the only server check. Confirmed for the access rule as declared.
- A member can choose any weight, including concrete, for any act kind (`src/components/OwnReview.tsx:131-137`). See section 12.
- No page lets an editor change or remove their own published review. `OwnReview` returns nothing for an editor (`src/components/OwnReview.tsx:36`) and a reviewed card is read-only (`src/routes/_editor.news.review.tsx:364`). The only route is a later card that reports the same act, where `review()` updates the editor's existing row (`src/lib/review-plan.ts:136-140`).
- Whether an agent's API key gives it a session in the sync room, and so direct review writes, is not verified. The room's `auth` passes the request headers to Better Auth and refuses a session whose account is deactivated (`Tracker.auth` in `worker/tracker.ts`); a deactivated agent's write is refused, tested (`test/worker/mcp.test.ts`).

**Interactions.** The only input to section 11. Written by section 16's intake and by section 31's publish.

## 11. Reading: what the reviews come to, by tier, and the editors' verdict

Governs what an act shows on a question, and whether the editors have checked it.

**Changed since this was written.** There is no editor tier. An editor's decision is a stored row (`decisions`, section 10), and the latest one on an act and a question stands over every review. Where none stands, rules 0 to 4 below apply to the `person` and `agent` tiers. The editors' verdict is read from the standing decision: `waiting` with none, `published` when it gives a position, `turned_down` when it says nothing. Of the gaps listed below, the first three are closed: a role change alters no reading, and two decisions are not averaged. Stopping an editor's work when deactivating them still sets what they decided back to an earlier decision by someone else, or to `waiting`. The rules as they are now are in [trust.md](trust.md).

**Where.** Not stored (the `readings` table was dropped at `migrations/0021_reviews.sql:49`). `stoppedReviews` and `readingGroups` (`src/lib/build-tracker.ts`), `reviewerTiers` (`src/lib/build-tracker.ts:161-164`), `readingsFrom` (`src/lib/build-tracker.ts:171-198`), `summarize` (`shared/standing.ts:116-127`), `REVIEWER_TIERS` (`shared/standing.ts:102`), `editorsVerdict` (`src/lib/build-tracker.ts:223-226`), `saidNothingOn` (`src/lib/build-tracker.ts:332-342`), `reviewToConfirm` (`src/lib/own-review.ts:13-22`).

**States.** All derived.
- Per reviewer: a tier, from their `people` row as it is now: `editor` if `role = 'editor'`, otherwise their `kind` (`person` or `agent`). A reviewer with no row counts as the lowest tier.
- Per review: stopped or not, from its author's `people.reviews_stopped_at` and `deactivated_at` (`stoppedReviews`). A review is stopped when `updated_at <= reviews_stopped_at`, and every review by its author is stopped while `deactivated_at` is set and not after `reviews_stopped_at`.
- Per act and question: no reading, or a reading with a position (five values), a weight, and `via_question_id` when everything it rests on was implied from a sub-question.
- Editors' verdict per act and question: `waiting` (no editor-tier review), `published` (some editor-tier review gives a position), `turned_down` (every editor-tier review says nothing).
- `checked` on a record entry: the verdict is `published` on the question, or on the sub-question it came through (`src/lib/build-tracker.ts:310`).

**Rules, in order.**
0. Leave out stopped reviews. They stay in the act's list of reviews, marked `stopped`, and decide nothing below.
1. Take the first tier that has any review: editor, then person, then agent.
2. If every review in that tier says nothing, there is no reading, whatever a lower tier says.
3. Otherwise average the positions given on a scale from -2 to +2, halves rounding toward mixed, and average the weights, rounding down.
4. A review of `support` on a sub-question whose `implies_on_parent` is set also counts on the parent as that implied direction, by the same reviewer, if its weight is clear or concrete, the reviewer is in the top tier present on the sub-question, and the reviewer has not reviewed the act on the parent directly (`src/lib/build-tracker.ts:180-188`).

**Transitions.** Any change to a review (section 10), a same-act mark (section 9), a question's `implies_on_parent` (section 7), or a reviewer's `people.role`, `deactivated_at` or `reviews_stopped_at` (section 24).

**Invariants.**
- A reviewer's tier is the tier they had when they reviewed. **Not held.** The tier is read from the current row.
- Within the top tier, "says nothing" loses to any position: reviews with no position are dropped before averaging (`shared/standing.ts:120`), and `editorsVerdict` is `published` if any editor review has a position.
- Deactivation does not change a tier: `reviewerTiers` does not read `deactivated_at`. This is how the retired `editors` identity still counts (`migrations/0023_editor_roles.sql:27`). Whether a deactivated person's reviews count is `reviews_stopped_at`, set only when the editor chooses to stop them.
- A stopped review counts toward no reading in any tier, does not make an editors' verdict, does not carry up from a sub-question, and is not offered to confirm. Tested (`src/lib/build-tracker.test.ts`, "reviews an editor stopped when deactivating their author").

**Gaps.**
- Making a member an editor turns every review they ever wrote into an editors' review. Their own pending submissions read as `published`, appear in `/news` and the Atom feed as checked, and outrank other members' reviews, with no card reviewed. Confirmed (`src/lib/build-tracker.ts:162`, `src/lib/build-tracker.ts:216-226`, `src/lib/feed.ts:91`).
- Making an editor a member does the reverse: everything they published reads as not checked and leaves the published feed, while the proposals stay `reviewed`. Confirmed by the same lines.
- Two editors' reviews of one act on one question are averaged. If one published and one dismissed, the published reading stands unchanged. Confirmed.
- The stop compares against `reviews.updated_at`, which the author's browser sets. A reactivated person whose reviews were left stopped makes an old review count again by changing it. While they stay deactivated, a forward-dated review is still stopped.
- An act whose only reviews are stopped has no reading, so its list of reviews (`reviewersOf`) is empty and the stopped review is shown only on `/admin/accounts/<id>`.
- Stopping an editor's reviews sets the verdict on what they published back to `waiting`, while the proposals stay `reviewed` (section 16).
- Only `support` on a sub-question carries up. A review of `oppose` on a measure says nothing on the parent, whatever `implies_on_parent` is.
- The verdict is computed in one function and read by the record's "not checked" tag, the published feed, the waiting list, the queue's tags and the intake repeat rule, so those agree with each other. They can disagree with `proposals.status` (section 16).
- The database allows `lean_oppose` in `questions.implies_on_parent` (`migrations/0007_act_nature.sql:38`); the schema allows only the four directions (`shared/schema.ts:184`). A row holding it would produce an implied reading no review can give.

**Interactions.** Feeds sections 13, 14, 17 and 23. Depends on sections 9, 10 and 24.

## 12. Weight and direction scales

Not a machine of its own. Two ordered scales that sections 10, 11 and 13 share, and one coupling rule between weight and act kind that nothing enforces.

**Where.** `POSITIONS` (`shared/schema.ts:4`), `DIRECTIONS` (`shared/schema.ts:21`), `WEIGHTS` (`shared/schema.ts:30`), `OWN_WEIGHTS` (`shared/schema.ts:32`), `carriesUp` (`shared/schema.ts:34`), `usualWeight` (`shared/schema.ts:452`), `withWeight` (`src/lib/review-form.ts:131`). Database CHECKs on `reviews.position` and `reviews.weight` (`migrations/0022_reviews_come_in.sql:60-61`).

**Scales.**
- A review's direction is one of four: support, lean_support, mixed, oppose. A reading or a standing is one of five: those plus lean_oppose, which only an average or a calculation produces.
- Weight, lowest first: presumed, passing, clear, concrete. `summarize` and the array order define the ranking.

**The coupling rule.** "Concrete" means a vote, a signature, a pledge or another use of office. Three pieces of code assume a concrete reading belongs to a `commits` or `does` act:
- `onRecord` requires both (`src/lib/build-tracker.ts:309`).
- `calculatePosition` looks only at the weight (`shared/standing.ts:81-89`).
- A formal-act standing looks only at `onRecord` (`src/lib/build-tracker.ts:366-368`).

**Where the rule is and is not applied.**

| Writer | What it does |
| --- | --- |
| reader form, MCP | no weight sent; `usualWeight` gives clear for says, concrete otherwise (`worker/tracker.ts:123`) |
| article reader | the model picks any of passing, clear, concrete for any kind; not checked (`worker/reader.ts:117`) |
| review card | choosing concrete turns `says` into `does` (`src/lib/review-form.ts:131`); the kind can then be set back to `says` (`src/components/review/ReviewEntry.tsx:404`); choosing a lower weight does not change the kind |
| member's own review | any weight for any act (`src/components/OwnReview.tsx:131-137`) |
| database | each column checked on its own |

**Gaps.** Confirmed by reading:
- A `says` act read as concrete decides a position question as a concrete act, and is not on the record for footing or for a formal-act question.
- A `does` act read as clear on a formal-act question leaves the person as "Has not".
- `presumed` is meant for someone else's account of a person (`shared/schema.ts:26`); a member can give it to the person's own words.

## 13. Standing: where someone is listed

Governs the position shown for a person on a question.

**Where.** Not stored. `calculatePosition` (`shared/standing.ts:79-96`), `together` (`shared/standing.ts:57-62`), `newestOf` (`shared/standing.ts:64-67`), `calculate` (`src/lib/build-tracker.ts:353-354`), `agreed` (`src/lib/build-tracker.ts:344-347`), `listingFor` (`src/lib/build-tracker.ts:362-373`), `Standing` (`src/lib/position.ts:3-5`), `standingLabel` (`src/lib/position.ts:54-58`). Also built in the Worker for MCP and the feed (`worker/record.ts:43-54`, `worker/feed.ts:20`).

**States.** Six: support, lean_support, mixed, lean_oppose, oppose, unknown. Each listing carries three values: `calculated`, `set` (section 15) and `standing`, which is the set position if one exists, otherwise the calculated one.

**Rules on a position question**, over the person's dated readings on that question, each marked in force unless its commitment is withdrawn:
1. Readings not in force are left out.
2. If any are concrete, take the most recent day's concrete readings. They give their shared position, a lean if they share only a side, or mixed.
3. If the most recent day's clear readings after that concrete day include one on another side, move one step toward the middle.
4. With no concrete reading, the most recent day's clear readings decide, combined as in 2.
5. With neither, the most recent day's passing readings, as a lean at most.
6. With none of those, the most recent day's presumed readings, as a lean at most.
7. Nothing counted: unknown.

**Rule on a formal-act question.** Take the entries that are on the record (section 8). None: unknown, shown as "Has not". All one position: that position. More than one: mixed. There is no recency rule, and a set position is ignored (`src/lib/build-tracker.ts:366-369`).

**Transitions.** Any change to sections 8 to 11, 15, 7 (kind), 5 (through lapse) or the viewed day.

**Invariants.**
- The same function gives the same answer in the browser, the MCP tools and the feed. Held: all three call `buildTracker`.
- Dates are compared as strings, so every date must be `YYYY-MM-DD`. The reader form and the model path check the format (`shared/schema.ts:411`, `worker/reader.ts:113`); an editor's write through the sync room is not checked for it (not verified whether the room applies the schema).

**Gaps.**
- Anything that comes in counts at once. A member's or agent's proposal of a `commits` or `does` act gets concrete weight (`worker/tracker.ts:123`) and, if it is the most recent concrete act, decides the standing and the seat chart before any editor has seen it. This is as the README describes. One line of page copy says the opposite: a waiting story tells readers it "does not count toward anyone's position until one does" (`src/components/Story.tsx:272`). Confirmed.
- "Most recent" is by day. Two acts on one day are combined, not ordered.
- Step 3 compares sides, and mixed is its own side, so a clear mixed statement after a concrete yes moves the result to "probably yes".
- A reading on a question counts for whoever the act belongs to, whether or not the question is put to them (section 10).

**Interactions.** Read by sections 2 (seat rows), 15, 23, 31 and 32, and by the MCP tools.

## 14. Footing

Governs how solid a standing's evidence is.

**Where.** Not stored. `footingOf` (`shared/standing.ts:32-41`), thresholds `FRESH_DAYS` and `STALE_DAYS` (`shared/standing.ts:3-4`), `NEEDS_ATTENTION` (`shared/standing.ts:44`), called from `contender` (`src/lib/build-tracker.ts:468-473`).

**States.** Six, derived from the dated entries on the person's record on the question and a clock: unknown (no entries), on_record (any entry is on the record), stale (newest older than 730 days), sparse (one entry), fresh (newest within 180 days), established (otherwise). Checked in that order.

**Transitions.** A new or re-dated act; a withdrawal; a sub-question closing; time.

**Invariants.** `on_record` never goes stale (`shared/standing.ts:34`).

**Gaps.**
- The clock is midnight UTC of the viewed day (`src/lib/build-tracker.ts:471`), so the next-term view ages every footing forward and a past view makes later acts look fresh.
- Footing counts every dated entry: a withdrawn commitment, a presumed reading and an unchecked reading each count as an item (`src/lib/build-tracker.ts:469-470`). A person whose only entry is a withdrawn commitment has a standing of unknown and a footing of sparse or fresh. Confirmed.
- Footing is computed from the record even when a position is set by hand, so a set position can show beside "No evidence".

**Interactions.** Reads sections 8 and 11. Time-shifted by section 4. The question page's "thin" filter uses `NEEDS_ATTENTION` (`src/routes/q.$slug.index.tsx:62`).

## 15. Position set by hand, and keep, lift or set

Governs the override editors place on a calculated standing, and what happens when a later act points across it.

**Where.** `set_positions` (`migrations/0012_review_model.sql:47-55`), schema `shared/schema.ts:213-220`. Readers: `listingFor` (`src/lib/build-tracker.ts:370-372`), `acrossFor` (`src/lib/build-tracker.ts:377-380`), `isAcross` (`shared/standing.ts:99`). Decision: `PositionDecision` (`src/lib/review-plan.ts:68-71`), `decisionOf` (`src/lib/review-form.ts:250-255`), `proposalIsAcross` (`src/lib/review-form.ts:243-247`), the desk's `decide` (`src/routes/_editor.news.review.tsx:398-401`), the write (`src/lib/review-plan.ts:205-220`), the panel (`src/components/review/ReviewEntry.tsx:534-613`), "Set our position" (`src/components/review/ReviewEntry.tsx:620-632`).

**States.** Stored per person and question: not set, or set with a position, a reason and a time. Derived for an incoming reading: across (the set position and the reading are on opposite sides; mixed is across from nothing) or not.

**Transitions.** Every one is written by publishing a review card. A search of `src/` finds no other write to `set_positions`.

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| not set → set | "Set our position" on an entry, with a reason, then publish | editor | sync room; the reason is required in the browser (`src/lib/review-form.ts:210`) |
| set → set (new position or reason) | the same link, or "Set a new position" on an across card | editor | same |
| set → set (reason reworded, or nothing written) | "Keep our position" on an across card | editor | same |
| set → not set | "Lift our position" on an across card | editor | same |

**Invariants.**
- One set position per person and question. Database UNIQUE (`migrations/0012_review_model.sql:54`), tested (`scripts/migrations.test.ts:336`).
- The row's id is `question_id:decider_id`. `buildTracker` finds a set position only by that id (`src/lib/build-tracker.ts:209`, `src/lib/build-tracker.ts:371`). The card and the seed follow it (`src/lib/review-plan.ts:207`, `scripts/build-seed.ts:507`); nothing enforces it.
- Set positions exist only on position questions. The link is offered only there (`src/components/review/ReviewEntry.tsx:620`); a kind change can leave one behind (section 7).
- A reading across a set position is decided on by an editor before the page changes. Held for the page (the set position is what shows), and for the card's main question only: see the gaps.

**Gaps.**
- A set position can be lifted only from a card that sits across from it. With no such card waiting there is no control to lift it. Confirmed: "Lift" is offered only inside the across panel (`src/components/review/ReviewEntry.tsx:246-250`, `src/components/review/ReviewEntry.tsx:534`).
- The across check looks only at the entry's main question and main reading (`src/routes/_editor.news.review.tsx:399-400`, `src/lib/review-form.ts:246`). A reading on a related question chosen under "Related proposals", or a reading a measure implies on its parent, is published with no decision asked even when it sits across from a set position there. A cosponsorship is the usual case: the entry is on the measure, which is a formal-act question where `listingFor` returns no set position, so `across` is always undefined. Confirmed.
- "Keep" with no new reason writes nothing, so nothing records that an editor looked.
- A set position stays when the person's record changes in any other way: an act withdrawn, a member's review, a same-act mark. Only an incoming proposal is checked against it.
- A row written with any other id is ignored by the listing and then blocks the card's insert through the UNIQUE constraint. Suspected; needs a write outside the pages.

**Interactions.** Overrides section 13. Sorted to the front of the queue (section 31). Shown as a notice on waiting stories (section 23) and to the sender (`src/components/SubmitEvidence.tsx:46`).

---

# Part D. What comes in

## 16. Proposal

Governs one suggested set of changes from one source, from arrival to an editor's review.

**Where.** `proposals` (`migrations/0004_evidence_model.sql:75-83`; `unread` at `migrations/0012_review_model.sql:43`; `reviewed_by` at `migrations/0023_editor_roles.sql:35`). Schema `shared/schema.ts:327-343`. Writes: `propose` (`worker/tracker.ts:71-169`), `planReview` (`src/lib/review-plan.ts:230`). Callers of `propose`: the reader form (`worker/index.ts:127-141`), MCP (`worker/mcp.ts:196-216`), the news search (`worker/news.ts:197`).

**States.**
- Stored: `status` in pending, reviewed (CHECK at `migrations/0004_evidence_model.sql:80`); `origin` in reader, news_search, partner, model; `unread`, a reason code or null; `reviewed_at`, `reviewed_by`.
- `origin` splits pending proposals into two kinds: a lead that names people and claims nothing (`news_search`, `shared/schema.ts:440`), and a proposal with acts (`reader`, `model`). No code writes `partner`.
- `unread` reasons (`shared/schema.ts:329`): refused (the site answered 401, 403 or 429), unreachable (a fetch error or another status), not_an_article (a type the reader does not read, or too large), no_text (conversion failed or under 200 characters), model_failed (the model call failed, answered out of shape, or the question had gone). Mapped at `worker/article.ts:44-57`, `worker/article.ts:86-91`, `worker/news.ts:71-73`.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → pending | a post to `/api/proposals`, MCP `submit_evidence`, or the news search | member, agent, the Worker (cron or an editor's run) | the Worker: session required, input schema, 6 posts a minute per address (`worker/index.ts:104-113`), at most 500 pending (`worker/tracker.ts:73-76`), dedup (section 17), the question put to the person and not archived |
| pending → reviewed | Publish or Dismiss on a card | editor | sync room (editor role). Nothing checks that the status was pending. |
| reviewed → pending | no page does it | — | the sync room would accept it from an editor |

**Invariants.**
- `reviewed_at` and `reviewed_by` are set exactly when status is reviewed. `planReview` writes all three together; no constraint.
- `unread` is one of the five reasons. Schema only; the column has no CHECK (`migrations/0012_review_model.sql:43`).
- A proposal's source exists. Foreign key. The queue still handles a missing one (`src/routes/_editor.news.review.tsx:190`).

**Gaps.**
- `propose` and `catalogue` run one at a time in the room (`inTurn`, `worker/tracker.ts`), so the pending count, the repeat rule and the commit of one call finish before the next call reads. An editor's write through the room can still land between a call's read and its commit.
- Two editors can publish the same pending card. See the interactions section at the end.
- `propose` refuses an item whose question is archived, or sits under one that is, or is not put to the person; a closed question still takes evidence (`refusalOf`, `worker/tracker.ts`; `isPutTo`, `src/lib/build-tracker.ts`). Someone who typed it in is told why; the search's and the model's items are left out and the rest queued. The day is the Worker's UTC date.

**Interactions.** Creates rows of sections 8, 10, 17 and 18 in one commit. Section 20's skip rule reads `status`, `origin` and `reviewed_at`.

## 17. Proposal item and claim, and the rule for a repeat

Governs each thing a proposal put forward, and whether a new item is a repeat of an earlier one.

**Where.** `proposal_items` (`migrations/0004_evidence_model.sql:87-103`, reduced at `migrations/0022_reviews_come_in.sql:35-48`), schema `shared/schema.ts:348-357`. `proposal_notes`, `proposal_contexts`, `proposal_mentions` hang off it. Derivation: `claimOf` (`src/lib/claims.ts:23-40`), `cameInOf` (`src/lib/claims.ts:5`). Repeat rule: `alreadyProposed` (`worker/leads.ts:94-98`), applied at `worker/tracker.ts:85-98`. Writes: `propose` (`worker/tracker.ts:117-126`), `planReview` (`src/lib/review-plan.ts:192-199`).

**States.** The item's own status column was dropped (`migrations/0022_reviews_come_in.sql:48`). What remains:
- Stored: `act_id` (null on a lead), `excerpt` (set on a lead).
- Derived claim verdict:
  - a lead, or an item whose act is gone: `turned_down` if the proposal is reviewed, otherwise `waiting` (`src/lib/claims.ts:25-27`);
  - an item with an act: the editors' verdict on that act and the item's question (section 11).

So the lifecycle across tables is: lead → (published: an act, report and review are written and the item is pointed at the act) or (dismissed: only the proposal's status changes); item with an act → published or turned down by an editor's review, or neither while it waits.

**The repeat rule.** A new item is dropped if the same source already has an item for the same person and question and either the new one is automated (news search or model), or the earlier one was not turned down, or the words are the same. So a reader can bring a better quote after a rejection; the search cannot.

**Invariants.**
- Items that share an `act_id` describe one act. Relied on by `draftEntries` (`src/lib/review-form.ts:57-58`).
- A lead's act, when published, takes the item's id as its id (`src/lib/review-form.ts:57`). Not stated anywhere; it is why two editors publishing one lead collide.
- An item's person and question match its act's. Not enforced; `propose` writes them together.

**Gaps.**
- A claim's verdict and its proposal's status are two separate facts and can disagree: a pending proposal whose act reads as `published` (through a same-act mark, or through its sender becoming an editor), or a reviewed proposal whose act reads as `waiting` (its reviewer became a member). The waiting feed requires both pending and `waiting` (`src/lib/feed.ts:134-136`); the queue goes by status alone. Confirmed.
- "Turned down" in the repeat rule is derived, so the rule's answer changes when a reviewer's tier changes.

**Interactions.** Read by sections 23, 31 and 32, and by the role dependents count (section 2).

## 18. Source: catalogued, reported, dated

Governs one URL's row: whether it backs anything, and where its publish date came from.

**Where.** `sources` (`migrations/0004_evidence_model.sql:26-38`, `published_on_from` at `migrations/0017_source_published_from.sql:5`), schema `shared/schema.ts:240-253`. Precedence: `PUBLISHED_ON_FROM` (`shared/schema.ts:225`), `replacesPublishedOn` (`shared/schema.ts:237-238`), `isPublishDay` (`shared/schema.ts:233`). Writers: `propose`, `catalogue`, `notePublishedOn`, `setArchiveUrl` (`worker/tracker.ts:174-219`), `datingOf` (`worker/tracker.ts:38-39`), the card's date control (`src/lib/review-plan.ts:223-228`, `src/components/review/ReviewCard.tsx:307-329`), the archive address (`src/components/ArchiveControls.tsx:36-44`). Date finders: `publishedOnPage` (`worker/publish-date.ts:78-156`), `hitPublished` (`worker/leads.ts:52-55`), `fetchPublishedOn` (`worker/article.ts:96-99`).

**States.**
- Derived: catalogued only (no report points at it: an article the reader read and found nothing in) or reported (at least one report). The archiving pass calls a reported source "published" (`worker/archive.ts:229-234`).
- Stored date provenance: null (nothing known), search, page, editor. `published_on` may be null with provenance `editor`, which means "an editor says it is not known" and keeps automated dates off.
- Stored `archive_url`: none or an address (section 19).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → row | first proposal or first read of the URL | the Worker | unique URL (`migrations/0004_evidence_model.sql:29`); a clash is retried once |
| catalogued → reported | a report is written at intake or on publish | the Worker, editor | derived |
| date: null → search → page | the search result's date, then the page's own | the Worker | `replacesPublishedOn`: strictly higher only |
| date: any → editor (a day, or not known) | the card's date control | editor | sync room; the day's range is checked in the browser's plan (`src/lib/review-plan.ts:223-225`) |

**Invariants.**
- An automated date never replaces an editor's. Held in the Worker (`worker/tracker.ts:38-39`).
- `published_on` and `published_on_from` move together. Held by the Worker's writers and the card; the two columns are independent in the database.
- A publish day is between 1991-01-01 and today. Applied to a page's date (`worker/publish-date.ts:56`) and an editor's (`src/lib/review-plan.ts:223`). **Not** applied to a search result's date, which is checked for shape only (`worker/leads.ts:53-54`). Confirmed.

**Gaps.**
- A reader's source is dated after the response, in `waitUntil` (`worker/index.ts:137`, `worker/index.ts:143-146`). If that fetch fails the source stays undated with no retry.
- "Reported" now happens at intake: `propose` writes the report with the act (`worker/tracker.ts:122`). So the archiving pass picks up sources from unreviewed submissions. The README's wording ("each published source") reads as if an editor had published it.
- A publish date is bounded by the latest day it is anywhere (`latestDayAnywhere`, UTC+14), in the Worker and on the review form, because a publisher dates a page on its own calendar. The reader keeps an act's date after the site's day only when it is the day the page itself is dated.

**Interactions.** Section 19 archives it. Section 21 points at it. Section 23 groups stories by it.

## 19. Wayback archive attempt

Governs the effort to get an archived copy of each reported source.

**Where.** `archive_attempts` (`migrations/0011_archive_attempts.sql:7-22`), `sources.archive_url`. All of `worker/archive.ts`: `step` (`worker/archive.ts:210-226`), `settle` (`worker/archive.ts:185-207`), the due rule (`worker/archive.ts:231-235`), `archiveSources` (`worker/archive.ts:238-278`), `archiveNow` (`worker/archive.ts:288-326`). Entry points: the cron (`worker/index.ts:212`), `POST /api/archive` (`worker/index.ts:85-98`), the button (`src/components/ArchiveControls.tsx:21-34`).

**States.** Stored in `archive_attempts.outcome`, with `attempts`, `next_try_at`, `job_id`:

| State | Meaning | Due again |
| --- | --- | --- |
| (no row) | never tried | now |
| requested | Save Page Now accepted a job | at once |
| failed | no capture yet | 12 h, doubling: 12, 24, 48, 96, 192 |
| no_key | nothing found and no key to ask with | 7 days, or as soon as a key exists |
| gave_up | refused by the archive, or six failures in a row | never |
| archived | an address was stored on the source | never |

A run can also end in `stop` (the archive is down, rate-limiting or refusing the key). That writes nothing for the source it was on (`worker/archive.ts:252-255`).

**Transitions.** One `step` per source: if a job was requested, ask its status; else look for an existing capture near the time recorded (or the time asked); if found → archived; if a job had been asked for and nothing appeared → failed; if no key → no_key; else request a capture → requested. The scheduled pass then waits 90 seconds and asks each new job once.

| Who | How |
| --- | --- |
| the Worker on a schedule | every six hours, the five oldest due sources (`worker/archive.ts:14`) |
| member | "Archive now": respects `gave_up` and any back-off (`worker/archive.ts:301-303`), five a minute per person (`worker/index.ts:58`) |
| editor | "Archive now": ignores back-off; or types an address, written straight to `sources.archive_url` |

**Invariants.**
- An address already on a source is never replaced by the pass (`worker/tracker.ts:176`).
- A source with an address is never asked about again (`worker/archive.ts:233`, `worker/archive.ts:300`).
- The same source is not archived by two manual requests at once (section 22).

**Gaps.**
- `archive_attempts.outcome = 'archived'` and `sources.archive_url` null can both be true after an editor removes the address. The pass never picks it up again (no `next_try_at`); the README says so. Confirmed.
- `archiveNow` clears the candidate's outcome before stepping (`worker/archive.ts:305`), so a job already in flight is not asked about and, with a key, a second capture is requested. Confirmed.
- The scheduled pass takes no claim, so it and a manual request can work one source at the same time. The last `INSERT OR REPLACE` wins the attempt row; the first address stored wins the source. Suspected.
- `settle` after the 90-second wait stamps the time the run started (`worker/archive.ts:274`), so back-off is counted from the start of the run.

**Interactions.** Reads section 18's "reported". Writes through the room so browsers see the address.

## 20. News run

Governs one run of the news search, scheduled or started by an editor.

**Where.** `news_runs` (`migrations/0016_news_run_steps.sql:5-17`), `news_run_steps` (`migrations/0016_news_run_steps.sql:25-31`), types `shared/news-run.ts:4-29`. `runNewsSearch` (`worker/news.ts:248-266`), `runLog` (`worker/news.ts:272-286`), `queueState` (`worker/news.ts:308-318`), `searchNews` (`worker/news.ts:110-222`). Entry points: the cron (`worker/index.ts:213-214`), `POST /api/editor/news-search` (`worker/index.ts:31-38`). Reading it back: `runStatus` (`src/lib/news-trace.ts:53-70`), `applyStep` (`src/lib/news-trace.ts:14-33`), `NewsSearch` (`src/components/NewsSearch.tsx:52-105`).

**States.**
- Stored `outcome`: running, skipped, searched, stopped, failed.
- Derived in the browser: a run still `running` an hour after it started is shown as not finished (`src/lib/news-trace.ts:48`, `src/lib/news-trace.ts:57`). The row is never updated.
- Inside a run, in memory: `reads` (up to 15), `modelDown`, `tried`, `deferred`.

**Transitions.**

| Transition | When |
| --- | --- |
| → running | the row is written first, in the background |
| running → skipped | a scheduled run, and automated proposals are waiting, and none was reviewed in the last day (`worker/news.ts:250-257`). An editor's run is never skipped. |
| running → searched | every query ran and the report has no error |
| running → stopped | a search call failed, the queue was full (429 from `propose`), or a model call failed |
| running → failed | the run threw |

Per search hit that names one to three people on the roster: skip if already handled (section 21); defer if 15 articles were read or the model is down; else read it and record a step.

**Invariants.**
- Steps are written in order, one at a time (`worker/news.ts:275-277`).
- A run that cannot be recorded still runs (`worker/news.ts:276`).

**Gaps.**
- Nothing stops two runs at once: the cron and an editor, or two editors. Each checks `alreadyHandled` before reading and both can read the same article; the second `propose` is then dropped as a repeat only if it starts after the first committed. Confirmed that there is no lock; the outcome is suspected.
- After a model call fails, later hits are deferred and nothing is queued for them (`worker/news.ts`). The run page says they are left for the next run.
- A run id the browser sends twice would fail the first insert quietly, attach steps to the earlier run where their sequence numbers are free, and overwrite its outcome. The id is checked for shape only (`worker/index.ts:34`).
- The roster query takes everyone with any role in the question's bodies and ignores the question's chamber (`worker/news.ts:32-41`); `rosterOf` in the browser applies the chamber (`src/lib/build-tracker.ts:386-389`). The reading context then lets every person passed in be read on the root question (`worker/reader.ts:87-88`). Confirmed.
- A skipped scheduled run needs an editor's review to resume. If the only waiting automated proposals are ones no editor will review, the search stays off; an editor's manual run still works.

**Interactions.** Reads section 6 (eligibility), section 16 (the skip rule). Writes sections 16, 18 and 21.

## 21. Article read: one article for one question

Governs whether an article has been looked at for a question, and what came of it.

**Where.** `article_reads` (`migrations/0018_reads_point_at_sources.sql:11-22`). `alreadyHandled` (`worker/news.ts:81-93`), `recordRead` (`worker/news.ts:95-100`), `readOneArticle` (`worker/news.ts:52-76`), `fetchArticle` (`worker/article.ts:67-93`), `readArticle` (`worker/reader.ts:313-378`), `draftFromReading` (`worker/reader.ts:382-410`), `leadFromHit` (`worker/leads.ts:61-79`).

**States.**
- In memory, the outcome of one read (`worker/news.ts:43-47`): `acts`, `no_acts`, `not_read` (with an `unread` reason, and whether the model call itself failed).
- Stored per source and question: `queued`, `no_acts`, `not_read`.
- Step outcomes shown to the editor (`shared/news-run.ts:21`): queued, lead, nothing, failed.
- Per act the model returns: kept, or dropped for one of five reasons, checked in this order (`worker/reader.ts:340-350`): a person the article was not read for; a question not put to that person; words not in the article; a repeat of a person and question; past eight acts.

**Transitions.**

| From the read | Then | Stored |
| --- | --- | --- |
| acts | `propose` as origin `model`; queued > 0 | queued |
| acts | every act was a repeat | no_acts |
| no_acts | the source is catalogued | no_acts |
| not_read | `propose` a lead as origin `news_search` | not_read |
| any | `propose` or `catalogue` failed | nothing, so the next run reads it again |
| any | the queue is full | the run stops |

**Invariants.**
- Each article is read once per question. `alreadyHandled` checks the read log and any earlier proposal item on the question or one under it.
- A kept act's words are in the fetched text. Checked after folding case, spaces, quote marks and dashes (`worker/reader.ts:227-235`).
- A kept act is on a question put to its person. Checked against the context built in SQL (`worker/reader.ts:329-344`).

**Gaps.**
- `not_read` is final. An article that could not be fetched once is never tried again for that question, even if the cause was temporary (a timeout, a 429). Confirmed.
- "The question no longer exists" is recorded with the reason `model_failed` (`worker/news.ts:71`).
- The model path can attach a concrete weight to a `says` act (section 12).
- The reader trial (`dryRunArticle`, `worker/news.ts:229-245`) shares `readOneArticle` and writes nothing to `article_reads`; its result is kept in `tool_runs` (section 22).

**Interactions.** Driven by section 20. Writes sections 16 to 18.

## 22. Tool run: one reader trial or one archive request at a time

Governs the claim a signed-in person's request takes while it runs, and the reuse of a reader trial's answer.

**Where.** `tool_runs` (`migrations/0023_editor_roles.sql:62-69`). `claimRun`, `finishRun`, `dropRun` (`worker/tool-runs.ts:13-40`). Callers: `worker/index.ts:66-98`.

**States.** Per tool and target, derived from the row and the clock: free (no row, or a running row older than five minutes, or a finished row with no result, or a reader-trial result older than a day); running; finished with a reusable result (reader trial only).

**Transitions.** Claim (one statement, so two requests cannot both claim, `worker/tool-runs.ts:17-24`); finish with a result or with none; drop. An archive request always drops its row when it ends (`worker/index.ts:95-97`). A reader trial keeps its result unless it returned an error, and drops the row if it threw.

**Who.** Any signed-in person. Members are limited to five a minute across both tools; editors are not (`worker/index.ts:55-62`).

**Invariants.** One running request per target. Held by the single statement.

**Gaps.**
- A request whose Worker stops mid-way leaves a running row that blocks the target for five minutes.
- The reader trial's key is the question id and the URL; a reused answer is up to a day old and does not reflect a changed roster or new sub-questions.

**Interactions.** Guards sections 19 and 21's manual entry points only. The scheduled archive pass and the news run take no claim.

## 23. News feed entry

Governs what appears in `/news` and the Atom feed, as a published story or a waiting one.

**Where.** Not stored. `buildStories` (`src/lib/feed.ts:88-120`), `buildWaiting` (`src/lib/feed.ts:126-149`), `mergeFeed`, `feedPage`, `pageHolding` (`src/lib/feed.ts:154-184`), the page (`src/routes/news.tsx:146-163`), the Atom feed (`worker/feed.ts:10-36`).

**States.**
- A report is in a published story when its act has a reading on a matching question whose editors' verdict is `published` (`src/lib/feed.ts:91`). Stories are keyed by source and the report's creation time (`src/lib/feed.ts:111`).
- An item is in a waiting story when its proposal is pending, it has an act, its claim's verdict is `waiting` and the claim has a reading (`src/lib/feed.ts:134-136`).
- A story item is "new" if its act was created at or after its report (`src/lib/feed.ts:109`).
- A linked proposal (`?proposal=`) is: waiting (opened and scrolled to), reviewed (a note says so), or absent (`src/routes/news.tsx:155-161`).

**Transitions.** Follows sections 9, 11, 16 and 17.

**Invariants.** The Atom feed never carries anything waiting: it loads no proposal tables (`worker/feed.ts:7`).

**Gaps.**
- A story's time is the report's creation time, which is now the time the proposal came in, not the time an editor published it (`worker/tracker.ts:122`). An item published a week after it arrived enters the feed a week down. Confirmed.
- Membership follows the editors' verdict, so it moves with reviewer tiers (section 11).
- The Atom feed is cached for five minutes per filter pair (`worker/feed.ts:16-18`, `worker/feed.ts:33-34`).

**Interactions.** A read-only view over sections 9, 11, 13, 15, 16 and 17.

---

# Part E. People who sign in

## 24. Account role and deactivation

Governs who is a member, who is an editor, who can sign in, and how the first editor is made.

**Changed since this was written.** A role decides what someone may write from now on and nothing about what they wrote before. Changing it alters no reading (section 11). Stopping someone's work on deactivation stops their decisions with their reviews.

**Where.** Better Auth: `auth_users.role`, `banned`, `banReason`, `banExpires` (`migrations/0023_editor_roles.sql:6-12`). Public copy: `people.role`, `people.deactivated_at` (`migrations/0023_editor_roles.sql:25-26`), `people.reviews_stopped_at` (`migrations/0025_reviews_stopped.sql`), `people.kind` (`migrations/0020_agents.sql:17`). View `active_editors` (`migrations/0023_editor_roles.sql:39`), triggers (`migrations/0023_editor_roles.sql:44-57`). `roleOf` (`shared/account-roles.ts:5`), `ROLE_RIGHTS` (`shared/account-roles.ts:10-13`). The admin plugin and its hook (`worker/auth.ts:43`, `worker/auth.ts:70-82`), database hooks (`worker/auth.ts:84-97`), `grantFirstEditor` (`worker/auth.ts:144-151`), `hasActiveEditor` (`worker/auth.ts:135-137`), `handleSetup` (`worker/index.ts:40-51`), `addPerson` and `syncAccount` (`worker/tracker.ts:226-244`), `signedInAccount` and `signedInPerson` (`worker/auth.ts:191-211`). The request hooks that read the choice for the person's reviews (`hooks.before` and `hooks.after` in `worker/auth.ts`). The pages: `src/routes/_editor.admin.index.tsx`, `src/routes/_editor.admin.accounts.$personId.tsx`, `src/components/AccountControls.tsx`.

**States.** Two stores hold the same two facts.

| Fact | Better Auth (the authority) | Public copy |
| --- | --- | --- |
| role | `auth_users.role`; anything but exactly `editor` is a member | `people.role` in member, editor |
| active or deactivated | `auth_users.banned` | `people.deactivated_at` null or a time |
| reviews stopped | not kept; the choice comes with the request | `people.reviews_stopped_at` null or a time |

Derived: "an editor who can act" (role editor and not banned). The retired `editors` identity is an editor who is banned.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → member | first sign-in, or an agent's sign-up; `addPerson` writes the public row | the person; the Worker | Better Auth |
| member → editor | `/admin` role select | editor | Better Auth's admin rights; the hook refuses a role that is not one of the two, and an agent (`worker/auth.ts:74-75`) |
| no editor → first editor | `POST /api/setup` | a signed-in person, not an agent | one SQL statement (`worker/auth.ts:146`); `FIRST_EDITOR_EMAIL` if set |
| editor → member | `/admin` | editor | hook (`worker/auth.ts:77-81`) and trigger refuse the last editor who can act |
| active → deactivated | `/admin` Deactivate (a ban with no expiry), choosing `keep` or `stop` for their reviews | editor | same; `hooks.before` refuses a ban without a choice. `stop` sets `reviews_stopped_at` to the deactivation time; `keep` leaves it as it was |
| deactivated → active | Reactivate, choosing `restore` or `leave` when their reviews were stopped | editor | Better Auth; `restore` clears `reviews_stopped_at`, `leave` keeps it |
| ban or unban → public copy | the request's `hooks.after` calls `syncAccount` with the choice, one write, which also closes the person's sockets | the Worker | tested (`test/worker/roles.test.ts`) |
| any other change → public copy | the `user.update.after` hook calls `syncAccount` | the Worker | — |

**Invariants.**
- At least one editor who can act, once there is one. Three layers: the page disables the control (`src/routes/_editor.admin.index.tsx:173`, `src/routes/_editor.admin.index.tsx:221`), the hook refuses with a reason, the trigger refuses inside the write. Tested (`test/worker/roles.test.ts:114-122`, `scripts/migrations.test.ts:819`).
- Only one person becomes the first editor. One statement; tested (`test/worker/roles.test.ts:35`).
- An agent is never an editor. The hook and `/api/setup` (`worker/index.ts:43`); no database rule.
- `people.role` and `people.deactivated_at` equal the Better Auth values. Kept by hooks only. Nobody writes `people` through the sync room (`shared/schema.ts:570`, tested at `test/worker/sync.test.ts:119`).
- The Worker and the sync room read the role from the session, never from the public copy (`worker/auth.ts:191-194`, `worker/tracker.ts:45-48`). The public copy is read for display, for reviewer tiers and for stopped reviews (section 11).
- A deactivated account has no session anywhere, including through an agent's API key, which Better Auth's plugin does not check against a ban. `sessionOf` and `Tracker.auth` check `banned` (`isBanned` in `worker/auth.ts`), and `route` in `worker/index.ts` reads the session of any key sent to Better Auth's own routes first, so a deactivated agent cannot make a new key there. Tested (`test/worker/mcp.test.ts`).
- A deactivated person's display name is not shown: comments, the list of reviewers, and `get_record` show "A deactivated account" or null (`nameHidden` in `shared/schema.ts`). The retired `editors` identity keeps its name. The name is still in the synced `people` row.

**Gaps.**
- `addPerson` always writes `role: 'member'` (`worker/tracker.ts:227`), and `syncAccount` returns without writing when the person has no public row (`worker/tracker.ts:240`). If the row is missing when a role is granted and is added later by the fallback in `signedInPerson` (`worker/auth.ts:209`), the copy says member while Better Auth says editor. The person can act as an editor everywhere, and their reviews count in the member tier. Confirmed as a code path; it needs the first `addPerson` to have failed.
- `handleSetup` grants the role with raw SQL, which runs no Better Auth hook, then calls `syncAccount` itself (`worker/index.ts:44-49`). If that call fails, a second `POST /api/setup` answers 409 and nothing copies the role. Confirmed as a code path.
- Whether a ban can expire is not verified; the page sends no expiry (`src/components/AccountControls.tsx`).
- The choice for the reviews travels as an extra field, `reviews`, in the admin plugin's ban and unban requests. The plugin ignores it, and the database hook cannot see it because the endpoint strips unknown fields, so the request hooks carry it. A ban made any other way (Better Auth's own API without the Worker's hooks) would skip the choice.
- Reviews can be stopped or restored only by deactivating or reactivating.

**Interactions.** Section 11 reads `people.role`. Section 28 reconnects sockets on a change. Section 33 drives the first-editor transition.

## 25. Sign-in code and session

Governs how a reader becomes signed in, and stays so.

**Where.** Better Auth's email one-time-code plugin (`worker/auth.ts:44-51`), `auth_verifications`, `auth_sessions`, `auth_rate_limits` (`migrations/0014_reader_identity.sql:7-21`), `SIGN_IN_CODE_MINUTES` (`shared/schema.ts:485`), the route guard (`worker/index.ts:162-166`). Browser: `CodeSignIn` (`src/components/SignIn.tsx:86-171`), the dialog (`src/components/SignIn.tsx:62-83`), the session subscription (`src/lib/auth.ts:20-26`), `postAsReader` (`src/lib/auth.ts:58-62`).

**States.**
- Server, per address: no code; a code outstanding (five minutes, three tries); used or expired.
- Server, per browser: no session; a session; a session ended by sign-out or by a ban.
- Browser dialog: closed; asking for an email; asking for the code; each with busy and error.

**Transitions.**

| Transition | Trigger | Enforced |
| --- | --- | --- |
| no code → code sent | "Email me a code" | 6 posts a minute per address (`worker/index.ts:164`), Better Auth's three codes a minute per email (README; not verified in code) |
| code → session | the right code | Better Auth: three tries, five minutes (`test/worker/identity.test.ts:41`) |
| session → none | "Sign out", or deactivation | Better Auth |
| code step → email step | "Use another address" | browser |

On any change of the signed-in id the browser resets its sync (`src/lib/auth.ts:24`). A 401 on a post makes the browser re-read the session (`src/lib/auth.ts:60`).

**Invariants.** A code works once. The email address is never sent to a browser other than its owner's (`shared/schema.ts:465-466`).

**Gaps.**
- The code is sent in `waitUntil` and failures are only logged (`worker/auth.ts:49`, `worker/auth.ts:110-122`). With `EMAIL_FROM` unset the dialog moves to the code step and no code arrives.
- The dialog's `then` callback (open the form, focus the comment box) runs when the sign-in call returns, before the person's row has synced; the forms that need the row wait on `peopleReady` (`src/components/Discussion.tsx:98`).

**Interactions.** Creates the `people` row (section 24), opens section 27's dialog, changes section 28's connection.

## 26. Agent sign-up and API key

Governs how an agent gets an identity and proves it.

**Where.** `sign_up` (`worker/mcp.ts:227-253`), `whoami` (`worker/mcp.ts:263-268`), the anonymous and API-key plugins (`worker/auth.ts:57-65`), `auth_api_keys` (`migrations/0020_agents.sql:7`), `KeyRefused` and `sessionOf` (`worker/auth.ts:159-188`), the blocked routes (`worker/index.ts:161`).

**States.** No account; an account with a name and a key; a key refused (unknown, disabled, expired) or over its rate limit (120 a minute, `worker/auth.ts:64`).

**Transitions.** `sign_up` runs four steps in order: make an account with no email (`worker/mcp.ts:237`), set its display name (`worker/mcp.ts:242`), create a key with that session (`worker/mcp.ts:243`), end the session (`worker/mcp.ts:244`). Refused if the request already carries a key (`worker/mcp.ts:228`) or the address is over 6 posts a minute.

**Invariants.**
- `sign_up` is the only way to make an agent. The plugin's own routes answer 404; tested (`test/worker/mcp.test.ts:178`).
- A bad key is never taken for nobody: it is refused with a reason (`worker/auth.ts:172-188`).
- An agent's `people.kind` is `agent`, from the account's `isAnonymous` at creation (`worker/auth.ts:156`).

**Gaps.**
- The four steps are not a transaction and have no cleanup. A failure after the first leaves an account with no key, and possibly no name. Confirmed by reading; no `try` around them.
- Sign-up needs no email and is limited only per address, so one caller can make many agents, each of whose submissions counts at once (section 13).
- No tool or page revokes a key; an editor can deactivate the agent's account, after which the key is refused (section 24).

**Interactions.** An agent's submissions go through section 16 as a reader's. Its reviews count in the lowest tier (section 11).

## 27. Display name

Governs the name shown for a signed-in person.

**Where.** `people.display_name` (`migrations/0014_reader_identity.sql:28`), `displayNameSchema` (`shared/schema.ts:482`). `POST /api/me/name` (`worker/index.ts:148-156`), `setDisplayName` (`worker/tracker.ts:246-248`), the first-comment path (`worker/tracker.ts:253-254`, `worker/tracker.ts:269`). Browser: `NameDialog` (`src/components/NameDialog.tsx:36-74`), `/profile`, `/setup`.

**States.** Stored: unnamed (null) or named. Browser dialog: not asked; asked (by itself after a first sign-in, or by a form with a continuation); declined for this browser session ("Not now", kept in `sessionStorage` per person).

**Transitions.** Unnamed → named by the dialog, the profile page, `/setup`, an agent's `sign_up`, or a first comment that carries a name. Named → renamed by the profile page. Only the Worker writes it.

**Invariants.** A comment's author has a name. Enforced in the Worker (`worker/tracker.ts:254`) and in the browser (`src/components/Discussion.tsx:65`). A name is 1 to 60 characters after trimming.

**Gaps.** Names are not unique. Proposals and reviews do not need one.

**Interactions.** Section 29 needs it. Section 33 asks for it as a step.

## 28. Sync room connection and access

Governs what each connection may read and write, and when it must reconnect.

**Where.** `Tracker` (`worker/tracker.ts:41-64`), the collections and their rules (`shared/schema.ts:506-584`), the browser client (`src/lib/db.ts:7-23`), reset handling (`src/lib/auth.ts:14-26`), the editor layout's remount (`src/routes/_editor.tsx:12-20`).

**States.** Per connection, fixed when it connects: anonymous; signed in as a member; signed in as an editor. Per browser: a sync generation that goes up on each reset.

**Access rules as declared.**

| Collections | Read | Insert, update, delete |
| --- | --- | --- |
| the 16 public tables other than reviews | everyone | editors |
| reviews | everyone | the row's `reviewer_id` only |
| proposals, proposal_items (sliced) | everyone | editors |
| proposal_notes, proposal_contexts, proposal_mentions | signed in | editors |
| comments (sliced by thread) | everyone | delete: editors; no insert or update |
| people | everyone | nobody |

**Transitions.**
- Connect: the room reads the Better Auth session from the request and assigns the role (`worker/tracker.ts:45-48`).
- Role change or deactivation: `syncAccount` closes that person's sockets (`worker/tracker.ts:243`); the browser gets a reset with the reason `identity-changed` and re-reads its session (`src/lib/auth.ts:14-16`).
- Sign-in or sign-out in this browser: the browser resets its own sync (`src/lib/auth.ts:24`).
- Room start: change-log entries for tables no longer served are deleted before any connection is taken (`worker/tracker.ts:55-61`).

**Invariants.**
- A signed-out reader receives nothing from the signed-in tables. Tested (`test/worker/sync.test.ts:143`, `test/worker/sync.test.ts:208`).
- A slice column never changes on a row (`shared/schema.ts:539-540`).
- An editor's transaction lists its writes so each table's batch points only at rows an earlier batch wrote (`src/lib/review-plan.ts:104`, `worker/tracker.ts:144`).

**Gaps.**
- The room checks who may write, not what. Everything in sections 2, 5, 7, 8, 9, 15 and 16 marked "browser only" is open to any editor's direct write. Whether the room applies the collection's zod schema on a write is not verified for 0.2.0; 0.1.0 does not.
- A socket keeps its identity until closed. `syncAccount` returns early when the public copy already matches (`worker/tracker.ts:240`), in which case sockets are not closed. Whether each write re-reads the session is not verified for 0.2.0.
- Unreviewed proposals and their items are readable by everyone, by design (`shared/schema.ts:534-535`).

**Interactions.** Every editor write in sections 2 to 16 passes through it. Sections 24 and 25 change its state.

## 29. Comment

Governs a comment on one person and question.

**Where.** `comments` (`migrations/0019_signed_in_contributors.sql:3-16`), `commentInputSchema` (`shared/schema.ts:497-503`). `handleComment` (`worker/index.ts:115-125`), `comment` (`worker/tracker.ts:252-273`). Browser: `src/components/Discussion.tsx:46-67`, removal at `src/components/Discussion.tsx:86`.

**States.** Absent; posted; removed (the row is deleted). No edit.

**Transitions.** Posted by any signed-in person through the Worker (session, 6 a minute per address, a honeypot field, a name). Removed by an editor through the sync room.

**Invariants.** A comment has a person (`migrations/0019_signed_in_contributors.sql:7`). The thread id is `question_id:decider_id`, built by the Worker; the question and the person must each exist (`worker/tracker.ts:255-260`), but not together on a roster.

**Gaps.** Removal is optimistic with no error shown if it fails (`src/components/Discussion.tsx:86`). A member cannot remove their own comment. A deactivated person's comments stay, shown as from "A deactivated account" (section 24).

**Interactions.** Counted by the role dependents check (section 2).

## 30. The Worker's built record and feed cache

Governs when the Worker's copy of the derived record is rebuilt.

**Where.** `currentTracker` (`worker/record.ts:43-54`), `loadRecord` (`worker/record.ts:10-35`), the feed's cache (`worker/feed.ts:16-18`, `worker/feed.ts:33-34`).

**States.** Per isolate: no record built; a record built for a change-log sequence number and a day. Per feed filter: no cached response; one cached for five minutes.

**Transitions.** Rebuilt when the change log's highest sequence number or the site's day differs from the kept one. Used by the MCP read tools and by `propose` for the repeat rule.

**Invariants.** A write through the room is seen on the next call. Tested (`test/worker/mcp.test.ts:241`).

**Gaps.** A write that skips the change log (the seed, a manual SQL statement, `grantFirstEditor`'s raw update) is not seen until the next logged write (`worker/record.ts:41-42`). The Atom feed builds its own record each time and can be five minutes behind.

**Interactions.** A second place, with its own clock, where sections 11 and 13 are computed.

---

# Part F. UI flows

## 31. Review queue and desk

Governs which card an editor has open and what happens to their work on it.

**Where.** `Queue` and `Desk` (`src/routes/_editor.news.review.tsx:44-443`), `ReviewCard` (`src/components/review/ReviewCard.tsx:47-303`).

**States.** All in component state.
- `tab`: pending or reviewed.
- `selectedId`: a proposal, or none (the first in the list).
- `leaving`: none, publishing or dismissing, for 470 ms.
- `started`: a map from proposal to the work kept on it (drafts, the article note, the publish date).
- `attempts`: a counter that remounts the desk after a failed write.
- `toast`, `error`.
- Card phase: arriving, in, publishing, dismissing (`src/components/review/ReviewCard.tsx:34-41`, `src/components/review/ReviewCard.tsx:90`).
- The desk: `touched`, `finished`, and read-only when the proposal is not pending (`src/routes/_editor.news.review.tsx:364`).

**Transitions.**
- Select another card (click, `J`, `K`): the desk unmounts and hands back its work if anything was touched (`src/routes/_editor.news.review.tsx:379-383`).
- Publish or Dismiss: build the verdict and the writes, mark the desk finished, start the leave animation; when it ends, commit; on failure, restore the work, show the error, reselect the card (`src/routes/_editor.news.review.tsx:129-149`).
- Order: proposals across from a set position first, then oldest first (`src/routes/_editor.news.review.tsx:78-79`).

**Invariants.**
- Nothing on a card is stored until it is published, apart from a question the editor adds. Held by construction.
- The Publish button is disabled while any open entry is missing something (`src/components/review/ReviewCard.tsx:109`, `src/components/review/ReviewCard.tsx:295`).

**Gaps.**
- Kept work is in memory for the life of the page. A reload loses it.
- Drafts are built once from the claims when a card opens (`src/routes/_editor.news.review.tsx:365-374`). If the record changes while it is open (another editor's same-act mark, a member's review), the draft does not follow; the plan is built from the tracker at the moment of publishing.
- The card turns read-only when another editor's review of it arrives, and the list moves on; the first editor's touched work is kept under "started" for a card they can no longer publish.
- Keyboard `A` and `R` click the buttons by element id (`src/routes/_editor.news.review.tsx:102-103`).

**Interactions.** Produces the writes of sections 8, 9, 10, 15, 16, 17 and 18 in one transaction.

## 32. Review entry draft

Governs one act by one person while an editor works on it.

**Where.** `EntryDraft` (`src/lib/review-form.ts:9-44`), `draftEntries` (`src/lib/review-form.ts:51-92`), `addedEntry`, `reportingAct`, `presumedEntry`, `withWeight`, `missingFrom`, `outlook`, `verdictOf` (`src/lib/review-form.ts:99-230`), `ReviewEntry` (`src/components/review/ReviewEntry.tsx:106-749`).

**Modes.** Independent fields that together make the entry's state:

| Field | Values |
| --- | --- |
| where it came from | from the proposal (has items); added by the editor; a presumed entry from a mention |
| `dismissed` | no, yes (an added entry is removed instead) |
| which act | the act as it came in, or new; or another act on file ("Which statement is this?") |
| words | marked in a passage; typed; none yet |
| main question | read, or left out (`mainSkipped`) |
| related questions | per question: not offered, offered, read with a direction |
| weight | none, or one of four |
| set position | none, or a position and a reason |
| decision, when across | keep, lift, set (with a position and a reason) |
| open panels | related, note, set position, passage, facts, person, words, record, add question |

**Rules.**
- Publishable when it has a person, words, a weight, and a reading on the main question or, if that is left out, on some related question (`src/lib/review-form.ts:134-140`).
- Choosing an act on file locks kind and date to that act's (`src/lib/review-form.ts:121-122`, `src/components/review/ReviewEntry.tsx:404`, `src/components/review/ReviewEntry.tsx:416`).
- Choosing concrete turns `says` into `does`.
- The across panel replaces the "then listed as" lines and hides "Set our position" (`src/components/review/ReviewEntry.tsx:502`, `src/components/review/ReviewEntry.tsx:620`).
- A claim that was turned down starts dismissed and sorts after the others (`src/lib/review-form.ts:55`, `src/lib/review-form.ts:83`).

**Invariants.** A set position needs a reason (`src/lib/review-form.ts:210`). A published entry has at least one reading (`src/lib/review-plan.ts:155`).

**Gaps.**
- A date is not required. An undated act is published and counts toward nothing; the card says so (`src/components/review/ReviewEntry.tsx:90`).
- The decision always names the entry's main question (`src/lib/review-form.ts:252-254`), which is the source of section 15's across gap.
- A "set position" left on an entry is discarded when the entry also sits across (`decide(d) ?? …`, `src/lib/review-form.ts:209`), which cannot both be shown at once, so this is consistent.
- Related readings carried over on an added entry are copied from the first entry (`src/lib/review-form.ts:110`), including readings on questions that may not apply to the new person until one is chosen.

**Interactions.** Turned into a verdict for section 31. Previews sections 13 and 15.

## 33. The /setup page

Governs the steps by which a new deployment gets its first editor.

**Where.** `src/routes/setup.tsx:19-93`, `GET` and `POST /api/setup` (`worker/index.ts:172-173`, `worker/index.ts:40-51`).

**States.** Component state: `needed` (unknown, yes, no), `confirmed`, `arrivedSignedIn`, `granted`, `error`. With the session and the person's row they give these screens: checking; taken (with the server's reason); sign in (email, then code); "use this account?" for someone who arrived signed in; pick a name; done (go to the queue).

**Transitions.** Load → ask the server whether an editor is needed. Signed out → the code flow; signing in here counts as confirming. Arrived signed in → must confirm. Signed in, confirmed and needed → post once; success sets `granted`; failure sets the error and `needed` to no. Granted, and a name saved → the queue.

**Invariants.** The grant is decided by the server in one statement (section 24). The page only asks.

**Gaps.**
- `needed` is fetched once. If someone else becomes the editor while this page is open, the post fails and the page shows the reason.
- After a grant the page waits for `role === 'editor'` from the session (`src/routes/setup.tsx:63`). If the session is not re-read (the socket reset that triggers it comes from `syncAccount`), the page stays on "Checking this site…". Suspected.

**Interactions.** Sections 24, 25 and 27.

## 34. Small component flows

Each is a few states in one component. None stores anything itself.

| Flow | Where | States | Notes |
| --- | --- | --- | --- |
| Editor form save | `useSave`, `src/components/form.tsx:57-100` | idle; problems shown; saving; saved; failed | used by the question, role and person forms; the write is confirmed by the server and may finish after the editor has left the page |
| Add to the record | `src/components/SubmitEvidence.tsx:9-43` | idle; sending; sent (duplicate or not, with a link); error | the "sent" screen checks the reading against a set position |
| A member's own review | `src/components/OwnReview.tsx:30-91` | no review; editing; has a review; a failure kept outside the component | hidden from editors |
| Close a question | `src/components/Asks.tsx:63-141` | closed dialog; open dialog; saving; error | section 5 |
| Withdraw, mark as same | `src/components/MergeAct.tsx:13-90` | idle; error | writes at once, with a confirm for the mark |
| Archive controls | `src/components/ArchiveControls.tsx:9-83` | idle; busy; note; error | section 19 |
| Following a news run | `src/components/NewsSearch.tsx:11-105` | no run; starting; polling every 1.5 s; finished; could not start | polling stops when `runStatus` says finished, which includes "an hour old and still running" |
| Sign-in dialog, name dialog | `src/components/SignIn.tsx:12-83`, `src/components/NameDialog.tsx:9-74` | closed; asked with a title and a continuation | module-level state shared across the page; sections 25 and 27 |
| Feed paging | `src/lib/feed.ts:161-184`, `src/routes/news.tsx:110-142` | newest page; a page after a cursor; the page holding a linked proposal | a cursor names a place in the order, so it survives the story being reviewed |

**Gaps.**
- The comment form, the reader form and the archive button each disable themselves while sending; the role "End the role" form does not, and resets the form above before the write is confirmed (`src/routes/_editor.admin.roles.$roleId.tsx:59-63`).
- `SubmitEvidence` is kept mounted through an accidental close (`src/routes/q.$slug.$decider.tsx:199`), so its "sent" state persists until "Done" or "Send another".

---

# Across all of them

## Ranking

Stake is what a reader or an editor would be misled about if the machine were wrong. Unenforced is the share of its rules that hold only because a page never does otherwise, or that nothing checks at all.

| # | Machine | At stake if wrong | Unenforced | Why it ranks here |
| --- | --- | --- | --- | --- |
| 11 | Reading by tier and the editors' verdict | every standing, the "checked" mark, the published feed | high | the tier is read from today's `people.role`; no test covers a role change after reviews exist |
| 10 | Review (with intake, 16) | every standing | high | any signed-in identity can put a reading on any act and question; it counts at once |
| 15 | Position set by hand | the positions editors vouch for by name | high | across check on one question only; no way to lift without a card; id by convention |
| 8, 12 | Act, and the weight and kind coupling | standing and "on the record" | high | three functions assume a rule no writer is held to |
| 2 | Role and seat | who is shown as holding a seat; whether a person's page exists | high | one holder per seat, and the delete guard, are browser only |
| 24 | Account role and deactivation | who can publish | low for the authority, medium for the public copy | trigger, hook and tests for the authority; the copy is kept by hooks with two unguarded paths |
| 5 | Question status | what counts as open; what a closed measure shows | medium | date required by an HTML attribute; rule repeated in SQL three times |
| 16, 17 | Proposal and claim | the queue; duplicates | medium | check-then-write at intake; status and verdict can disagree |
| 13 | Standing | the headline of every page | low in itself | a pure function with tests; its risk is its inputs |
| 4 | The viewed day | everything dated | medium | pattern-only check; several clocks |
| 7 | Question kind | how a question is counted | medium | a kind change recounts a whole question |
| 9 | Same-act marks | which reviews count | medium | same person by picker only; loops handled on read |
| 20, 21 | News run and article read | what is queued | low | nothing is published without review, but it counts at once; no lock; `not_read` is final |
| 19 | Archive attempt | an "archived" link | low | well tested; two stuck states |
| 18 | Source and its date | a date shown on stories | low | search dates unbounded |
| 3 | Office holding | who an ask is put to | medium | seed only today, so few writers |
| 14 | Footing | a tag | low | pure; counts withdrawn items |
| 28 | Sync room | who may write | low for who, high for what | access is tested; content rules are not its job |
| 25, 26, 27, 29 | Sign-in, agents, names, comments | accounts and discussion | low | mostly Better Auth; agent sign-up has no cleanup |
| 22, 23, 30 | Tool runs, feed entries, the Worker's cache | convenience and freshness | low | — |
| 31 to 34 | UI flows | an editor's unsaved work | low | in memory only |

## The interactions that look most error-prone

Each is a sequence of events. "Confirmed" means every step was read in the code; none was run.

1. **A role change rewrites what counts as checked.** Confirmed.
   1. A member sends five proposals. Each writes an act, a report and the member's review (`worker/tracker.ts:117-126`). They show as "Not checked by an editor".
   2. An editor makes that member an editor on `/admin`. `syncAccount` sets `people.role` (`worker/tracker.ts:242`).
   3. `reviewerTiers` now puts all five reviews in the editor tier (`src/lib/build-tracker.ts:162`). `editorsVerdict` returns `published` for each. They appear in `/news` and the Atom feed as published stories, lose the "not checked" tag, and outrank every other member's review of those acts.
   4. The five proposals are still `pending` in the queue, and are no longer in the waiting feed.
   
   The reverse: demote an editor, and everything they published reads as unchecked and leaves the feed while its proposals stay `reviewed`.

2. **A cosponsorship contradicts a position set by hand and nobody is asked.** Confirmed.
   1. Editors set a person to "No" on a question, with a reason.
   2. A proposal arrives: the person cosponsored the bill. The item is on the measure, whose `implies_on_parent` is support.
   3. The card computes `across` on the entry's question, the measure. A measure is a formal-act question, for which `listingFor` returns no set position (`src/lib/build-tracker.ts:366-369`), so `across` is undefined (`src/routes/_editor.news.review.tsx:399-400`). The queue does not sort the card first and the card shows no decision.
   4. The editor publishes. The record on the parent now has a concrete act of support; the page still shows "No" with the old reason and "the record alone works out to Yes". No card will offer "Lift" until some later proposal on the parent itself points across.
   
   The same holds for any reading added under "Related proposals".

3. **One post changes a standing and a seat chart.** Confirmed; this is the documented design, listed because of what it rests on.
   1. An agent calls `sign_up` (no email, limited per address) and gets a key.
   2. It calls `submit_evidence` with `kind: does`, any quote of ten characters, any URL, today's date, for any person and any question id that exists.
   3. `propose` gives it concrete weight (`worker/tracker.ts:123`). With no editor or member review of that new act, the agent tier decides its reading. As the most recent concrete act it decides the standing (`shared/standing.ts:83-88`); `onRecord` is true, so footing reads "On the record".
   4. It stays so until an editor dismisses the card. `propose` takes it only for a person the question is put to, on a question that is not archived.

4. **Two editors publish the same card.** Suspected: the code allows it and it was not run.
   1. Both have the card open. Editor A publishes support; editor B, a moment later and before A's change arrives, dismisses.
   2. For a proposal with acts, both commits succeed: each writes only their own reviews, and each sets the proposal reviewed. `reviewed_by` is whoever wrote last.
   3. The editor tier now has a support and a says-nothing. The says-nothing is dropped; the reading stands as A's. B's dismissal has no effect and B is recorded as the reviewer.
   4. If instead both publish with different directions, the two are averaged.
   5. For a lead, both plans insert an act with the same id (the item's id, `src/lib/review-form.ts:57`); the second commit fails on the primary key and that editor's card comes back with an error.

5. **The public copy of a role falls out of step.** Confirmed as code paths; each needs one failure first.
   - `POST /api/setup` grants the role in SQL, then `syncAccount` fails. A retry answers 409. Better Auth says editor, `people.role` says member.
   - A person's `people` row is missing when their role changes; `syncAccount` returns without writing (`worker/tracker.ts:240`); `signedInPerson` later adds the row as a member (`worker/auth.ts:209`, `worker/tracker.ts:227`).
   
   In both, the person publishes as an editor and their reviews count in the member tier, so what they publish reads as not checked.

6. **Weight and kind disagree.** Confirmed.
   1. The model returns a statement (`says`) with weight `concrete`; nothing checks the pair (`worker/reader.ts:117`).
   2. On a position question it decides the standing as a concrete act and supersedes an earlier vote.
   3. It is not on the record (`src/lib/build-tracker.ts:309`), so footing does not say "On the record", and on a formal-act question it would leave the person as "Has not".
   
   A member can reach the same state with "Review it yourself" on any act.

7. **A measure closes and its commitments still decide the parent.** Confirmed.
   1. A person cosponsors a bill; support is implied on the parent with concrete weight.
   2. The bill's measure closes. On the parent the entry's lapse becomes `closed`, so it is no longer on the record.
   3. `calculate` still counts it as in force (`src/lib/build-tracker.ts:354`), so it is still the most recent concrete act and still decides the standing, now with a footing drawn from dated signals only.

8. **A closing date and two clocks.** Suspected.
   1. A measure closes on a date ahead. The browser treats it as open until the site's day passes that day; so does the Worker.
   2. An editor with `as` set to the next term opens the review queue. `relatedChoices` filters by the viewed day (`src/lib/review-form.ts:188`), so the measure is not offered though it is open today. A reading it came in with shows as a stray (`src/components/review/ReviewEntry.tsx:173-176`).

9. **A failed model call, and what the page says happened.** Confirmed.
   1. A model call fails. `modelDown` is set and that one article is queued as a lead.
   2. Every later hit in the run is deferred (`worker/news.ts:154-158`), and nothing is queued for them.
   3. The run page says "Articles found after this are left for the next run" (`src/components/NewsSearch.tsx`).

10. **A removed archive address is never looked for again.** Confirmed.
    1. The pass archives a source: `archive_attempts.outcome = 'archived'`, no `next_try_at`.
    2. An editor removes the address.
    3. The due rule needs no attempt row, or a `next_try_at` in the past, or `no_key` (`worker/archive.ts:235`). None holds. Only "Archive now" will look again.

## Pure, or involving concurrency, retries and time

**Pure functions over synced data.** Given the rows and a day, they return a value and touch nothing else. They can be modelled and tested alone, and most already have unit tests beside them.

| Machine | Function | Inputs beyond the rows |
| --- | --- | --- |
| 1 Dated-row stage | `inEffect`, `stillAhead`, `neverHeld` | a day |
| 2 Seat rows (the derivation, not the writes) | `board`, `roleIn`, `claimsOn` | a day |
| 3 Who an ask is put to | `sittingFor`, `appliesTo`, `peopleOf` | a day |
| 5 Open or closed | `isOpenOn` | a day |
| 7 What kind of question | `isAsk`, `measuresOf`, `asksOf` | — |
| 8 Lapse and on-the-record | `entryOf` | a day |
| 9 Shown-as | `asShown` | — |
| 11 Reading and verdict | `readingsFrom`, `summarize`, `editorsVerdict` | — |
| 13 Standing | `calculatePosition`, `listingFor` | a day, through lapse |
| 14 Footing | `footingOf` | a clock |
| 15 Across | `isAcross`, `acrossFor` | — |
| 17 Claim, and the repeat rule | `claimOf`, `alreadyProposed` | — |
| 18 Date precedence | `replacesPublishedOn` | — |
| 23 Feed entries | `buildStories`, `buildWaiting`, `feedPage` | — |
| 31, 32 The card's plan | `draftEntries`, `verdictOf`, `planReview` | a time stamp and an id source, both passed in |
| 20 A run's status as shown | `runStatus`, `applyStep` | a clock |
| 2, 5, 7 Form rules | `roleProblems`, `questionProblems`, `newQuestionRows`, `questionEdits`, `roleDependents` | — |

All of these depend on time only through a day or a clock passed as an argument. The time-dependence is in who chooses that argument (section 4).

**Involving concurrency, retries or wall-clock time.**

| Machine | What makes it so |
| --- | --- |
| 16 Proposal intake | check-then-write across awaits; one retry on a URL clash; a pending cap |
| 19 Archive attempt | outside requests, back-off with doubling, a 90-second wait, a job polled across runs, a scheduled pass and manual requests on the same rows |
| 20 News run | a long run with a background log, a read cap, a model-down flag, no lock between runs |
| 21 Article read | fetch timeouts, a model call, "read once" recorded after the write |
| 22 Tool run | a claim with a five-minute expiry and a one-day reuse window |
| 24 Account role | two stores kept in step by hooks; a trigger for two demotions at once; a one-statement grant |
| 25 Sign-in | code expiry, try counts, rate limits |
| 26 Agent sign-up | four steps with no rollback |
| 28 Sync room | identity fixed per connection; reconnect on change; optimistic writes confirmed later |
| 30 The Worker's cache | keyed on a sequence number and a day; a five-minute feed cache |
| 4 The viewed day | several clocks, and a day chosen per browser |
| 31 The queue | two editors on one card; work held in memory; a write that lands after the card has left |
| 33, 34 The other UI flows | each waits on a server answer |

The stored status columns that do have a database CHECK are: `questions.status`, `roles.certainty`, `roles.contest`, `acts.kind`, `reviews.position`, `reviews.weight`, `proposals.status`, `proposals.origin`, `sources.published_on_from`, `sources.kind`, `people.kind`, `people.role`, `article_reads.outcome`, `archive_attempts.outcome`, `news_runs.outcome`, `news_runs.started_by`, `tool_runs.tool`, `question_relations.kind`, `set_positions.position`, `questions.kind`, `questions.implies_on_parent`, `office_holders.certainty`. Each check covers one column's set of values. None covers a pair of columns or a transition, apart from `same_acts` (an act is not itself) and the two keep-one-editor triggers.
