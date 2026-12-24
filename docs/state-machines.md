# State machines in Sporelight

An inventory of every state machine, explicit or implicit, found by reading `main` at commit `557baf3` on 24 December 2026. Line numbers are for that commit and will drift. Nothing was run. Sections 7, 11, 12, 13 and 15 were later changed for how a question is asked (`shared/framing.ts`): their rules are current, and the lines they name are not.

Sections 9 to 11a, 16, 17, 23, 24, 28 and 31 were rewritten with the change that stores editors' decisions (`migrations/0031_decisions.sql`, section 10a), and line references into every file changed since `557baf3` were moved to match that change's branch. The design behind section 10a is in [trust.md](trust.md).

## How to read this

- A reference such as `worker/tracker.ts:72` is a path and line in that checkout. Every reference into the repository was checked to name a file and a line that exist.
- A reference that begins `party-db/`, `better-auth/` or `@better-auth/`, or that names a library file alone after one of those, is a path under `node_modules` at the versions in `pnpm-lock.yaml`.
- "Stored" means a column holds the state. "Derived" means it is worked out from other rows or from a date each time it is needed.
- "Who" uses five actors: a signed-out reader, a member (any signed-in person who is not an editor), an agent (a `people.kind = 'agent'` account using an API key), an editor, and the Worker on a schedule.
- "Enforced" names the layer that refuses a bad transition: a database constraint, the Worker, the sync room's access rules, or only the browser. Editors write to the public collections straight through the sync room (`shared/schema.ts:681-711`), so a rule that lives only in a form does not bind an editor's write made any other way.
- "Confirmed" means the code path was read end to end. "Suspected" means the code allows it but the outcome depends on something not read or not run. "Not verified" marks a claim whose proof lies outside what was read.

### What was not read, and what could not be determined

- `party-db` 0.2.0 was read in `node_modules`: `src/server/core.ts` and `d1-adapter.ts` in full, `access.ts` and `statements.ts` in part, the client by search. Its write handler checks the channel, the access policy and the owner column against the stored row, re-reads the writer's identity on each POST, commits one POST as one D1 batch, and does not validate a row against the collection's zod schema.
- Better Auth and its API-key plugin were read for sections 24 to 26a (how a ban ends sessions, ban expiry, how an API key becomes a session). Not read: whether its rate limiter applies to calls the Worker makes through `auth(env).api`, when its browser client refetches the session, and what it does when a database `after` hook throws.
- Read only by search or in part: `src/routes/questions.tsx`, `src/components/QuestionCard.tsx`, `src/components/QuestionHeader.tsx`, `src/components/bits.tsx`, `src/lib/hemicycle.ts`, `src/lib/fixtures.ts`, most of `src/components/QuestionForm.tsx`, and `seed/data`. Test files were read by test name, with a few read in full where a section cites them. The Playwright flows were not read.
- Cloudflare's own behaviour was not checked: whether a Preview runs cron triggers, whether two Previews share a Durable Object, what Workers Builds is set to run, and whether D1 enforces foreign keys (taken from `scripts/migrations.test.ts:11` and relied on by the delete guards in Part A).

### Contents

Part A, the body and its dates: 1 Dated-row stage · 2 Role and seat · 2a Person · 2b Seat · 2c Body, next term and chambers · 2d Seed row or site row · 3 Office holding and asks · 3a Office · 4 The viewed day · 4a The site's day, time zone and date style

Part B, questions: 5 Status and closing · 6 Archiving and news eligibility · 7 What kind of question a row is · 7a Question relations and nearby questions

Part C, the record: 8 Act · 9 Same-act marks · 10 Review · 10a Decision · 11 Reading and the editors' verdict · 11a Whether one review counts or one decision stands · 12 Weight and direction scales · 13 Standing · 14 Footing · 15 Position set by hand

Part D, what comes in: 16 Proposal · 17 Proposal item and claim · 18 Source · 18a Source address · 19 Archive attempt · 20 News run · 20a Past-coverage search request · 21 Article read · 22 Tool run · 23 News feed entry

Part E, people who sign in: 24 Account role and deactivation · 25 Sign-in code and session · 26 Agent sign-up and key · 26a Request limits · 27 Display name · 28 Sync room connection and access · 29 Comment · 30 The Worker's built record and feed cache

Part F, UI flows: 31 Review queue and desk · 32 Review entry draft · 33 The /setup page · 34 Small component flows

Part G, building, deploying and testing: 35 Migration · 36 Production and Previews · 37 Test databases

Then: ranking, error-prone interactions, pure versus concurrent.

Sections 1 to 37 describe 48 machines and one shared rule set (section 12). A section numbered with a letter follows the section it extends. Section 34 groups 39 small component flows.

---

# Part A. The body and its dates

## 1. Dated-row stage

Governs whether a row with `starts_on` and `ends_on` holds on a given day. Roles and office holdings both use it, so it is one machine with two users.

**Where.** `roles.starts_on`, `roles.ends_on` (`migrations/0005_offices_and_terms.sql:7-8`), `office_holders.starts_on`, `office_holders.ends_on` (`migrations/0005_offices_and_terms.sql:29-30`). Predicates: `inEffect` (`shared/schema.ts:146-147`), `stillAhead` (`shared/schema.ts:154-155`), `neverHeld` (`shared/schema.ts:158`). Ordering by stage: `stage` and `byClaim` (`src/lib/build-tracker.ts:645-653`). The same rule written again:

- In words, for a seat: `claimLabel`, `claimTag`, `spanOf` (`src/lib/position.ts:147-183`).
- In words, for an office: `holdingLabel` (`src/lib/office-form.ts:148-159`).
- Inline in the tracker: "has ended" as `ends_on <= asOf` (`src/lib/build-tracker.ts:934`).
- In SQL, for the article reader: roles at `worker/reader.ts:56`, office holders at `worker/reader.ts:66`. Both are switched off by the `pastCoverage` flag, which counts a seat or office whenever it was held (`worker/reader.ts:33-37`).
- In SQL, in a test helper: `scripts/migrations.test.ts:577`.

The form check for the two dates is shared by roles and holdings: `dateProblems` (`src/lib/form-input.ts:12-18`), which reads a day with `isCalendarDay` (`shared/schema.ts:275`).

**States.** All derived from the two dates and a day.

| State | Rule |
| --- | --- |
| in effect | `starts_on` is null or `<= day`, and `ends_on` is null or `day < ends_on` |
| ahead | `starts_on > day`, and `ends_on` is null or `day < ends_on` |
| ended | neither of the above |
| never held (a kind of ended, and before its end day a kind of ahead) | `ends_on <= starts_on`, both set |

A null start means "since before we kept track"; a null end means "no end known". The end day is excluded, so one holder can end on the day the next starts. A row with a null start cannot be "never held": the only way to take it out of effect is an end date in the past, which reads as "held until".

**Transitions.** The passage of time moves a row from ahead to in effect to ended. An editor changes the dates (sections 2 and 3). The seed writes them (section 2d). Nothing else.

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| ahead → in effect → ended | the day passes `starts_on`, then `ends_on` | nobody | derived on each build of the tracker, and in each SQL query |
| any → any | an editor changes either date | editor | sync room (editor role); the form checks below |

**Invariants.**
- `ends_on > starts_on` for a row that is ever in effect. **Browser only, and only for a new role or holding** (`src/lib/form-input.ts:19`). An edit may set an end on or before the start on purpose, which is the "never held" state. "End the role" and "End the holding" write an end date without comparing it with the start (`src/routes/_editor.admin.roles.$roleId.tsx:66-70`, `src/routes/_editor.admin.holdings.$holdingId.tsx:50-54`).
- Dates are `YYYY-MM-DD` strings compared as text. The forms take only a day that exists (`isCalendarDay`, `shared/schema.ts:275`), typed in the site's date style (section 4a). Nothing in the database or the Worker checks one: the columns are plain `TEXT` with no CHECK.

**Gaps.**
- The rule exists in at least six places: the three predicates, two families of English labels (`claimLabel`/`claimTag`/`spanOf` and `holdingLabel`), an inline comparison in `questionsOf`, and two SQL predicates in the article reader. They agree today: each tests "ended" as `ends_on <= day` before "ahead" as `starts_on > day`, which gives the same three-way split as `stage`. A change to one does not change the others, and no test runs the TypeScript and the SQL over the same rows. Confirmed by reading each.
- The stage follows time; `certainty` does not. A `possible` claim whose start day arrives becomes in effect as someone who "may hold the seat", and stays so until an editor ends it or makes it certain (section 2).

**Interactions.** Feeds sections 2 and 3. The day comes from section 4, and "today" from section 4a.

## 2. Role: a claim on a seat, and who a seat shows as its holder

Governs who is shown as holding, possibly holding, or due to hold each seat.

**Where.** `roles` (`migrations/0001_init.sql:32-39`, dates from 0005, `certainty` from `migrations/0008_certainty.sql:10`, `contest` from `migrations/0009_one_kind_of_claim.sql:23`). Schema `shared/schema.ts:83-104`. Seat rows: `board` (`src/lib/build-tracker.ts:818-832`), `rolesInEffect` and `upcomingBySeat` (`src/lib/build-tracker.ts:474-479`), `roleIn` (`src/lib/build-tracker.ts:838-843`), `claimsOn` (`src/lib/build-tracker.ts:657-667`), `rosterOf` (`src/lib/build-tracker.ts:632-641`). Writes: `newRole`, `roleInserts`, `roleEdits`, `endRole` (`src/lib/role-form.ts:92-111`), the form `src/components/RoleForm.tsx:68-81`, ending and deleting `src/routes/_editor.admin.roles.$roleId.tsx:64-139`, the page for a new role `src/routes/_editor.admin.roles.new.tsx`, defaults for someone running `nextTermStart` and `runningFor` (`src/lib/role-form.ts:70-81`). The delete guard: `roleDependents` (`src/lib/role-form.ts:149-174`).

**States.**
- Stored per role: `certainty` (certain, likely, possible), `contest` (primary, general, runoff, recount, or null), `affiliation`, the two dates.
- Derived per role: its stage (section 1).
- Derived per seat on the viewed day (`src/lib/build-tracker.ts:827-829`): `incumbent` is the first in-effect role, surest first, whose certainty is not `possible`; `alternates` are the other in-effect roles; `upcoming` are roles ahead. The question page then splits seats into held (`src/routes/q.$slug.index.tsx:42`), undecided (no incumbent, some alternates, `:50`) and vacant (neither, `:52`).
- Derived per role, for deleting: whether anything depends on it (`roleDependents`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → role | "Add the role", reached from a seat's page, a person's page, or "Add someone running" on a question's page (`src/routes/q.$slug.index.tsx:433-440`). The person is someone on file or is added in the same commit (`src/lib/role-form.ts:100-102`). | editor | sync room (editor role). Database: the seat and the person must exist (`migrations/0001_init.sql:34-35`), and `certainty` and `contest` must be one of their values (CHECKs in 0008 and 0009). Every other field check is in the browser (`roleProblems`, `src/lib/role-form.ts:55-61`). |
| change certainty, contest, dates, affiliation | role form | editor | same |
| open-ended → ended | "End the role" writes `ends_on`, the site's day by default (`src/routes/_editor.admin.roles.$roleId.tsx:87`) | editor | same; the date is not compared with the start |
| ended → open-ended | clear the end date in the form | editor | same |
| role → deleted | "Delete this role", offered only when `roleDependents` finds nothing | editor | sync room only. The guard is computed in the browser. No table has a foreign key to `roles`, so the database never refuses. |
| ahead → in effect → ended | time | nobody | derived |
| role written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- A certain claim names no contest. Browser only (`src/lib/role-form.ts:59`). The CHECK constraints allow any pair.
- At most one certain or likely holder of a seat on a day. Not enforced anywhere for roles made on the site. The role form shows who holds the seat (`src/components/RoleForm.tsx:101`, `:149`) and does not stop or warn. A seed test checks the seeded data only (`scripts/migrations.test.ts:580-587`). With two, the first in sort order is the incumbent and the other is listed after "or", as someone who may hold the seat (`src/routes/q.$slug.index.tsx:397-408`).
- A person has at most one seat in a body at a time. Not enforced. `roleIn` takes the first match, surest first. A seed test checks the seeded data only (`scripts/migrations.test.ts:589-596`).
- A role's seat and person never change. The form does not offer it (`EDITABLE`, `src/lib/role-form.ts:104`); the sync room would accept it from an editor.
- A role can be deleted only when its person keeps another role in the same body, or has nothing in that body for a page to show: readings, proposal items, mentions, set positions, asks by name, offices of that body, comments (`src/lib/role-form.ts:156-172`). Browser only.

**Gaps.**
- A new holder does not end the old one. Succession is two separate writes, "End the role" on one page and "Add the role" on another, with nothing tying them. Between them, or if the first is forgotten, the seat has two certain holders. Confirmed that no code path ends one role when another is added.
- Nothing settles a claim when its contest is over. A `possible` or `likely` claim that reaches its start day becomes an alternate on today's board ("may hold the seat, general election pending", `src/lib/position.ts:164-165`) and stays there until an editor ends it or makes it certain. No page lists claims that are in effect and not certain. Confirmed from `inEffect` and `board`.
- Deleting a role through any path but the page skips the dependents check. A person's page under a question is reached through a role (`src/routes/q.$slug.$decider.tsx:34-39`), so their record, comments and set position become unreachable, though the rows stay. Confirmed that the guard is browser-only.
- The dependents check reads proposal items, mentions and comments as loaded at that moment (`src/routes/_editor.admin.roles.$roleId.tsx:102-108`). A proposal arriving between the check and the click is not seen. Suspected.
- `roleDependents` counts offices of the role's body only (`src/lib/role-form.ts:162`). Someone whose only tie to the body is this role and who holds an office at large can have the role deleted, after which the ask put to that office no longer reaches them in this body (`keyPerson`, section 3). Confirmed by reading; not run.
- `runningFor` uses the site's day to choose the next term's start (`src/routes/_editor.admin.roles.new.tsx:65`). With neither a seat election day nor a body's next term ahead, the claim has no start and is in effect at once as a possible holder; the form's hint says so (`src/routes/_editor.admin.roles.new.tsx:30`).

**Interactions.** Seat rows carry each person's standing (13) and footing (14). The roster for a question (who can be read on it) is everyone with any role, past or future, on a seat the question is put to (`src/lib/build-tracker.ts:632-641`); the news search has its own SQL for this (section 3). Office holders appear in a body only through a role there (section 3). A role points at a person (2a) and a seat (2b), and a seat with any role cannot be removed.

## 2a. Person: the row a claim or a holding points at

Governs the people who can hold a seat or an office. These are `deciders`, not accounts (section 24).

**Where.** `deciders` (`migrations/0001_init.sql:11-18`), schema `shared/schema.ts:57-67`. `src/lib/person-form.ts`, `src/components/PersonForm.tsx` (`PersonForm` `:8-30`, `PersonPicker` `:75-97`), pages `src/routes/_editor.admin.people.new.tsx` and `src/routes/_editor.admin.people.$slug.tsx`, the search on `/admin` (`src/routes/_editor.admin.index.tsx:87-131`). A person is also made in the same commit as a new role (`src/lib/role-form.ts:100-102`) or a new holding (`src/lib/office-form.ts:133`).

**States.** Stored: `name`, `sort_name`, `other_names` (a JSON array of strings, `migrations/0027_other_names.sql:4`), `url`, `slug`, `external_id`. Derived: whether they have any role. Someone with no role is on no question's board, is on no roster, and cannot be proposed about (`isPutTo` needs a claim, `src/lib/build-tracker.ts:807`); their `/p/$slug` page still opens.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → person | "Add the person", or "Someone new" in the role or holding form | editor | sync room (editor role). The slug is chosen in the browser from the people it has loaded (`src/lib/person-form.ts:53`); the database's `UNIQUE` on `slug` refuses a clash the browser missed, and the whole commit fails with it. |
| change name, sort name, other names, link | person form | editor | sync room; field checks in the browser (`personProblems`, `src/lib/person-form.ts:29-39`) |
| person → deleted | no page does this (a search of `src/` finds no delete on `deciders`) | — | the sync room would accept an editor's delete; the database refuses while a role, holding, ask by name, act, set position, proposal item or mention points at the person |
| person written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- The slug never changes: it is the page address. The form does not offer it (`src/lib/person-form.ts:64-74`); the sync room would accept a change.
- `external_id` is the seed's link to an outside roster and is null for anyone added on the site (`src/lib/person-form.ts:57`).
- One row per real person. Not enforced. Two people may share a name, and the picker tells them apart by slug (`personChoices`, `src/lib/role-form.ts:38-44`). Nothing merges two rows for one person, and nothing removes one.
- The link is an http(s) address. Browser only.
- `other_names` is a JSON array. Enforced by a CHECK (`migrations/0027_other_names.sql:4`). That each element is a string, that there are at most ten, and that none repeats the name are browser only (`src/lib/person-form.ts:34-36`); the news search drops elements that are not strings when it reads the roster (`worker/news.ts:52`).

**Gaps.**
- A person added by mistake, or twice, stays. There is no delete and no merge. Once a role or an act points at the duplicate, the record is split between two pages. Confirmed that no page deletes or merges.
- The seed does not match a person made on the site to its own row for the same person (section 2d).

**Interactions.** Roles (2), holdings (3), asks by name (7), acts (8) and proposals (16, 17) point at a person.

## 2b. Seat

Governs the seats of a body: what exists to be held, which chart it is drawn in, and whether it counts toward a majority.

**Where.** `seats` (`migrations/0001_init.sql:20-29`), schema `shared/schema.ts:69-78`. `src/lib/seat-form.ts:1-106`, `src/components/SeatForm.tsx` (`SeatsForm` `:50-76` adds many, `SeatForm` `:79-108` edits one), pages `src/routes/_editor.admin.bodies.$slug.seats.new.tsx` and `src/routes/_editor.admin.seats.$seatId.tsx`, the list on the body's page (`src/routes/_editor.admin.bodies.$slug.index.tsx:132-193`). Drawn by `src/components/Hemicycle.tsx`.

**States.** Stored: `body_id`, `chamber`, `region`, `label`, `is_voting`, `next_election_on`. Derived: held, undecided or vacant on the viewed day (section 2); whether it has ever had a claim (`seatClaims`, `src/lib/seat-form.ts:106`, over every role, ended ones included); whether it is drawn (`is_voting`, `src/components/Hemicycle.tsx:34`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → seats | "Add the seats": one seat per line, up to 500, sharing a chamber, a vote and an election day. One commit. | editor | sync room (editor role). Database: the body must exist. Field checks in the browser (`seatsProblems`, `src/lib/seat-form.ts:68-72`). |
| change label, region, chamber, vote, election day | seat form | editor | same (`seatProblems`, `src/lib/seat-form.ts:63-66`) |
| chamber renamed | the body's chamber rename (section 2c) | editor | same |
| seat → removed | "Remove this seat", offered only when no role names the seat (`src/routes/_editor.admin.seats.$seatId.tsx:99`) | editor | browser, and the database: `roles.seat_id` references `seats` (`migrations/0001_init.sql:34`), so a delete of a seat with a role fails. That D1 enforces foreign keys is **not verified** here; the repository's migration test is built on it (`scripts/migrations.test.ts:11-14`) and `worker/tracker.ts:217` handles the failure. |
| seat written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- A seat's body never changes. The form does not offer it (`src/lib/seat-form.ts:97-103`); the sync room would accept it.
- A seat that has had a claim stays on file. Browser and database, as above.
- Labels are distinct within a body. Not enforced. The bulk form does not compare lines with each other or with seats on file. Links that find a seat on a question's page search by label (`src/routes/_editor.admin.roles.new.tsx:69`).
- A seat's chamber is one of its body's chambers. There is no such list: a chamber is whatever name a seat carries (section 2c). Typing a name no seat has makes a chamber, with a chart of its own (`src/components/SeatForm.tsx:8-31`).
- The majority line depends only on how many voting seats the chamber has and on the question's own threshold, never on how many are held. The question's page counts every voting seat, vacant and undecided ones included, and gives the count to `Hemicycle` (`votingSeats`). Only held seats are drawn, and the chart says how many are not. When fewer are held than are needed, the chart says so and draws no line. Held by construction, and tested in `test/e2e/bodies.spec.ts`.
- `next_election_on` is a date. Browser only. It is read only while it is ahead of the site's day (`nextTermStart`, `src/lib/role-form.ts:70-72`).

**Gaps.**
- A chamber name typed with a different spelling or case makes a second chamber and a second chart. The form lists the body's chambers as suggestions and accepts anything. Confirmed.

**Interactions.** Roles (2) hang from seats. `seats.chamber` decides which seats a question narrowed to a chamber is put to (`src/lib/build-tracker.ts:626-629`, `:819`). `next_election_on` feeds a candidate's default start (2).

## 2c. Body, its next term, and its chambers

Governs the bodies questions are put to, the one future changeover each can name, and the chamber names that divide a body.

**Where.** `bodies` (`migrations/0001_init.sql:1-9`, `next_term_on` and `next_term_label` from `migrations/0005_offices_and_terms.sql:12-13`), schema `shared/schema.ts:43-55`. `src/lib/body-form.ts`, `src/components/BodyForm.tsx`, pages `src/routes/_editor.admin.bodies.index.tsx`, `_editor.admin.bodies.new.tsx`, `_editor.admin.bodies.$slug.index.tsx`, the summary on `/admin` (`src/routes/_editor.admin.index.tsx:52-83`). Chambers have no table: `seats.chamber`, `questions.chamber` and `offices.chamber` hold a name, matched by equality. `chambersIn` reads a body's chambers from its seats (`src/lib/role-form.ts:123`); `chamberUse`, `renameProblems` and `renameChamber` (`src/lib/seat-form.ts:108-149`) read and rewrite all three; the rename form is `src/routes/_editor.admin.bodies.$slug.index.tsx:63-130`.

**States.**
- Stored per body: `name`, `slug`, `jurisdiction`, `description`, `sort`, `is_demo`, `next_term_on`, `next_term_label`.
- Derived per body: whether anything hangs from it (`bodyDependents`, `src/lib/body-form.ts:86-96`); whether its next term is still ahead of the site's day, which is when pages offer the next-term view (section 4).
- Derived per chamber: it exists while a seat, a question listed under the body, or an office of the body names it.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → body | "Add the body". Random id, slug from the name, never `new` (`src/lib/body-form.ts:20`, `:61-73`), `is_demo` false. | editor | sync room (editor role). The database's `UNIQUE` on `slug` refuses a clash the browser missed. Field checks in the browser (`bodyProblems`, `src/lib/body-form.ts:34-45`). |
| change name, jurisdiction, description, order | body form | editor | same |
| no next term ↔ next term named | set or clear "Starts on" and "Called" | editor | browser: a name needs a day (`src/lib/body-form.ts:43`) |
| next term ahead → next term passed | the site's day reaches `next_term_on` | nobody | derived (`src/components/QuestionHeader.tsx:66`, `src/lib/role-form.ts:71`). The column keeps the passed date. |
| body → removed | "Remove this body", offered only with no seats, no questions listed under it, no questions put to it from another body, and no offices | editor | browser, and the database: `seats`, `questions`, `question_bodies` and `offices` each reference `bodies` (`migrations/0001_init.sql:22`, `:46`, `migrations/0006_shared_questions_and_roles_at_large.sql:10`, `:32`). D1's enforcement **not verified**, as in 2b. |
| chamber renamed | "Rename the chamber": one update per seat, question and office of this body that names it, in one commit (`src/lib/seat-form.ts:143-149`) | editor | sync room only, row by row |
| two chambers → one | rename onto a name the body already has, after a confirm (`src/routes/_editor.admin.bodies.$slug.index.tsx:77`) | editor | same. Not reversible: nothing records which seats were in which. |
| chamber appears | a seat is saved with a name no seat has (section 2b) | editor | none |
| body written or replaced | a seed run (section 2d); `is_demo` is set only there, and `seed/remove-demo.sql` removes demo bodies | owner, by SQL | database constraints only |

**Invariants.**
- The slug and `is_demo` never change on the site (`src/lib/body-form.ts:75-81`). The sync room would accept a change.
- A question's chamber is a chamber of every body it is put to. **Not enforced, and not always possible.** A question put to two bodies carries one chamber name, compared with each body's seats (`src/lib/build-tracker.ts:626-629`). The rename leaves a question listed under another body alone, and changes a question listed here that is also put elsewhere (`src/lib/seat-form.ts:110-115`); the page says which (`src/routes/_editor.admin.bodies.$slug.index.tsx:91-104`).
- An office's chamber is a chamber of its body. Browser only (`src/lib/office-form.ts:26`). Nothing but lists reads it.
- `next_term_on` is ahead of today. **Not checked.** A past day is stored and never offered.

**Gaps.**
- A chamber is a string repeated on three tables, with no row of its own. Renaming is a rewrite of every row that carries it, built from the rows the editor's browser holds. A seat another editor saves under the old name while the rename is in flight keeps the old name, and the old chamber then still exists with one seat. Suspected.
- The rename is one POST. party-db 0.2.0 refuses a POST of more than 1,000 operations (`node_modules/party-db/src/server/core.ts:119`, `:416-419`), so a chamber named on more than 1,000 seats, questions and offices together cannot be renamed; nothing in `renameChamber` splits the write or says so. Suspected: the limit was read, the refusal was not run.
- A body names one next term. When that day passes, the seeded roles change over by their own dates, and nothing prompts for the term after: the toggle goes away, "someone running" falls back to no start date, and the body's description keeps whatever it said. Confirmed by reading.

**Interactions.** Seats (2b), offices (3a) and questions (5 to 7) hang from a body. `next_term_on` is the day behind the next-term view (4) and a candidate's default start (2). The news search skips demo bodies (`worker/news.ts:261`).

## 2d. Where a row came from: the seed or the site

Governs which rows a seed run writes over. Bodies, seats, people, roles, offices, holdings, questions and their links arrive two ways, and the two writers share the tables.

**Where.** `scripts/build-seed.ts` turns `seed/data/*.json` into `seed/out/seed.sql` and one file per data set; `pnpm db:seed` and `pnpm db:seed:preview` run it with `wrangler d1 execute` (`package.json:23-27`). `seed/remove-demo.sql`. The rule is described in `README.md:147` and tested in `scripts/migrations.test.ts:351-657`. On the site, every `new…` function takes a random UUID: `newBody` (`src/lib/body-form.ts:63`), `newSeats` (`src/lib/seat-form.ts:77`), `newPerson` (`src/lib/person-form.ts:52`), `newRole` (`src/lib/role-form.ts:93`), `newOffice` (`src/lib/office-form.ts:37`), `holdingInserts` (`src/lib/office-form.ts:122`).

**States.** Not stored. A row is the seed's if its id has the seed's shape (`us-congress:CA-12`, a Bioguide id, `elect-<slug>`, `<office>:<person>`), and the site's if its id is a UUID. No column says which, and nothing reads the difference except the seed's own SQL.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → seeded row | a seed run: `INSERT OR REPLACE` by id (`scripts/build-seed.ts:37-39`) | owner, by SQL | database constraints |
| seeded row edited on the site | any editor form | editor | sync room |
| edited seeded row → as the data file has it | the next run of that data set replaces the whole row. Kept: a body's next term, when the asks file is run alone (`scripts/build-seed.ts:282`); a person an editor added to a seeded ask (`:313`). | owner | none; the README lists what is lost |
| site row replaced by a seeded row | the seed inserts a body, question or person whose slug a site row has: `OR REPLACE` deletes the site row, or the run stops on a foreign key if anything points at it | owner | database |
| seeded row no longer in the data file | nothing. The seed has one `DELETE`, for its own `question_deciders` rows (`scripts/build-seed.ts:313`). | — | — |
| demo rows → removed | `seed/remove-demo.sql` | owner | database |

**Invariants.**
- A seed run never touches a row made on the site, apart from the slug clash above. Holds because the id shapes do not overlap. Tested (`scripts/migrations.test.ts:509-517`, `:533-546`, `:560-570`).
- A seed run writes past the sync log (`scripts/build-seed.ts:1-5`). Open pages do not show the rows until they reload, and the Worker's kept record does not see them until the next logged write (`worker/record.ts:56-60`, section 30).

**Gaps.**
- A role the data file stops listing stays, open-ended. When a refreshed roster drops a member and lists a successor in the same seat, the seat has two certain holders, the case section 2 has no guard for. The seed tests load a fresh database, so they do not meet it. Confirmed that the seed emits nothing to end or remove such a role; the outcome depends on the data and was not run.
- An editor's change to a seeded row lasts until that data set is seeded again: a seeded holding an editor ended comes back in effect, beside the successor the editor added (`scripts/migrations.test.ts:560-570` tests exactly this). Confirmed.
- A person added on the site and later listed by a data file is two people, or stops the run on the slug (`README.md:147`). Nothing merges them (2a).

**Interactions.** Every section in this part has the seed as a second writer. The Worker's kept record (30) and the sync log (28) do not see seed writes.

## 3. Office holding, and who an ask is put to

Governs who holds each key office on a day, and so who an ask of that office is put to.

**Where.** `office_holders` (`migrations/0005_offices_and_terms.sql:25-33`, `source_id` from `migrations/0006_shared_questions_and_roles_at_large.sql:16`, `certainty` from `migrations/0008_certainty.sql:11`), schema `shared/schema.ts:172-181`. `question_offices` (`migrations/0005_offices_and_terms.sql:37-42`), `question_deciders` (`migrations/0004_evidence_model.sql:17-23`). Writes: `src/lib/office-form.ts:54-145` (`holdingProblems`, `sourceFor`, `holdingSource`, `holdingInserts`, `holdingEdits`, `endHolding`), `HoldingForm` (`src/components/OfficeForm.tsx:66-127`), pages `src/routes/_editor.admin.offices.$officeId.holders.new.tsx` and `src/routes/_editor.admin.holdings.$holdingId.tsx`. Readers: `sittingByOffice` (`src/lib/build-tracker.ts:487-490`), `sittingFor` (`:789-792`), `appliesTo` (`:794-795`), `tenuresOn` (`:799-802`), `isPutTo` (`:807`), `tenuresHeldBy` (`:811-812`), `keyPerson` and `peopleOf` (`:846-859`), `questionsOf` (`:899-952`). The rule again in SQL: which asks are put to which people, for the article reader (`worker/reader.ts:59-68`), and who the news search looks for (`roster`, `worker/news.ts:35-53`). Who holds an office is also worked out in two lists for editors: `OfficeList` (`src/components/OfficeForm.tsx:130-137`) and the question form (`src/components/QuestionForm.tsx:51-52`).

**States.** Stored: the holding's dates, certainty and source. Derived: its stage; "sitting" (in effect on the viewed day); whether an ask applies to a person today (named in `question_deciders`, or sitting in an office in `question_offices`); whether an ask is theirs at all (`isPutTo`: a claim on a seat it is put to, and named, sitting, or a holder at any time).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → holding | "Add the holding", from the office's page. The person is someone on file or added in the same commit; a source address is matched to a source on file or added in the same commit (`src/lib/office-form.ts:88-97`, `:114-138`). | editor | sync room (editor role). Database: the office, the person and the source must exist; `certainty` is one of three. Dates and the address are checked in the browser (`holdingProblems`, `src/lib/office-form.ts:73-78`). |
| change dates, certainty, source | holding form | editor | same |
| open-ended → ended | "End the holding" writes `ends_on`, the site's day by default | editor | same; not compared with the start |
| ended → open-ended | clear the end date in the form | editor | same |
| holding → deleted | no page does this (a search of `src/` finds no delete on `office_holders`) | — | the sync room would accept an editor's delete; no table references a holding |
| ahead → sitting → ended | time | nobody | derived |
| ask put to an office or a person, or no longer | the question form writes `question_offices` and `question_deciders` (`src/lib/question-form.ts:172-173`, `:223-233`) | editor | sync room; `UNIQUE` on each pair |
| holding written or replaced | a seed run (`scripts/build-seed.ts:283-295`, section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- A holding's office and person never change. The form does not offer it (`src/lib/office-form.ts:54`, `:140-143`); the sync room would accept it.
- One holder of an office on a day. Not enforced. Every in-effect holder is listed as asked, `possible` ones included, each with a certainty tag (`src/lib/build-tracker.ts:856`). Adding a holder does not end the one before.
- An office holder has a seat in the body the ask is viewed through. **Not enforced, and relied on**: `keyPerson` returns nothing for a holder with no role in that body (`src/lib/build-tracker.ts:846-851`), and `isPutTo` is false for them. The holding form offers every person on file and can add a new one with no seat (`src/components/OfficeForm.tsx:69`, `:83-84`).
- A person's record on an ask stays theirs outside their tenure (`src/lib/build-tracker.ts:797-802`).
- A holding's source is a row in `sources`, one per address (`sourceFor` goes through `sourceAddress`). A source with no address is kept while the field is empty (`src/lib/office-form.ts:99-111`).

**Gaps.**
- A holder with no seat is invisible as asked. The office's page lists them as its holder and the ask's page says "Nobody holds the role this is asked of" (`src/routes/q.$slug.index.tsx:301`). An at-large office is where this is most likely: its holder may sit in no body at all. Confirmed by reading `HoldingForm` and `keyPerson`.
- A holding cannot be removed, and every holding counts, whatever its dates. One entered for the wrong person can only be given an end date. It still makes the ask theirs for `isPutTo`, so proposals about them on the ask are taken (`worker/tracker.ts:58-65`), the news search looks for them (`worker/news.ts:46`), and their page for the ask opens (`src/routes/q.$slug.$decider.tsx:38-39`). It also stops the office being removed (3a) and counts against deleting their role (2). Confirmed.
- Succession is two writes, as for seats: nothing ends the sitting holder when the next is added, and an ask is then put to both. Confirmed.
- Three lists answer "who holds this office" by three rules: the tracker (viewed day, every certainty), `OfficeList` (viewed day, certain and likely only, else "Vacant"), the question form (the site's today, every certainty). An office with only a possible holder reads "Vacant" to an editor while the ask is put to that holder. Confirmed.
- The news search's `roster` is a second copy of `isPutTo` in SQL, and differs: it does not narrow to the question's chamber, which `claimsOn` does (`src/lib/build-tracker.ts:626-629`, `:657-667`). For a question narrowed to one chamber the search looks for members of the other; a proposal about one is then refused (`worker/tracker.ts:63`) and, coming from the search or the model, dropped without a message (`worker/tracker.ts:126-129`). Confirmed that the SQL has no chamber test; what a run spends on such people was not traced.
- An ask whose office has nobody sitting on the viewed day is put to nobody; the page says so. A proposal on that ask is still taken for anyone who has held or will hold the office. A review written through the sync room is not checked against any of this (section 10).

**Interactions.** Decides `isAsk` (section 7) and who evidence is taken about (16, 17). Time-shifted by section 4. A holding's source is a row of section 18 that no proposal made.

## 3a. Office

Governs the key roles that asks are put to. An office outlives its holders.

**Where.** `offices` (`migrations/0006_shared_questions_and_roles_at_large.sql:30-40`, which rebuilt the table of 0005 so `body_id` may be null), schema `shared/schema.ts:160-170`. `src/lib/office-form.ts:6-52`, `OfficeForm` and `OfficeList` (`src/components/OfficeForm.tsx:13-57`, `:130-156`), pages `src/routes/_editor.admin.offices.new.tsx` and `src/routes/_editor.admin.offices.$officeId.index.tsx`, listed on a body's page (`src/routes/_editor.admin.bodies.$slug.index.tsx:195-206`) and, for those held at large, on the bodies page (`src/routes/_editor.admin.bodies.index.tsx:66-71`).

**States.** Stored: `body_id` (null is held at large), `chamber`, `label`, `sort`. Derived: who sits in it on the viewed day (section 3); whether anything hangs from it (`officeDependents`, `src/lib/office-form.ts:46-52`: any holding, of any date, or any ask).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → office | "Add the office", in the body named by `?in=`, or at large without it (`src/routes/_editor.admin.offices.new.tsx:8-19`) | editor | sync room (editor role). Database: the body, if any, must exist. Field checks in the browser (`officeProblems`, `src/lib/office-form.ts:22-29`). |
| change name, chamber, order | office form | editor | same |
| chamber renamed | the body's chamber rename (section 2c) | editor | same |
| office → removed | "Remove this office", offered only with no holding and no ask | editor | browser, and the database: `office_holders` and `question_offices` reference `offices` (`migrations/0005_offices_and_terms.sql:27`, `:40`). D1's enforcement **not verified**, as in 2b. |
| office written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- An office's body never changes, and an office at large has no chamber (`src/lib/office-form.ts:37`, `:40-43`). The sync room would accept either.
- An office's chamber is one its body has, or the one it already carries (`src/components/OfficeForm.tsx:18`). Browser only.

**Gaps.**
- An office that has ever had a holding cannot be removed, because a holding cannot be (section 3). Confirmed.

**Interactions.** Holdings and asks hang from it (3). An office at large shows with its holder in every body they sit in (`tenuresHeldBy`, `src/lib/build-tracker.ts:811-812`).

## 4. The viewed day (`as`) and the next-term view

Governs which day every dated row and closing date is evaluated on in the browser.

**Where.** The `as` search parameter (`src/routes/__root.tsx:16-23`), `TrackerProvider` (`src/lib/tracker.tsx:24-94`, the day at `src/lib/tracker.tsx:61`), `today` (`src/lib/tracker.tsx:17`), `TermToggle` (`src/components/QuestionHeader.tsx:62-86`, on a question's header at `:38` and once per body on a person's page, `src/routes/p.$slug.tsx:56`), the banner `ViewedDay` (`src/routes/__root.tsx:87-100`, shown at `src/routes/__root.tsx:110`). `bodies.next_term_on` and `next_term_label` (section 2c).

**States.** Not stored. Two views: today (no `as`), or a named day. There is one `as` for the whole site, so it applies to every body at once. "Next term" is offered for a body only while its `next_term_on` is after the site's day (`src/components/QuestionHeader.tsx:66`), and its button reads as pressed whenever the viewed day is on or after that day (`:67`).

**Transitions.** Any reader presses "Now" or the next-term button, follows a link that carries `as`, or types one. `as` is kept on every link by `retainSearchParams` (`src/routes/__root.tsx:22`), including links into editor pages. "Back to today" on the banner clears it.

**What follows the viewed day.** Sections 1, 2, 3 and 5; a commitment's lapse (section 8); footing's clock (section 14, `src/lib/build-tracker.ts:781-784`). The editor pages too, apart from the review queue: a seat's or office's "Held by" and "Vacant", and the words beside each claim, are worked out on the viewed day.

**What does not.** Acts are not filtered by the viewed day, so a past day still counts acts dated after it. The banner says only seats, key roles and closing dates follow the day (`src/routes/__root.tsx:93`). The Worker never sees `as`: the MCP tools, the feed and the news search always use today (section 4a).

**Invariants.**
- `as` is a day that exists. `isCalendarDay` (`shared/schema.ts`) checks it as the address is read (`src/routes/__root.tsx`), and any other value is dropped, so the page shows today. Tested in `shared/site-day.test.ts` and `test/e2e/viewed-day.spec.ts`.
- The review queue is always worked through as of today. The root ignores `as` while `/news/review` is open: the tracker is built for today and the banner is not shown. `as` stays in the address, so links out of the queue return to the viewed day. Tested in `test/e2e/viewed-day.spec.ts`.

**Gaps.**
- The provider reads `today()` when it renders. A tab left open across the site's midnight keeps yesterday until something re-renders the provider. Suspected.
- Some places use today beside values computed on the viewed day: the question form's list of an office's holders (`src/components/QuestionForm.tsx:52`), the label of the reopen button (`src/components/Asks.tsx:91`, beside `src/components/Asks.tsx:149`), and whether the next-term view is offered (`src/components/QuestionHeader.tsx:65-66`).

**Interactions.** A time-shifted view of sections 1, 2, 3, 5, 8, 13 and 14. It is not a second set of machines. "Today" is section 4a.

## 4a. The site's day, its time zone and its date style

Governs what "today" is everywhere, in every browser and in the Worker, and how a date is written. The date style is at the end of this section.

**Where.** The `site` table, one row (`migrations/0026_site_time_zone.sql:5-10`). `SITE_ID`, `DEFAULT_TIME_ZONE`, `isTimeZone`, `siteSchema`, `dayIn` (`shared/schema.ts:520-550`), `siteCollection` (`shared/schema.ts:752`). Browser: the zone is read in `TrackerProvider` and kept in a module variable that `today()` reads (`src/lib/tracker.tsx:14-17`, `:50-51`); the setting is `SiteTimeZone` on `/admin` (`src/routes/_editor.admin.index.tsx:334-364`). Worker: `siteSettings` and `siteDay` (`worker/record.ts:43-51`), `currentTracker` (`worker/record.ts:61-76`). Tests of `dayIn`: `shared/site-day.test.ts`.

**States.** Stored: `time_zone`, an IANA name, `UTC` to start with. Derived: today, the calendar day at this moment in that zone. A zone the runtime does not know reads as UTC, separately in each runtime (`shared/schema.ts:543`, `worker/record.ts:45`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| zone A → zone B | the select on `/admin` | editor | sync room (editor role, update only: no rule lets anyone add or remove a row, and the table's CHECK allows only the id `site`). That the value is a zone is checked in the editor's browser, by the list it offers and by `siteSchema`; the Worker does not check what is written (`worker/record.ts:42`). |
| today → tomorrow | midnight in the zone | nobody | derived wherever it is asked for |

**What today decides.** Every stage in sections 1 to 3 when no `as` is set; whether a question is open (5); the dates forms start with (ending a role or holding, closing a question); a candidate's default start; which hot questions the news search takes (`worker/news.ts:256-264`); the day the Worker's kept record is built on (`worker/record.ts:71-73`).

**Invariants.**
- One row. Database.
- The browser and the Worker agree on the zone. Holds while both runtimes know the name. Not enforced: the select lists the zones the editor's browser knows (`src/routes/_editor.admin.index.tsx:332`), and a name the Worker's runtime does not know would read as UTC there and as itself in browsers. Suspected; which names differ between runtimes was not checked.
- A zone can be chosen only once the `site` row has arrived in the browser: `/admin` shows the setting when the tracker is ready (`src/routes/_editor.admin.index.tsx:34`), because an update to a row that is not there throws and saves nothing. Tested (`test/e2e/admin.spec.ts:192`).

**Gaps.**
- Changing the zone moves today at that moment, by up to a day in either direction, for everyone. Roles and holdings that started or ended on the boundary change stage, and a question whose closing day is the boundary opens or closes. Nothing warns. Confirmed from `dayIn`; this is the setting's purpose, and the page says what it decides (`src/routes/_editor.admin.index.tsx:347`).
- The browser and the Worker take today at different moments: the scheduled news search from the cron's scheduled time (`worker/index.ts:230`, `worker/news.ts:256`), one an editor starts from the time of the request, MCP on each call through the kept record (`worker/mcp.ts:48`), the Atom feed when it is built and then cached for five minutes (`worker/feed.ts:20`, `:33`).
- A change of zone made outside the sync room, by SQL, is not seen by the Worker's kept record until the next logged write, since the zone is kept with it (`worker/record.ts:69-70`). Confirmed by reading.
- Times the database stamps are UTC and are shown by their UTC day (`formatDate`, `shared/dates.ts`), while "last seen" on `/admin` uses the site's zone (`src/routes/_editor.admin.index.tsx:137-141`). Near midnight the two calendars differ by a day.

**Interactions.** Supplies the day to section 4 when no `as` is set, and to the Worker's record (30), the news search (20) and the feed (23).

---

# Part B. Questions

### The site's date style

**Where.** `site.date_style` (`migrations/0033_site_date_style.sql`). `DATE_STYLES`, `DEFAULT_DATE_STYLE`, `dateStyleOf` (`shared/schema.ts`, beside `siteSchema`). `datesIn(style)` in `shared/dates.ts` writes and reads every date. Browser: `useDates` (`src/lib/tracker.tsx`), the field `DayInput` (`src/components/DayInput.tsx`), the setting `SiteDateStyle` on `/admin` (`src/routes/_editor.admin.index.tsx`). Worker: `siteSettings` (`worker/record.ts`), for the Atom feed's text (`worker/atom.ts`) and the month in a news search (`worker/news.ts`). Tests: `shared/dates.test.ts`, `test/worker/dates.test.ts`, `test/e2e/dates.spec.ts`.

**States.** Stored: `day_first` (31-08-2025, 31 Aug 2025), `month_first` (08/31/2025, Aug 31, 2025), `year_first` (2025-08-31, 2025 Aug 31). It starts as `month_first`. Any other value reads as `month_first`, in each runtime, through `dateStyleOf`.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| style A → style B | the select on `/admin` | editor | sync room, as for the zone. That the value is a known style is checked only in the editor's browser. |

**What a day field holds.** The day (`YYYY-MM-DD` or none) and any text typed over it. Text is read as a day when it is one that exists, in the site's order, with `-`, `/` or `.` between its parts. Four digits first are always read as the year. The form or card around the field is given the day when the field is left, when Enter is pressed, or when one is picked from the calendar, and not while it is typed: a day half deleted can be another day. On leaving, a day is written out again in the site's style, and other text stays with an error under it. A form with native checks is not sent while the error stands. A form that checks its own fields (`noValidate`) reads the text and refuses it as not a date. A review card cannot be published while an entry's date is such text (`dateMisread`, `src/lib/review-form.ts`). Until it is touched, a field in an edit form follows the stored row, as the other fields do.

**Invariants.**
- The style changes no stored day, no address, no `?as=`, none of the feed's own timestamps and nothing the MCP tools return.
- A day written in a style and read back in it is the same day. Tested for each day of 2024 in each style.
- The browser and the Worker write a day alike. The order and separators are the module's own; only English month names and the clock come from `Intl`. Tested in Node, in workerd and in Chromium.
- A style can be chosen only once the `site` row has arrived. Tested.

**Gaps.**
- Changing the style changes what `01-02-2025` means to someone still typing it.
- Text stored with a date in it keeps the form it was written in: the reason a scheduled search was skipped, why the reader dropped a date, an archive attempt's error, and descriptions typed or seeded.
- The Atom feed follows a change within five minutes, when its cached copy expires.

## 5. Question status and closing

Governs whether a question is open on a day. Closing stops the daily news search and changes where the question is listed and how commitments on it are read. It does not stop evidence: a closed question takes proposals and reviews as an open one does (`shared/schema.ts:556-558`).

**Where.** `questions.status`, `closed_on`, `closed_note` (`migrations/0004_evidence_model.sql:6-8`), schema `shared/schema.ts:218-220`. The rule is `isOpenOn` (`shared/schema.ts:517-518`).

- Writes: `CloseQuestion` (`src/components/Asks.tsx:64-142`), which is shown on the edit page of any question (`src/routes/_editor.q.$slug.edit.tsx:49-56`), on the board of a question or measure and on an ask's page (`EditorTools`, `src/routes/q.$slug.index.tsx:339-355`), and on a person's page for an ask (`src/routes/q.$slug.$decider.tsx:117-122`). A new measure's "Closes on" (`src/lib/question-form.ts:126`, `src/lib/question-form.ts:142-143`; the field at `src/components/QuestionForm.tsx:243-247`). The seed, which writes all three columns for every question it holds (`scripts/build-seed.ts:52-55`; closed rows at `scripts/build-seed.ts:240-242` and from the data files at `scripts/build-seed.ts:482-484`, `scripts/build-seed.ts:542-544`).
- Readers in the tracker: `isOpen` (`src/lib/build-tracker.ts:516`), `byOpenThenSort`, which puts open asks before closed ones (`src/lib/build-tracker.ts:517`, `src/lib/build-tracker.ts:524-527`), `entryOf` (`src/lib/build-tracker.ts:540-552`), and `questionsOf`, with `closedBeforeThem` (`src/lib/build-tracker.ts:899-952`, `src/lib/build-tracker.ts:908`).
- Readers in pages: `AskStatus` and `ClosedNote` (`src/components/Asks.tsx:15-24`, `src/components/Asks.tsx:146-165`), the dimmed card of a closed ask (`src/components/Asks.tsx:39`), the "closed" tag on the edit page's list of sub-questions (`src/routes/_editor.q.$slug.edit.tsx:101`), the home page's "Open questions" (`src/routes/index.tsx:241-244`), the default "To" day of a past-coverage search (`src/routes/_editor.q.$slug.past.tsx:38`), and the admin list, which prints the stored `status` (`src/routes/_editor.admin.index.tsx:366`, `src/routes/_editor.admin.index.tsx:394`).
- Readers in the Worker: MCP `list_questions` (`worker/mcp.ts:98`, `worker/mcp.ts:102`). The same rule in SQL, three times: `worker/news.ts:261`, `worker/reader.ts:48`, `worker/reader.ts:73`.

**States.**
- Stored: `status` in open, resolved, lapsed (CHECK at `migrations/0004_evidence_model.sql:6`); `closed_on`; `closed_note`.
- Derived on a day: open if `status = 'open'`, or if `closed_on` is set and after the day. So there are four effective states: open; open with a closing date ahead; closed as resolved; closed as lapsed.
- The day differs by reader. A page uses the viewed day (section 4). The reopen button's label uses today on the site's calendar (`src/components/Asks.tsx:91`). The Worker uses today on the site's calendar: the MCP tools through `currentTracker` (`worker/record.ts:61-76`), the news search (`worker/news.ts:255-256`), the reader's context (`worker/news.ts:152`, `worker/news.ts:324`).
- `decides_on` (`migrations/0012_review_model.sql:72`, `shared/schema.ts:222`) is a fourth date on the row, the day a decision is expected. The question form edits it and the review card prints it (`src/components/review/ReviewEntry.tsx:183`). No rule reads it and its passing changes nothing.

What each effective state does:

| | Open, or closing ahead | Closed |
| --- | --- | --- |
| Proposals and reviews | taken | taken (`refusalOf`, `worker/tracker.ts:58-65`, does not read `status`) |
| Daily news search, if in the news (section 6) | searched | not searched (`worker/news.ts:261`) |
| Past-coverage search | allowed | allowed (`worker/news.ts:278-293`) |
| MCP `list_questions` | listed | left out; a closed top-level question is left out with everything under it (`worker/mcp.ts:98-102`) |
| A person's page | under "Questions" | under "Past questions", or not at all if it closed on or before the day their role started (`src/lib/build-tracker.ts:908-925`) |
| Review card, "Related proposals" | offered | offered (`src/lib/review-form.ts:173`) |
| The home page's "Open questions" | listed | left out; counted in "Browse all", which leads to a page that lists it (`src/routes/index.tsx:241-244`) |
| As a sub-question or linked question in the reader's context | given to the model | given only for past coverage (`worker/reader.ts:48`, `worker/reader.ts:73`) |
| A commitment read through it on its parent | holds | lapsed as "closed" (`src/lib/build-tracker.ts:547`) |
| A commitment on its own record | withdrawal read on the viewed day | withdrawal read on the closing day (`src/lib/build-tracker.ts:543-547`) |

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| open → resolved or lapsed, with a date | "Close this question/measure/ask" | editor | sync room. The date is required by the input's `required` attribute only (`src/components/Asks.tsx:123`). Any day is accepted, past or ahead. |
| new measure → lapsed with a date | "Closes on" when a measure is made | editor | sync room. The form checks that it is a date (`src/lib/question-form.ts:95`), not that it lies ahead, so a measure can be made already closed. |
| closed, or closing ahead → open | "Reopen" / "Remove the closing date" clears all three fields (`src/components/Asks.tsx:90`) | editor | sync room |
| closing ahead → closed | time, at midnight on the site's calendar | nobody | derived |
| any → what the seed file holds | running a seed file | whoever runs it | none; the write does not go through the sync room (section 30) |

There is no control to change a closing date or note in place: the editor reopens and closes again. Nothing checks the state being left: a close sent for a question that is already closed replaces its date and note.

**Invariants.**
- A status other than open has a `closed_on`. Not enforced by a constraint or the schema (`closed_on` is nullable in both). With a null date, `isOpenOn` reads the question as closed on every day, `entryOf` falls back to the viewed day for its lapse rules (`src/lib/build-tracker.ts:545`), and every commitment read through it on its parent is lapsed on every day (`src/lib/build-tracker.ts:547`).
- `status = 'open'` has no `closed_on`. Not enforced. `isOpenOn` ignores a date there; the past-coverage page's default "To" day reads it whatever the status (`src/routes/_editor.q.$slug.past.tsx:38`).
- `closed_on` is a calendar day. The schema types it as a string and the column has no check; it is compared as text. Only the day fields (`src/components/DayInput.tsx`) keep it a day.
- A closed question's commitments are read as they stood on its closing day: `entryOf` uses that day for a withdrawal and for the closing of the sub-question a reading came through (`src/lib/build-tracker.ts:543-547`). Nothing else is frozen. The standing and the footing are worked out on the viewed day from every dated act, including one dated after the closing day (`src/lib/build-tracker.ts:593-594`, `src/lib/build-tracker.ts:781-784`), which is what lets an act found late count.
- Closing writes the three columns and nothing else. No sub-question, proposal, review or link row changes.

**Gaps.**
- Closing a question does not close what is under it. A measure or ask can be open under a closed parent. On a person's page `questionsOf` then lists the closed parent under "Past questions" and lists nothing beneath it, open or not (`src/lib/build-tracker.ts:914-919`). MCP `list_questions` leaves the closed parent out with its open sub-questions (`worker/mcp.ts:98-102`). The sub-question's own page and tab still work and it still takes proposals. Confirmed.
- The lists and the evidence rule disagree on a closed question. `propose` takes an item on it (`worker/tracker.ts:58-65`). MCP `list_questions`, whose description says evidence can be sent on what it lists, does not list it, so an agent finds its id only by already knowing its slug (`worker/mcp.ts:90`, `worker/mcp.ts:98`). Confirmed.
- "Resolved" with a date ahead is accepted by the dialog and shows as "Closes" until the day comes (`src/components/Asks.tsx:149-152`). The admin list prints the stored status, so a measure with its closing date ahead reads "Lapsed" there while every other page treats it as open (`src/routes/_editor.admin.index.tsx:394`). Confirmed.
- The label on the reopen button uses today (`src/components/Asks.tsx:91`); the note beside it uses the viewed day (`src/components/Asks.tsx:149`).
- The open rule is written four times: `isOpenOn` and three SQL copies (`worker/news.ts:261`, `worker/reader.ts:48`, `worker/reader.ts:73`). They agree at this commit, including on a null date, where `closed_on > ?` is not true.
- Running a seed file again restores the file's `status`, `closed_on` and `closed_note` on each question it holds, because the seed replaces whole rows (`scripts/build-seed.ts:37-39`, `scripts/build-seed.ts:52-55`). A close or reopen made on the site is lost for those rows. Confirmed for the row it writes; the seed script was not read in full.

**Interactions.** Decides a commitment's "closed" lapse on the parent (section 8). Decides the daily search with section 6; section 6's "takes evidence" does not read it. Time-shifted by section 4.

## 6. Question archiving, and news-search eligibility

Governs whether a question is listed, whether it takes new proposals, and which searches read articles for it.

**Where.** `questions.archived_at` (`migrations/0023_editor_roles.sql:32`, `shared/schema.ts:224`), `questions.is_hot` (`migrations/0001_init.sql:54`, `shared/schema.ts:213`).

- Writes: Archive and Unarchive on `/admin` (`src/routes/_editor.admin.index.tsx:373-376`, `src/routes/_editor.admin.index.tsx:412-414`); `is_hot` through the question form (`src/lib/question-form.ts:71`, `src/lib/question-form.ts:138`, `src/lib/question-form.ts:197`; the box at `src/components/QuestionForm.tsx:237-242`); the seed, which writes `archived_at` as null and `is_hot` from its file on every question it holds (`scripts/build-seed.ts:52-55`).
- The evidence rule: `takesEvidenceOn` and its refusal text (`shared/schema.ts:556-559`). Callers: `refusalOf` in `propose` (`worker/tracker.ts:58-65`), `planPastSearch` (`worker/news.ts:278-293`), the person's page (`src/routes/q.$slug.$decider.tsx:66`), the edit page (`src/routes/_editor.q.$slug.edit.tsx:61`), the past-coverage page (`src/routes/_editor.q.$slug.past.tsx:26`, `src/routes/_editor.q.$slug.past.tsx:77-78`).
- Lists that read the evidence rule: the home page's questions through `isListed` (`src/lib/build-tracker.ts:625`, `src/routes/index.tsx:241`) and the review card's "Related proposals" (`src/lib/review-form.ts:173`).
- Lists that read `archived_at` directly: `questionsIn` (`src/lib/build-tracker.ts:513`), `questionsOf` (`src/lib/build-tracker.ts:902`), `nearbyStandings` (`src/lib/build-tracker.ts:892`), MCP `list_questions` (`worker/mcp.ts:98`), the admin page's two lists (`src/routes/_editor.admin.index.tsx:267-268`).
- Searches: the daily query (`worker/news.ts:258-262`), `planPastSearch` (`worker/news.ts:278-293`) behind `POST /api/editor/past-search` (`worker/index.ts:52-60`, `worker/index.ts:192-197`), `dryRunArticle` (`worker/news.ts:323-340`), and the sub-questions and linked questions the reader is given (`worker/reader.ts:48`, `worker/reader.ts:73`).
- Readers of `is_hot` besides the daily query: the home page's order (`src/routes/index.tsx:243`), the review queue's list of questions (`src/lib/queue-filter.ts:17`), the reader trial's choice of question (`src/routes/_editor.news.review.tsx:450-452`), the admin list (`src/routes/_editor.admin.index.tsx:398`).

**States.**
- Stored: archived or not. `archived_at` is a time from the editor's browser clock, or null; only whether it is null is read. In the news or not.
- Derived, listed: top-level and not archived.
- Derived, takes evidence: not archived, and its parent not archived. `rootOf` goes up one level (`src/lib/build-tracker.ts:623`); `planPastSearch` joins the parent in SQL to the same effect (`worker/news.ts:285-286`). Status is not part of it.
- Derived, per search:

| Search | Started by | The question must be | Sub-questions and linked questions given to the model |
| --- | --- | --- | --- |
| Daily news search | the Worker on a schedule, or an editor | in the news, not archived, in a body that is not a demo, open today (`worker/news.ts:261`). The parent is not looked at. | those open today (`worker/reader.ts:48`, `worker/reader.ts:73`) |
| Past coverage | an editor, from the question's edit page (`src/routes/_editor.q.$slug.edit.tsx:61-73`) | one that takes evidence (`worker/news.ts:291`). Open or closed, in the news or not, demo body or not. | those not archived, and any that are open (see the gaps) |
| Reader trial | anyone signed in (`worker/index.ts:88-105`) | on file (`worker/news.ts:325-326`). Nothing is written. | those open today |

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| not archived ↔ archived | Archive / Unarchive on `/admin`, on any row: the list holds measures and asks as well as top-level questions (`src/routes/_editor.admin.index.tsx:262`) | editor | sync room |
| in the news ↔ not | the question form's box, on any question | editor | sync room |
| searched daily ↔ not | either of the above, closing or reopening (section 5), the body's demo flag, or a closing date passing | editor, or time | derived |
| any → not archived, and the file's `is_hot` | running a seed file | whoever runs it | none |

**Invariants.**
- An archived question's page still works. No route reads `archived_at` to refuse, and the question's pages show no sign that it is archived. On a person's page there, "Add to the record" is hidden (`src/routes/q.$slug.$decider.tsx:66`, `src/routes/q.$slug.$decider.tsx:156-164`).
- Archiving is independent of status: any combination is allowed.
- The review card offers a related question exactly when it takes evidence, closed or not, and marks a closed one with `AskStatus`. Tested in `src/lib/review-form.test.ts` and `test/e2e/flows.spec.ts`.
- The home page's "Open questions" holds only top-level questions that are open on the viewed day and not archived. Tested in `test/e2e/home.spec.ts`.
- An archived question, and a question under an archived one, takes no new proposal. Enforced by the Worker in `propose` for every origin (`worker/tracker.ts:58-65`, `worker/tracker.ts:120-129`): a person or agent is told why, and an automated item is left out. `planPastSearch` refuses the search before anything is fetched (`worker/news.ts:291`). The pages hide their controls with the same function.
- Archiving removes nothing. The record, the standings, proposals already waiting and comments stay and still count; unarchiving brings back every list entry.
- "In the news" is the stored flag, not the derived "searched daily". It stays set on a closed or archived question, and the admin list prints it as "In the news" for a question the search no longer reads (`src/routes/_editor.admin.index.tsx:398`).

**Gaps.**
- The evidence rule binds proposals only. A review is written through the sync room, whose rule checks the author and nothing about the question (`shared/schema.ts:703`). On an archived question's record each act still shows the member's own-review control (`src/routes/q.$slug.$decider.tsx:174`). A proposal that was waiting when its question was archived can still be published. Confirmed that the control is offered; `src/components/OwnReview.tsx` and `src/lib/review-plan.ts` were searched for a check and not read in full, so the write itself is suspected.
- Archiving a sub-question takes it off no list. `archived_at` is read on top-level rows only (`src/lib/build-tracker.ts:513`, `src/lib/build-tracker.ts:902`, `worker/mcp.ts:98`). An archived measure or ask keeps its tab (`src/components/QuestionHeader.tsx:16-17`), its key-people cards (`src/lib/build-tracker.ts:862-863`), its line on a person's page (`src/lib/build-tracker.ts:926-938`), its place under its parent in MCP `list_questions` (`worker/mcp.ts:102`) and in the `/news` filter (`src/routes/news.tsx:175`). What archiving it does: no new proposals, no line in `nearbyStandings`, and no daily search of its own. Confirmed.
- The daily query does not look at the parent (`worker/news.ts:258-262`). A sub-question marked as in the news under an archived parent is still searched: each article that names someone is fetched and read by the model, `propose` then leaves every item out because the parent is archived, and the read is recorded as finding nothing (`worker/news.ts:241-245`). The reads count toward the run's limit of 15. Confirmed.
- The archived test in the reader's context is grouped with the wrong term: `(?3 AND q.archived_at IS NULL) OR q.status = 'open' OR q.closed_on > ?2` (`worker/reader.ts:48`, `worker/reader.ts:73`). For the daily search and the trial, an archived sub-question or linked question that is open is given to the model. For past coverage, only one that is both archived and closed is left out. An act the model returns on such a question takes one of the eight places for an article (`worker/reader.ts:361`) and is then left out by `propose`. Confirmed from the SQL.
- The daily query has no `parent_id` filter and the form offers "In the news" on any question (`src/components/QuestionForm.tsx:237-242`), so a measure or ask marked as in the news is searched as a question of its own (section 20). `alreadyHandled` counts a proposal on a sub-question of the searched question as handled, and not one on its parent (`worker/news.ts:104-105`), so one article can be read for a question and again for its sub-question. The queue's list of questions shows only top-level ones marked as in the news (`src/lib/queue-filter.ts:17`), and shows them when archived or closed. Confirmed.
- The home page orders questions by in the news, then demo, then `sort` (`src/routes/index.tsx:243`). `sort` is numbered within a body (`src/lib/question-form.ts:122-125`), so with more than one real body, questions of different bodies tie and the two shown depend on the order the rows arrive in. Confirmed.
- Running a seed file again clears `archived_at` and restores the file's `is_hot` on each question it holds (`scripts/build-seed.ts:52-55`). Confirmed for the row it writes.

**Interactions.** Section 20 reads the daily and past-coverage rules and section 22 the trial. Section 16 applies "takes evidence". Section 5 supplies "open". Section 7a reads "takes evidence" for what the review card offers.

## 7. What kind of question a row is

Governs how a question is counted, where it sits under another, and who it is put to. Links between questions that are not parent and child are section 7a.

**Where.** `questions.kind` (`migrations/0001_init.sql:48`, `shared/schema.ts:207`), `parent_id` (`migrations/0001_init.sql:47`), `chamber` (`migrations/0001_init.sql:53`), `against_parent` (`migrations/0030_framed_questions.sql`, `shared/schema.ts`), `question_bodies` (`migrations/0006_shared_questions_and_roles_at_large.sql:7-12`), `question_deciders` (`migrations/0004_evidence_model.sql:17-23`), `question_offices` (`migrations/0005_offices_and_terms.sql:37-42`).

- Derivations: `isAsk` (`src/lib/build-tracker.ts:515`), `measuresOf` and `asksOf` (`src/lib/build-tracker.ts:518-527`), `subQuestionsOf` (`src/lib/build-tracker.ts:537`), `rootOf` (`src/lib/build-tracker.ts:623`), `seatsPutTo` (`src/lib/build-tracker.ts:626-629`), `appliesTo` (`src/lib/build-tracker.ts:794-795`), `isPutTo` (`src/lib/build-tracker.ts:807`), `nounOf` (`src/lib/question-form.ts:40`).
- "Is an ask" a second and third time, in SQL: `worker/reader.ts:46`, `worker/news.ts:44`. "The parent, or itself" in SQL: `worker/news.ts:286`, and one level down at `worker/news.ts:105`.
- Writes: `newQuestionRows` (`src/lib/question-form.ts:118-166`), `questionEdits` (`src/lib/question-form.ts:202-235`), the review card's short form through `relatedQuestionRows` (`src/lib/question-form.ts:239-258`), a chamber rename, which rewrites `questions.chamber` on the questions listed under the body (`src/lib/seat-form.ts:143-149`), and the seed.
- Where a new question is placed: the search of `/questions/new` (`src/routes/_editor.questions.new.tsx:33-46`).

**States.**
- Stored: `kind` is `position` or `formal_act`.
- Derived placement: top-level (no parent); measure (a parent, and no rows in `question_deciders` or `question_offices`); ask (a parent, and at least one such row).
- Kind and placement are independent. The form starts a measure as `formal_act`, and anything else as `position` (`src/components/QuestionForm.tsx:25-25`); either can be changed. The seed holds measures that are `position` (`scripts/build-seed.ts:467-486`).
- Derived verb (`frameQuestions`, `shared/framing.ts`): `support` on a top-level question; on a sub-question the parent's verb, or the other one when `against_parent` is set. A loop of parents ends at the question it started from. Every reading and standing is about the question asked with its verb, and labels are worded from the two together (`stanceLabel`, `src/lib/position.ts`).
- What `kind` decides: on a `formal_act` question a person is listed from the acts that bind them and still hold, and a position set by hand is not read (`src/lib/build-tracker.ts:606-609`); the labels read "Has not" and the question's `act_label` (`src/lib/position.ts:56-57`); the model is told the question asks whether they did it (`worker/reader.ts:176`); the review card offers no hand-set position (`src/components/review/ReviewEntry.tsx:624`).
- What placement decides: a measure is put to every seat in its bodies and chamber and an ask only to the people it names or who hold an office it names (section 3); a board is drawn for a measure and a list for an ask (`src/routes/q.$slug.index.tsx:56`); an aligned reading on a sub-question carries up to its parent (section 11).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| made as a question, measure or ask | the question form | editor | sync room. The page refuses to open the form under a question that itself has a parent (`src/routes/_editor.questions.new.tsx:37`). |
| position ↔ formal_act | the form's "What it asks" | editor | sync room; the form warns when readings exist (`src/components/QuestionForm.tsx:142-146`) |
| measure ↔ ask | adding the first, or removing the last, link row | editor | The form refuses to save an ask with nobody to put it to (`src/lib/question-form.ts:96`), and edits the links only when the question is already an ask (`src/lib/question-form.ts:208`, `src/lib/question-form.ts:222`). So the form cannot turn one into the other. A direct write can. |
| `against_parent` set or cleared | the form's "It goes against" box, on any question with a parent (`src/components/QuestionForm.tsx`) | editor | sync room; the form warns when readings exist |
| `chamber` changed | the form, or a chamber rename in the body | editor | sync room |
| slug, body, parent, order | never, by the form | — | browser only (`src/lib/question-form.ts:197-201`) |
| removed | never: no page deletes a question, and archiving (section 6) is the only way to retire one | — | the sync room would accept a delete from an editor; the foreign keys refuse it while any row points at the question |

**Invariants.**
- `isAsk` does not look at `parent_id`. A top-level question with a link row would count as an ask. The form never makes one (`src/lib/question-form.ts:149-154`).
- `against_parent` is written as false on a question with no parent (`newQuestionRows`, `questionEdits`). Browser only. The verb of a top-level question is `support` whatever the column holds. `implies_on_parent` is still a column, read only by code deployed before `migrations/0030_framed_questions.sql`.
- Sub-questions are one level deep. `rootOf` goes up one level (`src/lib/build-tracker.ts:623`); readings carry up any number of levels (section 11); the evidence rule looks at one parent (section 6). Nothing in the database prevents a deeper tree or a question that is its own ancestor; `questionFamily` and the `/news` filter walk any depth and stop on a loop (`src/lib/feed.ts:65-74`, `src/routes/news.tsx:165-176`).
- A sub-question is listed under its parent's body (`src/lib/question-form.ts:112`, `src/lib/question-form.ts:121`). The other bodies it is put to start as the parent's (`src/components/QuestionForm.tsx:27`) and are then edited apart from it. Not enforced.
- `chamber` names a chamber that seats in the question's bodies have. It is matched as text (`src/lib/build-tracker.ts:628`, `src/lib/build-tracker.ts:819`); nothing ties it to a seat. A question whose chamber matches no seat has an empty board.
- A slug is unique (`migrations/0001_init.sql:45`). The form picks a free one from its local copy (`src/lib/form-input.ts:32-38`); the constraint refuses a clash between two editors.
- One link row per question and person, and per question and office (`migrations/0004_evidence_model.sql:22`, `migrations/0005_offices_and_terms.sql:41`). An office with an ask put to it cannot be deleted (foreign key; `src/lib/office-form.ts:46-49`), so an ask does not lose its last link that way.

**Gaps.**
- Changing `kind` on a question with a record changes every standing on it at once: a formal-act question reads only acts that bind (section 13) and ignores any position set by hand (`src/lib/build-tracker.ts:606-609`). The set-position rows stay. Confirmed.
- Changing `against_parent` on a sub-question changes its verb and that of everything under it at once, so every reading there says the opposite of the thing it is about. The stored alignments do not change. The form says so before it is saved.
- "Is an ask" is worked out in three places from the two link tables (`src/lib/build-tracker.ts:515`, `worker/reader.ts:46`, `worker/news.ts:44`), and what the form treats as fixed when a question is made (`Placement`, `src/lib/question-form.ts:42-45`) is stored nowhere. The three agree at this commit.
- The edit form's chamber select offers the chambers of the body the question is listed under (`src/components/QuestionForm.tsx:40`, `src/components/QuestionForm.tsx:222-233`). When the stored chamber is not one of them, or the body has no chambers left, saving any edit writes the chamber as null and puts the question to the whole body (`src/lib/question-form.ts:74`, `src/lib/question-form.ts:214`). Suspected: it depends on the select falling back to its first option.
- The roster the news search builds for a question ignores its chamber, where the tracker applies it; section 20 has the detail. `propose` applies the tracker's rule, so nothing wrong is queued (`worker/tracker.ts:63`).

**Interactions.** Decides which rule section 13 applies, whether section 15 is honoured, and what section 11 carries to a parent. Section 3 works out who an ask is put to. Section 6's evidence rule and section 5's closing both treat a sub-question apart from its parent. Section 7a links questions that are not parent and child.

## 7a. Question relations and nearby questions

Governs which other questions an act on one question may also be read on, and whose record on another question is shown as a hint.

**Where.** `question_relations` (`migrations/0012_review_model.sql:61-69`), schema `shared/schema.ts:242-253`.

- Writes: the relation row in `newQuestionRows` (`src/lib/question-form.ts:155-164`), reached from the question form opened with `linkTo` (`src/routes/_editor.questions.new.tsx:39-41`, `src/components/QuestionForm.tsx:62`, `src/components/QuestionForm.tsx:106-118`) and from the review card's "Add a related question" (`src/lib/question-form.ts:239-258`, `src/components/review/ReviewEntry.tsx:498`, `src/components/review/ReviewEntry.tsx:757-807`). The seed (`scripts/build-seed.ts:553-555`).
- Readers in the tracker: `relatedTo` (`src/lib/build-tracker.ts:761-775`), `nearbyFor` (`src/lib/build-tracker.ts:873-888`), `nearbyStandings` (`src/lib/build-tracker.ts:890-894`).
- Readers in pages: the review card's "Related proposals" through `relatedChoices` (`src/lib/review-form.ts:170-174`, `src/components/review/ReviewEntry.tsx:151`, `src/components/review/ReviewEntry.tsx:173-182`); the board's list (`src/routes/q.$slug.index.tsx:44-48`, `src/routes/q.$slug.index.tsx:88-98`, `src/routes/q.$slug.index.tsx:105`, `src/routes/q.$slug.index.tsx:385-390`); the edit page's list of links (`src/routes/_editor.q.$slug.edit.tsx:122-153`).
- Reader in the Worker: the linked questions the model is given, in SQL (`worker/reader.ts:69-76`), and how the prompt names them (`worker/reader.ts:166`, `worker/reader.ts:178`).

**States.**
- Stored, per row: `question_id`, `related_id`, `kind` in smaller_step, related (CHECK at `migrations/0012_review_model.sql:65`), `sort`. For a smaller step, `question_id` is the fuller proposal and `related_id` the step.
- Derived, per question (`relatedTo`): its smaller steps; the fuller proposal it is a step of; its related questions, from rows in either direction. In that order, then by `sort`.
- Derived, per question and person (`nearbyFor`): the question's family (the main question, the measures under it in the person's chamber, the asks put to them on the viewed day), then the links of the main question, then the links of the question itself. The question itself is left out, and so is an ask not put to them.
- A linked question is a top-level question: no parent, the same body and chamber as the question it was linked to when made (`src/lib/question-form.ts:112`, `src/lib/question-form.ts:251`), and the same `sort` (`src/lib/question-form.ts:124`). It has its own page, its own card on `/questions`, and its own daily search if marked as in the news.
- A relation carries no reading. Nothing counts from one end to the other, unlike a sub-question and its parent (section 11). What a relation does: the review card offers the other question for the same act; the board shows a person's standing there as a hint; the model is given the other question and told that support for a smaller step is not support for the main question.

The four readers apply different filters:

| Reader | Direction | Body | Status | Archived |
| --- | --- | --- | --- | --- |
| `relatedTo`, the edit page | both | any | any | included |
| `relatedChoices`, the review card | both | any | any | left out, and so is what is under one |
| `nearbyStandings`, the board | both | any | any; only where the person has a record | left out |
| the reader's context | rows where the question read for is `question_id` | the same body | open today; any for past coverage | as section 6's gap describes |

On the board, holders with no record who have a record on a nearby question are listed first in their group, each with those standings on their card (`src/routes/q.$slug.index.tsx:88-98`). Nothing from a nearby question is counted toward the question itself.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → linked: a new question and its relation, in one transaction | the question form with `linkTo`, or the review card's short form | editor | sync room; the database keeps the pair unique, the kind one of two, and both ends on file (`migrations/0012_review_model.sql:61-68`) |
| linked → not linked; smaller step ↔ related; two questions already on file → linked | no page does it | — | the sync room would accept any of them from an editor |

**Invariants.**
- A pair is unique in one direction (`migrations/0012_review_model.sql:67`). A row each way between two questions is allowed, and `relatedTo` would then list the other question twice.
- Nothing prevents a question being related to itself, or a loop of smaller steps. `nearbyFor` never offers the question itself (`src/lib/build-tracker.ts:882`).
- Both ends are in the same body. The form only (`src/lib/question-form.ts:112`); the reader's SQL requires it (`worker/reader.ts:73`) and the tracker does not.
- Both ends exist. Foreign keys; `relatedTo` also skips a missing end (`src/lib/build-tracker.ts:765-772`).

**Gaps.**
- A relation is written once and cannot be changed on the site: no page removes a link, changes its kind, or links two questions that already exist. The only write is the insert beside a new question (`src/lib/question-form.ts:169-175`; no other write to `question_relations` in `src/`). A link made by mistake stays, and the question made with it can only be archived. Confirmed by search.
- The tracker and the reader disagree on which questions are linked. The reader lists only rows where the question it reads for is `question_id` (`worker/reader.ts:69-76`), so when the search reads for a smaller step, the fuller proposal is not given to the model, while the review card offers it for the same act (`src/lib/build-tracker.ts:769-772`). Confirmed.
- The review card links a new question to the main question, even when the card's entry is on a sub-question (`src/components/review/ReviewEntry.tsx:173`, `src/components/review/ReviewEntry.tsx:498`). The form's `linkTo` accepts any question (`src/routes/_editor.questions.new.tsx:39-41`), while the edit page lists and offers links on top-level questions only (`src/routes/_editor.q.$slug.edit.tsx:59`), so a link made to a sub-question is listed on no edit page. Confirmed.
- The review card's short form does not run the question form's checks. Its two fields are `required`, which spaces satisfy; the names are then trimmed, and a question with an empty title and the slug `question` is written (`src/lib/question-form.ts:246-250`, `src/lib/form-input.ts:33`, `src/components/review/ReviewEntry.tsx:761-779`). Confirmed in the code; not run.
- The review card's new question is committed at once and is not undone if the card is abandoned (`src/components/review/ReviewEntry.tsx:774`, `src/components/review/ReviewEntry.tsx:805`). The card takes the new question as a related reading before the commit is confirmed (`src/components/review/ReviewEntry.tsx:778`); what a failed commit leaves in the entry is section 32's.
- `nearbyFor` takes a main question's measures by chamber and not by body (`src/lib/build-tracker.ts:879`), where `questionsOf` also requires the measure to be put to the person's body and seat (`src/lib/build-tracker.ts:926`). A linked question is offered whatever its chamber, since `appliesTo` is true for anything that is not an ask (`src/lib/build-tracker.ts:794-795`, `src/lib/build-tracker.ts:884`). `propose` checks `isPutTo`; the review card's related readings do not pass through `propose`. Suspected: whether a reading on a question not put to the person can be published from the card depends on `src/lib/review-plan.ts`, which was not read.
- `relatedChoices` filters by the viewed day and does not read `archived_at` (sections 5 and 6).

**Interactions.** Section 32 offers these questions on the review card and section 10 writes the reviews. Section 21 gives the model the linked questions. Section 13 supplies the standings shown as hints. Sections 5 and 6 decide which of them each reader keeps.

---

# Part C. The record

## 8. Act: date, kind, withdrawal, lapse and "on the record"

Governs what one act is and whether it still binds.

**Where.** `acts` (`migrations/0004_evidence_model.sql:40-50`; `kind` CHECK at `migrations/0007_act_nature.sql:15`; `withdrawn_on` at `migrations/0007_act_nature.sql:27`; `occurred_on` made nullable at `migrations/0022_reviews_come_in.sql:52-55`). Schema `shared/schema.ts:300-313`. Derivation: `entryOf` (`src/lib/build-tracker.ts:540-552`), `dated` (`src/lib/build-tracker.ts:590`). Writes: `propose` (`worker/tracker.ts:170`), `planReview` (`src/lib/review-plan.ts:193-204`), `WithdrawAct` (`src/components/MergeAct.tsx:62-90`).

**States.**
- Stored: `kind` in says, commits, does; `occurred_on` or null; `withdrawn_on` or null; `primary_source_id` or null.
- Derived per act and question on a day:
  - undated: `occurred_on` is null. Shown last on the record with "not counted until dated" (`src/components/RecordItem.tsx:43`), counted toward no standing and no footing.
  - `lapse`: `withdrawn` if the act is a commitment and `withdrawn_on <= day`; else `closed` if it is a commitment read through a sub-question that is closed on that day; else none. The day is the question's closing day if it has closed, otherwise the viewed day (`src/lib/build-tracker.ts:545-547`).
  - `onRecord`: dated, the reading's weight is concrete, and the act is a use of office, or a commitment with no lapse (`src/lib/build-tracker.ts:549`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → act | a proposal with a reading comes in | member, agent, the Worker's news reader | the Worker: the question is not archived and is put to the person (`refusalOf`, `worker/tracker.ts:58-65`) |
| none → act | publishing a lead or an added entry | editor | sync room (`src/lib/review-plan.ts:198-204`) |
| facts changed (kind, date, words) | publishing a card whose entry differs from the act that came in | editor | sync room (`src/lib/review-plan.ts:193-195`) |
| in force → withdrawn | "Withdrawn on" with a date | editor | sync room; the control is offered only for a commitment (`src/components/MergeAct.tsx:64`) |
| withdrawn → in force | "Undo the withdrawal" | editor | sync room |
| in force → closed (on the parent) | the sub-question closes | time or editor | derived |

No page deletes an act. No page sets `primary_source_id`: `propose` and `planReview` write null, and only the seed sets one (`scripts/build-seed.ts:87`).

**Invariants.**
- Only a commitment can be withdrawn. The control enforces it; the database and the schema do not. `entryOf` ignores `withdrawn_on` on other kinds. Three places print "withdrawn" for any act that has the date, whatever its kind and whatever the day: the Atom feed (`worker/atom.ts:42`), the story card (`src/components/Story.tsx:160`) and the person's page (`src/routes/p.$slug.tsx:165`).
- `withdrawn_on` is on or after `occurred_on`. Not enforced anywhere. The date input has no bounds (`src/components/MergeAct.tsx:84`).
- An act's person never changes. No page offers it; `planReview` never writes `decider_id` on an act on file.
- A concrete reading belongs to a commitment or a use of office. See section 12: not enforced.
- `onRecord` does not look at whether the reading was given directly. A use of office, or a commitment on an open measure, read on the parent through a sub-question is on the record on the parent. The comment on `Signal` says "read directly" (`shared/standing.ts:26-29`).
- The withdrawal controls exist only on a record entry of `/q/<slug>/<person>` (`src/routes/q.$slug.$decider.tsx:175`). An act with no reading on any question (every counting review says nothing) has no page where it can be withdrawn or marked as the same as another.

**Gaps.**
- An editor who changes an act's kind from commits to says on a card leaves `withdrawn_on` in place (`src/lib/review-plan.ts:194` writes kind, date and words only). The record stops treating it as withdrawn; the feed, the story card and the person's page still say it was. Confirmed by reading; needs that sequence.
- A lapse of `closed` stops `onRecord` but not the position: `calculate` passes `inForce: e.lapse !== 'withdrawn'` (`src/lib/build-tracker.ts:594`), so a commitment on a measure that has closed still decides the parent's standing as a concrete act. This matches the README ("stay as dated history") only if dated history is meant to decide. Confirmed.
- An act dated in the future is accepted from a reader or an agent (`shared/schema.ts:471`; the form's date input has no upper bound, `src/components/SubmitEvidence.tsx:125`) and from an editor (`src/components/review/ReviewEntry.tsx:419`). The model path drops a date after the later of the site's day and the page's own date (`worker/reader.ts:331`, `worker/reader.ts:374`). A future act is the most recent act.
- An undated act an editor has published is in the published feed. The Atom feed prints its date as "on null" (`worker/atom.ts:42`; `buildStories` does not leave undated acts out, `src/lib/feed.ts:153-186`). Confirmed by reading.
- A date is compared as a string and never checked by the sync room (section 13), so an editor's write made outside the pages can store any text in `occurred_on` or `withdrawn_on`.

**Interactions.** Sections 11, 13 and 14 read it. Section 9 can show it as another act. Section 5 decides the `closed` lapse. Section 23 prints the act in a story.

## 9. Same-act marks

Governs which acts are shown as one.

**Where.** `same_acts` (`migrations/0021_reviews.sql:31-37`), schema `shared/schema.ts:367-372`, access `shared/schema.ts:706`. Derivation: `asShown` (`src/lib/build-tracker.ts:145-190`). Writes: `MergeAct` (`src/components/MergeAct.tsx:20-30`), `planReview` (`src/lib/review-plan.ts:186-192`). The review desk starts an entry whose act has since been marked as a report of the act it is shown as (`src/routes/_editor.news.review.tsx:368-371`).

**States.** Stored: a mark from one act to another, or none. Derived: the act an act is shown as (the end of its chain); for a loop, every act in it is shown as itself (`src/lib/build-tracker.ts:147-155`).

**Transitions.** Editor chooses "Same act as" on a record entry, or picks an act on file in a review card (insert, or update if a mark already exists and points elsewhere). Editor presses "Separate" on the entry of the act the mark points at (delete). Sync room enforces the editor role (`shared/schema.ts:706`), tested (`test/worker/sync.test.ts:569`, `test/worker/sync.test.ts:591`).

**Precedence when acts are shown as one.**
- Reports: one per source; the shown act's own report wins (`src/lib/build-tracker.ts:165-174`). A report moved from another act keeps that act's words as its excerpt when they differ.
- Reviews: one per reviewer and question; the reviewer's review of the shown act wins, otherwise their most recently updated (`src/lib/build-tracker.ts:176-188`). This is decided before a stopped review is left out (section 11).
- Decisions: every decision made on any of the acts bears on the shown act (`src/lib/build-tracker.ts:416-419`). One stands per question: the latest made on the shown act itself, or where there is none, the latest made on an act shown as it (section 10a). A stopped decision is left out before this is decided, unlike a review.
- Primary source: the shown act's, else the first found among the acts shown as it (`src/lib/build-tracker.ts:163`).
- Kind, date, words and `withdrawn_on`: the shown act's own. The other act's are not read.

**Invariants.**
- An act is not marked as itself. Database CHECK (`migrations/0021_reviews.sql:36`).
- An act has at most one mark. Primary key on `act_id`.
- Both acts belong to the same person. Browser only: both pickers list one person's acts (`src/components/MergeAct.tsx:17`, `src/components/review/ReviewEntry.tsx:152`). Across people, the reviews of one person's act would count on another's.
- No loops. Not enforced by the database or the room; handled when read (tested, `src/lib/build-tracker.test.ts:765`). The pages cannot make one: both pickers list `actsByDecider`, which holds only acts shown as themselves, and such an act has no mark of its own. Two editors marking two acts as each other at the same moment could. Confirmed by reading both pickers.
- `marked_by` is the person whose session wrote the mark, or last changed it, and `marked_at` is the Worker's time when they did, whatever the browser sent. Sync room (`SignedWrites`, `worker/signed-writes.ts`); tested (`test/worker/sync.test.ts:575`).

**Gaps.**
- A mark changes which reviews and decisions count without touching any of them. Marking an act with only a member's review as the same as one an editor decided makes the first read as published on that question (section 11) while its proposal is still pending (section 16). The code expects this (`src/lib/review-plan.ts:189`).
- Separating restores each act's own reviews and decisions; a decision made on the shown act while they were merged stays there.
- "Separate" is offered only for a mark that points straight at the shown act (`src/components/MergeAct.tsx:18`). In a chain, the first link is reachable only after the later one is separated.
- A reviewer whose reviews were left stopped (section 11) and who reviews an act marked as another gets no count for the new review if they have an older, stopped review of the shown act: the review of the shown act wins first and is then left out. Confirmed by reading `asShown` and `stoppedWork`; needs that sequence.

**Interactions.** Sits in front of sections 10, 10a, 11, 11a, 17 and 23.

## 10. Review: one reviewer's judgement

Governs what one identity says an act shows on one question.

**Where.** `reviews` (`migrations/0021_reviews.sql:12-24`; nullable answers at `migrations/0022_reviews_come_in.sql:60-66`; `based_on` with ON DELETE SET NULL at `migrations/0024_review_based_on.sql:4-7`). Schema `shared/schema.ts:334-346`. Access `shared/schema.ts:703`. Writes: `propose` (`worker/tracker.ts:173-174`), `OwnReview` (`src/components/OwnReview.tsx:50-58`), `newReview` (`src/lib/own-review.ts:25-27`). Publishing a card writes no review: it writes a decision (section 10a).

**States.** Stored, per reviewer, act and question: no row; a row giving a direction and a weight; a row with both null ("says nothing on this question"). `based_on` holds the id of the review it was confirmed from, or null. `created_at` and `updated_at` are set by whoever writes the row: the Worker for a proposal, the browser for everything else.

Derived, per row: copied or not. Migration 0031 copied each review by someone who was an editor that day into a decision with the same id, and left the review. `buildTracker` leaves out a review that has a decision's id while its `updated_at` equals that decision's `decided_at` (`src/lib/build-tracker.ts:408-409`). Once its author changes it, it is their review again.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → gives a reading | sending a proposal | member, agent, news reader, or an editor using the same form | the Worker: the question is not archived and is put to the person (`worker/tracker.ts:58-65`) |
| none → gives a reading, `based_on` set | "Confirm" on a record entry | member | sync room: owner only |
| none → gives a reading or says nothing | "Review it yourself"; `based_on` is set when the answers saved equal the review offered to confirm (`src/components/OwnReview.tsx:69`) | member | sync room: owner only |
| a copied row → their review again | "Review it yourself" or "Confirm" by someone whose review migration 0031 copied; the stored row is changed, not a second one added (`src/components/OwnReview.tsx:41`, `src/components/OwnReview.tsx:54`) | the author, now a member | sync room: owner only; a second row would be refused by the UNIQUE index |
| change, or remove | "Change", "Remove" | the author | sync room: owner only |
| `based_on` → null | the confirmed review is removed | its author | database, ON DELETE SET NULL; tested (`test/worker/sync.test.ts:421`) |

The owner rule was read in `party-db` 0.2.0. An insert or update whose `reviewer_id` is not the writer's id is refused, and an insert that leaves it out is stamped (`node_modules/party-db/src/server/access.ts:377-395`). An update or delete is also checked against the stored row's `reviewer_id`, inside the write queue (`node_modules/party-db/src/server/access.ts:458-466`, `node_modules/party-db/src/server/core.ts:551-579`). An editor's role gives no pass: the rule names no role.

**Invariants.**
- One review per reviewer, act and question. Database UNIQUE (`migrations/0021_reviews.sql:23`), tested (`test/worker/sync.test.ts:410`).
- Direction and weight are both set or both null. A zod refinement (`shared/schema.ts:346`). No database CHECK: each column is independently nullable (`migrations/0022_reviews_come_in.sql:60-61`). The sync room does not apply the schema to a write: `handleWrite` checks the channel, the shape of each op, the access rule and the owner, then hands the row to the database (`node_modules/party-db/src/server/core.ts:378-517`, read in full; the adapter was read by search only). A trigger refuses a new review with a weight and no direction, which is what a tab opened before `migrations/0030_framed_questions.sql` would leave behind (`reviews_need_a_direction`). Any other row with one of the two is accepted from its author. `summarize` skips it (`shared/standing.ts:128`).
- Only the author changes a review. Sync room, tested (`test/worker/sync.test.ts:394`, `test/worker/sync.test.ts:401`).
- The reviewed act is by a person the question is put to, and the question takes evidence. Held for what comes in through `propose`. Not enforced for a review written through the sync room: the foreign keys only require that the act and the question exist. The review card offers related questions put to the person (`src/lib/build-tracker.ts:884`) and open (`src/lib/review-form.ts:170-174`); that is the browser.
- A review is of an act and a question in the same body. Not enforced; follows from the previous point.
- `based_on` names a review of the same act on the same question. Not enforced: the foreign key accepts any review.
- A deactivated account writes no review. The room's `auth` refuses a session whose account is banned (`worker/tracker.ts:71-74`), tested for an agent's key (`test/worker/mcp.test.ts:289`).

**Gaps.**
- A member can review any act on any question. With no decision standing on that pair and no review from a higher tier, it becomes a reading there (section 11) and so a standing for the act's person on that question (section 13). The page offers the control only on a record entry or a "says nothing" entry (`src/routes/q.$slug.$decider.tsx:174`, `src/routes/q.$slug.$decider.tsx:191`), but the access rule is the only server check. Confirmed for `party-db` 0.2.0 by reading the write path named above.
- The control has no condition on the question. A member can review an act on an archived question, where `propose` refuses evidence (`worker/tracker.ts:62`). Confirmed by reading the page.
- A member can choose any weight, including concrete and presumed, for any act kind (`src/components/OwnReview.tsx:137-143`). See section 12.
- "Change" keeps `based_on` (`src/components/OwnReview.tsx:54`), so a review made by confirming another can later say something else and is still listed as "Made by confirming" that review (section 11a). Confirmed.
- When a confirmed review is removed, the database clears `based_on` on the copies and the room logs only the delete. A browser that already holds a copy keeps the old id and shows "Made by confirming a review that has since been removed" (`src/lib/reviewers.ts:104`); a browser that loads afterwards shows no line. Suspected: the client's handling of the delete was not read.
- An editor has no control to review an act as themselves: `OwnReview` returns nothing for an editor (`src/components/OwnReview.tsx:37`). Their review is written only when they send a proposal, and it counts as a member's. A member who is made an editor loses the control over the reviews they wrote as a member, which go on counting as a member's (section 11).
- The copied rows are still on file. The review a confirmation points at (`reviewById`, `src/lib/build-tracker.ts:449`) and the reading a proposal's sender gave (`reviewBy`, `src/lib/build-tracker.ts:499-501`) are looked up among all stored reviews, copied ones included, so both go on working for a row whose reading is now a decision. Deleting the copied rows needs those two lookups to go to the decision with the same id first. Until they are deleted, the UNIQUE index refuses a current editor a review of their own on an act and question they decided before the migration.
- Code deployed before migration 0031 writes an editor's verdict as their review: production until its deploy finishes, a Preview of a branch that has not merged `main`, and a browser tab opened before the deploy. Such a row counts as a member's review. Where it changes a copied row, the copied decision still stands and the changed row is listed under it as not counted.
- An agent's API key gives it a session in the sync room, and so direct review writes under the owner rule: the key plugin is set to stand for its owner's session (`worker/auth.ts:63`) and the room's `auth` passes the request headers to Better Auth (`worker/tracker.ts:71-74`). The refusal after deactivation is tested; the accepted write is not, and the plugin's code was not read.

**Interactions.** With section 10a, the input to sections 11 and 11a. Written by section 16's intake. Section 31's publish writes decisions, not reviews.

## 10a. Decision: an editor's ruling

Governs what an editor has ruled an act shows on one question, and which ruling stands.

**Where.** `decisions` (`migrations/0031_decisions.sql:9-21`), filled once from editors' reviews (`migrations/0031_decisions.sql:28-34`), and rebuilt with the direction as `alignment` (`migrations/0032_decision_alignment.sql`). Schema `shared/schema.ts:353-363`. Access `shared/schema.ts:705`. Written by `decide` in `planReview` (`src/lib/review-plan.ts:156-168`) and by the seed (`scripts/build-seed.ts:92-96`). Read by `standingAmong` (`src/lib/build-tracker.ts:220-221`) and `readingGroups` (`src/lib/build-tracker.ts:259-312`).

**States.** Stored, per row: an act, a question, a direction and a weight or both null ("says nothing on this question"), `decided_by` and `decided_at`. Any number of rows per act and question. Derived, per row (`NotStanding`, `src/lib/build-tracker.ts:373-374`):
- standing: the one its act and question go by.
- `stopped`: its author's work was stopped (section 11).
- `replaced`: a later decision on the same act and question stands.
- `decided_here`, for a decision carried up from a sub-question: the question has a decision of its own.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → a decision giving a reading | publishing a card, one row per act and question it is read on | editor | sync room: an insert needs the `editor` role, read from the session on that POST (`shared/schema.ts:705`); tested (`test/worker/sync.test.ts:449`, `test/worker/sync.test.ts:463`) |
| none → a decision that the act says nothing | dismissing an entry, or taking a question off an entry (`src/lib/review-plan.ts:169-171`) | editor | the same |
| standing → replaced | a later decision on the same act and question | editor | derived: the latest by `decided_at`, then by id (`laterDecision`, `src/lib/build-tracker.ts:217`) |
| standing → stopped, and back | the author is deactivated with "Stop counting", or reactivated with "Count them again" (section 24) | editor | derived (`stoppedWork`, `src/lib/build-tracker.ts:206-214`) |
| a row changed or removed | none | nobody | sync room: the collection has no update or delete rule, which party-db resolves to nobody; tested for a signed-out reader, a member and the editor who made it (`test/worker/sync.test.ts:472`) |
| editors' reviews → decisions | migration 0031, once per database | the build (section 35) | copies each review whose author's `people.role` was `editor`, with the same id, dated `updated_at`; tested (`scripts/migrations.test.ts:1053`) |

**Invariants.**
- Only someone who holds the editor role when they write adds a decision. Sync room. Tested for a signed-out reader, a member, an agent's key, someone who was an editor and is a member again, and a member whose `people.role` copy says editor (`test/worker/sync.test.ts:449`, `test/worker/sync.test.ts:533`, `test/worker/sync.test.ts:541`).
- A decision is never changed or removed. Sync room, tested. A direct write to the database is not bound by it.
- Direction and weight are both set or both null. Database CHECK (`migrations/0032_decision_alignment.sql`), tested (`test/worker/sync.test.ts:482`).
- `decided_by` is the person whose session wrote the row, whatever the browser sent. Sync room (`SignedWrites`, `worker/signed-writes.ts`): party-db stamps an author only for its 'owner' rule, which any signed-in person meets, so the adapter does it. Tested (`test/worker/sync.test.ts:488`).
- `decided_at` is the Worker's time when the room stores the row, or one millisecond after the latest on its act and question where that is ahead. Held by the same class, inside party-db's queue of writes; tested (`test/worker/sync.test.ts:502`, `test/worker/sync.test.ts:515`). `decide` gives the row a time by the same rule (`src/lib/review-plan.ts:162-165`), which the page shows until the room answers.
- The act, the question and `decided_by` exist. Foreign keys with no ON DELETE action, so an act or question with a decision cannot be deleted, as with a review.
- One decision stands per act as shown and question: the latest whose author's work is not stopped. Two are never averaged. Held in `standingAmong`; tested (`src/lib/build-tracker.test.ts:596`, `src/lib/build-tracker.test.ts:604`).
- Where acts are marked as the same, a decision made on the act shown stands over one made on an act shown as it, whichever is later (`src/lib/build-tracker.ts:269-271`); tested (`src/lib/build-tracker.test.ts:831`). This keeps the "says nothing" decision written on an incoming act from standing over the record of the act it was found to be (section 9).
- Whether a decision stands does not depend on its author's role. Nothing the tracker is given about a person includes a role (`Reviewer`, `src/lib/build-tracker.ts:111`). Tested in the tracker (`src/lib/build-tracker.test.ts:819`), through the Worker with real role changes (`test/worker/mcp.test.ts:229`) and in a browser (`test/e2e/reviewers.spec.ts:112`).
- A replay of the seed changes what a seeded decision says and leaves its time (`scripts/build-seed.ts:92-96`); tested (`scripts/migrations.test.ts:468`). A review that migration 0031 copied stays left out only while its time equals its decision's (section 10).
- An editor publishing writes their own decision unless the one standing is theirs and says the same (`src/lib/review-plan.ts:161`). Tested (`src/lib/review-plan.test.ts:176`).

**Gaps.**
- A decision on file from before the room set these two columns keeps the name and the time its browser gave it.
- The skip and the one-millisecond rule read the decisions made on the act the row is written to, not on acts shown as it or that it is shown as. A decision written on an act shown as another does not stand while the shown act has a decision of its own.
- No page lets an editor decide again on an act with no waiting card: a reviewed card is read-only (`src/routes/_editor.news.review.tsx:362`). The route is a later card that reports the same act.
- A decision is not checked against whether the question is put to the act's person or takes evidence. The foreign keys only need the act and the question to exist. The review card offers only related questions put to the person; that is the browser.
- Stopping an editor's work sets what they decided back to an earlier decision by someone else, or to no decision, while the proposals they reviewed stay `reviewed` (section 16).
- Who decided is public: the table is read by everyone, and each decision is listed by display name where an act has a reading (section 11a).

**Interactions.** Stands over section 10 in section 11. Written by section 31's publish. Stopped by section 24. Read by sections 11, 11a, 17 and 23.

## 11. Reading: what the decisions and reviews come to, and the editors' verdict

Governs what an act shows on a question, and whether an editor has checked it.

**Where.** Not stored (the `readings` table was dropped at `migrations/0021_reviews.sql:49`). `reviewerTiers` (`src/lib/build-tracker.ts:196-199`), `stoppedWork` (`src/lib/build-tracker.ts:206-214`), `standingAmong` (`src/lib/build-tracker.ts:220-221`), `readingGroups` (`src/lib/build-tracker.ts:259-312`), `summaryOf` (`src/lib/build-tracker.ts:314-322`), `readingsFrom` and `readingsOf` (`src/lib/build-tracker.ts:329-348`), `average` and `summarize` (`shared/standing.ts:113-131`), `REVIEWER_TIERS` (`shared/standing.ts:102`), `editorsVerdict` (`src/lib/build-tracker.ts:440-443`), `decidedAs` (`src/lib/build-tracker.ts:427-431`), `saidNothingOn` (`src/lib/build-tracker.ts:572-582`), `reviewToConfirm` (`src/lib/own-review.ts:13-22`). What the tracker is given about a person is `Reviewer` (`src/lib/build-tracker.ts:111`): id, kind and the two stop columns, and no role.

**States.** All derived.
- Per reviewer: a tier, which is their `people.kind`: `person` or `agent`. A reviewer with no row counts as an agent, the lower tier. Neither `role` nor `deactivated_at` plays a part.
- Per review and per decision: stopped or not, from its author's `people.reviews_stopped_at` and `deactivated_at`, compared with the review's `updated_at` or the decision's `decided_at`:

  | `reviews_stopped_at` | `deactivated_at` | Which of their reviews and decisions are stopped |
  | --- | --- | --- |
  | null | any | none |
  | a time | set, and not after it | all of them, whatever time they carry |
  | a time | null, or set and after it | those written at or before `reviews_stopped_at` |

  The second row is a deactivation with "Stop counting". The third is a reactivation with "Leave them stopped", or a later deactivation with "Keep counting" after one. Section 24 owns how the two columns are written (`syncAccount`, `worker/tracker.ts:384-394`).
- Per decision: standing or not (section 10a).
- Per act and question: no reading, or a reading with an alignment (five values), a weight, and `via_question_id` when everything it rests on was carried up from a sub-question.
- Editors' verdict per act and question: `waiting` (no decision stands), `published` (the standing decision gives an alignment), `turned_down` (it says nothing). It reads the decision made on that question, following same-act marks, and not one carried up from a sub-question.
- `checked` on a record entry: the verdict is `published` on the question, or on the sub-question the reading came through (`src/lib/build-tracker.ts:550`).
- "Reviewed as saying nothing" (`saidNothingOn`): an act of the person's with no reading on the question, that has reviews that count on the question or on a sub-question, and no decision there. Listed under the record with the control to review it.

**Rules, in order.**
0. Same-act marks are applied first (section 9). A review that migration 0031 copied into a decision is left out while it is as it was copied (section 10). Stopped reviews and decisions stay in the act's group, marked `stopped`, and decide nothing below.
1. If a decision stands on the act and question, the reading is that decision: its alignment and weight, or no reading when it says nothing. No review is counted.
2. A standing decision of `aligned` on a sub-question, with a clear or concrete weight, also stands as `aligned` at that weight on every question above it, up to and not including the first that has a standing decision of its own (`readingGroups`, `src/lib/build-tracker.ts`). Several carried up to one question are averaged. If none gives an alignment, rule 1 leaves no reading.
3. Where no decision stands, take the first tier that has any review: person, then agent.
4. If every review in that tier says nothing, there is no reading, whatever the lower tier says.
5. Otherwise average the alignments given on a scale from -2 to +2, halves rounding toward mixed, and average the weights, rounding down.
6. A review of `aligned` on a sub-question also counts as `aligned` on every question above it, by the same reviewer and at the same weight, if its weight is clear or concrete, no decision stands on the sub-question, and the reviewer is in the top tier that counts on the sub-question. It stops before the first question above that the reviewer has reviewed the act on directly, and at the first that has a standing decision, where it is listed as not counting (`readingGroups`, `src/lib/build-tracker.ts`). A stopped review, or a says-nothing review, there by the same reviewer still blocks it.

**Transitions.** A new decision (section 10a), any change to a review (section 10), a same-act mark (section 9), a question's parent (section 7), or an author's `deactivated_at` or `reviews_stopped_at` (section 24). A change of role is not one. A browser rebuilds the tracker when a person's kind or either stop column changes, and not on a new display name or role (`src/lib/tracker.tsx:53`).

**Invariants.**
- A decision or a review counts the same after its author's role changes. Held: no role reaches the tracker. Tested (`src/lib/build-tracker.test.ts:819`, `test/worker/mcp.test.ts:229`).
- A standing decision leaves every review of the pair out, an editor's own review included. Tested (`src/lib/build-tracker.test.ts:592`, `src/lib/build-tracker.test.ts:610`).
- Within the tier that counts, "says nothing" loses to any alignment: reviews with no alignment are dropped before averaging (`shared/standing.ts:128`).
- Deactivation does not change a tier or what stands. Whether a deactivated person's work counts is `reviews_stopped_at`, set only when the editor chooses to stop it. The retired `editors` identity is deactivated, and its decisions stand.
- A stopped review counts toward no reading in any tier, does not carry up from a sub-question, does not make an act "reviewed as saying nothing", and is not offered to confirm. A stopped decision is as if it had not been made: an earlier decision by someone else stands again, or the reviews decide. Tested (`src/lib/build-tracker.test.ts:1195-1319`).
- The reading and the list of who reviewed it (section 11a) come from the same groups (`src/lib/build-tracker.ts:420-421`, `src/lib/build-tracker.ts:452`).

**Gaps.**
- A decision made on a question stands over one carried up to it, whichever is later (`readingGroups`, `src/lib/build-tracker.ts`). An editor who turns an act down on the parent and later publishes it on a measure leaves it off the parent.
- A question whose reading is carried up from a sub-question has no decision made on it, so `editorsVerdict` there is `waiting` while the entry is marked checked through the sub-question.
- One reviewer's `aligned` on two sub-questions of one parent counts twice in the parent's average (`readingGroups` groups by act and question, not by reviewer).
- The stop compares against `reviews.updated_at`, which the author's browser sets, and `decisions.decided_at`, which the room sets (section 10a). A reactivated person whose reviews were left stopped makes an old review count again by changing it. A decision cannot be changed. While they stay deactivated, everything of theirs is stopped whatever time it carries.
- An act whose only reviews are stopped has no reading, so its list of reviews (`reviewersOf`) is empty and the stopped review is shown only on `/admin/accounts/<id>`.
- Stopping an editor's work sets the verdict on what they decided back to an earlier decision or to `waiting`, while the proposals stay `reviewed` (section 16).
- An editor who uses "Add to the record" or the MCP tool has their review written by the Worker under their own id (`worker/index.ts:146-152`, `worker/tracker.ts:174`). It counts as a member's review and is not checked until an editor decides on its card, their own decision included. Nothing stops an editor publishing their own proposal.
- The news reader is an account like any other in `/admin` (`src/routes/_editor.admin.index.tsx:157` leaves out only `editors`). Deactivating it with "Stop counting" stops every review the news search writes from then on as well, because `propose` writes as `news-reader` without reading its row (`worker/tracker.ts:107`). Those acts have no reading until an editor decides, while a waiting story still shows the claim and says it counts (`src/components/Story.tsx:278`). The derived effect is confirmed by reading; whether Better Auth accepts the ban for that account was not run.
- The `editors` identity holds every decision copied from the reviews migrated from the old `readings` table. Its controls are hidden in the browser only (`src/routes/_editor.admin.accounts.$personId.tsx:45`). A role change sent to Better Auth's admin routes for `editors` no longer alters a reading. A ban with `reviews: 'stop'` is not refused by the Worker's hook (`worker/auth.ts:72-86`) and would stop all of them. Suspected: Better Auth's handling of that call was not read.
- Only `aligned` on a sub-question carries up. A decision or review of `against` on a measure says nothing on the parent.
- The verdict is computed in one function and read by the record's "not checked" tag, the published feed, the waiting list, the queue's tags and the intake repeat rule, so those agree with each other. They can disagree with `proposals.status` (section 16).

**Interactions.** Feeds sections 11a, 13, 14, 17 and 23. Depends on sections 7, 9, 10, 10a and 24.

## 11a. Whether one review counts, and whether one decision stands

Governs what is said of each single decision and review behind a reading: that it stands or counts, or why it does not.

**Where.** Not stored. `NotCounted`, `ReviewerRow`, `NotStanding`, `DecisionRow`, `Reviewers` (`src/lib/build-tracker.ts:354-389`), `reviewersOf` (`src/lib/build-tracker.ts:451-469`), `notStandingOf` (`src/lib/build-tracker.ts:433-436`). Wording: `src/lib/reviewers.ts`. Shown by `ReviewedBy` (`src/components/ReviewedBy.tsx:8-30`) on a record entry (`src/components/RecordItem.tsx:28`), a story's reading line (`src/components/Story.tsx:176`) and a person's page (`src/routes/p.$slug.tsx:180`); returned by the MCP `get_record` tool (`worker/mcp.ts:197-233`); and listed per person on `/admin/accounts/<id>` by `postedBy` (`src/lib/posted.ts:13-67`), whose count the deactivation dialog quotes (`src/components/AccountControls.tsx:112`).

**States.** Derived per act as shown and question, only where the pair has a reading. The list says first whose word the reading is: a decision, or the tier of reviewers it was worked out in.

Per decision:
- stands.
- `stopped`, `replaced` or `decided_here` (section 10a).

Per review:
- counts.
- `stopped`: its author's reviews were stopped (section 11).
- `decided`: an editor's decision stands on the pair.
- `outranked`: members' reviews decide the reading and this is an agent's.
- `said_nothing`: it gives no alignment while others in its tier do.
- `no_reading`, on the admin page only: the review is not in the list for its act and question. That is the case when the pair has no reading, and also when the review was set aside by a same-act mark in favour of the reviewer's review of the shown act.

A review's states are checked in that order (`src/lib/build-tracker.ts:462`). Each review row also carries `confirms` (from `based_on`), `via` when it was given on a sub-question and counts here by carrying up, and the alignment and weight it has on this question; a decision row carries `via` and the alignment and weight the same way. Decisions are listed first, the standing ones before the others and then the latest first. Reviews follow, those that count first, then by tier, then by `created_at`.

The admin page lists a person's decisions apart from their reviews, each as standing or with the reason it does not stand on its own act and question.

**Transitions.** The same as section 11, plus a review's `based_on`.

**Invariants.**
- A decision listed under a reading that comes from reviews is there only because it is stopped, and a member's review listed under a reading that comes from agents likewise (`src/lib/reviewers.ts:57-61`). Held: an unstopped one would decide the reading, or leave none.
- The pages and the MCP tool give the same list in the same words. Held: both call `reviewersOf`, and the tool's description of the rule follows `ORDER_NOTE` (`src/lib/reviewers.ts:64-65`, `worker/mcp.ts:183`); tested for a decision and for a stopped member (`test/worker/mcp.test.ts:229`, `test/worker/mcp.test.ts:264`).
- A deactivated account's name is not shown beside its decision or review, except `editors` (`nameHidden`, `shared/schema.ts:653`). The list in a browser and the MCP tool both go through `shownName` (`src/lib/reviewers.ts:83-87`, `worker/mcp.ts:203`, `worker/mcp.ts:217`).
- A decider is listed as having decided as an editor, whatever they are now (`deciderOf`, `src/lib/reviewers.ts:90-94`).

**Gaps.**
- There is a list only where there is a reading. An act an editor turned down, or one whose counting tier all said nothing, shows nobody: `reviewersOf` returns nothing without a summary (`src/lib/build-tracker.ts:453`). Who turned an act down is visible only to an editor, on the decider's admin page.
- A reviewer whose account holds the editor role is listed beside their review as a member, since the label is the tier (`TIER_LABEL`, `src/lib/reviewers.ts:19`).
- `postedBy` reports `no_reading` for a review that a same-act mark set aside, although the act has a reading there (`src/lib/posted.ts:21-25`). Confirmed by reading; needs a reviewer with reviews on both acts.
- `postedBy` says of a decision made on an act shown as another whether it stands on the shown act (`src/lib/build-tracker.ts:434`).
- `created_at`, which orders the reviews, is set by the author's browser.
- "Made by confirming" follows `based_on` and not the answers (section 10).

## 12. Weight and direction scales

Not a machine of its own. Two ordered scales that sections 10, 11 and 13 share, and one coupling rule between weight and act kind that nothing enforces.

**Where.** `POSITIONS` (`shared/schema.ts:7`), `DIRECTIONS` (`shared/schema.ts:24`), `WEIGHTS` (`shared/schema.ts:33`), `OWN_WEIGHTS` (`shared/schema.ts:35`), `carriesUp` (`shared/schema.ts:37`), `usualWeight` (`shared/schema.ts:513`), `withWeight` (`src/lib/review-form.ts:131`). Database CHECKs on `reviews.alignment` (`migrations/0030_framed_questions.sql`), `reviews.weight` (`migrations/0022_reviews_come_in.sql:61`) and both columns of `decisions` (`migrations/0032_decision_alignment.sql`). `reviews.position` and `set_positions.position` hold the same answer in the values used before (`support`, `lean_support`, `mixed`, `lean_oppose`, `oppose`); triggers copy a write of either column to the other until a later migration drops the old one.

**Scales.**
- A review's or a decision's direction is one of four: aligned, lean_aligned, mixed, against, each said of the question as it is asked (section 7). A reading or a standing is one of five: those plus lean_against, which only an average or a calculation produces. A position set by hand can be any of the five (`shared/schema.ts:261`).
- Weight, lowest first: presumed, passing, clear, concrete. `summarize` and the array order define the ranking.

**The coupling rule.** "Concrete" means a vote, a signature, a pledge or another use of office. Three pieces of code assume a concrete reading belongs to a `commits` or `does` act:
- `onRecord` requires both (`src/lib/build-tracker.ts:549`).
- `calculatePosition` looks only at the weight (`shared/standing.ts:79-96`).
- A formal-act standing looks only at `onRecord` (`src/lib/build-tracker.ts:606-609`).

**Where the rule is and is not applied.**

| Writer | What it does |
| --- | --- |
| reader form, MCP | no weight sent; `usualWeight` gives clear for says, concrete otherwise (`worker/tracker.ts:173`) |
| article reader | the model picks any of passing, clear, concrete for any kind (`worker/reader.ts:128`); the prompt describes concrete as a use of office (`worker/reader.ts:161`); the answer is not checked against the kind |
| review card | choosing concrete turns `says` into `does` (`src/lib/review-form.ts:131`); the kind can then be set back to `says` (`src/components/review/ReviewEntry.tsx:407`); choosing a lower weight does not change the kind. For an entry that reports an act already on file the kind is not written (`src/lib/review-plan.ts:186-195`), so a `says` act on file takes a concrete review with no change of kind |
| "Record what it says of them, as presumed" on a card | kind says, weight presumed (`src/lib/review-form.ts:126-128`) |
| member's own review | any of the four weights for any act (`src/components/OwnReview.tsx:137-143`) |
| database | each column checked on its own |

**Gaps.** Confirmed by reading:
- A `says` act read as concrete decides a position question as a concrete act, and is not on the record for footing or for a formal-act question.
- A `does` act read as clear on a formal-act question leaves the person as "Has not".
- `presumed` is meant for someone else's account of a person (`shared/schema.ts:29`); a member can give it to the person's own words.

## 13. Standing: where someone is listed

Governs the position shown for a person on a question.

**Where.** Not stored. `calculatePosition` (`shared/standing.ts:79-96`), `together` (`shared/standing.ts:57-62`), `newestOf` (`shared/standing.ts:64-67`), `calculate` (`src/lib/build-tracker.ts:593-594`), `agreed` (`src/lib/build-tracker.ts:584-587`), `listingFor` (`src/lib/build-tracker.ts:602-613`), `Standing` (`src/lib/position.ts:4-6`), `standingLabel` (`src/lib/position.ts:55-59`). Also built in the Worker for the MCP tools (`currentTracker`, `worker/record.ts:61-76`; `worker/mcp.ts:247`).

**States.** Six: aligned, lean_aligned, mixed, lean_against, against, unknown. Each listing carries three values: `calculated`, `set` (section 15) and `standing`, which is the set position if one exists, otherwise the calculated one. `listingFor` also takes an entry not on file yet and acts to leave out, which is how a review card and a waiting story show where publishing would leave someone (`src/lib/review-form.ts:156-167`, `src/lib/feed.ts:209`).

**Rules on a position question**, over the person's dated readings on that question, each marked in force unless its commitment is withdrawn:
1. Readings not in force are left out.
2. If any are concrete, take the most recent day's concrete readings. They give their shared position, a lean if they share only a side, or mixed.
3. If the most recent day's clear readings after that concrete day include one on another side, move one step toward the middle.
4. With no concrete reading, the most recent day's clear readings decide, combined as in 2.
5. With neither, the most recent day's passing readings, as a lean at most.
6. With none of those, the most recent day's presumed readings, as a lean at most.
7. Nothing counted: unknown.

**Rule on a formal-act question.** Take the entries that are on the record (section 8). None: unknown, shown as "Has not". All one position: that position. More than one: mixed. There is no recency rule, and a set position is ignored (`src/lib/build-tracker.ts:606-609`).

**Transitions.** Any change to sections 8 to 11, 15, 7 (kind), 5 (through lapse) or the viewed day.

**Invariants.**
- The same function gives the same answer in the browser and the MCP tools. Held: both call `buildTracker` over every public table and `people`; the MCP tools always on the site's day, a browser on the viewed day. The Atom feed builds its own tracker from fewer tables, without `set_positions` (`worker/feed.ts:7`, `worker/feed.ts:20`); it prints readings and reads verdicts, not standings.
- Dates are compared as strings, so every date must be `YYYY-MM-DD`. The reader form and the model path check the format (`shared/schema.ts:471`, `worker/reader.ts:124`). An editor's write through the sync room is not checked for it: the room does not apply the schema (section 10). The pages write dates from date inputs.
- A standing reads readings whether or not an editor has checked them. Anything that comes in counts at once: a proposal of a `commits` or `does` act gets concrete weight (`worker/tracker.ts:173`) and, if it is the most recent concrete act, decides the standing and the seat chart before any editor has seen it. The README and the pages say so (`src/routes/q.$slug.$decider.tsx:201`, `src/components/Story.tsx:278`).

**Gaps.**
- "Most recent" is by day. Two acts on one day are combined, not ordered. A clear statement on the same day as the concrete act does not move the result (`shared/standing.ts:87`).
- Step 3 compares sides, and mixed is its own side, so a clear mixed statement after a concrete yes moves the result to "probably yes".
- The record is not cut at any day. `calculate` takes every dated entry on the question, including an act dated after the viewed day and an act dated after a closed question's closing day (`src/lib/build-tracker.ts:568`, `src/lib/build-tracker.ts:593-594`). Only the lapse of a commitment is read as of the closing day (section 8). Confirmed by reading.
- A reading on a question counts for whoever the act belongs to, whether or not the question is put to them (section 10).

**Interactions.** Read by sections 2 (seat rows), 15, 23, 31 and 32, and by the MCP tools. `nearbyStandings` reads a person's standing on the questions near one, as a hint beside their name under "No record yet"; it changes no standing (`src/lib/build-tracker.ts:890-894`, `src/routes/q.$slug.index.tsx:47`).

## 14. Footing

Governs how solid a standing's evidence is.

**Where.** Not stored. `footingOf` (`shared/standing.ts:32-41`), thresholds `FRESH_DAYS` and `STALE_DAYS` (`shared/standing.ts:3-4`), `NEEDS_ATTENTION` (`shared/standing.ts:44`), called from `contender` (`src/lib/build-tracker.ts:777-786`).

**States.** Six, derived from the dated entries on the person's record on the question and a clock: unknown (no entries), on_record (any entry is on the record), stale (newest older than 730 days), sparse (one entry), fresh (newest within 180 days), established (otherwise). Checked in that order.

**Transitions.** A new or re-dated act; a review that changes a reading's weight; a withdrawal; a sub-question closing; time.

**Invariants.** `on_record` never goes stale (`shared/standing.ts:34`).

**Gaps.**
- The clock is midnight UTC of the viewed day (`src/lib/build-tracker.ts:783`), so the next-term view ages every footing forward and a past view makes later acts look fresh.
- Footing counts every dated entry: a withdrawn commitment, a presumed reading and an unchecked reading each count as an item (`src/lib/build-tracker.ts:782`). A person whose only entry is a withdrawn commitment has a standing of unknown and a footing of sparse or fresh. Confirmed.
- `onRecord` does not look at `checked`, so a proposal of a vote that no editor has seen gives a footing of "On the record" at once. Confirmed by reading `entryOf`.
- Footing is computed from the record even when a position is set by hand, so a set position can show beside "No evidence".

**Interactions.** Reads sections 8 and 11. Time-shifted by section 4. The question page's "thin" filter uses `NEEDS_ATTENTION` (`src/routes/q.$slug.index.tsx:73`).

## 15. Position set by hand, and keep, lift or set

Governs the override editors place on a calculated standing, and what happens when a later act points across it.

**Where.** `set_positions` (`migrations/0012_review_model.sql:47-55`), schema `shared/schema.ts:257-264`, access `shared/schema.ts:698`. Readers: `listingFor` (`src/lib/build-tracker.ts:610-612`), `acrossFor` (`src/lib/build-tracker.ts:617-620`), `isAcross` (`shared/standing.ts:99`). Decision: `PositionDecision` (`src/lib/review-plan.ts:87-90`), `decisionOf` (`src/lib/review-form.ts:232-237`), `proposalIsAcross` (`src/lib/review-form.ts:225-229`), the desk's `decide` (`src/routes/_editor.news.review.tsx:396-399`), the write (`src/lib/review-plan.ts:232-247`), the panel (`src/components/review/ReviewEntry.tsx:538-617`), "Set our position" (`src/components/review/ReviewEntry.tsx:624-636`, `src/components/review/ReviewEntry.tsx:651-680`).

**States.** Stored per person and question: not set, or set with a position, a reason and a time. Derived for an incoming reading: across (the set position and the reading are on opposite sides; mixed is across from nothing) or not.

**Transitions.** Every one is written by publishing a review card. A search of `src/` and `worker/` finds no other write to `set_positions`.

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| not set → set | "Set our position" on an entry, with a reason, then publish | editor | sync room; the reason is required in the browser (`src/lib/review-form.ts:192`) |
| set → set (new position or reason, new time) | the same link, or "Set a new position" on an across card | editor | same |
| set → set (reason reworded, time kept, or nothing written) | "Keep our position" on an across card; it is the choice a card starts with (`src/lib/review-form.ts:46`) | editor | same |
| set → not set | "Lift our position" on an across card | editor | same |

**Invariants.**
- One set position per person and question. Database UNIQUE (`migrations/0012_review_model.sql:54`), tested (`scripts/migrations.test.ts:340`). The room takes the writes from an editor and refuses a member, tested (`test/worker/sync.test.ts:100`).
- The row's id is `question_id:decider_id`. `buildTracker` finds a set position only by that id (`src/lib/build-tracker.ts:404`, `src/lib/build-tracker.ts:611`). The card and the seed follow it (`src/lib/review-plan.ts:234`, `scripts/build-seed.ts:557`); nothing enforces it.
- Set positions exist only on position questions. The link is offered only there (`src/components/review/ReviewEntry.tsx:624`); a kind change can leave one behind (section 7).
- A set position is written only together with an act being published. A dismissed entry carries no decision (`src/lib/review-form.ts:183-186`).
- A reading across a set position is decided on by an editor before the page changes. Held for the page (the set position is what shows), and for the card's main question only: see the gaps.

**Gaps.**
- A set position can be lifted only from a card that sits across from it. With no such card waiting there is no control to lift it, and none to reword its reason. Confirmed: "Lift" is offered only inside the across panel (`src/components/review/ReviewEntry.tsx:249-253`, `src/components/review/ReviewEntry.tsx:538`).
- The across check looks only at the entry's main question and main reading (`src/routes/_editor.news.review.tsx:397-398`, `src/lib/review-form.ts:226-228`). A reading on a related question chosen under "Related proposals", or a reading a measure implies on its parent, is published with no decision asked even when it sits across from a set position there. A cosponsorship is the usual case: the entry is on the measure, which is a formal-act question where `listingFor` returns no set position, so `across` is always undefined. An entry whose main question is left out is not checked at all (`src/lib/review-form.ts:157`). Confirmed.
- "Keep" with no new reason writes nothing, so nothing records that an editor looked. "Keep" with a new reason does not change `set_at` (`src/lib/review-plan.ts:241`), so the page shows the new reason under the old date.
- A set position stays when the person's record changes in any other way: an act withdrawn, a member's review, a same-act mark. Only an incoming proposal is checked against it.
- A row written with any other id is ignored by the listing and then blocks the card's insert through the UNIQUE constraint. Suspected; needs a write outside the pages.

**Interactions.** Overrides section 13. Sorted to the front of the queue (section 31). Shown as a notice on waiting stories (section 23, `src/lib/feed.ts:209`) and to the sender (`src/components/SubmitEvidence.tsx:47`). Counted among what a role keeps reachable when an editor deletes it (`src/lib/role-form.ts:168`).

---

# Part D. What comes in

## 16. Proposal

Governs one suggested set of changes from one source, from arrival to an editor's review.

**Where.** `proposals` (`migrations/0004_evidence_model.sql:75-83`; `unread` at `migrations/0012_review_model.sql:43`; `reviewed_by` at `migrations/0023_editor_roles.sql:35`). Schema `shared/schema.ts:387-404`, collection `shared/schema.ts:720`. Writes: `propose` (`worker/tracker.ts:107-109`, the work in `proposeInTurn`, `worker/tracker.ts:111-220`), `planReview` (`src/lib/review-plan.ts:136-260`, the proposal's own row at `:257`). Callers of `propose`: the reader form (`handleProposal`, `worker/index.ts:146-157`), MCP `submit_evidence` (`worker/mcp.ts:260-289`), the news search and the past-coverage search (`worker/news.ts:226`).

**States.**
- Stored: `status` in pending, reviewed (CHECK at `migrations/0004_evidence_model.sql:80`); `origin` in reader, news_search, partner, model; `submitted_by`, a person's id (the news search writes as `news-reader`, `worker/tracker.ts:107`); `unread`, a reason code or null; `reviewed_at`, `reviewed_by`.
- `origin` splits pending proposals into two kinds: a lead that names people and claims nothing (`news_search`, `isUnreadLead`, `shared/schema.ts:501`), and a proposal with acts (`reader`, `model`). No code writes `partner`. A person and an agent both arrive as `reader`; the sender's kind is on `people`.
- `unread` reasons (`shared/schema.ts:389`): refused (the site answered 401, 403 or 429), unreachable (a fetch error or another status), not_an_article (a type the reader does not read, or too large), no_text (conversion failed or under 200 characters), model_failed (the model call failed, answered out of shape, or the question had gone). Mapped at `worker/article.ts:45`, `:49`, `:55`, `:58`, `:91`, `:97` and `worker/news.ts:87`, `:89`.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → pending | a post to `/api/proposals`, MCP `submit_evidence`, or a news run (scheduled, an editor's, or a past-coverage search) | member, agent, editor, the Worker | the Worker: session required and 6 posts a minute per address (`readerPost`, `worker/index.ts:122-135`; `worker/mcp.ts:269-273`), input schema (`proposalInputSchema`, `shared/schema.ts:463-473`), at most 500 pending (`worker/tracker.ts:113-116`), the question not archived and put to the person (`refusalOf`, `worker/tracker.ts:58-65`), the repeat rule (section 17) |
| none → nothing, answered as a duplicate | every item was a repeat, or (for the search and the model) refused | same | the Worker: the source is still catalogued and `queued` is 0 (`worker/tracker.ts:149`) |
| pending → reviewed | Publish or Dismiss on a card | editor | sync room (editor role). Nothing checks that the status was pending. |
| reviewed → pending | no page does it | — | the sync room would accept it from an editor |

**Invariants.**
- `reviewed_by` is the person whose session set the proposal reviewed, whatever the browser sent. Sync room (`SignedWrites`, `worker/signed-writes.ts`); tested (`test/worker/sync.test.ts:603`). `reviewed_at` is set by the browser.
- `reviewed_at` and `reviewed_by` are set exactly when status is reviewed. `planReview` writes all three together (`src/lib/review-plan.ts:257`); no constraint.
- `unread` is one of the five reasons. Schema only; the column has no CHECK (`migrations/0012_review_model.sql:43`).
- A proposal's source exists. Foreign key. The queue still handles a missing one (`src/routes/_editor.news.review.tsx:185-188`).
- A proposal, its source row or source update, its acts, reports, sender's reviews, items, notes, contexts and mentions are one commit (`worker/tracker.ts:195-209`). Confirmed for `party-db` 0.2.0: `commit` runs in the room's serialized section and the D1 adapter sends every batch as one `d1.batch`, which a constraint failure rolls back whole (`node_modules/party-db/src/server/core.ts:544-561`, `node_modules/party-db/src/server/d1-adapter.ts:80-134`).
- `propose`, `catalogue`, `notePageFacts` and `readdressSources` run one at a time in the room (`inTurn`, `worker/tracker.ts:93-101`), so one call's pending count, repeat check and commit finish before the next call reads. A call queued behind one that threw still runs.

**Gaps.**
- An editor's write through the room can still land between a call's read and its commit: `inTurn` orders the Worker's own calls only. A source added at the same address in that gap fails the commit on the unique address and the call is tried once more (`worker/tracker.ts:216`).
- Two editors can publish the same pending card. See the interactions section at the end.
- Who is refused: an item whose question is archived, or sits under one that is, or is not put to the person; a closed question still takes evidence (`takesEvidenceOn`, `shared/schema.ts:558`; `isPutTo`, `src/lib/build-tracker.ts:807`). Someone who typed it in is told why with a 400; the search's and the model's refused items are left out and the rest queued (`worker/tracker.ts:126-129`). The rule is read from the record the Worker keeps built on the site's day (`currentTracker`, `worker/record.ts:61-76`; `siteDay`, `worker/record.ts:49`). The day does not change the answer: a claim on a seat or a tenure in an office counts whenever it was held. Confirmed.
- The kept record is rebuilt only when `party-db`'s log has moved. `propose` re-reads it when a question or person is unknown (`worker/tracker.ts:121-125`), and not when a row written past the log changed who a question is put to or whether it is archived; that is seen after the next logged write (section 30).
- A proposal whose sender is an editor waits like anyone's: `propose` writes the sender's review (`worker/tracker.ts:174`), which counts as a member's and is not checked until an editor decides on the card (section 11). The sender can be the editor who decides.
- A duplicate is answered "We already have that source in the queue" (`src/components/SubmitEvidence.tsx:52-53`) whatever stood in the way, including an item an editor published or one from a reviewed proposal.

**Interactions.** Creates rows of sections 8, 10, 17 and 18 in one commit, and may move the source's address (section 18a). Section 20's skip rule reads `status`, `origin` and `reviewed_at`.

## 17. Proposal item and claim, and the rule for a repeat

Governs each thing a proposal put forward, and whether a new item is a repeat of an earlier one.

**Where.** `proposal_items` (`migrations/0004_evidence_model.sql:87-103`, reduced at `migrations/0022_reviews_come_in.sql:35-48`), schema `shared/schema.ts:408-418`. `proposal_notes`, `proposal_contexts`, `proposal_mentions` hang off it. Derivation: `claimOf` (`src/lib/claims.ts:23-40`), `cameInOf` (`src/lib/claims.ts:5`). Repeat rule: `alreadyProposed` (`worker/leads.ts:222-226`), applied at `worker/tracker.ts:136-148`. Writes: `propose` (`worker/tracker.ts:167-176`), `planReview` (`src/lib/review-plan.ts:221`, `:225`).

**States.** The item's own status column was dropped (`migrations/0022_reviews_come_in.sql:48`). What remains:
- Stored: `act_id` (null on a lead; a foreign key to `acts` since `migrations/0022_reviews_come_in.sql:36`), `excerpt` (set on a lead, cleared when the lead is published).
- Derived claim verdict:
  - a lead, or an item whose act is not in the record the caller built: `turned_down` if the proposal is reviewed, otherwise `waiting` (`src/lib/claims.ts:25-27`);
  - an item with an act: the editors' verdict on that act and the item's question (section 11).

So the lifecycle across tables is: lead → (published: an act, report and decision are written and the item is pointed at the act) or (dismissed: only the proposal's status changes); item with an act → published or turned down by an editor's decision, or neither while it waits.

**The repeat rule.** A new item is dropped if the same source row already has an item for the same person and question and either the new one is automated (news search or model, `isAutomated`, `worker/leads.ts:210`), or the earlier one was not turned down, or the words are the same string. So a reader can bring a better quote after a rejection; the search cannot. "The same source" is the row `filed` finds: the one stored at the page's canonical address, or else the one stored at or remembered for the address given (section 18a). Inside one reading the model is held to the same rule: one act per person and question (`worker/reader.ts:348`, `:359-360`).

**Invariants.**
- Items that share an `act_id` describe one act. Relied on by `draftEntries` (`src/lib/review-form.ts:57-58`).
- A lead's act, when published, takes the item's id as its id (`src/lib/review-form.ts:57`). Not stated anywhere; it is why two editors publishing one lead collide.
- An item's person and question match its act's. Not enforced; `propose` writes them together.

**Gaps.**
- A claim's verdict and its proposal's status are two separate facts and can disagree: a pending proposal whose act reads as `published` (a same-act mark, or a decision made through another card that reports the act), or a reviewed proposal whose act reads as `waiting` (the work of the editor who decided it was stopped, or the card was reviewed by code deployed before migration 0031). The waiting feed requires both pending and `waiting` (`src/lib/feed.ts:200-202`); the queue goes by status alone. Confirmed.
- "Turned down" in the repeat rule is derived from the standing decision, so the rule's answer changes when a later decision is made or the decider's work is stopped.
- Where one page has two source rows that have not been merged (section 18a), the rule sees only the items of the row it was handed. A reader's address resolves to the row stored at that address and the search's to the row at the canonical address, so the same person and question can be queued once on each. Confirmed by reading `sourceAt` and `filed` (`worker/tracker.ts:297-312`); not run.

**Interactions.** Read by sections 23, 31 and 32, and by the role dependents count (section 2).

## 18. Source: catalogued, reported, dated

Governs one page's row: whether it backs anything, and where its publish date came from. Its address is section 18a.

**Where.** `sources` (`migrations/0004_evidence_model.sql:26-38`, `published_on_from` at `migrations/0017_source_published_from.sql:5`), schema `shared/schema.ts:284-298`. Precedence: `PUBLISHED_ON_FROM` (`shared/schema.ts:269`), `replacesPublishedOn` (`shared/schema.ts:281-282`), `isPublishDay` (`shared/schema.ts:277`), `latestDayAnywhere` (`shared/schema.ts:554`). Writers in the room: `propose` (`worker/tracker.ts:151-162`, `:196`), `catalogue` (`worker/tracker.ts:234-274`), `notePageFacts` (`worker/tracker.ts:281-291`), `setArchiveUrl` (`worker/tracker.ts:225-230`); all of them build the date write with `updateOf` (`worker/tracker.ts:47-53`). Writers in the browser: the card's date control (`src/lib/review-plan.ts:250-255`, `src/components/review/ReviewCard.tsx:307-330`), the archive address (`src/components/ArchiveControls.tsx:36-44`), a holding's citation (`sourceFor`, `src/lib/office-form.ts:88-96`). Date finders: `readPage` and `publishedAmong` (`worker/publish-date.ts:85-183`), `pageFacts` (`worker/article.ts:66-71`), `fetchPageFacts` (`worker/article.ts:102-105`), `hitPublished` (`worker/leads.ts:180-183`).

**States.**
- Derived: catalogued only (no report points at it: an article the reader read and found nothing in, a page behind a lead, a holding's citation) or reported (at least one report). The archiving pass calls a reported source "published" (`worker/archive.ts:229-235`).
- Stored date provenance: null (nothing known), search, page, editor. `published_on` may be null with provenance `editor`, which means "an editor says it is not known" and keeps automated dates off.
- Stored `archive_url`: none or an address (section 19).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → row | first proposal or first read of the page; an editor citing it for a holding | the Worker; editor through the room | unique address (`migrations/0004_evidence_model.sql:29`); in the Worker a clash is retried once (`worker/tracker.ts:216`, `:247`, `:271`) |
| catalogued → reported | a report is written at intake (`worker/tracker.ts:172`), or on publish for a lead or an added entry (`src/lib/review-plan.ts:205-210`) | the Worker, editor | derived |
| date: null → search → page | the search result's date, then the page's own | the Worker | `replacesPublishedOn`: strictly higher only |
| date of a reader's source: null → page | after the form is answered, the page is fetched for its date and address (`worker/index.ts:153`, `:159-162`) | the Worker | only when the source has nothing as sure as a page date (`undated`, `worker/tracker.ts:134-135`) |
| date: any → editor (a day, or not known) | the card's date control, written when the card is published or dismissed | editor | sync room; the day's range is checked in the browser's plan (`src/lib/review-plan.ts:250-252`) |

**Invariants.**
- An automated date never replaces an editor's. Held in the Worker (`worker/tracker.ts:49`).
- `published_on` and `published_on_from` move together. Held by the Worker's writers and the card; the two columns are independent in the database.
- A publish day is between 1991-01-01 and the latest day it is anywhere (UTC+14), because a publisher dates a page on its own calendar. Applied to a page's date (`worker/publish-date.ts:57`, called with `latestDay` at `worker/article.ts:68`) and an editor's (`src/lib/review-plan.ts:250`). Not applied to a search result's date, which is checked for shape only (`worker/leads.ts:181-182`). Confirmed.
- The reader keeps an act's date after the site's day only when it is the day the page itself is dated (`worker/reader.ts:331`, `:374`).

**Gaps.**
- A reader's source is dated after the response, in `waitUntil`. If that fetch fails the source stays undated with no retry; a later news read of the same page, or an editor, is what dates it.
- MCP `submit_evidence` never fetches the page: `worker/mcp.ts:275-279` calls `propose` and nothing after it. An agent's source keeps no date and the address the agent gave. Confirmed.
- "Reported" happens at intake, so the archiving pass picks up sources from submissions no editor has reviewed. The README defines a published source as one with a report (`README.md:268`).
- An editor's date is written only with the card's verdict; a card left open keeps it in component state (section 31).

**Interactions.** Section 18a moves its address. Section 19 archives it. Section 21 points at it. Section 23 groups stories by it.

## 18a. Source address: stored, remembered, clashing

Governs which address a source row is stored under, which other addresses lead to it, and what happens when two rows turn out to be one page.

**Where.** `sources.url` (unique, `migrations/0004_evidence_model.sql:29`), `source_addresses` (`migrations/0027_source_addresses.sql:16-22`; not synced to browsers). The form: `sourceAddress` (`shared/schema.ts:597-611`), the tracking parameters it drops (`shared/schema.ts:569-584`), `canonicalAddress` (`shared/schema.ts:620-631`). The page's own address: `readPage` (`worker/publish-date.ts:85-160`, `rel="canonical"` then `og:url` at `:158`), `pageFacts` (`worker/article.ts:66-71`). In the room: `filed` (`worker/tracker.ts:297-303`), `sourceAt` (`worker/tracker.ts:306-312`), `updateOf` (`worker/tracker.ts:47-53`), `remember` and `rememberAll` (`worker/tracker.ts:315-326`), `notePageFacts` (`worker/tracker.ts:281-291`), `readdressSources` (`worker/tracker.ts:337-366`, at most `MAX_READDRESSED` = 200 moves a pass, `worker/tracker.ts:38`). Entry points: `propose` and `catalogue`; the reader's page fetch (`worker/index.ts:159-162`); the news cron, before the search (`worker/index.ts:234`). Other lookups by address: `alreadyHandled` (`worker/news.ts:98-111`), the reader trial's key (`worker/index.ts:92-94`), a holding's citation (`src/lib/office-form.ts:88-96`), the seed (`scripts/build-seed.ts:44-48`).

**States.** No column holds a state; all are derived from `sources.url` and `source_addresses`.

Of a source row:
- no address: `url` is null, a document with no public address. Nothing here touches it.
- stored in an older form: `url` differs from `sourceAddress(url)`. Rows written before `migrations/0027`, until the pass moves them.
- stored at its normalised address: the page has not said otherwise, because it was never fetched, could not be read, gave no address, or gave one that is not believed.
- stored at the address the page names for itself. Nothing in the row tells this from the state above.
- clashing: the address it would move to is held by another row. It stays where it is, and its own address is written to `source_addresses` against the holder. The pair is found by the query in `migrations/0027_source_addresses.sql:14-15`.

Of an address: unknown; the `url` of a source; remembered for a source; or both at once, which is the mark of a clash.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → stored | `propose` or `catalogue` finds no row at the canonical address and none at the address given | the Worker | `filed`; unique address; retried once |
| stored → moved to the page's own address | a read, or a reader's page fetch, gives a canonical address no row holds, and the row is the one found under the address given | the Worker | one commit that changes `url` and keeps the id (`updateOf`); the old and the given address are then remembered |
| older form → normalised | the news cron's pass, oldest first, 200 a pass | the Worker on a schedule | each move its own commit; of several rows that come to one free address the oldest moves (`worker/tracker.ts:347-362`) |
| → clashing | the pass finds the address held (`worker/tracker.ts:351-353`); a reader's page names an address another row holds (`worker/tracker.ts:286-289`); a read finds a row at the canonical address while another is stored at the address given (`worker/tracker.ts:301`, `:210`) | the Worker | `INSERT OR IGNORE` into `source_addresses`; neither row changes |
| address → remembered | any of the above where the address given is not the address stored | the Worker | primary key on `url`, and `INSERT OR IGNORE`: the first source an address is remembered for keeps it |
| clashing → merged | no code | — | — |

**Invariants.**
- One row per stored address. Database constraint.
- The Worker normalises before it stores or compares: every caller listed above goes through `sourceAddress`. Confirmed by reading each.
- A row stored at an address is found before a row the address is only remembered for (`ORDER BY url = ?1 DESC`, `worker/tracker.ts:308`).
- A page's stated address is believed only when it is http(s), on the same site as the address asked for or a subdomain or parent of it, and not the home page for an inner page. It is checked against the address asked for, not where a redirect ended (`worker/article.ts:65-70`). A page with almost no text gives none (`worker/article.ts:96-97`). `http` is not made `https` and `www.` is not removed (`shared/schema.ts:586-596`).
- A move keeps the row's id, so its reports, proposals, article reads and archive attempts stay with it.
- The moves run in turn with `propose` and `catalogue` (`inTurn`).

**Gaps.**
- A clash has no way out. Nothing merges two rows, no page lists the pairs, and the pass reports only a count to the log each day (`worker/index.ts:234`). Until someone merges by hand, each row keeps its own reports, proposals, reads and archive attempts; the repeat rule (section 17), the story grouping (section 23) and the archiving pass (section 19) treat them as two sources. `alreadyHandled` is the one rule that looks across both. Confirmed.
- New evidence keeps landing on the duplicate: a reader's or an agent's address resolves to the row stored at it, even when that address is also remembered for the row at the canonical address. Confirmed by reading `sourceAt`.
- The canonical address is learned only by fetching. An agent's source is never fetched (section 18) and a lead whose page could not be fetched has none, so one page under `http` and `https`, or with and without `www.`, is two rows until a read supplies the page's own address.
- The browser has its own lookup: `sourceFor` matches a citation against `sources.url` alone, since `source_addresses` is not synced. An address the Worker would resolve through a remembered one gets a new row there, written through the room. Confirmed by reading; not run.
- A remembered address is never dropped or pointed elsewhere. A site that names one address for several inner pages (the check rejects only the home page and other sites) files them as one source, and later results under any of them are skipped as already read. Suspected; depends on what real pages state.
- The sync room accepts an editor's write of any `url`. No page writes one except the holding form, which normalises.
- The pass runs only from the news cron. Cron Triggers do not fire on a Preview (`README.md:205`), so rows there stay in the older form. Not verified.

**Interactions.** Decides which row sections 16 to 18 and 21 write to. Section 19 looks a page up in the archive by the stored address.

## 19. Wayback archive attempt

Governs the effort to get an archived copy of each reported source.

**Where.** `archive_attempts` (`migrations/0011_archive_attempts.sql:7-22`; `source_id` is the key and not a foreign key), `sources.archive_url`. All of `worker/archive.ts`: `step` (`worker/archive.ts:210-226`), `settle` (`worker/archive.ts:185-207`), the due rule (`worker/archive.ts:231-235`), `archiveSources` (`worker/archive.ts:238-278`), `archiveNow` (`worker/archive.ts:288-326`). Entry points: the cron (`worker/index.ts:231`, `ARCHIVE_CRON` at `worker/archive.ts:11`, `wrangler.jsonc:40`), `POST /api/archive` (`worker/index.ts:107-120`), the button (`src/components/ArchiveControls.tsx:21-34`, shown at `:48`).

**States.** Stored in `archive_attempts.outcome`, with `attempts`, `next_try_at`, `job_id`:

| State | Meaning | Due again |
| --- | --- | --- |
| (no row) | never tried | now |
| requested | Save Page Now accepted a job | at once |
| failed | no capture yet | 12 h, doubling: 12, 24, 48, 96, 192 |
| no_key | nothing found and no key to ask with | 7 days, or as soon as a key exists |
| gave_up | refused by the archive, or six failures in a row | never |
| archived | an address was stored on the source | never |

A run can also end in `stop` (the archive is down, rate-limiting or refusing the key). That writes nothing for the source it was on (`worker/archive.ts:252-255`). A manual request for a source with no address answers `no_url` and writes nothing (`worker/archive.ts:304`).

**Transitions.** One `step` per source: if a job was requested and there is a key, ask its status; else look for an existing capture near the time recorded (or the time asked); if found → archived; if a job had been asked for and nothing appeared → failed; if no key → no_key; else request a capture → requested. The scheduled pass then waits 90 seconds and asks each new job once (`worker/archive.ts:263-276`).

| Who | How |
| --- | --- |
| the Worker on a schedule | every six hours, the five oldest due sources (`worker/archive.ts:14`, `:244`) |
| member | "Archive now": answered from the last attempt after `gave_up` or during a back-off (`worker/archive.ts:301-303`), five a minute per person across both tools (`worker/index.ts:80`) |
| editor | "Archive now": ignores back-off; or types an address, written straight to `sources.archive_url` |

**Invariants.**
- An address already on a source is never replaced by the pass (`worker/tracker.ts:227`).
- A source with an address is never asked about again (`worker/archive.ts:233`, `:300`).
- The same source is not archived by two manual requests at once (section 22).
- The crons the code names are the crons `wrangler.jsonc` schedules. Held by a test (`test/worker/archive.test.ts:376-379`); a cron the handler does not know runs neither pass (`worker/index.ts:232`).

**Gaps.**
- `archive_attempts.outcome = 'archived'` and `sources.archive_url` null can both be true after an editor removes the address. The pass never picks it up again (no `next_try_at`); "Archive now" still works for it, and the README says so (`README.md:279`). Confirmed.
- `archiveNow` clears the candidate's outcome before stepping (`worker/archive.ts:305`), so a job already in flight is not asked about and, with a key, a second capture is requested. A member can do this too: a `requested` row is due at once, so the back-off check passes. Confirmed.
- The scheduled pass takes no claim, so it and a manual request can work one source at the same time. The last `INSERT OR REPLACE` wins the attempt row. `setArchiveUrl` reads the address and then commits, outside `inTurn`, so two finds can both write. Confirmed that no claim is taken; the outcome of a real overlap is suspected.
- Every write of a scheduled run carries the time the run was scheduled (`worker/index.ts:230`, `worker/archive.ts:274`), so back-off is counted from the start of the run, including for a job settled after the 90-second wait.
- A member is told a `no_key` source "was asked recently" for seven days even after a key is set (`worker/archive.ts:301-302`); the pass picks it up at once.
- The lookup uses the source's stored address. A source moved to its canonical address (section 18a) after a capture was requested under the old one is looked up under the new one, and can count as a failure. Suspected.

**Interactions.** Reads section 18's "reported". Writes through the room so browsers see the address.

## 20. News run

Governs one run of the news search: scheduled, started by an editor for every question in the news, or started by an editor as a search of past coverage for one question (section 20a).

**Where.** `news_runs` (`migrations/0016_news_run_steps.sql:5-17`), `news_run_steps` (`migrations/0016_news_run_steps.sql:25-31`), types `shared/news-run.ts:6-33`. `runNewsSearch` (`worker/news.ts:343-354`), `runPastSearch` (`worker/news.ts:357-359`), `recorded` (`worker/news.ts:361-370`), `runLog` (`worker/news.ts:376-390`), `queueState` (`worker/news.ts:420-430`), `searchNews` (`worker/news.ts:254-272`), `searchQuestion` (`worker/news.ts:142-250`), `listRuns` and `runWithSteps` (`worker/news.ts:395-414`). Entry points: the cron (`worker/index.ts:229-236`; `NEWS_CRON`, `worker/news.ts:18`; `wrangler.jsonc:40`), `POST /api/editor/news-search` (`worker/index.ts:45-49`, `:196`), `POST /api/editor/past-search` (`worker/index.ts:52-60`, `:197`). Reading it back: `GET /api/editor/news-runs` and `/news-runs/<id>` (`worker/index.ts:198`, `:204-208`), `runStatus` (`src/lib/news-trace.ts:54-71`), `applyStep` (`src/lib/news-trace.ts:15-34`), `useStartedRun` and `NewsRunView` (`src/components/NewsSearch.tsx:70-91`, `:169-233`), `/news/runs` (`src/routes/_editor.news.runs.tsx`).

**States.**
- Stored `outcome`: running, skipped, searched, stopped, failed. Stored `started_by`: cron, editor.
- Derived kind: a search of past coverage is an editor's run whose first step, the plan, carries `past`. The list reads it with `json_extract` from the step at `seq` 0 (`worker/news.ts:395-398`). No column on the run holds it.
- Derived in the browser: a run still `running` an hour after it started is shown as not finished (`src/lib/news-trace.ts:49`, `:57-60`). The row is never updated. Within a run's trace, an article is `reading` until its `read` step arrives (`src/lib/news-trace.ts:21-29`).
- Derived, whether the queue is attended (`queueState`): nothing automated is pending, or an automated proposal was reviewed in the last day. Automated means origin `news_search` or `model`, whichever kind of run queued it.
- Inside a run, in memory (`RunSoFar`, `worker/news.ts:123-133`): `reads` (up to 15), `modelDown`, `tried`, `deferred`. One per run, shared by every question the run searches.

**Transitions.**

| Transition | When |
| --- | --- |
| → running | the row is written first, in the background (`worker/news.ts:382`) |
| running → skipped | a scheduled run, and the queue is not attended (`worker/news.ts:345-352`). An editor's run of either kind is never skipped. |
| running → searched | every query ran and the report has no error |
| running → stopped | a search call failed, the queue was full (429 from `propose`), or a model call failed |
| running → failed | the run threw |

The scheduled run first moves source addresses (section 18a), whether or not it then skips. It searches each question that is in the news, not archived, not in a demo body, and open or closing after the site's day, with four queries naming the month in the site's time zone (`worker/news.ts:255-270`, `:30-33`).

Per search hit that names one to three people on the roster (`peopleInHit`, `worker/leads.ts:171-176`; a person is found by their name, their sort name or one of their other names, `rosterMatcher`, `worker/leads.ts:117`): skip if tried this run or already handled (section 21); defer if 15 articles were read or the model is down; else read it and record a step.

**Invariants.**
- Steps are written in order, one at a time (`worker/news.ts:378-381`).
- A run that cannot be recorded still runs (`worker/news.ts:380`).
- Only an editor starts a run by hand: both endpoints sit behind the `/api/editor/` role check, read from the session (`worker/index.ts:192-195`).
- A scheduled run is awaited by the handler; an editor's run is awaited by its request, which stays open until the run ends (`answerWhenRun`, `worker/index.ts:40-43`).

**Gaps.**
- Nothing stops two runs at once, and there are now three ways to start one: the cron, "Search the news now", and a past-coverage search. The only guard is the button a browser disables while its own run is going (`src/components/NewsSearch.tsx:123`, `src/routes/_editor.q.$slug.past.tsx:109`). Each run has its own cap of 15 reads, so overlapping runs multiply fetches and model calls. Two runs that reach one article for one question both find it not handled, both fetch it and both call the model. `propose` then takes them in turn: the second run's automated items are repeats and are dropped, so one proposal is queued, and the second run records the read as `no_acts`, usually over the first run's `queued` row (`INSERT OR REPLACE`, `worker/news.ts:115`). Confirmed by reading every step; not run.
- An editor's run lives as long as its request. A request that ends early leaves the row `running`, shown after an hour as not finished. In the browser a failed request shows "could not be started" and frees the button while the run may still be going (`src/components/NewsSearch.tsx:81-87`). Suspected: how long the platform keeps a Worker after its client goes was not verified.
- After a model call fails, later hits are deferred and nothing is queued for them (`worker/news.ts:182-186`, `:213-217`). The run page says they are left for the next run.
- A run id the browser sends twice would fail the first insert quietly, attach steps to the earlier run where their sequence numbers are free, and overwrite its outcome. The id is checked for shape only (`worker/index.ts:32-37`), on both endpoints.
- The roster query takes everyone with any role in the question's bodies and ignores the question's chamber (`worker/news.ts:37-53`); `rosterOf` in the browser applies the chamber (`src/lib/build-tracker.ts:632-641`). The reading context then lets every person passed in be read on the question itself (`worker/reader.ts:98-99`). `propose` refuses such an item, since `isPutTo` applies the chamber, so nothing wrong is queued; the cost is a fetch and a model call, and a read recorded as `no_acts`. Confirmed.
- The query for questions in the news does not look at the parent (`worker/news.ts:258-262`). A sub-question marked in the news is searched as a question of its own, and still is when the question above it is archived; `propose` then refuses what is found. The form offers the checkbox on every question (`src/components/QuestionForm.tsx:237-242`). Confirmed for the query; the form was read only at those lines.
- The skip rule compares `reviewed_at`, which the reviewing editor's browser stamps (`src/routes/_editor.news.review.tsx:402`), with the Worker's clock. A browser clock a day or more out moves the rule by as much. Confirmed.
- A skipped scheduled run needs an editor's review of an automated proposal to resume. If the only waiting automated proposals are ones no editor will review, the search stays off; an editor's manual run still works. What a past-coverage search queues counts too (`README.md:260`).
- If the plan step is not written, a past-coverage run reads as a plain editor's run and is left off its question's list. Steps are written best-effort.
- Nothing deletes old runs or steps. The list shows the latest 60 (`worker/news.ts:392`).

**Interactions.** Reads section 6 (eligibility), section 16 (the skip rule). Writes sections 16, 18, 18a and 21. The browser's following of a run is in section 34.

## 20a. Past-coverage search request

Governs what an editor asks for when searching an earlier stretch of time for one question, up to the run it starts.

**Where.** The page (`src/routes/_editor.q.$slug.past.tsx:15-120`), linked from the question's edit page (`src/routes/_editor.q.$slug.edit.tsx:62-71`). `pastSearchSchema` (`shared/news-run.ts:65-87`), `MAX_PAST_MONTHS` (`shared/news-run.ts:38`), `monthSpan` (`shared/news-run.ts:45`), `pastMonths` (`shared/news-run.ts:91-95`), `isOnSite` (`shared/news-run.ts:57-60`). `startPastSearch` (`worker/index.ts:52-60`), `planPastSearch` (`worker/news.ts:278-293`), `pastQueries` (`worker/news.ts:296-297`), `searchPast` (`worker/news.ts:303-316`).

**States.**
- A request is refused before any run exists, or accepted and becomes a run of section 20. Refusals: 401 or 403 (not an editor), 400 (a bad run id, input the schema rejects, a first day after today, an archived question or one under an archived question), 404 (no such question), 503 (the check itself failed). A 500 is left to mean a run that was recorded and holds its own outcome (`worker/index.ts:56-57`).
- Derived from the range: the months searched, each once, up to today and at most 12.
- On the page, in component state: the form's four fields, the problems the schema found, the run this page started, and the list of earlier searches for the question, read again when a run starts and when it ends (`src/routes/_editor.q.$slug.past.tsx:35-46`).

**How it differs from the scheduled run.**

| | Scheduled or "Search the news now" | Past coverage |
| --- | --- | --- |
| Who starts it | the cron, or an editor | an editor only |
| Questions | every question in the news that is open or closes later, not archived, not in a demo body | one question the editor chose, open or closed, not archived and not under an archived one; being in the news is not required and a demo body is not excluded |
| Queries | four fixed ones per question, naming the current month | the editor's words plus each month of the range and the site, if given |
| Hits read | any that name one to three people on the roster | the same, and only those on the site when one is given (`worker/news.ts:173-174`) |
| What the model is told | open sub-questions and linked questions; a seat or office held on the day | also closed ones; a seat or office held at any time (`pastCoverage`, `worker/reader.ts:33-37`) |
| Skipped when the queue is unattended | the scheduled run only | never |
| Run row, steps, read cap, read log, `propose` | shared: one `searchQuestion` serves both (`worker/news.ts:314`) | shared |

**Invariants.**
- A refused request records no run and makes no search: the check runs before `runLog` (`worker/index.ts:57-59`). Held by tests (`test/worker/past-search.test.ts:193`, `:230`).
- One schema checks the input in the browser and in the Worker (`src/routes/_editor.q.$slug.past.tsx:50`, `worker/news.ts:279`), and one function decides whether the question takes evidence in both (`takesEvidenceOn`, `src/routes/_editor.q.$slug.past.tsx:26`, `worker/news.ts:291`).
- A run makes at most 12 searches (the schema's check and `pastMonths`).
- The same search run again carries on: it reads what `alreadyHandled` has not seen for the question (section 21).

**Gaps.**
- No lock against another run of any kind (section 20).
- The dates choose month names only. Results are not filtered by date, so articles from outside the range are read (`README.md:254`).
- A demo body's question can be searched; the scheduled search excludes demo bodies (`worker/news.ts:261`). `planPastSearch` does not read the body. Confirmed.
- Running a search again repeats every search call before it reaches unread results.

**Interactions.** Starts a run of section 20. Reads section 6 (archived). The page's form is a component flow for section 34.

## 21. Article read: one article for one question

Governs whether an article has been looked at for a question, and what came of it.

**Where.** `article_reads` (`migrations/0018_reads_point_at_sources.sql:11-22`; the key is the source row and the question). `alreadyHandled` (`worker/news.ts:98-111`), `recordRead` (`worker/news.ts:113-118`), `readOneArticle` (`worker/news.ts:65-92`), `fetchArticle` (`worker/article.ts:73-99`), `readingContext` (`worker/reader.ts:36-107`), `readArticle` (`worker/reader.ts:324-391`), `draftFromReading` (`worker/reader.ts:395-423`), `leadFromHit` (`worker/leads.ts:189-207`).

**States.**
- In memory, the outcome of one read (`ArticleOutcome`, `worker/news.ts:55-59`): `acts`, `no_acts`, `not_read` (with an `unread` reason, and whether the model call itself failed).
- Stored per source and question: `queued`, `no_acts`, `not_read`.
- Step outcomes shown to the editor (`shared/news-run.ts:24`): queued, lead, nothing, failed.
- Per act the model returns: kept, or dropped for one of five reasons, checked in this order (`worker/reader.ts:353-363`): a person the article was not read for; a question not put to that person; words not in the article; a repeat of a person and question; past eight acts. A kept act's date after the last day an act can have is dropped and the act kept undated (`worker/reader.ts:374`).

**Transitions.**

| From the read | Then | Stored |
| --- | --- | --- |
| acts | `propose` as origin `model`; queued > 0 | queued |
| acts | nothing queued: every act was a repeat, or on an archived question, or not put to its person | no_acts |
| no_acts | the source is catalogued | no_acts |
| not_read | `propose` a lead as origin `news_search`, whether or not anything was queued | not_read |
| any | `propose` or `catalogue` failed | nothing, so the next run reads it again |
| any | the queue is full | nothing; the run stops |

**Invariants.**
- Each article is read once per question. `alreadyHandled` looks the hit's normalised address up as a source's address or one remembered for a source (section 18a), then checks the read log and any earlier proposal item, from anyone, on the question or one directly under it. The outcome column is not read: any row counts.
- A kept act's words are in the fetched text. Checked after folding case, spaces, quote marks and dashes, and needing ten characters (`worker/reader.ts:200-221`, `:237-245`).
- A kept act is on a question the context lists for its person (`worker/reader.ts:342`, `:353-356`), and `propose` checks again against the built record (section 16).
- A read counts toward the run's 15 as soon as it starts, whether or not the page could be fetched (`worker/news.ts:187`).

**Gaps.**
- `not_read` is final. An article that could not be fetched once, or that met a failed model call, is never tried again for that question, even if the cause was temporary (a timeout, a 429, a spending limit). The read row and the lead's item each block it. Confirmed.
- Who a question is put to is worked out three times: the roster query (`worker/news.ts:37-53`), the reading context's SQL (`worker/reader.ts:39-106`) and `isPutTo` in the built record. They differ. The SQL ignores the main question's chamber. On an ordinary run it counts a seat or office only if held on the day, where `isPutTo` counts one held at any time. It lists a sub-question or linked question that is open even when archived: the archived test applies only to closed ones on a past search (`worker/reader.ts:48`, `:73`). `propose` is the last check, so the looser side costs a read and the stricter side loses acts. Confirmed.
- An article first seen under another address is read once more before its canonical address shows it is on file; the address is then remembered.
- An item on a linked question, queued while the article was read for another question, makes `alreadyHandled` skip that article when the linked question is itself searched, though it was never read for that question's roster. Confirmed for the query (`worker/news.ts:104-105`); how often it loses anything is suspected.
- A full queue is found only after an article has been fetched and read, and that read is not recorded.
- "The question no longer exists" is recorded with the reason `model_failed` (`worker/news.ts:87`).
- The model path can attach a concrete weight to a `says` act (section 12).
- The reader trial (`dryRunArticle`, `worker/news.ts:323-340`) shares `readOneArticle` and writes nothing to `article_reads`; its result is kept in `tool_runs` (section 22).

**Interactions.** Driven by sections 20 and 20a. Writes sections 16 to 18a.

## 22. Tool run: one reader trial or one archive request at a time

Governs the claim a signed-in person's request takes while it runs, and the reuse of a reader trial's answer.

**Where.** `tool_runs` (`migrations/0023_editor_roles.sql:62-69`). `claimRun`, `finishRun`, `dropRun` (`worker/tool-runs.ts:13-40`). Callers: `toolUser`, `handleReadArticle`, `handleArchive` (`worker/index.ts:77-120`). The trial's form (`ReadArticleTrial`, `src/routes/_editor.news.review.tsx:445-516`) and what it shows (`trialView`, `src/lib/reader-trial.ts:31-64`).

**States.** Per tool and target, derived from the row and the clock: free (no row, or a running row older than five minutes, or a finished row with no result, or a reader-trial result older than a day); running; finished with a reusable result (reader trial only). A trial's target is the question id and the page's normalised address as given (`worker/index.ts:92-94`); an archive request's is the source id.

**Transitions.** Claim (one statement, so two requests cannot both claim, `worker/tool-runs.ts:18-24`); finish with a result or with none; drop. An archive request always drops its row when it ends (`worker/index.ts:117-119`). A reader trial keeps its result unless it returned an error, and drops the row if it threw (`worker/index.ts:97-104`).

**Who.** Any signed-in person. Members are limited to five a minute across both tools; editors are not (`worker/index.ts:80`).

**Invariants.** One running request per target for five minutes. Held by the single statement.

**Gaps.**
- A request whose Worker stops mid-way leaves a running row that blocks the target for five minutes. A request still running after five minutes can be claimed again while the first goes on.
- A trial that could not read the page is kept and reused like one that could: `not_read` carries no `error`, so it is stored (`worker/index.ts:99`, `worker/news.ts:329`). A page that timed out, or a model call that failed, is answered from the store for a day. The answer carries `reused_from`, which the page does not show. Confirmed.
- A reused answer is up to a day old and does not reflect a changed roster or new sub-questions.
- The comment in `src/lib/reader-trial.ts:4` names the endpoint `/api/editor/read-article`; the route is `/api/read-article` (`worker/index.ts:211`).

**Interactions.** Guards sections 19 and 21's manual entry points only. The scheduled archive pass and the news runs take no claim.

## 23. News feed entry

Governs what appears in `/news` and the Atom feed, as a published story or a waiting one.

**Where.** Not stored. `buildStories` (`src/lib/feed.ts:153-186`), `buildWaiting` (`src/lib/feed.ts:192-215`), `mergeFeed`, `feedPage`, `pageHolding` (`src/lib/feed.ts:221-251`), the page (`src/routes/news.tsx:24-163`), the cards (`src/components/Story.tsx:130-186`, `:203-299`), the Atom feed (`worker/feed.ts:10-36`, `worker/atom.ts:38-85`).

**States.**
- A report is in a published story when its act has a reading on a matching question whose editors' verdict is `published` (`src/lib/feed.ts:156`). Stories are keyed by source row and the report's creation time (`src/lib/feed.ts:177`).
- An item is in a waiting story when its proposal is pending, it has an act, its claim's verdict is `waiting` and the claim has a reading (`src/lib/feed.ts:200-202`).
- A story item is "new" if its act was created at or after its report; otherwise it is shown as "already on the record" (`src/lib/feed.ts:175`, `src/components/Story.tsx:161`, `worker/atom.ts:42`). It is not new when the report was written later than the act: an editor published an entry as an act already on file, or a same-act mark shows a later report under an older act.
- A linked proposal (`?proposal=`) is: waiting (opened and scrolled to), reviewed (a note says so), or absent (`src/routes/news.tsx:155-161`).
- A published story's time is the first editor's decision that one of its acts says something (`firstPublished` and `storyTimes`, `src/lib/feed.ts:99-148`), and never before its report was written. Where acts are marked as the same, it is the first moment the decisions and marks on file by then showed the act as published, so an act published by a mark takes the time of the mark. A waiting story's time is when its proposal came in. The feed is in order of those times, newest first.
- In the address: `recordOnly` (no proposal table is loaded) and `before`, a cursor that names a place in the order and not a story (`src/lib/feed.ts:226-233`).

**Transitions.** Follows sections 9, 11, 16 and 17.

**Invariants.**
- The Atom feed never carries anything waiting: it loads no proposal tables (`worker/feed.ts:7`).
- `/news` and the Atom feed time a story the same way: both call `buildStories`. The time is worked out from every report on file, so a filter does not change it. Tested (`src/lib/feed.test.ts`, `test/worker/feed.test.ts`, `test/e2e/feed.spec.ts`).
- An Atom entry's `updated` does not move back. Stopped and replaced publishing decisions still count toward the time, so a story that leaves the feed when its decisions do, and returns, has the time it had. Its `id` holds the time the report was written, which does not change (`worker/atom.ts:55-56`).

**Gaps.**
- A second person published from the same proposal a week later joins the story where it already is. Neither its place on `/news` nor its entry's `updated` shows that it changed.
- Acts marked as the same are timed from the marks and stops on file now, which do not keep their history (sections 9 and 24). Separating two acts, pointing a mark at another act, a mark that drops a second report from one source, and stopping the same editor's work a second time can each move a story published that way up the feed.
- A publishing decision whose author's work was stopped still counts when its act is marked the same as a waiting one, so the waiting act is timed by the mark even if it is published later. Leaving such decisions out would move an entry's `updated` back when the work is restored.
- A decision copied by migration 0031 has the time its review was last changed, so a review corrected before then times its story by the correction.
- Membership follows the editors' verdict, so a story leaves the published feed when the work of the editor who decided it is stopped and no earlier decision stands (section 11). An editor's own submission waits like anyone's (section 16).
- The Atom feed prints "on null" for an act with no date (`worker/atom.ts:42`); the page shows such an act as undated (`src/components/Story.tsx:159`). An undated act can be published: the form's date is optional (`shared/schema.ts:471`) and the model's can be null. Confirmed.
- One page with two unmerged source rows (section 18a) is two stories.
- The Atom feed is cached for five minutes per filter pair (`worker/feed.ts:16-18`, `:33-34`).

**Interactions.** A read-only view over sections 9, 11, 13, 15, 16, 17 and 18.

---

# Part E. People who sign in

Read for this part, beside the app's own code: `party-db` 0.2.0 (`node_modules/party-db/src/server/core.ts`, `access.ts`, `d1-adapter.ts`, `statements.ts`, `columns.ts`, `party-db-server.ts`, `src/client/party-db.ts`, `sync-client.ts`, `collection.ts`), and from Better Auth 1.7.27 the admin plugin (`node_modules/better-auth/dist/plugins/admin/admin.mjs`, `routes.mjs`, `has-permission.mjs`, `schema.mjs`), the email one-time-code plugin (`dist/plugins/email-otp/index.mjs`, `routes.mjs`), the rate limiter (`dist/api/rate-limiter/index.mjs`), the session route (`dist/api/routes/session.mjs`) and the API key plugin (`node_modules/@better-auth/api-key/dist/index.mjs`, the session hook, key validation, and the create and delete routes). Library paths below are given from `node_modules/`.

## 24. Account role and deactivation

Governs who is a member, who is an editor, who can sign in, whether a deactivated person's reviews and decisions count, and how the first editor is made.

**Where.** Better Auth: `auth_users.role`, `banned`, `banReason`, `banExpires` (`migrations/0023_editor_roles.sql:6-12`), `isAnonymous` (`migrations/0020_agents.sql:5`). Public copy: `people.role`, `people.deactivated_at` (`migrations/0023_editor_roles.sql:25-26`), `people.reviews_stopped_at` (`migrations/0025_reviews_stopped.sql:6`), `people.kind` (`migrations/0020_agents.sql:17`). View `active_editors` (`migrations/0023_editor_roles.sql:39`), triggers (`migrations/0023_editor_roles.sql:44-57`). `roleOf` (`shared/account-roles.ts:5`), `ROLE_RIGHTS` (`shared/account-roles.ts:10-13`), the two sets of choices (`shared/account-roles.ts:18-19`). The admin plugin (`worker/auth.ts:45`), the request hooks (`worker/auth.ts:72-94`), the database hooks (`worker/auth.ts:96-111`), `isAgent`, `isLastEditor`, `hasActiveEditor` (`worker/auth.ts:140-153`), `grantFirstEditor` (`worker/auth.ts:160-167`), `sessionOf` and `isBanned` (`worker/auth.ts:188-211`), `signedInAccount` and `signedInPerson` (`worker/auth.ts:214-234`). `handleSetup` (`worker/index.ts:62-73`). `addPerson` and `syncAccount` (`worker/tracker.ts:369-394`), the room's `auth` hook (`worker/tracker.ts:71-74`). `stoppedWork` (`src/lib/build-tracker.ts:206-214`), `nameHidden` (`shared/schema.ts:653`). Pages: the Accounts table on `/admin` (`src/routes/_editor.admin.index.tsx:143-248`), one account and what it posted (`src/routes/_editor.admin.accounts.$personId.tsx`, `postedBy` in `src/lib/posted.ts:13-68`), the Deactivate and Reactivate dialog (`src/components/AccountControls.tsx:30-73`), the browser's `isLastEditor` (`src/lib/auth.ts:38-41`).

**States.** Two stores hold the account's facts.

| Fact | Better Auth (the authority) | Public copy |
| --- | --- | --- |
| role | `auth_users.role`; anything but exactly `editor` is a member (`roleOf`) | `people.role` in member, editor (a CHECK) |
| active or deactivated | `auth_users.banned` | `people.deactivated_at` null or a time |
| reviews stopped | not kept; the choice comes with the request | `people.reviews_stopped_at` null or a time |
| person or agent | `auth_users.isAnonymous` | `people.kind`, written once when the row is added |

Derived:
- An editor who can act: role editor and not banned (`active_editors`).
- Whether a review or a decision counts, from the two times on its author's row (`stoppedWork`): with `reviews_stopped_at` set and `deactivated_at` at or before it, everything of theirs is stopped; with `reviews_stopped_at` set and the person active again, reviews whose `updated_at`, and decisions whose `decided_at`, is at or before it are stopped and later ones count; with it null, none is stopped. Section 11 uses this. The column and the request field keep the name `reviews`.
- A role is what someone may write from now on. It decides nothing about what they wrote before: no reading reads a role (section 11).
- The retired `editors` identity is an editor who is banned (`migrations/0023_editor_roles.sql:21`, `:27`). The news reader is an agent row, `news-reader` (`migrations/0022_reviews_come_in.sql:12-13`).

The dialog in `AccountControls` holds: closed; open with no choice; open with a choice; busy; closed with an error under the button. A deactivated person whose reviews were never stopped has no dialog: Reactivate sends `leave` at once (`src/components/AccountControls.tsx:58`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → member | first sign-in, or an agent's sign-up; the `user.create.after` hook calls `addPerson` (`worker/auth.ts:98-101`), which writes role member | the person; the Worker | Better Auth's admin plugin gives a new account its default role, member (`better-auth/dist/plugins/admin/admin.mjs:27-32`) |
| member → editor | the role select on `/admin` (`src/routes/_editor.admin.index.tsx:221-230`) | editor | Better Auth's right `set-role` (`plugins/admin/routes.mjs:66-71`); the hook refuses a role that is not exactly one of the two, and an agent (`worker/auth.ts:74-78`) |
| no editor → first editor | `POST /api/setup` | a signed-in person, not an agent (`worker/index.ts:65`) | one SQL statement (`worker/auth.ts:161-163`); `FIRST_EDITOR_EMAIL` if set |
| editor → member | the same select | editor | hook (`worker/auth.ts:81-85`) and trigger refuse the last editor who can act |
| active → deactivated | Deactivate (a ban), choosing `keep` or `stop` | editor, never on their own account (`plugins/admin/routes.mjs:544`) | Better Auth's right `ban`; `hooks.before` refuses a ban without a choice (`worker/auth.ts:79`). The ban deletes the person's sessions (`plugins/admin/routes.mjs:551`). `stop` sets `reviews_stopped_at` to the deactivation time; `keep` leaves it as it was |
| deactivated → active | Reactivate, choosing `restore` or `leave` when their reviews were stopped | editor | Better Auth; `restore` clears `reviews_stopped_at`, `leave` or no choice keeps it (`worker/tracker.ts:390`) |
| ban or unban → public copy | the request's `hooks.after` calls `syncAccount` with the choice (`worker/auth.ts:88-94`): one write of role, `deactivated_at` and `reviews_stopped_at`, then the person's sockets are closed | the Worker | tested (`test/worker/roles.test.ts:177`, `:196`) |
| any other change to the account → public copy | the `user.update.after` hook calls `syncAccount` without a choice (`worker/auth.ts:104-108`) | the Worker | tested for a role (`test/worker/roles.test.ts:56`) |
| ban expired → active | the person's next sign-in, if the ban carried an expiry (`plugins/admin/admin.mjs:33-44`) | the person | Better Auth; see Gaps |

An editor's rights through Better Auth's admin routes are `set-role` and `ban` only (`shared/account-roles.ts:12`). Read in `plugins/admin/routes.mjs`: listing or getting users, creating, updating, removing and impersonating users, setting a password and revoking sessions each need a right editors do not hold, and answer 403. `/admin/update-user` checks the right `update` before it looks at a role or a ban in its body (`routes.mjs:252-257`), so it is not a second way to change either. Better Auth's own `/delete-user` is off unless enabled in config (`better-auth/dist/api/routes/update-user.mjs:305`), and this app does not enable it. `role`, `banned`, `banReason` and `banExpires` cannot be set by a person on their own account (`plugins/admin/schema.mjs`, `input: false`). So an account is never deleted, and its role and ban change only through the routes in the table.

**Invariants.**
- At least one editor who can act, once there is one. Three layers: the pages disable the controls (`src/routes/_editor.admin.index.tsx:225`, `:235`, `src/routes/_editor.admin.accounts.$personId.tsx:45`), the hook refuses with a reason, the triggers refuse inside the write. Tested (`test/worker/roles.test.ts:115`, `:123`, `scripts/migrations.test.ts:899`). The pages work it out from the public copy and the Worker from `active_editors`.
- Only one person becomes the first editor. One statement; tested (`test/worker/roles.test.ts:36`, `test/worker/first-editor.test.ts:18`, `:26`).
- An agent is never an editor. The hook (`worker/auth.ts:77`, reading `auth_users.isAnonymous`) and `/api/setup` (`worker/index.ts:65`, reading `people.kind`); no database rule. The page shows an agent's role as text (`src/routes/_editor.admin.index.tsx:218`).
- `people.role` and `people.deactivated_at` equal the Better Auth values. Kept by hooks only. Nobody writes `people` through the sync room (`shared/schema.ts:749`, tested at `test/worker/sync.test.ts:136`).
- The Worker and the sync room read the role from the session, never from the public copy (`worker/auth.ts:214-217`, `:227`, `worker/tracker.ts:71-74`). The session's user is read from the database on each request: this app does not turn on Better Auth's cookie cache (`better-auth/dist/api/routes/session.mjs:41-50`). The public copy of the role is read for display only. `people.kind` and the two stop columns, also public copies, are what section 11 reads.
- A deactivated account has no session anywhere. A ban deletes its sessions and refuses a new one (`plugins/admin/routes.mjs:551`, `plugins/admin/admin.mjs:33-51`). Better Auth's API key plugin builds a session from a key without creating one, so that check never runs for a key (`@better-auth/api-key/dist/index.mjs:2379-2427`); `sessionOf` and the room's `auth` hook check `banned` themselves (`worker/auth.ts:203-206`, `worker/tracker.ts:73`), and `route` reads the session of any key sent to Better Auth's own routes first (`worker/index.ts:182`). Tested (`test/worker/roles.test.ts:131`, `test/worker/mcp.test.ts:289`).
- A deactivated person's display name is not shown: comments, the list of deciders and reviewers, and `get_record` show "A deactivated account" or null (`nameHidden`; `src/components/Discussion.tsx:81`, `shownName`, `src/lib/reviewers.ts:83-87`, `worker/mcp.ts:203`, `worker/mcp.ts:217`). The retired `editors` identity keeps its name. Editors still see the name on `/admin`.
- The deactivation and the stopping of reviews reach every browser as one update, so none sees the person deactivated with their reviews still counting. Tested (`test/worker/roles.test.ts:177`).

**Gaps.**
- Nothing protects the two built-in identities. The hooks do not name them (`worker/auth.ts:72-86`), and the Accounts table leaves out only `editors` (`src/routes/_editor.admin.index.tsx:157`). An editor's direct request to `/api/auth/admin/unban-user` for `editors` makes it an editor who can act; the last-editor checks then count it, so the last person who is an editor can make themselves a member, after which no one can sign in as an editor and `/api/setup` answers that no setup is needed. `/api/auth/admin/set-role` for `editors` changes no reading, since no reading reads a role. The news reader is listed with a Deactivate button; deactivating it with `stop` stops every reading it has given and will give from counting, and the search goes on writing as it (`worker/tracker.ts:107`). Confirmed by reading the hooks, the routes and the trigger; not run.
- `addPerson` always writes `role: 'member'` and no deactivation (`worker/tracker.ts:370`), and `syncAccount` returns without writing when the person has no public row (`worker/tracker.ts:388`). If the row is missing when a role is granted and is added later by the fallback in `signedInPerson` (`worker/auth.ts:232`), the copy says member while Better Auth says editor. The person can act as an editor everywhere, and what they decide stands; pages that show the copy call them a member. Confirmed as a code path; it needs the first `addPerson` to have failed.
- `handleSetup` grants the role with raw SQL, which runs no Better Auth hook, then calls `syncAccount` itself (`worker/index.ts:66-71`). If that call fails, a second `POST /api/setup` answers 409 and nothing copies the role. The person can repair it by choosing Editor on their own row, which the page allows while the copy says member. Confirmed as a code path.
- A ban can carry an expiry. The page sends none (`src/components/AccountControls.tsx:39`) and the config sets no default, but the route takes `banExpiresIn` (`plugins/admin/routes.mjs:497-503`, `:548`) and the hook does not refuse it. After the expiry a person is reactivated by their next sign-in, with their reviews left as they were; until then `banned` is still set, so the copy says deactivated. An agent is never reactivated this way, because a key makes no session. Confirmed by reading; not run.
- The choice for the reviews travels as an extra field, `reviews`, in the ban and unban requests. The plugin ignores it, so the request hooks carry it. The routes do not check the account's current state: a second ban with `stop` of someone already deactivated, or an unban with `restore` of someone active, changes `reviews_stopped_at` alone. No control sends either. Confirmed by reading.
- On the pages, reviews can be stopped or restored only while deactivating or reactivating.
- A deactivated person's name is still in the synced `people` row, which every reader is sent.
- "Last seen" on `/admin` is the `updatedAt` of the person's latest session (`worker/index.ts:200-203`). Better Auth moves that time when it extends a session, at most once a day (`better-auth/dist/context/create-context.mjs:147`, `api/routes/session.mjs:200-204`). It is missing after a sign-out or a ban, and for an agent, whose key makes no session row. Confirmed by reading.

**Interactions.** Section 11 reads `people.role`, `kind` and the two times. Section 28 closes sockets on a change. Section 33 drives the first-editor transition. Section 26 covers keys.

## 25. Sign-in code and session

Governs how a reader becomes signed in, and stays so.

**Where.** Better Auth's email one-time-code plugin (`worker/auth.ts:46-53`), `auth_verifications`, `auth_sessions` (`migrations/0014_reader_identity.sql:7-21`), `SIGN_IN_CODE_MINUTES` (`shared/schema.ts:658`), `sendCode` (`worker/auth.ts:124-136`), the route guard (`worker/index.ts:177-184`). Browser: `CodeSignIn` (`src/components/SignIn.tsx:86-172`), the one dialog and what opens it (`src/components/SignIn.tsx:12-20`, `:62-83`), `SignedInOnly` (`src/components/SignIn.tsx:46-60`), the session subscription (`src/lib/auth.ts:20-26`), `useSession` and `useSignedIn` (`src/lib/auth.ts:44-59`), `postAsReader` (`src/lib/auth.ts:64-68`). `CodeSignIn` is also the first two steps of `/setup` (`src/routes/setup.tsx:89-94`).

**States.**
- Server, per email address: no code; a code outstanding (five minutes, with a count of wrong tries kept beside it in `auth_verifications.value`); used; locked after three wrong tries; expired.
- Server, per browser: no session; a session (seven days, extended when it is used more than a day after it was last extended; `better-auth/dist/context/create-context.mjs:147-148`); a session ended by sign-out, by a ban, or by expiry.
- Browser session: pending; nobody; someone, with their id, email address and role. The person's public row is a separate read and can arrive later (`src/lib/auth.ts:52-59`).
- Browser dialog: closed; asking for an email; asking for the code; each with busy and error. It holds a title and what to do once signed in.

**Transitions.**

| Transition | Trigger | Enforced |
| --- | --- | --- |
| no code → code sent | "Email me a code" | 6 posts a minute per IP address in the Worker (`worker/index.ts:180`), then Better Auth's 3 a minute per IP address on that route (section 26a). A new code is made on each ask (`plugins/email-otp/routes.mjs:31-55`) |
| code → session | the right code | Better Auth: the code is taken out of the table before it is compared, so it works once and two tries cannot race (`plugins/email-otp/routes.mjs:746-770`); a new account is made for a new address (`routes.mjs:397-407`) |
| code → locked | a third wrong try | Better Auth (`routes.mjs:755-764`); tested (`test/worker/identity.test.ts:41`) |
| code → refused | the right code for a deactivated account | the admin plugin refuses the session (`plugins/admin/admin.mjs:33-51`); tested (`test/worker/roles.test.ts:131`) |
| session → none | "Sign out", deactivation, or seven days unused | Better Auth |
| code step → email step | "Use another address" | browser |

On any change of the signed-in id the browser resets its sync (`src/lib/auth.ts:24`). A 401 on a post made with `postAsReader` makes the browser re-read the session (`src/lib/auth.ts:66`). When the room closes the person's sockets after a role change or a deactivation, the browser re-reads the session (`src/lib/auth.ts:14-16`).

The IP address and browser string on a session row are cleared once the sign-in is more than 14 days old (`SIGN_IN_DETAILS_DAYS`, `shared/instance.ts`), by `clearSignInDetails` (`worker/sign-in-details.ts`) at the start of each scheduled pass. The session goes on. Tested (`test/worker/private-details.test.ts`). No cron runs on a Preview, so nothing is cleared there.

**Invariants.**
- A code works once.
- The email address is never sent to a browser other than its owner's: `people` has no such column (`shared/schema.ts:633-650`), and an editor's rights include no route that returns one (tested at `test/worker/roles.test.ts:91`, `test/worker/identity.test.ts:92`).
- Reading the session is never refused for being too frequent (`worker/auth.ts:42`; `better-auth/dist/api/rate-limiter/index.mjs:262-278`; tested at `test/worker/identity.test.ts:75`).
- Every Worker route and every room connection and write reads the session afresh; none trusts a role or id sent by the browser.

**Gaps.**
- The code is sent in `waitUntil` and failures are only logged (`worker/auth.ts:51`, `worker/auth.ts:124-136`). With `EMAIL_FROM` unset the dialog moves to the code step and no code arrives.
- The dialog shows "That code did not work" for every refusal except too many tries (`src/components/SignIn.tsx:119`): an expired code, a third request in a minute from one address, and a deactivated account, which Better Auth answers with its own reason. A deactivated person is not told why they cannot sign in. Confirmed by reading.
- The dialog's `then` callback (open the form, focus the comment box) runs when the sign-in call returns, before the person's row has synced; the forms that need the row wait on `peopleReady` (`src/components/Discussion.tsx:102`).
- The code is kept in `auth_verifications` as plain text (`plugins/email-otp/index.mjs:16`; the README's local sign-in steps read it from there).

**Interactions.** Creates the `people` row (section 24), opens section 27's dialog, changes section 28's connection. Section 26a holds the limits.

## 26. Agent sign-up and API key

Governs how an agent gets an identity and proves it.

**Where.** `sign_up` (`worker/mcp.ts:291-326`), `whoami` (`worker/mcp.ts:328-341`), who sent a request (`worker/mcp.ts:73-81`), the anonymous and API-key plugins (`worker/auth.ts:59-67`), `auth_api_keys` (`migrations/0020_agents.sql:7`), `KeyRefused` and `sessionOf` (`worker/auth.ts:175-208`), the blocked routes and the key check on Better Auth's own routes (`worker/index.ts:177`, `:182`), the answer to a refused key (`worker/index.ts:221`).

**States.**
- Account: none; an account with a name and a key. In between, while `sign_up` runs: an account with no name, then a name and no key.
- Key, as Better Auth validates it on each request (`@better-auth/api-key/dist/index.mjs:1611-1681`): valid; unknown; disabled; expired (the key is deleted when found expired); over its limit of 120 requests a minute (`worker/auth.ts:66`). A key made by `sign_up` has no expiry.
- Key whose owner is deactivated: Better Auth accepts it and the Worker refuses it (section 24).

A key becomes a session inside Better Auth's request hook: the key is validated, its owner is read from `auth_users`, and a session object is built with the key as its token. No row is written to `auth_sessions` (`@better-auth/api-key/dist/index.mjs:2379-2427`). The owner's role and ban are therefore read afresh on every request.

**Transitions.** `sign_up` runs four steps in order: make an account with no email (`worker/mcp.ts:309`), set its display name (`worker/mcp.ts:314`), create a key with that session (`worker/mcp.ts:315`), end the session (`worker/mcp.ts:316`). Refused if the request already carries a key (`worker/mcp.ts:300`) or the address is over 6 posts a minute (`worker/mcp.ts:301`).

`sessionOf` turns Better Auth's refusal of a key into `KeyRefused`: 429 with the wait for a key over its limit, 401 with the reason for any other (`worker/auth.ts:192-202`).

**Invariants.**
- `sign_up` is the only way to make an agent. The anonymous plugin's own routes answer 404; tested (`test/worker/mcp.test.ts:357`).
- A bad key is never taken for nobody: it is refused with a reason (`worker/auth.ts:188-208`). Tested (`test/worker/mcp.test.ts:333`, `:341`, `:397`).
- An agent's `people.kind` is `agent`, from the account's `isAnonymous` when the row is added (`worker/auth.ts:100`, `:172`).
- A request that carries both a key and a cookie is read as the key's owner: the plugin's hook sets the session from the key before the session route runs (`@better-auth/api-key/dist/index.mjs:2426-2427`). Read in the hook; not run.

**Gaps.**
- The four steps are not a transaction and have no cleanup. A failure after the first leaves an account with no key, and possibly no name. Confirmed by reading; no `try` around them.
- Sign-up needs no email and is limited only per address, so one caller can make many agents, each of whose submissions counts at once (section 13).
- Better Auth's key routes under `/api/auth/api-key/` are served to anyone with a session (`worker/index.ts:178-183`). The create route gives a key to whoever asks with a session, for their own account (`@better-auth/api-key/dist/index.mjs:726-749`), so a person, an editor included, can make a key that carries their role and outlasts signing out; an agent can make more keys. The same routes let an owner list, disable and delete their own keys. No page or tool uses or shows any of this. Confirmed by reading the create and delete handlers; the only test of these routes is the refusal of a deactivated agent (`test/worker/mcp.test.ts:313`).
- No tool or page revokes a key. An editor can deactivate the agent's account, after which the key is refused (section 24).
- The room's `auth` hook does not turn a refused key into a reason: a write through the room with a key that is over its limit is answered 401 "unauthorized" (`worker/tracker.ts:71-74`; `party-db/src/server/core.ts:447-452`).

**Interactions.** An agent's submissions go through section 16 as a reader's. Its reviews count in the lower tier (section 11), and it cannot add a decision (section 10a). Section 26a holds the limits.

## 26a. Request limits

Governs how often one address, one person or one key may ask for something. Four separate counters.

**Where.** `POST_LIMITER` and `TOOL_LIMITER` (`wrangler.jsonc:35-38`, and the `previews` block at `:54-57`), `overLimit` (`worker/index.ts:126`), `toolUser` (`worker/index.ts:80-87`), the MCP tools' check (`worker/mcp.ts:83`). Better Auth's limiter, kept in `auth_rate_limits` (`worker/auth.ts:42`, `migrations/0014_reader_identity.sql:15`). The key limit (`worker/auth.ts:66`), kept on the key's row (`requestCount`, `lastRequest`, `migrations/0020_agents.sql:7`).

**States.** Each counter, per key and window: under the limit; at it, when the request is answered 429 until the window passes.

| Counter | Counts by | Limit | What it guards |
| --- | --- | --- | --- |
| `POST_LIMITER` | the `cf-connecting-ip` header, or one shared bucket named `unknown` without it | 6 a minute, shared by all of these | a proposal and a comment (`worker/index.ts:130`), a message to the maintainers (`handleContact`, `worker/index.ts:167`), asking for a sign-in code (`worker/index.ts:198`), `submit_evidence` and `sign_up` (`worker/mcp.ts:269`, `:301`) |
| `TOOL_LIMITER` | the signed-in person; editors are not counted | 5 a minute | reading an article and archiving (section 22) |
| Better Auth | IP address and route (`better-auth/dist/api/rate-limiter/index.mjs:248`) | 3 a minute for asking for a code and for trying one (`plugins/email-otp/index.mjs:75-103`); 100 in 10 seconds for other routes (`better-auth/dist/context/create-context.mjs:173-174`); none for reading the session | requests to `/api/auth/` |
| API key | the key | 120 a minute | every request that carries the key |

A row in `auth_rate_limits` holds an IP address in its key. Better Auth deletes rows idle for longer than its longest window, but only when an address that already has a row comes back after its own window (`better-auth/dist/api/rate-limiter/index.mjs`, `deleteExpiredRows`), so the scheduled passes delete any last touched more than 14 days ago (section 25).

**Invariants.** A code request passes two counters, the Worker's first. The limit on tries is per IP address and route, so it is 3 tries a minute across every email address tried from one address; each code separately allows three wrong tries (section 25).

**Gaps.**
- A message to the maintainers needs no account, so the count per address is the only limit on it. Someone sending from many addresses can fill the mailbox.
- `POST /api/me/name` is not counted (`worker/index.ts:182-190`). Each rename is a write that every connected browser is sent and that makes the Worker rebuild its record (section 30). Confirmed by reading.
- Writes through the sync room are not counted: reviews by any signed-in person, and everything an editor writes. One POST is capped at 1 MiB and 1,000 writes (`party-db/src/server/core.ts:118-119`, `:383-419`).
- The MCP read tools and `whoami` are not counted, beyond the key's own limit when a key is sent.
- Whether Better Auth's limiter runs for calls the Worker makes through `auth(env).api` (every session read, and the steps of `sign_up`) was not read; the tests show that reading the session through the Worker's routes is not limited.
- Cloudflare's rate limit bindings were not read; how exact they are across locations is not verified.

**Interactions.** Sections 16, 22, 25, 26 and 29.

## 27. Display name

Governs the name shown for a signed-in person.

**Where.** `people.display_name` (`migrations/0014_reader_identity.sql:28`), `displayNameSchema` (`shared/schema.ts:655`). `POST /api/me/name` (`worker/index.ts:164-172`), `setDisplayName` (`worker/tracker.ts:396-398`), the first-comment path (`worker/tracker.ts:403-404`, `:419`), an agent's `sign_up` (`worker/mcp.ts:314`). Browser: `NameDialog` (`src/components/NameDialog.tsx:36-74`), `setDisplayName` (`src/lib/auth.ts:70-73`), `/profile` (`src/routes/profile.tsx:64-110`), `/setup` (`src/routes/setup.tsx:124-157`).

**States.** Stored: unnamed (null) or named. Browser dialog: not asked; asked, either by itself or by a form with a continuation and something to do if declined; declined for this browser session ("Not now" or closing the dialog, kept in `sessionStorage` for one person id).

**Transitions.**
- Unnamed → named by the dialog, the profile page, `/setup`, an agent's `sign_up`, or a first comment that carries a name. The comment form never sends a name; it opens the dialog first (`src/components/Discussion.tsx:65`), so the first-comment path is reached only by a direct request (tested at `test/worker/comments.test.ts:35`).
- Named → renamed by the profile page, or by a direct request with a cookie or a key.
- The dialog opens by itself when the signed-in person is a person, not an agent, has no name, has not declined, and is not on `/setup` (`src/components/NameDialog.tsx:40-45`).

Only the Worker writes the name; the sync room takes no write to `people`.

**Invariants.**
- A comment's author has a name. Enforced in the Worker (`worker/tracker.ts:404`) and in the browser (`src/components/Discussion.tsx:65`).
- A name is 1 to 60 characters after trimming, so a name once given is never cleared.

**Gaps.**
- Names are not unique, and no name is reserved. Anyone can take the name of another person, "Editors" or "News reader".
- Proposals and reviews do not need a name; the list of reviewers shows such a reviewer with no name.
- Renames are not limited (section 26a).
- A deactivated person cannot change their name, which is hidden in public and shown to editors.

**Interactions.** Section 29 needs it. Section 33 asks for it as a step. Section 24 hides it.

## 28. Sync room connection and access

Governs what each connection may read, what each write may change, and when a browser must reconnect.

**Where.** `Tracker` (`worker/tracker.ts:67-91`), the collections and their rules (`shared/schema.ts:679-767`), how the Worker reaches the room (`worker/index.ts:18-28`, `:213`, `worker/auth.ts:169`). Browser: the client (`src/lib/db.ts:8-24`), reset handling (`src/lib/auth.ts:14-26`), the editor layout's remount (`src/routes/_editor.tsx:58-64`). In party-db: the write path (`party-db/src/server/core.ts:378-517`), the access rules (`party-db/src/server/access.ts:359-472`), the D1 adapter (`party-db/src/server/d1-adapter.ts:79-142`), the socket's identity (`party-db/src/server/party-db-server.ts:129-169`, `access.ts:520-538`), the client's reset (`party-db/src/client/sync-client.ts:124-135`, `:273-345`).

**States.**
- Per socket, fixed when it connects and kept across hibernation as tags: anonymous, or signed in as one person. The role is not kept on the socket, because no read rule names a role (`party-db/src/server/core.ts:263`, `access.ts:121-128`).
- Per write: the writer's identity is read from the request each time (`core.ts:439-453`): nobody, a member, or an editor.
- Per room instance: started, with `onStart` run, or not. A stub taken before the room was evicted reaches an instance that has not run it, so every Worker call asks for the room afresh (`worker/index.ts:18-28`, `worker/auth.ts:169`, `worker/mcp.ts:274`, `:314`).
- Per browser: a sync generation that goes up on each reset (`src/lib/db.ts:19-24`).

**Access rules as declared.**

| Collections | Read | Insert, update, delete |
| --- | --- | --- |
| the 16 public tables other than reviews | everyone | editors |
| reviews | everyone | the row's `reviewer_id` only |
| decisions (section 10a) | everyone | insert: editors; no update or delete |
| proposals, proposal_items (sliced) | everyone | editors |
| proposal_notes, proposal_contexts, proposal_mentions | signed in | editors |
| comments (sliced by thread) | everyone | delete: editors; no insert or update |
| people | everyone | nobody |
| site (one row, section 4a) | everyone | update: editors; no insert or delete |

**What the room checks on a write.** Read in party-db 0.2.0. A POST from a browser is checked in this order: its size and number of writes; that each channel is served and each write is an insert, update or delete of an object; that no update carries a slice column (`core.ts:427-436`); the writer's identity, where no identity is refused with 401 (`core.ts:461-466`); each write's verb against the collection's rule (`access.ts:370-396`), where an insert under an owner rule has the owner column filled in with the writer's id when it is left out and refused when it names someone else; and, inside the room's queue, that an update or delete under an owner rule matches the stored row's owner (`access.ts:448-472`). The whole POST is then one D1 batch that commits or fails together, with the change-log entries (`d1-adapter.ts:79-132`). A row is not validated against the collection's zod schema: the schema gives the list of column names a statement may use and how to store a boolean or an object, and a key that is not a column is dropped (`columns.ts:1-13`, `statements.ts:119-147`). The database's own constraints are the only check on values, and a failure there is answered 409 (`core.ts:500-502`). An update of a row that does not exist is refused (`d1-adapter.ts:102-106`, `:129-131`).

The browser's collections are given the same zod schemas and validate what a page writes before it is sent (`party-db/src/client/collection.ts:93-94`). The Worker's own writes go through `commit`, which skips every check above except the database's (`core.ts:519-546`).

**Transitions.**
- Connect: the room reads the Better Auth session from the request and pins the person's id to the socket (`worker/tracker.ts:71-74`). A session that cannot be read connects as anonymous (`core.ts:254-264`). A reconnecting browser sends the last sequence number it handled and is sent what it missed, or a snapshot when the log no longer reaches back that far (10,000 entries; `party-db-server.ts:41`, `d1-adapter.ts:182-196`).
- Role change or deactivation: `syncAccount` writes the public row and closes that person's sockets with code 4001 (`worker/tracker.ts:392-393`); the browser drops what it holds from the signed-in tables, redials for a snapshot, and re-reads its session (`src/lib/auth.ts:14-16`). Tested (`test/worker/roles.test.ts:104`, `:177`).
- Sign-in or sign-out in this browser: the browser resets its own sync (`src/lib/auth.ts:24`).
- Any reset: collections everyone reads the same way are kept and refilled in place; the three signed-in tables are replaced by empty ones, and a query built on an old one shows nothing (`sync-client.ts:307-345`, `collection.ts:119-127`). Only pages under the editor layout read those tables, and the layout remounts them (`src/routes/_editor.tsx:64`).
- Room start: change-log entries for tables no longer served are deleted before any connection is taken (`worker/tracker.ts:81-87`). 0.2.0 still sends an entry for a table it does not serve to everyone (`core.ts:268-271`), so the deletion is still needed.

**Invariants.**
- A signed-out reader receives nothing from the signed-in tables. Tested (`test/worker/sync.test.ts:240`, `:305`, `:330`). A session token in the query string or a forged cookie is signed out (`test/worker/sync.test.ts:261`).
- A demoted or deactivated person's next write is refused, whether or not their socket was closed, because each write reads the session again. Tested for a deactivated person and agent (`test/worker/roles.test.ts:131`, `test/worker/mcp.test.ts:289`).
- A slice column never changes on a row (`shared/schema.ts:716-719`). The room refuses such an update from a browser.
- An editor's transaction lists its writes so each table's batch points only at rows an earlier batch wrote (`src/lib/review-plan.ts:120-122`, `worker/tracker.ts:194`). The batch runs its statements in that order.
- Nobody adds or changes a person through the room (`test/worker/sync.test.ts:136`), posts or edits a comment through it (`test/worker/sync.test.ts:117`), or adds or removes a `site` row (`test/worker/sync.test.ts:218`). Nobody changes or removes a decision through it (`test/worker/sync.test.ts:472`).

- When a person first signed in is stored in `people.created_at` and sent to nobody. party-db reads a table with `SELECT *`, so leaving a column out of the schema does not withhold it; `PublicRows` (`worker/public-rows.ts`) takes it out of the snapshot, each broadcast and the replayed log. Editors are sent the date from `auth_users` by `/api/editor/account-dates`. Tested (`test/worker/private-details.test.ts`).

**Gaps.**
- The room checks who may write, not what. Everything in sections 2, 5, 7, 8, 9, 15 and 16 marked "browser only" is open to any editor's direct write, as is any text for the site's time zone (section 4a). Confirmed for 0.2.0 by reading the write path.
- What a socket may read is fixed when it connects. `syncAccount` returns without closing sockets when the public copy already matches or the person has no public row (`worker/tracker.ts:388`, `:391`); a deactivated person's open socket then goes on receiving the signed-in tables until it closes for another reason. Confirmed as a code path.
- A browser learns that its own role changed from the 4001 close. A tab whose socket was not open at that moment keeps showing the old role until Better Auth's client reads the session again; its writes are judged by the new role either way. Suspected: when Better Auth's client re-reads by itself was not read.
- A row changed past the room (a migration, a seed, SQL) reaches no connected browser and is in no reconnect's missed entries; only a fresh snapshot carries it (`core.ts:519-528`). Part G covers migrations.
- A change the database makes by itself inside a write is not in the change log, which holds only the writes that were sent (`party-db/src/server/d1-adapter.ts:100-114`). Deleting a review sets `based_on` to null on the reviews that confirmed it (`migrations/0024_review_based_on.sql:4`); a connected browser keeps the old pointer until its next snapshot, and shows it as a confirmation of a review since removed (`src/lib/reviewers.ts:104`). Confirmed by reading. Section 10 owns the review.
- Unreviewed proposals and their items are readable by everyone, by design (`shared/schema.ts:713-714`).
- `onAuthError` is exported and nothing uses it (`src/lib/db.ts:14`).

**Interactions.** Every editor write in sections 2 to 16 passes through it. Sections 24 and 25 change its state. Section 30 reads its change log.

## 29. Comment

Governs a comment on one person and question.

**Where.** `comments` (`migrations/0019_signed_in_contributors.sql:3-16`), `commentInputSchema` (`shared/schema.ts:670-677`), the collection's rule (`shared/schema.ts:739-745`). `readerPost` and `handleComment` (`worker/index.ts:126-144`), `comment` (`worker/tracker.ts:402-423`). Browser: `src/components/Discussion.tsx:46-67`, removal at `src/components/Discussion.tsx:90`. An account's comments on `/admin` (`src/lib/posted.ts:43-50`).

**States.** Absent; posted; removed (the row is deleted). No edit.

**Transitions.** Posted by any signed-in person or agent through the Worker: under the post limit, a session, a honeypot field that answers as if it worked, a body of 1 to 2,000 characters, a name. The Worker makes the id, the thread, the person and the time, and ignores any the request sends (tested at `test/worker/comments.test.ts:79`). Removed by an editor through the sync room.

**Invariants.**
- A comment has a person (`migrations/0019_signed_in_contributors.sql:7`).
- The thread id is `question_id:decider_id`, built by the Worker (`worker/tracker.ts:413`). The question and the person must each exist (`worker/tracker.ts:405-410`), but not together on a roster, and the question may be archived or a sub-question with no page of its own for that person.
- Only editors remove a comment; a member cannot remove their own (tested at `test/worker/sync.test.ts:125`).

**Gaps.**
- Removal has no confirmation step, is optimistic, and shows no error if it fails (`src/components/Discussion.tsx:90`).
- The thread id is text with no foreign key. A comment outlives its question or person if either row is deleted, and is then left off the account page (`src/lib/posted.ts:45-48`).
- A deactivated person's comments stay, shown as from "A deactivated account" (section 24). Deactivating does not offer to remove them.

**Interactions.** Counted by the role dependents check (section 2). Section 24's account page lists them.

## 30. The Worker's built record and feed cache

Governs when the Worker's copy of the derived record is rebuilt.

**Where.** `currentTracker` and what it keeps (`worker/record.ts:53-76`), `loadRecord` (`worker/record.ts:10-40`), `siteSettings` and `siteDay` (`worker/record.ts:43-51`). Callers: the MCP read tools (`worker/mcp.ts:48`), `propose` (`worker/tracker.ts:119-125`). The feed: its cache (`worker/feed.ts:15-18`, `:33-34`) and its own build (`worker/feed.ts:20`).

**States.**
- Kept record, per isolate and database binding: none built; one built for a change-log sequence number, a time zone and a day.
- Feed, per pair of filters: no cached response; one cached for five minutes.

**Transitions.**
- Each call reads the change log's highest sequence number. If it equals the kept one and the day in the kept time zone is unchanged, the kept record is returned. Otherwise the time zone is read again, the record is built from every public table and `people`, and it replaces the kept one (`worker/record.ts:63-75`).
- `propose` asks for a rebuild whatever the log says when an item names a question or person the kept record does not have (`worker/tracker.ts:122-125`).
- A feed request that misses the cache builds a record of its own from twelve tables on the site's day and stores the response; a 404 is not stored (`worker/feed.ts:20-34`).

**Invariants.**
- A write through the room is seen on the next call. Tested (`test/worker/mcp.test.ts:420`).
- A change of the site's time zone is a write through the room, so the next call reads the new zone. Tested (`test/worker/mcp.test.ts:125`).
- Nothing is kept until the change log exists (`worker/record.ts:62-67`, `:74`).

**Gaps.**
- A write that skips the change log (a seed, a migration that changes rows, SQL by hand) is not seen by the MCP read tools until the next logged write or a new isolate (`worker/record.ts:58-60`). `propose` recovers only for a missing question or person, not for a changed one.
- Any logged write causes a full rebuild on the next call, including writes to tables the record does not read: comments, proposals, a display name, the site row.
- The Atom feed holds the 20 stories published last (`worker/feed.ts:25`), by the time section 23 gives them. A feed reader misses some when more than 20 are published between two of its requests.
- The Atom feed is not rebuilt by a write, by a change of time zone, or by the site's day turning. It can be five minutes behind, and the response tells other caches to keep it for five minutes more (`worker/feed.ts:33`).
- The feed's build leaves out offices, asks' rosters, links between questions and positions set by hand (`worker/feed.ts:7`), so it is a third build of the record beside the browser's and the kept one, from fewer tables.

**Interactions.** A second place, with its own clock, where sections 11 and 13 are computed. Section 4a owns the site's day; section 28 owns the change log.

---

# Part F. UI flows

Every flow in this part is held in the browser. Unless a section says otherwise, a write is applied to the browser's copy at once and confirmed by the sync room afterwards; a write the room refuses is rolled back in the browser (`commit`, `src/lib/review.ts:7-18`; section 28). `commit` returns a promise for the confirmation, and can also throw before it returns: TanStack DB's `insert`, `update` and `delete` throw synchronously for a key already in the collection or a row that is not there (`node_modules/@tanstack/db/dist/esm/collection/mutations.js:14-29`, `:74-89`, `:262-274`), and `Transaction.mutate` rethrows it (`node_modules/@tanstack/db/dist/esm/transactions.js:307-333`). Read for this part; not run.

A route's component is not remounted when only its address parameters change: the router keys it by `remountDeps`, which this app does not set (`src/main.tsx:7`; `node_modules/@tanstack/react-router/dist/esm/Match.js:83-101`). State in a route component, and in a child with no `key`, carries over from one person's or one question's page to the next. Pages that give their form a `key` are named where it matters.

## 31. Review queue and desk

Governs which card an editor has open and what happens to their work on it.

**Where.** `Queue` (`src/routes/_editor.news.review.tsx:45-274`), `QuestionFilter` (`src/routes/_editor.news.review.tsx:277-327`), `Desk` (`src/routes/_editor.news.review.tsx:331-441`), `ReviewCard` and `PublishedOnControl` (`src/components/review/ReviewCard.tsx:47-303`, `src/components/review/ReviewCard.tsx:307-330`), `tallyQueue` and `narrowQueue` (`src/lib/queue-filter.ts:13-42`), `commit` (`src/lib/review.ts:7-18`).

**States.**
- In the address: `?question=`, a question's slug (`src/routes/_editor.news.review.tsx:28`). It narrows the waiting list to proposals with an item on that question or one under it (`src/routes/_editor.news.review.tsx:87`). The reviewed list is not narrowed.
- In `Queue` (`src/routes/_editor.news.review.tsx:57-65`):
  - `tab`: pending or reviewed.
  - `selectedId`: a proposal, or none (the first in the list).
  - `listPage`: which twelve of the list are shown beside the card.
  - `leaving`: none, or a proposal that is publishing or dismissing, for 470 ms.
  - `started`: a map from proposal to the work kept on it (drafts, the article note, the publish date).
  - `attempts`: a counter that remounts the desk after a failed write.
  - `toast`, `error`, and the pending timers.
- In `QuestionFilter`: `showAll`, whether more than the six busiest questions are listed.
- Card phase: arriving, in, publishing, dismissing (`src/components/review/ReviewCard.tsx:34-41`, `src/components/review/ReviewCard.tsx:90`).
- In `Desk` (`src/routes/_editor.news.review.tsx:362-380`): `drafts`, `reviewNote`, `publishedOn` (untouched, a day, or "not known"), `error`, and two flags, `touched` and `finished`. The desk is read-only when the proposal is not pending.
- Router state `setUpBy`, set by /setup to the id of the person who set the site up, shows a banner while that person is signed in (`src/routes/_editor.news.review.tsx:53`, `src/routes/_editor.news.review.tsx:158`). The browser keeps it with the history entry, so it can outlive the visit.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| no card → a card open | the list has an entry: the selected one if it is still in the list, else the first (`src/routes/_editor.news.review.tsx:90`) | browser | browser |
| card A → card B | a click in the list, `J`, `K` (`src/routes/_editor.news.review.tsx:101-102`, `src/routes/_editor.news.review.tsx:227`) | editor | browser. The desk is keyed by proposal and attempt (`src/routes/_editor.news.review.tsx:199`), so it remounts, and on unmount hands back its work if anything was touched (`src/routes/_editor.news.review.tsx:377-381`) |
| untouched → touched | any change to a draft, the article note or the publish date (`src/routes/_editor.news.review.tsx:382-393`) | editor | browser |
| open → leaving | Publish or Dismiss, by button or by `A` or `R`: the desk builds the verdict and the plan from the tracker as it is at that moment, marks itself finished and starts the leave animation (`src/routes/_editor.news.review.tsx:395-412`, `src/routes/_editor.news.review.tsx:131-135`) | editor | browser. `verdictOf` and `planReview` throw for a missing piece, and the message is shown under the article note (`src/routes/_editor.news.review.tsx:413-415`) |
| leaving → sent | 470 ms later: `commit(writes)`, the selection is cleared, a toast shows for 4.2 s (`src/routes/_editor.news.review.tsx:136-150`) | browser | the sync room, for the writes of sections 8 to 18 |
| sent → put back | the room refuses the transaction or it does not arrive: the toast is hidden, the error is shown, the work goes back under `started`, `attempts` is bumped and the card is reselected (`src/routes/_editor.news.review.tsx:138-144`) | browser | browser |
| waiting list ↔ reviewed list | the two counts in the heading (`src/routes/_editor.news.review.tsx:163-169`) | editor | browser |
| every question ↔ one question | a button under "By question", which rewrites `?question=` in place (`src/routes/_editor.news.review.tsx:89`, `src/routes/_editor.news.review.tsx:300`) | editor | browser |
| list page | Previous, Next; it also follows the open card and is clamped as the list shrinks (`src/routes/_editor.news.review.tsx:94`, `src/routes/_editor.news.review.tsx:114-116`) | editor, browser | browser |

Order: waiting proposals across from a set position first, then oldest first; reviewed proposals newest review first (`src/routes/_editor.news.review.tsx:81-82`).

**Invariants.**
- Nothing on a card is stored until it is published or dismissed, with three exceptions that write at once: a related question added from an entry (section 32), and "Archive now" and the archived copy's address in the card's header (`src/components/review/ReviewCard.tsx:198`, section 34). Held by construction.
- The Publish button is disabled while any open entry is missing something (`src/components/review/ReviewCard.tsx:109`, `src/components/review/ReviewCard.tsx:295`). `A` clicks that button, so the rule holds for the key too.
- One card leaves at a time: `finish` returns while `leaving` is set (`src/routes/_editor.news.review.tsx:132`).
- A reviewed card offers no Publish or Dismiss: the buttons are not rendered (`src/components/review/ReviewCard.tsx:290`) and `A` and `R` act only on the waiting tab (`src/routes/_editor.news.review.tsx:104-105`).
- The publish date an editor sets on a card is written with the card, on a publish and on a dismissal alike (`src/lib/review-plan.ts:250-255`).

**Gaps.**
- Kept work is in memory for the life of the `Queue` component. A reload loses it. So does leaving the queue page, the session ending, and a sync reset: the editor layout remounts every page under it on a reset (`src/routes/_editor.tsx:58`, `src/routes/_editor.tsx:64`). Confirmed.
- The write waits on a timer. `Queue` clears its timers when it unmounts (`src/routes/_editor.news.review.tsx:66`), so an editor who leaves the page within 470 ms of Publish or Dismiss sends nothing, after the card has animated away, and the work goes with the component. Confirmed by reading.
- A throw from `commit` leaves the queue stuck. The plan is built at the click and applied 470 ms later. If a row it inserts has arrived in between, `commit` throws before `.catch` is attached (see the note at the top of this part), and the lines after it do not run (`src/routes/_editor.news.review.tsx:138-147`). `leaving` is never cleared: that card stays invisible, and every later Publish or Dismiss returns at `src/routes/_editor.news.review.tsx:132` after its desk has marked itself finished, so that card's work is not handed back when the editor leaves it. A reload clears it. Rows that can collide: the act of a lead, which takes the proposal item's id (`src/lib/review-form.ts:57`, `src/lib/review-plan.ts:199-203`), when two editors publish the same lead; a same-act mark, keyed by the act; a set position, keyed by question and person. Each step read; not run.
- Drafts are built once from the claims when a card opens (`src/routes/_editor.news.review.tsx:363-372`). If the record changes while it is open (another editor's same-act mark, a member's review), the draft does not follow; the plan is built from the tracker at the moment of publishing.
- When another editor's review of the open card arrives, the card leaves the waiting list, the desk unmounts and its touched work is kept under `started`. On the reviewed tab that card then opens read-only showing the first editor's unfinished drafts in place of what was published (`restored?.drafts ?? draftEntries(…)`, `src/routes/_editor.news.review.tsx:365`), with a "started" tag in the list (`src/routes/_editor.news.review.tsx:235`). It stays so until a reload, because a restored desk counts as touched and hands the work back each time (`src/routes/_editor.news.review.tsx:378`). Confirmed by reading.
- `R` dismisses every entry on the card with no confirmation (`src/routes/_editor.news.review.tsx:105`, `src/components/review/ReviewCard.tsx:292`), and no page reopens a reviewed proposal (section 16). The key handler ignores keys typed into an input, a textarea or a select only (`src/routes/_editor.news.review.tsx:99`). Confirmed.
- Keyboard `A` and `R` click the buttons by element id (`src/routes/_editor.news.review.tsx:104-105`).
- A selection made during the 470 ms is overwritten when the timer clears `selectedId` (`src/routes/_editor.news.review.tsx:146`).
- The "Not saved" line does not name the card, and stays until the next Publish or Dismiss (`src/routes/_editor.news.review.tsx:133`, `src/routes/_editor.news.review.tsx:181`).
- "By question" lists every top-level question marked as in the news, with "nothing waiting", whether or not it is archived or closed (`src/lib/queue-filter.ts:16-18`). Confirmed.
- A waiting proposal whose source row is missing shows a message in place of the desk, with no way to dismiss it from the page (`src/routes/_editor.news.review.tsx:185-188`). Whether a source can be removed while a proposal points at it was not verified (section 18).

**Interactions.** Produces the writes of sections 8, 9, 10a, 15, 16, 17 and 18 in one transaction. Holds one section 32 draft per entry.

## 32. Review entry draft

Governs one act by one person while an editor works on it.

**Where.** `EntryDraft` (`src/lib/review-form.ts:9-44`), `draftEntries` (`src/lib/review-form.ts:51-92`), `addedEntry` (`src/lib/review-form.ts:99-117`), `reportingAct` (`src/lib/review-form.ts:121-122`), `aboutPerson` (`src/lib/review-form.ts:128-141`), `presumedEntry` (`src/lib/review-form.ts:145-147`), `withWeight` (`src/lib/review-form.ts:150`), `missingFrom` (`src/lib/review-form.ts:153-159`), `outlook` (`src/lib/review-form.ts:175-186`), `relatedChoices` (`src/lib/review-form.ts:189-193`), `verdictOf` (`src/lib/review-form.ts:198-231`), `decisionOf` (`src/lib/review-form.ts:251-256`), `ReviewEntry` (`src/components/review/ReviewEntry.tsx:112-759`), `AddQuestion` (`src/components/review/ReviewEntry.tsx:763-816`).

**Modes.** Independent fields that together make the entry's state. All but the last two rows are in the draft, which the desk keeps (section 31). The last two are state of the `ReviewEntry` component and are lost when the editor turns to another card.

| Field | Values |
| --- | --- |
| where it came from | from the proposal (has items); added by the editor (no items, and a person to choose); a presumed entry from a mention (no items, the person set, weight presumed) |
| `dismissed` | no, yes (an added entry is removed instead, `src/components/review/ReviewCard.tsx:235`) |
| which act | the act as it came in, or a new one; or another act on file ("Which statement is this?") |
| words | marked in a passage; typed; none yet |
| main question | read, or left out (`mainSkipped`) |
| related questions | per question: not offered, offered, read with a direction |
| weight | none, or one of four |
| set position | none, or a position and a reason |
| decision, when across | keep, lift, set (with a position and a reason) |
| open panels | related, note, set position, passage, facts, person, words, record, add question (`src/components/review/ReviewEntry.tsx:137`) |
| mark error | none, or why the selected words could not be marked (`src/components/review/ReviewEntry.tsx:146`, `src/components/review/ReviewEntry.tsx:197-204`) |

**Rules.**
- Publishable when it has a person, words, a weight, and a reading on the main question or, if that is left out, on some related question (`src/lib/review-form.ts:153-159`).
- Choosing an act on file locks kind and date to that act's (`src/lib/review-form.ts:121-122`, `src/components/review/ReviewEntry.tsx:413`, `src/components/review/ReviewEntry.tsx:425`).
- Changing the person on an added entry to someone else sets its act back to a new one, and clears its related readings, its set position and its decision. If it had an act on file, the date is cleared and the kind goes back to `says`, or `does` where the weight is concrete. Choosing the same person again changes nothing (`aboutPerson`, `src/lib/review-form.ts:128-141`, `src/components/review/ReviewEntry.tsx:310-322`).
- The person picker offers the people the card's main question is put to. Typing narrows it by name, other names, seat and party (`src/lib/person-search.ts`), and the entry changes only when someone is chosen.
- Choosing concrete turns `says` into `does` (`src/lib/review-form.ts:150`).
- The across panel replaces the "then listed as" lines and hides "Set our position" (`src/components/review/ReviewEntry.tsx:512`, `src/components/review/ReviewEntry.tsx:630`).
- A claim that was turned down starts dismissed and sorts after the others (`src/lib/review-form.ts:55`, `src/lib/review-form.ts:83`).
- An entry whose act has since been marked the same as another starts as a report of that one (`src/routes/_editor.news.review.tsx:368-370`).
- "Add a related question" writes the question at once, apart from the card, and records the entry's reading on it (`src/components/review/ReviewEntry.tsx:504`, `src/components/review/ReviewEntry.tsx:780-784`).

**Invariants.** A published entry's act, if on file, belongs to the entry's person; the plan throws otherwise (`src/lib/review-plan.ts:186`). A set position needs a reason; it is checked when the card is published, not by the Publish button (`src/lib/review-form.ts:211`). A published entry has at least one reading (`src/lib/review-plan.ts:182`).

**Gaps.**
- A date is not required. An undated act is published and counts toward nothing; the card says so (`src/components/review/ReviewEntry.tsx:96`).
- The decision always names the entry's main question (`src/lib/review-form.ts:251-256`), which is the source of section 15's across gap.
- A "set position" left on an entry is discarded when the entry also sits across (`decide(d) ?? …`, `src/lib/review-form.ts:209-210`). The two cannot be shown at once, so this is consistent.
- Two entries by one person that sit across on one question each carry a decision. The plan applies them in order and the last one stands (`src/lib/review-plan.ts:233-248`). Confirmed by reading.
- Related readings on an added entry are copied from the first entry that came with the proposal, and stay when its first person is chosen (`src/lib/review-form.ts:128-141`), including readings on questions that may not apply to that person. The entry shows each of them.
- Changing the person keeps the entry's words, answers and note.
- Going back from an act on file to "as it came in" or "a new one" keeps that act's kind and date on the entry (`src/lib/review-form.ts:122`).
- "Add a related question" records the new question on the entry before the write is confirmed (`src/components/review/ReviewEntry.tsx:780-784`). If the room refuses it, the question is rolled back and the entry keeps a reading on an id that no longer exists. The entry does not show it (`src/components/review/ReviewEntry.tsx:180-183`), the "Not added" message is inside the panel that adding closed (`src/components/review/ReviewEntry.tsx:504`), and Publish fails with "Unknown question" and the id (`src/lib/review-plan.ts:217`) until the entry is dismissed or the page reloaded. When the entry had no reading yet, the recorded value is "none" and nothing follows. Confirmed by reading.
- Open panels are not kept with the draft. After coming back to a card, "Our position: … (remove)" opens the panel on the first click and removes the position on the second (`src/components/review/ReviewEntry.tsx:634-637`).

**Interactions.** Turned into a verdict for section 31. Previews sections 13 and 15. "Add a related question" makes a question (section 7).

## 33. The /setup page

Governs the steps by which a new deployment gets its first editor.

**Where.** `Setup`, `UseThisAccount`, `PickName` (`src/routes/setup.tsx`), `useSetupCheck` (`src/lib/setup.ts`), `GET` and `POST /api/setup` (`worker/index.ts:190-191`, `handleSetup`, `worker/index.ts:62-73`), `hasActiveEditor` and `grantFirstEditor` (`worker/auth.ts:151-167`). The link to `/setup` for someone who may not open an editor page (`FirstEditorLink`, `src/routes/_editor.tsx:85-93`).

**States.** The check: checking, needed, not needed, failed (`src/lib/setup.ts:4`). Component state: `confirmed`, `arrivedSignedIn`, `granted`, `refusal` (`src/routes/setup.tsx:26-29`). With the session and the person's row they give these screens (`src/routes/setup.tsx:57-98`): checking; taken (with the server's reason); could not be checked, with "Try again"; sign in (email, then code); "use this account?" for someone who arrived signed in; pick a name; done (go to the queue).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| any → needed, not needed or failed | the page asks `GET /api/setup` when it loads, when the tab comes back into view unless the last answer was not needed, and on "Try again" (`src/lib/setup.ts:20-51`). A refusal, an error, an answer without a yes or no, and no connection are all failed (`src/lib/setup.ts:7-16`) | browser | Worker (`hasActiveEditor`) |
| signed out → confirmed | the session is read and nobody is signed in (`src/routes/setup.tsx:35-38`); signing in on the page then counts as saying yes | browser | browser |
| arrived signed in → confirmed | "Make this account the editor" (`src/routes/setup.tsx:82`, `src/routes/setup.tsx:113`). "Use a different account" signs out, which also confirms | signed-in person | browser |
| confirmed, signed in, needed → granted | `POST /api/setup`, sent once (`src/routes/setup.tsx:42-49`) | browser | Worker, in one statement (section 24) |
| confirmed → taken | the post is refused: the reason is kept in `refusal` (`src/routes/setup.tsx:47`) | browser | Worker |
| confirmed → failed | the post does not arrive or the Worker answers with an error; "Try again" checks and posts again (`src/routes/setup.tsx:46-48`) | browser | browser |
| granted → pick a name | the session shows `role === 'editor'` (`src/routes/setup.tsx:59`) | browser | browser |
| named → the queue | the name is saved (`src/routes/setup.tsx:129-136`), or someone who arrived signed in already had one (`src/routes/setup.tsx:52-55`) | editor | Worker for the name (section 27) |

**Invariants.**
- The grant is decided by the server in one statement (section 24). The page only asks.
- `/setup` and the editor pages offer the first editor's place only while the Worker's latest answer is that there is no editor who can act. Before an answer, and after a failed one, they do not. The sign-in form is hidden then and keeps its step, so someone who leaves to read their code comes back to where they were (`src/routes/setup.tsx:86-97`). Tested (`test/e2e/setup.spec.ts`, `test/worker/setup-check.test.ts`).

**Gaps.**
- A tab that stays in view does not ask again. If someone else becomes the editor meanwhile, the post fails and the page shows the reason.
- After a grant the page waits for `role === 'editor'` from the session (`src/routes/setup.tsx:59`). Nothing on the page re-reads the session. The re-read comes from the room: `handleSetup` calls `syncAccount`, which closes the person's sockets with an identity-changed code (`worker/tracker.ts:384-394`; `reconnectUser`, `node_modules/party-db/dist/server/party-db-server.js:153-156`), the client resets (`node_modules/party-db/dist/client/sync-client.js:58-62`), and the reset listener tells Better Auth to fetch the session again (`src/lib/auth.ts:14-16`). `reconnectUser` closes only sockets open under that person at that moment. Someone who has just signed in on this page has their socket being redialled then (`src/lib/auth.ts:21-26`); if it is not yet open under their id, nothing is closed, the session is not re-read, and the page stays on "Checking this site…". Suspected: the chain was read, the timing was not run.
- A reload after the grant and before a name is picked shows "This site already has an editor.", since an editor now exists. The name step is not shown again here; the name dialog asks on other pages (section 27). Confirmed by reading.
- A signed-out visitor is marked confirmed as soon as the session is read (`src/routes/setup.tsx:36`). If the session then appears without a sign-in on this page, such as a sign-in in another tab that Better Auth's client picks up, the post is sent without the "use this account?" step. Suspected: Better Auth's refresh across tabs was not read.

**Interactions.** Sections 24, 25 and 27. Hands over to section 31 with the `setUpBy` banner.

## 34. Small component flows

Each is a few states in one component or one page. None stores anything itself. The columns: what states it can be in, what moves it, what a reload or leaving the page loses, and what happens when the server's answer arrives after the inputs changed.

### Editor forms that share `useSave`

`useSave` (`src/components/form.tsx:67-110`) holds `problems`, `failed`, `saving`, `saved`. Submit → `check`: problems found are listed and the save stops; none → `save`: the button is disabled, `commit` runs in one transaction; confirmed → "Saved." on an edit, and `onSaved` if the form is still mounted (`src/components/form.tsx:98`); refused → the reason replaces the problems. Any change to a field clears "Saved." (`edited`). Every field is an uncontrolled input seeded from the row when the form mounts and read from `FormData` on submit. Nothing typed survives a reload or leaving the page.

| Flow | Where | States beyond `useSave` | Notes |
| --- | --- | --- | --- |
| Body | `BodyForm`, `src/components/BodyForm.tsx:8-54`; `src/routes/_editor.admin.bodies.new.tsx`, `src/routes/_editor.admin.bodies.$slug.index.tsx:28-61` | none | a new body goes to its page once confirmed; the edit form is keyed by the body |
| Rename a chamber | `Chambers`, `src/routes/_editor.admin.bodies.$slug.index.tsx:63-130` | none | a confirm when the new name is one the body has; the form resets once confirmed |
| Seats, several at once | `SeatsForm`, `src/components/SeatForm.tsx:50-76`; `src/routes/_editor.admin.bodies.$slug.seats.new.tsx` | none | one seat per line, up to 500, in one transaction |
| Seat | `SeatForm`, `src/components/SeatForm.tsx:79-108`; `src/routes/_editor.admin.seats.$seatId.tsx:14-47` | none | keyed by the seat |
| Office | `OfficeForm`, `src/components/OfficeForm.tsx:13-57`; `src/routes/_editor.admin.offices.new.tsx`, `src/routes/_editor.admin.offices.$officeId.index.tsx:15-51` | none | keyed by the office |
| Office holding | `HoldingForm`, `src/components/OfficeForm.tsx:66-127`; `src/routes/_editor.admin.offices.$officeId.holders.new.tsx`, `src/routes/_editor.admin.holdings.$holdingId.tsx:14-45` | `PersonPicker` on a new holding | the edit form is keyed by a counter, not by the holding (below) |
| Person | `PersonForm`, `src/components/PersonForm.tsx:8-30`; `src/routes/_editor.admin.people.new.tsx`, `src/routes/_editor.admin.people.$slug.tsx:100` | none | keyed by the person |
| Someone on file, or someone new | `PersonPicker`, `src/components/PersonForm.tsx:75-97` | `holder`: existing or new | switching replaces the fields, and what was typed in the other set is lost |
| Role on a seat | `RoleForm`, `src/components/RoleForm.tsx:49-201`; `src/routes/_editor.admin.roles.new.tsx`, `src/routes/_editor.admin.roles.$roleId.tsx:16-61` | body, chamber, region, seat, certainty (`src/components/RoleForm.tsx:52-56`) | choosing a body clears chamber, region and seat; a chamber clears region and seat; a region clears the seat (`src/components/RoleForm.tsx:83-88`, `src/components/RoleForm.tsx:118`, `src/components/RoleForm.tsx:130`). A body with more than 60 seats lists none until narrowed (`src/components/RoleForm.tsx:62-64`). The edit form is keyed by a counter |
| Question, measure, ask | `QuestionForm`, `src/components/QuestionForm.tsx:15-270`; `src/routes/_editor.questions.new.tsx`, `src/routes/_editor.q.$slug.edit.tsx:77` | body, kind, the list of people on an ask (`src/components/QuestionForm.tsx:32-35`) | the edit form is keyed by the question; changing what it asks shows a warning when readings are on file |

### Editor controls that write at once

| Flow | Where | States | Moved by | Lost on reload or leaving | A late answer |
| --- | --- | --- | --- | --- | --- |
| End a role, end a holding | `EndRole`, `src/routes/_editor.admin.roles.$roleId.tsx:64-95`; `EndHolding`, `src/routes/_editor.admin.holdings.$holdingId.tsx:48-79` | idle; error. The page holds `ends`, a counter that keys the form above | submit writes the end date and bumps the counter in the same call, before the write is confirmed (`src/routes/_editor.admin.roles.$roleId.tsx:68-69`, `src/routes/_editor.admin.holdings.$holdingId.tsx:52-53`) | the date typed | on a refusal the row goes back to no end date and the form above, already remounted, still shows the date |
| Remove a body, seat, office; delete a role | `DeleteBody`, `src/routes/_editor.admin.bodies.$slug.index.tsx:257-288`; `DeleteSeat`, `src/routes/_editor.admin.seats.$seatId.tsx:83-114`; `DeleteOffice`, `src/routes/_editor.admin.offices.$officeId.index.tsx:106-138`; `DeleteRole`, `src/routes/_editor.admin.roles.$roleId.tsx:98-139` | not allowed (something depends on it); allowed; error. `DeleteRole` also has "checking" while it loads what depends on the role | a confirm, then a delete that is not applied in the browser until the room confirms it, then a move to the list | nothing | the page stays on the row until the answer; a refusal is shown |
| Close or reopen a question | `CloseQuestion`, `src/components/Asks.tsx:64-142` | dialog closed; dialog open; error. No saving state | submit writes status, date and note; the button outside the dialog reopens | the dialog's fields | the write shows at once, which swaps the dialog for the reopen button; on a refusal the dialog comes back with the error and empty fields (`src/components/Asks.tsx:76`, `src/components/Asks.tsx:87`). Section 5 |
| Archive or unarchive a question | `QuestionRow`, `src/routes/_editor.admin.index.tsx:368-423` | idle; error | one click, no confirm | nothing | a refusal moves the row back and shows why. Section 6 |
| The site's time zone | `SiteTimeZone`, `src/routes/_editor.admin.index.tsx:334-364` | not shown until the site's row arrives; idle; error | choosing a zone writes it at once; the select shows the stored zone | nothing | a refusal moves the select back and shows why. Every page's "today" follows the stored zone (section 1) |
| The site's date style | `SiteDateStyle`, `src/routes/_editor.admin.index.tsx` | disabled until the site's row arrives; idle; error | choosing a style writes it at once; the select shows the stored style | nothing | a refusal moves the select back and shows why. Section 4a |
| Withdraw a commitment | `WithdrawAct`, `src/components/MergeAct.tsx:62-91` | idle; error | a date and Save, or "Undo the withdrawal" | the date typed | a refusal is shown. Section 8 |
| Mark as the same act, separate | `MergeAct`, `src/components/MergeAct.tsx:13-58` | idle; error | choosing an act, with a confirm, writes the mark; "Separate" deletes it with no confirm | nothing | the error is component state. Section 9 |
| Archived copy of a source | `ArchiveControls`, `src/components/ArchiveControls.tsx:9-83` | idle; busy; note; error | "Archive now" posts to the Worker (anyone signed in); "Save" writes the address (editors) | the address typed | the address input is remounted when the stored address changes, which drops a half-typed one (`src/components/ArchiveControls.tsx:64`). Section 19 |
| Remove a comment | `Discussion`, `src/components/Discussion.tsx:90` | none | one click, no confirm | nothing | a refusal puts the comment back with no message. Section 29 |

### Editor controls that call Better Auth or a Worker route

| Flow | Where | States | Moved by | Lost on reload or leaving | A late answer |
| --- | --- | --- | --- | --- | --- |
| Change an account's role | `AccountRow`, `src/routes/_editor.admin.index.tsx:185-248` | idle; busy; error | the select calls `setRole`; it shows the public row's role, so it shows the old one until the room sends the new | nothing | a refusal is shown under the row. Disabled for the last editor, an agent and a deactivated account. Section 24 |
| Deactivate or reactivate, with what happens to their reviews | `AccountControls`, `src/components/AccountControls.tsx:30-72`; forms at `src/components/AccountControls.tsx:84-186`; also on `src/routes/_editor.admin.accounts.$personId.tsx:45` | dialog closed; open with no choice; open with a choice; busy; error | Deactivate opens the dialog: keep counting or stop. Reactivate opens it only when their reviews were stopped: count again or leave stopped; otherwise it reactivates at once (`src/components/AccountControls.tsx:58`). The submit button is disabled until a choice is made | the choice | the dialog's form is chosen by the row's `deactivated_at`, which arrives through the room, not by the answer (`src/components/AccountControls.tsx:68`). Section 24 |
| When each account joined and was last seen | `useAccountDates`, `src/components/AccountControls.tsx` | not loaded; loaded | fetched once when /admin opens | refetched | a failed fetch shows "Not recorded" for everyone |
| Following a run the page started | `useStartedRun`, `src/components/NewsSearch.tsx:70-91`; `useEditorJson`, `src/components/NewsSearch.tsx:12-46`; `NewsSearch`, `src/components/NewsSearch.tsx:118-137` | no run; starting (an id chosen, no row yet); running, read every 1.5 s; finished; could not start | the button picks a run id and posts it; the request stays open for the whole run; "Close" puts a finished run away. Finished comes from the run's row (`runStatus`, `src/lib/news-trace.ts:54-71`), which includes "an hour old and still running" | which run the page was following; the run is still listed on /news/runs | each fetch belongs to one effect and is dropped once the path changes (`src/components/NewsSearch.tsx:23-43`). Section 20 |
| Search past coverage | `PastSearchPage`, `src/routes/_editor.q.$slug.past.tsx:33-120`; `EarlierSearches`, `src/routes/_editor.q.$slug.past.tsx:122-160` | the form's four fields; problems; the run being followed, as above; the list of earlier searches, read every 5 s while one is unfinished and again when a run starts or ends (`src/routes/_editor.q.$slug.past.tsx:44`) | submit checks the fields against the shared schema, then starts a run; the Worker checks again and a refusal shows as "could not be started"; "Fill in the form with this search" copies an earlier search into the fields | the fields and the run being followed | the page is keyed by the question (`src/routes/_editor.q.$slug.past.tsx:23`). An archived question shows a note in place of the form. Section 20 |
| The page of runs | `NewsRuns`, `src/routes/_editor.news.runs.tsx:13-62` | in the address: `?run=`, else the newest | the list is read every 5 s while a run is unfinished, the chosen run every 1.5 s | nothing | as for a started run |
| Try the article reader | `ReadArticleTrial`, `src/routes/_editor.news.review.tsx:445-516`; `trialView`, `src/lib/reader-trial.ts:31-64` | idle; running; a message or a reading | submit posts the address and the question; any input clears the result | the result | the fields are not disabled while it runs, and the answer is shown whatever they hold by then. Sections 21 and 22 |

### Readers' and members' flows

| Flow | Where | States | Moved by | Lost on reload or leaving | A late answer |
| --- | --- | --- | --- | --- | --- |
| Add to the record | `SubmitEvidence`, `src/components/SubmitEvidence.tsx:10-97`; opened from `src/routes/q.$slug.$decider.tsx:28`, `src/routes/q.$slug.$decider.tsx:197-205` | idle; sending; sent (duplicate or not, with a link and whether the link was copied); error | submit posts; "Done" closes; "Send another" returns to the form | everything typed | the dialog keeps its content mounted through a close, so a half-written form and the "sent" screen both persist until "Done" or "Send another". The "sent" screen checks the reading against a set position. Section 16 |
| A member's own review | `OwnReview`, `src/components/OwnReview.tsx:31-97`; `AnswersForm`, `src/components/OwnReview.tsx:99-157` | no review (with or without a reading to confirm); editing; has a review; a failure message | Confirm, Save, Change, Remove (with a confirm). The write shows at once and the form closes | the answers being edited | the failure is kept outside the component, by reviewer, act and question, because saving can move the act and remount it (`src/components/OwnReview.tsx:16-26`). Hidden from editors. Section 10 |
| Post a comment | `Discussion`, `src/components/Discussion.tsx:12-131` | idle; sending; error; waiting on the name dialog | submit posts; someone with no name is asked for one first and the comment is sent once it is saved (`src/components/Discussion.tsx:65`) | the text | the box is cleared on success only. Section 29 |
| Display name on the profile | `DisplayName`, `src/routes/profile.tsx:64-110` | shown; editing; saving; error | Change, Save, Cancel | the text | the name shown comes from the room. Section 27 |

### Dialogs for the whole page, and view state

| Flow | Where | States | Notes |
| --- | --- | --- | --- |
| Sign-in dialog | `openSignIn`, `SignInDialog`, `src/components/SignIn.tsx:12-83`; `CodeSignIn`, `src/components/SignIn.tsx:86-172` | closed; asked, with a title and a continuation; inside it: email, code (holding the email), busy, error | module-level state shared across the page. Closing the dialog unmounts the steps, so someone who closes it after asking for a code starts again from the email. Sections 25 and 27 |
| Name dialog | `askForName`, `NameDialog`, `src/components/NameDialog.tsx:9-74`; `NameForm`, `src/components/NameDialog.tsx:76-108` | closed; asked, with a continuation and a decline; saving; error. "Not now" is kept per person in `sessionStorage` | opens by itself for a signed-in person with no name, except on /setup. Section 27 |
| A form only a signed-in person sees | `SignedInOnly`, `src/components/SignIn.tsx:46-60` | session pending; signed out (a prompt); signed in (the form) | derived from the session on every render |
| Modal | `Modal`, `src/components/Modal.tsx:3-53` | closed; open | a native dialog; content is unmounted when closed unless `keepMounted` |
| Feed paging and filters | `src/lib/feed.ts:228-251`, `src/routes/news.tsx:110-142`; filters at `src/routes/news.tsx:12-22`, `src/routes/news.tsx:46` | in the address: question, body, record only, a cursor, a linked proposal | a cursor names a place in the order, so it survives the story being reviewed. Changing a filter drops the cursor and the linked proposal. Section 23 |
| A waiting story, a folded story | `WaitingStoryCard`, `src/components/Story.tsx:203-299`; `Folded`, `src/components/Story.tsx:98-110` | closed; open | a linked waiting story starts open and is scrolled to |
| Who reviewed an act | `ReviewedBy`, `src/components/ReviewedBy.tsx:8-70` | closed; open (a native `details`) | no state of its own; what it lists is derived (section 11) |
| A seat on the chart | `Hemicycle`, `src/components/Hemicycle.tsx:27-29`, `src/components/Hemicycle.tsx:89-94` | none; hovered; pinned | with a mouse a click opens the seat's page; with a finger the first tap names the seat and a second tap on it opens the page |
| Board, seat and people filters | `src/routes/q.$slug.index.tsx:24-33`, `src/routes/q.$slug.index.tsx:58`; `src/routes/_editor.admin.bodies.$slug.index.tsx:25`, `src/routes/_editor.admin.bodies.$slug.index.tsx:160`; `src/routes/_editor.admin.index.tsx:89` | the board's and the seat list's filters are in the address; the people search on /admin is component state | section 4 for `as` and `body` |

**Gaps.**
- An edit form sends back fields its editor did not touch. The inputs hold the row as it was when the form mounted, and the edit is the difference between the inputs and the row as it is at submit (`changedFields`, `src/lib/form-input.ts:24-28`). If another editor changed a field in between, the stale input differs from the row and is written over it, with no notice. This holds for the body, seat, office, holding, person, role and question forms. Confirmed by reading.
- A throw from `commit` leaves a `useSave` form disabled. `save` sets `saving` and then calls `commit` with no guard (`src/components/form.tsx:92-94`); if `commit` throws before returning (see the top of this part), `saving` stays set and the button stays disabled until the form is remounted. Each step read; not run.
- A save with nothing changed sends no write and says "Saved." (`src/components/form.tsx:94-98`; an empty transaction completes at once, `node_modules/@tanstack/db/dist/esm/transactions.js:522-529`).
- "End the role" and "End the holding" reset the form above before the write is confirmed (`src/routes/_editor.admin.roles.$roleId.tsx:68-69`, `src/routes/_editor.admin.holdings.$holdingId.tsx:52-53`). Neither disables its button while sending; the section turns to "Ends on …" at once because the write shows in the browser first.
- The role and holding edit forms are keyed by that counter and not by the row (`src/routes/_editor.admin.roles.$roleId.tsx:57`, `src/routes/_editor.admin.holdings.$holdingId.tsx:41`), so moving between two roles' pages without leaving the route would keep the first one's fields. No link on these pages goes from one role or holding to another, so this is not reached today.
- The Deactivate dialog can render the Reactivate form with no stop date. The dialog picks its form from the row's `deactivated_at` (`src/components/AccountControls.tsx:68`), and `ReactivateForm` formats `reviews_stopped_at` without checking it (`src/components/AccountControls.tsx:124`; `formatDate` slices its argument, `shared/dates.ts`). With the dialog open on an active account, a deactivation that keeps the reviews counting, made by another editor, flips the form and throws in render. Confirmed by reading. The same editor choosing "Keep counting" reaches it if the room's row arrives before the answer to the request, which is the order the Worker sends them in (`worker/auth.ts:88-94`). Suspected: not run, and the end-to-end test deactivates with "Stop counting" only (`test/e2e/deactivate.spec.ts:64`, read by search).
- "Add to the record" and the comment box carry over between people. The person's page on a question is one route component, and `SubmitEvidence` (kept mounted) and `Discussion` have no key (`src/routes/q.$slug.$decider.tsx:204`, `src/routes/q.$slug.$decider.tsx:208`). After a link to another person or another measure on the same route, text typed for the first is still in the form and is sent with the second's ids (`src/components/SubmitEvidence.tsx:25-26`, `src/components/Discussion.tsx:50`); a "sent" screen left open shows under the second person's name. Confirmed by reading.
- A session that ended elsewhere costs the reader what they typed. The post answers 401, the session is fetched again, and `SignedInOnly` replaces the form with the sign-in prompt (`src/lib/auth.ts:65-67`, `src/components/SignIn.tsx:46-49`). This holds for "Add to the record" and for a comment. Confirmed by reading.
- A started run's page knows only the run's row. The answer to the post is ignored when it is 200 or 500 (`src/components/NewsSearch.tsx:81-87`). If the row was never written (a run that cannot be recorded still runs, `worker/news.ts:372-382`), the page stays on "Starting the news search" with the button disabled until a reload. Confirmed by reading; the failing insert was not produced.
- After a refused start the page keeps asking for the run every 1.5 s until "Close" or a new start, because the poll stops only for a finished row (`src/components/NewsSearch.tsx:51`). The page of runs does the same for a `?run=` id that names no run, and shows "Syncing" (`src/routes/_editor.news.runs.tsx:17-18`, `src/routes/_editor.news.runs.tsx:56`). Confirmed by reading.
- `MergeAct` keeps its error in the component. Marking an act as the same as another can take its row off the page, and a refusal that arrives after that is not shown; `OwnReview` avoids this with a module-level map. Suspected: whether the row is unmounted depends on how the record regroups, which was not traced.
- Closing a question has no saving state, and a refused close reopens the dialog with its fields reset (`src/components/Asks.tsx:71-79`).
- The sign-in continuation runs even if the dialog was closed while the code was being checked (`src/components/SignIn.tsx:117-120`, `src/components/SignIn.tsx:74-77`).
- The comment form, the reader form, the archive button, the name forms and the account controls each disable themselves while sending. The controls that write at once do not need to: the row changes in the browser first.

**Interactions.** Each flow names the section whose rules it writes under. Sections 25, 27 and 28 for the session and the room.

---

# Part G. Building, deploying and testing

These lifecycles run outside the app. Their rules live in `package.json` scripts, `wrangler.jsonc`, the test configuration and the Workers Builds settings in the Cloudflare dashboard. The dashboard settings are not in the repository and were not read.

## 35. Migration: from a file to the two remote databases

Governs how a schema change reaches the database Previews share and then production.

**Where.** The files in `migrations/`, from `0001_init.sql` on. Scripts: `preview:ci` and `deploy:ci` (`package.json:14-15`), `db:migrate`, `db:migrate:remote`, `db:migrate:preview` (`package.json:21-22`, `:26`). The Preview database's own config: `wrangler.preview-migrations.jsonc`. The rule in words: `CLAUDE.md` ("A schema change is a new file in `migrations/`") and `README.md:159`. Tests: `scripts/migrations.test.ts`, which applies each file in one transaction to an in-memory SQLite with foreign keys on (`scripts/migrations.test.ts:11-21`).

**States.** Per migration file and per database: not applied, or applied. Wrangler keeps the list of applied files in the database. How it keys that list was not read.

| State of a file | Where it holds |
| --- | --- |
| written | a branch |
| applied to the Preview database | every Preview, from the first build of any branch that carries the file |
| applied to production | after a build of `main` |
| applied locally | a developer's `.wrangler/state`, after `pnpm db:migrate` or `pnpm db:reset` |

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| written → applied to the Preview database | a push to any branch; `preview:ci` runs `db:migrate:preview`, then `wrangler preview` | the build | the script order (`package.json:15`). That a build runs this script is a dashboard setting; not verified. |
| applied to the Preview database → applied to production | a merge to `main`; `deploy:ci` runs `db:migrate:remote`, then `wrangler deploy` | the build | the script order (`package.json:14`) |
| applied → not applied | nothing. There are no down migrations and no script that removes one. | — | — |

**Invariants.**
- A migration leaves the code already deployed working. Not enforced. It is a written rule (`CLAUDE.md`), because Previews from other branches, and production until its deploy finishes, run older code against the new schema.
- Each file applies cleanly after the ones before it, and the seed loads into the result. Tested (`scripts/migrations.test.ts`, "the seed" at `:351`).
- No two files share a number, apart from `0027_other_names.sql` and `0027_source_addresses.sql`, which do not depend on each other and apply in name order. Tested (`scripts/migrations.test.ts`, "the files in migrations/").
- A file is not edited after it has been applied anywhere. Not enforced and not written down.

**Gaps.**
- The Preview database receives a migration from a branch that may never merge. If the branch is abandoned, or its file is edited or renamed after a push, the Preview database keeps the first version and no later build corrects it. Confirmed from the scripts: nothing un-applies. The only repair is by hand.
- `deploy:ci` migrates and then deploys with `&&`. If the deploy step fails, production has the new schema and the old code, with no rollback. This is the case the "must leave the deployed code working" rule exists for; nothing tests a migration against the previous release's code.
- `0031_decisions.sql` is the one migration so far that depends on what the deployed code goes on doing. It copies editors' reviews into `decisions` once. Code deployed before it still writes an editor's verdict as a review, and nothing copies those afterwards (section 10, and interaction 13 below). Its rows are also written past the change log (section 30).
- The decisions migration was renamed and edited after a push, which the invariant above says is not done. It was pushed as `0028_decisions.sql` and applied to the Preview database under that name; `main` then took 0028, 0029 and 0030. The file creates the table and its indexes only where they are missing and copies only reviews that have no decision yet, so it applied to the Preview database a second time, as `0031_decisions.sql`, without changing a row it wrote the first time. The Preview database's list of applied files keeps the old name as well. `0032_decision_alignment.sql` then rebuilds the table on both databases with the direction as `alignment`, the name reviews took in `0030_framed_questions.sql`, and copies no review; tested (`0032_decision_alignment` in `scripts/migrations.test.ts`).
- The Worker tests apply every migration to an empty database (`test/worker/apply-migrations.ts:4`), and the migration tests load rows for some files only. A migration that fails on rows production has, and no test loads, is first met by the production build.

**Interactions.** The sync room serves whatever tables its build lists (section 28) and prunes the change log to those tables on start (section 36). The seed (section 2d) writes to the same databases by hand.

## 36. Production and Previews

Governs which database, scheduled work and sign-in hosts a deployed build has.

**Where.** `wrangler.jsonc`: the top level is production; the `previews` block (`wrangler.jsonc:44-62`) is every Preview. The scheduled handler: `worker/index.ts:229-236`. The room's start: `onStart` (`worker/tracker.ts:76-87`).

**States.** A build is production or a Preview. Not stored; it follows from which block of the config the build used.

| | Production | A Preview |
| --- | --- | --- |
| Database | `sporelight` (`wrangler.jsonc:18`) | `sporelight-preview`, one for all Previews (`wrangler.jsonc:48`) |
| Scheduled passes | the news search daily and the archiving pass every six hours (`wrangler.jsonc:40`), each after clearing old sign-in details (section 25) | none declared: the `previews` block has no `triggers` |
| Sign-in hosts | `sporelight.emju.in` (`wrangler.jsonc:32`) | `*.sporelight.emju.in` (`wrangler.jsonc:56`) |
| Rate-limit counters | namespaces 1001 and 1003 | namespaces 1002 and 1004, shared by all Previews |
| AI Gateway | `sporelight` | the same gateway, so the same spending limits |

**Transitions.** A push makes or replaces a branch's Preview. A merge to `main` replaces production. Both are builds (section 35).

**Invariants.**
- A binding the Worker reads and the `previews` block lacks is undefined on a Preview at runtime, not a build error (`wrangler.jsonc:42-43`). Not enforced; a new binding has to be added twice.
- All Previews read and write one database, whatever their branch's code expects of it.

**Gaps.**
- The daily pass that moves stored source addresses to the form `sourceAddress` gives, `readdressSources`, is called only from the scheduled handler (`worker/index.ts:234`). With no cron on a Preview it never runs there. Intake looks a source up by the normalised address only (`sourceAt`, `worker/tracker.ts:306-312`), so it does not find a row stored in the old form: it files a second row for the same page beside it, and nothing on a Preview moves or pairs the two (section 18a). Confirmed that there is one caller and that the lookup is by the normalised address; that Cloudflare runs no cron for a Preview is not verified.
- Each room deletes, on start, every change-log entry for a table its build does not serve (`worker/tracker.ts:81-86`). The Previews share one database and so one `_oplog`. A Preview built from a branch without a new table deletes the log entries a newer branch's Preview wrote for that table. Confirmed for the delete. The effect is suspected: party-db sends a reconnecting client the log entries after its cursor (`node_modules/party-db/src/server/core.ts:284-307`), so that client would miss the deleted changes until it loads a full snapshot. Whether two Previews run separate rooms was not verified.
- Two Previews with separate rooms each order their own intake (`inTurn`, `worker/tracker.ts:97`) and neither sees the other's writes until a client reconnects. Suspected, for the same reason.
- The Worker's kept record is keyed on the highest `_oplog` sequence number (`worker/record.ts:61-76`). `_oplog.seq` is `AUTOINCREMENT` (`node_modules/party-db/src/server/d1-adapter.ts:76`), so a pruned entry's number is not reused and the key cannot repeat for different contents. Confirmed.

**Interactions.** Sections 18, 19 and 20 (the scheduled passes), 28 (the room and its log), 30 (the kept record), 35.

## 37. Test databases

Governs what state a test starts from.

**Where.** `test:e2e` and `db:reset` (`package.json:20`, `:25`), `playwright.config.ts:10-12`, `test/e2e/global-setup.ts:8-21`, `vitest.config.ts:17-30`, `test/worker/apply-migrations.ts`, `.github/workflows/ci.yml`.

**States and transitions.**

| Suite | Start state | How it gets there | Shared between |
| --- | --- | --- | --- |
| Browser flows (`test/e2e/`) | local database wiped, migrated, seeded, plus the made-up council in `test/e2e/fixture.json`, plus one editor | `db:reset` removes `.wrangler/state`; the fixture is loaded; `globalSetup` signs in, sets a name and posts to `/api/setup` | every spec, in order, with one worker |
| Worker tests (`test/worker/`) | an empty database with every migration applied | a setup file run for each test file | the tests in one file (`README.md:117`) |
| Unit tests | none | — | — |

CI runs the checks and the browser flows on pull requests and on pushes to `main`, and deploys nothing (`.github/workflows/ci.yml:3-7`).

**Invariants.**
- Each test sets up the state it depends on (`CLAUDE.md`). Not enforced: tests in a file, and all browser specs, share a database, so a test can pass only because an earlier one left a row.
- The browser flows' editor is the site's first editor, made the way a new deployment's is.

**Gaps.**
- `pnpm test:e2e` deletes the developer's local database before it runs (`package.json:25`). `CLAUDE.md` says so; nothing asks first.
- The browser specs run in file order against one database with no reset between them, so a spec's result can depend on the specs before it. Not verified for any particular spec: the specs were not read.

**Interactions.** Section 33 (the `/setup` page) is exercised by `globalSetup`. Section 35 for what the tests do and do not prove about a migration.

---

# Across all of them

## Ranking

Stake is what a reader or an editor would be misled about if the machine were wrong. Unenforced is the share of its rules that hold only because a page never does otherwise, or that nothing checks at all.

| # | Machine | At stake if wrong | Unenforced | Why it ranks here |
| --- | --- | --- | --- | --- |
| 10 | Review (with intake, 16) | every standing | high | through the room, any signed-in identity can put a reading on any act and question at any weight; it counts at once |
| 15 | Position set by hand | the positions editors vouch for by name | high | across check on one question only; no way to lift without a card; id by convention |
| 8, 12 | Act, and the weight and kind coupling | standing and "on the record" | high | several functions assume a rule no writer is held to |
| 2, 2d | Role and seat, and the seed as a second writer | who is shown as holding a seat; whether a person's page exists | high | one holder per seat is not enforced; a seed run never ends a role its data file drops, and replaces whole rows editors changed |
| 24 | Account role and deactivation | who can publish | low for the authority, medium for the public copy | trigger, hook and tests for the authority; the built-in identities are not protected from the admin routes; the copy is kept by hooks with two unguarded paths |
| 28 | Sync room | who may write, and what | low for who, high for what | access is tested; the room does not validate a row's values, so every form rule binds only the form |
| 10a, 11 | Decision, reading and the editors' verdict | every standing, the "checked" mark, the published feed | low for who may decide, medium for who and when a decision says | adding a decision needs the role and is tested; the name and the time on it come from the editor's browser, and the time decides which one stands |
| 5, 6 | Question status, and archiving | what counts as open; which lists show a question; what is searched | medium | closed-needs-a-date is an HTML attribute; the open rule is repeated in SQL; "archived" is applied list by list and the lists disagree |
| 16, 17 | Proposal and claim | the queue; duplicates | medium | status and verdict can disagree; the repeat rule is per source row |
| 3, 3a | Office holding, and office | who an ask is put to | medium | no one-holder rule; a holder with no seat is not shown; a holding cannot be deleted |
| 31, 32 | Review queue and entry draft | an editor's unsaved work; which act a published entry names | medium | work is in memory only; the write waits on a timer; an entry moved to another person keeps the first person's act |
| 13 | Standing | the headline of every page | low in itself | a pure function with tests; its risk is its inputs |
| 4, 4a | The viewed day, and the site's day | everything dated | medium | the zone is not checked on write; several clocks |
| 7, 7a | Question kind, and relations | how a question is counted; which questions are offered beside it | medium | a kind change recounts a whole question; relations are insert-only and read by two rules that differ |
| 9 | Same-act marks | which reviews count | medium | same person by picker only; loops handled on read |
| 20, 20a, 21 | News run, past-coverage search and article read | what is queued | low | nothing is published without review, but it counts at once; no lock across three starters; `not_read` is final |
| 18, 18a | Source, its date and its address | a date shown on stories; one page filed twice | low | search dates unbounded; a clash of addresses has no way out |
| 35 | Migration | production's schema ahead of its code | medium | one-way and shared by every Preview; kept safe by a written rule |
| 19 | Archive attempt | an "archived" link | low | well tested; two stuck states |
| 2a, 2b, 2c | Person, seat, body and chambers | duplicates; a chamber's name | low | slugs and foreign keys are in the database; a chamber is a string on three tables |
| 14 | Footing | a tag | low | pure; counts withdrawn items |
| 25, 26, 26a, 27, 29 | Sign-in, agents, request limits, names, comments | accounts and discussion | low | mostly Better Auth; agent sign-up has no cleanup; Better Auth's key routes are open to anyone signed in |
| 22, 23, 30 | Tool runs, feed entries, the Worker's built record | convenience and freshness | low | the Atom feed orders by arrival, not publication |
| 11a | Whether one review counts or one decision stands | an explanation shown beside a reading | low | derived from the same groups as the reading |
| 33, 34 | The /setup page and the small flows | a form's unsaved input | low | in memory only |
| 36, 37 | Previews and test databases | test environments | low | — |

## The interactions that look most error-prone

Each is a sequence of events. "Confirmed" means every step was read in the code; none was run.

1. **A cosponsorship contradicts a position set by hand and nobody is asked.** Confirmed.
   1. Editors set a person to "No" on a question, with a reason.
   2. A proposal arrives: the person cosponsored the bill. The item is on the measure.
   3. The card computes `across` on the entry's question, the measure. A measure is a formal-act question, for which `listingFor` returns no set position (`src/lib/build-tracker.ts:606-609`), so `across` is undefined (`src/routes/_editor.news.review.tsx:396-399`). The queue does not sort the card first and the card shows no decision.
   4. The editor publishes. The record on the parent now has a concrete aligned act; the page still shows "Opposes" with the old reason and that the record alone works out to "Supports". No card will offer "Lift" until some later proposal on the parent itself points across.
   
   The same holds for any reading added under "Related proposals".

2. **One post changes a standing and a seat chart.** Confirmed; this is the documented design, listed because of what it rests on.
   1. An agent calls `sign_up` (no email, limited per address) and gets a key.
   2. It calls `submit_evidence` with `kind: does`, any quote of ten characters, any URL and today's date, for a person the question is put to, on a question that is not archived (`refusalOf`, `worker/tracker.ts:56-65`).
   3. `propose` gives it concrete weight (`worker/tracker.ts:173`). With no editor or member review of that new act, the agent tier decides its reading. As the most recent concrete act it decides the standing (`shared/standing.ts:81-88`); `onRecord` is true, so footing reads "On the record".
   4. It stays so until an editor dismisses the card.

3. **Two editors publish the same card.** Suspected: the code allows it and it was not run.
   1. Both have the card open. Editor A publishes `aligned`; editor B, a moment later and before A's change arrives, dismisses.
   2. For a proposal with acts, both commits succeed: each adds its own decisions, and each sets the proposal reviewed. `reviewed_by` is whoever wrote last.
   3. Two decisions are on the act and question, an `aligned` and a says-nothing. The room dates each as it stores it (section 10a), so the one that reached it last stands, and its editor is recorded as the reviewer.
   4. If instead both publish with different directions, the one stored last stands. The two are not averaged.
   5. For a lead, both plans insert an act with the same id (the item's id, `src/lib/review-form.ts:57`); the second commit fails on the primary key and that editor's card comes back with an error.

4. **The public copy of a role falls out of step.** Confirmed as code paths; each needs one failure first.
   - `POST /api/setup` grants the role in SQL, then `syncAccount` fails (`worker/index.ts:66-71`). A retry answers 409. Better Auth says editor, `people.role` says member.
   - A person's `people` row is missing when their role changes; `syncAccount` returns without writing (`worker/tracker.ts:388`); `signedInPerson` later adds the row as a member (`worker/auth.ts:232`, `worker/tracker.ts:370`).
   
   In both, the person publishes as an editor and what they decide stands, because the room reads the session. Pages that show the copy call them a member.

5. **Weight and kind disagree.** Confirmed.
   1. The model returns a statement (`says`) with weight `concrete`; nothing checks the pair (`worker/reader.ts:128`).
   2. On a position question it decides the standing as a concrete act and supersedes an earlier vote.
   3. It is not on the record (`src/lib/build-tracker.ts:549`), so footing does not say "On the record", and on a formal-act question it would leave the person as "Has not".
   
   A member can reach the same state with "Review it yourself" on any act.

6. **A measure closes and its commitments still decide the parent.** Confirmed.
   1. A person cosponsors a bill; the aligned reading carries up to the parent with concrete weight.
   2. The bill's measure closes. On the parent the entry's lapse becomes `closed`, so it is no longer on the record.
   3. `calculate` still counts it as in force (`src/lib/build-tracker.ts:594`), so it is still the most recent concrete act and still decides the standing, now with a footing drawn from dated signals only.

7. **A closing date and two clocks.** Suspected.
   1. A measure closes on a date ahead. The browser treats it as open until the site's day passes that day; so does the Worker.
   2. The review queue is not affected: it ignores `as` and works as of today (section 4).

8. **A failed read is final, and a failed model call ends the run's reading.** Confirmed.
   1. A model call fails. `modelDown` is set and that one article is queued as a lead, with an `article_reads` row whose outcome is `not_read`.
   2. Every later hit in the run is deferred (`worker/news.ts:182-186`), and nothing is queued for them. The run page says "Articles found after this are left for the next run" (`src/components/NewsSearch.tsx:155`).
   3. The next run meets the first article again. `alreadyHandled` finds its row, whatever the outcome (`worker/news.ts:98-111`), and skips it. A timeout or a refused fetch is final in the same way.

9. **A removed archive address is never looked for again.** Confirmed.
    1. The pass archives a source: `archive_attempts.outcome = 'archived'`, no `next_try_at`.
    2. An editor removes the address.
    3. The due rule needs no attempt row, or a `next_try_at` in the past, or `no_key` (`worker/archive.ts:235`). None holds. Only "Archive now" will look again.

10. **A refreshed roster leaves a seat with two certain holders.** Confirmed that nothing prevents it; the outcome depends on the data and was not run.
    1. The seed loads a roster. A member leaves and the data file is refreshed: it drops the member and lists a successor in the same seat.
    2. The seed writes the successor's role. It has no statement that ends or removes the first role (section 2d), and the role form does not end the current holder when an editor adds the next one (section 2).
    3. The seat has two in-effect certain roles. The first in sort order is the incumbent; the other is listed as someone who may hold the seat.

11. **A sub-question in the news under an archived parent is searched every day.** Confirmed.
    1. An editor archives a question. Its sub-question is still marked in the news and is not itself archived.
    2. The daily search picks questions by their own `archived_at` (`worker/news.ts:258-262`), so it searches the sub-question, fetches articles and calls the model.
    3. `propose` refuses every item, because the parent is archived (`worker/tracker.ts:62`). The reads count toward the run's limit of 15.

12. **A publish from a tab opened before migration 0031's deploy is not a decision.** Confirmed by reading; not run.
    1. An editor has the review queue open in a tab loaded before the deploy that reads `decisions`. Its code publishes by writing the editor's review.
    2. The room accepts the review: its author writes it. The proposal is set `reviewed`.
    3. Code that reads `decisions` counts that review as a member's. The act reads as not checked and is not in the published feed, and its card is no longer waiting.
    4. Where the review is one the migration copied, the tab's write changes that row. The copied decision still stands with the old answers, and the change is listed under it as a review that does not count (section 10).
    
    The same holds for production between the migration and the end of its deploy, and for a Preview of a branch that has not merged `main` (section 35).

13. **A publish is dropped when the editor leaves the page.** Confirmed by reading; not run.
    1. An editor presses Publish. The card animates out, and the write is sent by a timer when the animation ends (`src/routes/_editor.news.review.tsx:131-150`).
    2. The editor follows a link before the timer fires. Unmounting clears the timers (`src/routes/_editor.news.review.tsx:66`).
    3. Nothing was written. The card is back in the queue on the next visit, without the editor's work.

14. **A migration is applied and the deploy after it fails.** Confirmed from the scripts; not run.
    1. A merge to `main` runs `deploy:ci`: `db:migrate:remote`, then `wrangler deploy` (`package.json:14`).
    2. The migration applies. The deploy step fails.
    3. Production runs the previous release against the new schema until a later build deploys. Nothing un-applies a migration (section 35).

## Pure, or involving concurrency, retries and time

**Pure functions over synced data.** Given the rows and a day, they return a value and touch nothing else. They can be modelled and tested alone, and most already have unit tests beside them.

| Machine | Function | Inputs beyond the rows |
| --- | --- | --- |
| 1 Dated-row stage | `inEffect`, `stillAhead`, `neverHeld` | a day |
| 2 Seat rows (the derivation, not the writes) | `board`, `roleIn`, `claimsOn` | a day |
| 3 Who an ask is put to | `sittingFor`, `appliesTo`, `isPutTo`, `peopleOf` | a day |
| 4a The site's day | `dayIn` | a clock and a zone |
| 5 Open or closed | `isOpenOn` | a day |
| 6 Takes evidence | `takesEvidenceOn` | — |
| 7 What kind of question | `isAsk`, `measuresOf`, `asksOf` | — |
| 7a Nearby questions | `relatedTo`, `nearbyFor`, `nearbyStandings` | a day, through standing |
| 8 Lapse and on-the-record | `entryOf` | a day |
| 9 Shown-as | `asShown` | — |
| 10a, 11 Decision, reading and verdict | `standingAmong`, `reviewerTiers`, `stoppedWork`, `readingsFrom`, `summarize`, `editorsVerdict`, `decidedAs` | — |
| 11a Whether one review counts or one decision stands | `reviewersOf`, `notStandingOf`, `postedBy` | — |
| 13 Standing | `calculatePosition`, `listingFor` | a day, through lapse |
| 14 Footing | `footingOf` | a clock |
| 15 Across | `isAcross`, `acrossFor` | — |
| 17 Claim, and the repeat rule | `claimOf`, `alreadyProposed` | — |
| 18 Date precedence | `replacesPublishedOn` | — |
| 18a A page's address | `sourceAddress` | — |
| 20a A past search's months | `pastMonths` | a day |
| 23 Feed entries | `buildStories`, `buildWaiting`, `feedPage` | — |
| 31, 32 The card's plan | `draftEntries`, `verdictOf`, `planReview` | a time stamp and an id source, both passed in |
| 20 A run's status as shown | `runStatus`, `applyStep` | a clock |
| 2, 2a, 2b, 2c, 3, 3a, 5, 7 Form rules | `roleProblems`, `questionProblems`, `newQuestionRows`, `questionEdits`, `roleDependents`, and the matching functions in `body-form.ts`, `seat-form.ts`, `office-form.ts` and `person-form.ts` | — |

All of these depend on time only through a day or a clock passed as an argument. The time-dependence is in who chooses that argument (sections 4 and 4a).

**Involving concurrency, retries or wall-clock time.**

| Machine | What makes it so |
| --- | --- |
| 2d The seed | a second writer that replaces whole rows and writes past the change log |
| 16 Proposal intake | read and then commit, run one at a time per room by `inTurn`; an editor's room write can still land between; one retry on an address clash; a pending cap |
| 18a Source address | a daily pass of 200 moves, each its own commit; a clash that nothing merges |
| 19 Archive attempt | outside requests, back-off with doubling, a 90-second wait, a job polled across runs, a scheduled pass and manual requests on the same rows |
| 20, 20a News run and past-coverage search | a long run with a background log, a read cap, a model-down flag, three ways to start one and no lock between them |
| 21 Article read | fetch timeouts, a model call, "read once" recorded after the write |
| 22 Tool run | a claim with a five-minute expiry and a one-day reuse window |
| 24 Account role | two stores kept in step by hooks; a trigger for two demotions at once; a one-statement grant |
| 25, 26a Sign-in and request limits | code expiry, try counts, four counters |
| 26 Agent sign-up | four steps with no rollback |
| 28 Sync room | sign-in fixed per connection and the role read per write; reconnect on change; optimistic writes confirmed later; a log pruned on start |
| 30 The Worker's built record | keyed on a sequence number, a zone and a day; a five-minute feed cache |
| 4 The viewed day | several clocks, and a day chosen per browser |
| 31 The queue | two editors on one card; work held in memory; a write sent by a timer |
| 33, 34 The other UI flows | each waits on a server answer |
| 35, 36 Migrations and Previews | builds from several branches applying to one database; rooms from different builds sharing one change log |

The stored status columns that do have a database CHECK are: `questions.status`, `roles.certainty`, `roles.contest`, `acts.kind`, `reviews.position`, `reviews.alignment`, `reviews.weight`, `proposals.status`, `proposals.origin`, `sources.published_on_from`, `sources.kind`, `people.kind`, `people.role`, `article_reads.outcome`, `archive_attempts.outcome`, `news_runs.outcome`, `news_runs.started_by`, `tool_runs.tool`, `question_relations.kind`, `set_positions.position`, `questions.kind`, `questions.implies_on_parent`, `office_holders.certainty`. Each check covers one column's set of values. None covers a pair of columns or a transition, apart from `same_acts` (an act is not itself), the single-row check on `site`, and the two keep-one-editor triggers.
