# State machines in Sporelight

An inventory of every state machine, explicit or implicit, found by reading `main` at commit `557baf3` on 24 December 2026. Code is named by function and file, without line numbers. Nothing was run. Section 33 was later changed for `/start`. Sections 7, 11, 12, 13 and 15 were later changed for how a question is asked (`shared/framing.ts`).

Section 31 was rewritten again when the queue began sending a card at the click, and the lines it names are current for that change.

Sections 9 to 11a, 16, 17, 23, 24, 28 and 31 were rewritten with the change that stores editors' decisions (`migrations/0031_decisions.sql`, section 10a). The design behind section 10a is in [trust.md](trust.md).

## How to read this

- A reference such as `worker/tracker.ts` is a path and line in that checkout. Every reference into the repository was checked to name a file and a line that exist.
- A reference that begins `party-db/`, `better-auth/` or `@better-auth/`, or that names a library file alone after one of those, is a path under `node_modules` at the versions in `pnpm-lock.yaml`.
- "Stored" means a column holds the state. "Derived" means it is worked out from other rows or from a date each time it is needed.
- "Who" uses five actors: a signed-out reader, a member (any signed-in person who is not an editor), an agent (a `people.kind = 'agent'` account using an API key), an editor, and the Worker on a schedule.
- "Enforced" names the layer that refuses a bad transition: a database constraint, the Worker, the sync room's access rules, or only the browser. Editors write to the public collections straight through the sync room (`shared/schema.ts`), so a rule that lives only in a form does not bind an editor's write made any other way.
- "Confirmed" means the code path was read end to end. "Suspected" means the code allows it but the outcome depends on something not read or not run. "Not verified" marks a claim whose proof lies outside what was read.

### What was not read, and what could not be determined

- `party-db` 0.2.0 was read in `node_modules`: `src/server/core.ts` and `d1-adapter.ts` in full, `access.ts` and `statements.ts` in part, the client by search. Its write handler checks the channel, the access policy and the owner column against the stored row, re-reads the writer's identity on each POST, commits one POST as one D1 batch, and does not validate a row against the collection's zod schema.
- Better Auth and its API-key plugin were read for sections 24 to 26a (how a ban ends sessions, ban expiry, how an API key becomes a session). Not read: whether its rate limiter applies to calls the Worker makes through `auth(env).api`, when its browser client refetches the session, and what it does when a database `after` hook throws.
- Read only by search or in part: `src/routes/questions.tsx`, `src/components/QuestionCard.tsx`, `src/components/QuestionHeader.tsx`, `src/components/bits.tsx`, `src/lib/hemicycle.ts`, `src/lib/fixtures.ts`, most of `src/components/QuestionForm.tsx`, and `seed/data`. Test files were read by test name, with a few read in full where a section cites them. The Playwright flows were not read.
- Cloudflare's own behaviour was not checked: whether a Preview runs cron triggers, whether two Previews share a Durable Object, what Workers Builds is set to run, and whether D1 enforces foreign keys (taken from `scripts/migrations.test.ts` and relied on by the delete guards in Part A).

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

**Where.** `roles.starts_on`, `roles.ends_on` (`migrations/0005_offices_and_terms.sql`), `office_holders.starts_on`, `office_holders.ends_on` (`migrations/0005_offices_and_terms.sql`). Predicates: `inEffect` (`shared/schema.ts`), `stillAhead` (`shared/schema.ts`), `neverHeld` (`shared/schema.ts`). Ordering by stage: `stage` and `byClaim` (`src/lib/build-tracker.ts`). The same rule written again:

- In words, for a seat: `claimLabel`, `claimTag`, `spanOf` (`src/lib/position.ts`).
- In words, for an office: `holdingLabel` (`src/lib/office-form.ts`).
- Inline in the tracker: "has ended" as `ends_on <= asOf` (`src/lib/build-tracker.ts`).
- In SQL, for the article reader: roles at `worker/reader.ts`, office holders at `worker/reader.ts`. Both are switched off by the `pastCoverage` flag, which counts a seat or office whenever it was held (`worker/reader.ts`).
- In SQL, in a test helper: `scripts/migrations.test.ts`.

The form check for the two dates is shared by roles and holdings: `dateProblems` (`src/lib/form-input.ts`), which reads a day with `isCalendarDay` (`shared/schema.ts`).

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
- `ends_on > starts_on` for a row that is ever in effect. **Browser only, and only for a new role or holding** (`src/lib/form-input.ts`). An edit may set an end on or before the start on purpose, which is the "never held" state. "End the role" and "End the holding" write an end date without comparing it with the start (`src/routes/_editor.editors.roles.$roleId.tsx`, `src/routes/_editor.editors.holdings.$holdingId.tsx`).
- Dates are `YYYY-MM-DD` strings compared as text. The forms take only a day that exists (`isCalendarDay`, `shared/schema.ts`), typed in the site's date style (section 4a). Nothing in the database or the Worker checks one: the columns are plain `TEXT` with no CHECK.

**Gaps.**
- The rule exists in at least six places: the three predicates, two families of English labels (`claimLabel`/`claimTag`/`spanOf` and `holdingLabel`), an inline comparison in `questionsOf`, and two SQL predicates in the article reader. They agree today: each tests "ended" as `ends_on <= day` before "ahead" as `starts_on > day`, which gives the same three-way split as `stage`. A change to one does not change the others, and no test runs the TypeScript and the SQL over the same rows. Confirmed by reading each.
- The stage follows time; `certainty` does not. A `possible` claim whose start day arrives becomes in effect as someone who "may hold the seat", and stays so until an editor ends it or makes it certain (section 2).

**Interactions.** Feeds sections 2 and 3. The day comes from section 4, and "today" from section 4a.

## 2. Role: a claim on a seat, and who a seat shows as its holder

Governs who is shown as holding, possibly holding, or due to hold each seat.

**Where.** `roles` (`migrations/0001_init.sql`, dates from 0005, `certainty` from `migrations/0008_certainty.sql`, `contest` from `migrations/0009_one_kind_of_claim.sql`). Schema `shared/schema.ts`. Seat rows: `board` (`src/lib/build-tracker.ts`), `rolesInEffect` and `upcomingBySeat` (`src/lib/build-tracker.ts`), `roleIn` (`src/lib/build-tracker.ts`), `claimsOn` (`src/lib/build-tracker.ts`), `rosterOf` (`src/lib/build-tracker.ts`). Writes: `newRole`, `roleInserts`, `roleEdits`, `endRole` (`src/lib/role-form.ts`), the form `src/components/RoleForm.tsx`, ending and deleting `src/routes/_editor.editors.roles.$roleId.tsx`, the page for a new role `src/routes/_editor.editors.roles.new.tsx`, defaults for someone running `nextTermStart` and `runningFor` (`src/lib/role-form.ts`). The delete guard: `roleDependents` (`src/lib/role-form.ts`).

**States.**
- Stored per role: `certainty` (certain, likely, possible), `contest` (primary, general, runoff, recount, or null), `affiliation`, the two dates.
- Derived per role: its stage (section 1).
- Derived per seat on the viewed day (`src/lib/build-tracker.ts`): `incumbent` is the first in-effect role, surest first, whose certainty is not `possible`; `alternates` are the other in-effect roles; `upcoming` are roles ahead. The question page then splits seats into held (`src/routes/q.$slug.index.tsx`), undecided (no incumbent, some alternates) and vacant (neither).
- Derived per role, for deleting: whether anything depends on it (`roleDependents`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → role | "Add the role", reached from a seat's page, a person's page, or "Add someone running" on a question's page (`src/routes/q.$slug.index.tsx`). The person is someone on file or is added in the same commit (`src/lib/role-form.ts`). | editor | sync room (editor role). Database: the seat and the person must exist (`migrations/0001_init.sql`), and `certainty` and `contest` must be one of their values (CHECKs in 0008 and 0009). Every other field check is in the browser (`roleProblems`, `src/lib/role-form.ts`). |
| change certainty, contest, dates, affiliation | role form | editor | same |
| open-ended → ended | "End the role" writes `ends_on`, the site's day by default (`src/routes/_editor.editors.roles.$roleId.tsx`) | editor | same; the date is not compared with the start |
| ended → open-ended | clear the end date in the form | editor | same |
| role → deleted | "Delete this role", offered only when `roleDependents` finds nothing | editor | sync room only. The guard is computed in the browser. No table has a foreign key to `roles`, so the database never refuses. |
| ahead → in effect → ended | time | nobody | derived |
| role written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- A certain claim names no contest. Browser only (`src/lib/role-form.ts`). The CHECK constraints allow any pair.
- At most one certain or likely holder of a seat on a day. Not enforced anywhere for roles made on the site. The role form shows who holds the seat (`src/components/RoleForm.tsx`) and does not stop or warn. A seed test checks the seeded data only (`scripts/migrations.test.ts`). With two, the first in sort order is the incumbent and the other is listed after "or", as someone who may hold the seat (`src/routes/q.$slug.index.tsx`).
- A person has at most one seat in a body at a time. Not enforced. `roleIn` takes the first match, surest first. A seed test checks the seeded data only (`scripts/migrations.test.ts`).
- A role's seat and person never change. The form does not offer it (`EDITABLE`, `src/lib/role-form.ts`); the sync room would accept it from an editor.
- A role can be deleted only when its person keeps another role in the same body, or has nothing in that body for a page to show: readings, proposal items, mentions, set positions, asks by name, offices of that body, comments (`src/lib/role-form.ts`). Browser only.

**Gaps.**
- A new holder does not end the old one. Succession is two separate writes, "End the role" on one page and "Add the role" on another, with nothing tying them. Between them, or if the first is forgotten, the seat has two certain holders. Confirmed that no code path ends one role when another is added.
- Nothing settles a claim when its contest is over. A `possible` or `likely` claim that reaches its start day becomes an alternate on today's board ("may hold the seat, general election pending", `src/lib/position.ts`) and stays there until an editor ends it or makes it certain. No page lists claims that are in effect and not certain. Confirmed from `inEffect` and `board`.
- Deleting a role through any path but the page skips the dependents check. A person's page under a question is reached through a role (`src/routes/q.$slug.$decider.tsx`), so their record, comments and set position become unreachable, though the rows stay. Confirmed that the guard is browser-only.
- The dependents check reads proposal items, mentions and comments as loaded at that moment (`src/routes/_editor.editors.roles.$roleId.tsx`). A proposal arriving between the check and the click is not seen. Suspected.
- `roleDependents` counts offices of the role's body only (`src/lib/role-form.ts`). Someone whose only tie to the body is this role and who holds an office at large can have the role deleted, after which the ask put to that office no longer reaches them in this body (`keyPerson`, section 3). Confirmed by reading; not run.
- `runningFor` uses the site's day to choose the next term's start (`src/routes/_editor.editors.roles.new.tsx`). With neither a seat election day nor a body's next term ahead, the claim has no start and is in effect at once as a possible holder; the form's hint says so (`src/routes/_editor.editors.roles.new.tsx`).

**Interactions.** Seat rows carry each person's standing (13) and footing (14). The roster for a question (who can be read on it) is everyone with any role, past or future, on a seat the question is put to (`src/lib/build-tracker.ts`); the news search has its own SQL for this (section 3). Office holders appear in a body only through a role there (section 3). A role points at a person (2a) and a seat (2b), and a seat with any role cannot be removed.

## 2a. Person: the row a claim or a holding points at

Governs the people who can hold a seat or an office. These are `deciders`, not accounts (section 24).

**Where.** `deciders` (`migrations/0001_init.sql`), schema `shared/schema.ts`. `src/lib/person-form.ts`, `src/components/PersonForm.tsx` (`PersonForm`, `HolderSection`), pages `src/routes/_editor.editors.people.new.tsx` and `src/routes/_editor.editors.people.$slug.tsx`, the box to find someone on `/editors/people` (`src/routes/_editor.editors.people.index.tsx`), which matches as the person picker does (`src/lib/person-search.ts`). A person is also made in the same commit as a new role (`src/lib/role-form.ts`) or a new holding (`src/lib/office-form.ts`).

**States.** Stored: `name`, `sort_name`, `other_names` (a JSON array of strings, `migrations/0027_other_names.sql`), `url`, `slug`, `external_id`. Derived: whether they have any role. Someone with no role is on no question's board, is on no roster, and cannot be proposed about (`isPutTo` needs a claim, `src/lib/build-tracker.ts`); their `/p/$slug` page still opens.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → person | "Add the person", or "Someone new" in the role or holding form | editor | sync room (editor role). The slug is chosen in the browser from the people it has loaded (`src/lib/person-form.ts`); the database's `UNIQUE` on `slug` refuses a clash the browser missed, and the whole commit fails with it. |
| change name, sort name, other names, link | person form | editor | sync room; field checks in the browser (`personProblems`, `src/lib/person-form.ts`) |
| person → deleted | no page does this (a search of `src/` finds no delete on `deciders`) | — | the sync room would accept an editor's delete; the database refuses while a role, holding, ask by name, act, set position, proposal item or mention points at the person |
| person written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- The slug never changes: it is the page address. The form does not offer it (`src/lib/person-form.ts`); the sync room would accept a change.
- `external_id` is the seed's link to an outside roster and is null for anyone added on the site (`src/lib/person-form.ts`).
- One row per real person. Not enforced. Two people may share a name, and the picker tells them apart by slug (`personChoices`, `src/lib/role-form.ts`). Nothing merges two rows for one person, and nothing removes one.
- The link is an http(s) address. Browser only.
- `other_names` is a JSON array. Enforced by a CHECK (`migrations/0027_other_names.sql`). That each element is a string, that there are at most ten, and that none repeats the name are browser only (`src/lib/person-form.ts`); the news search drops elements that are not strings when it reads the roster (`worker/news.ts`).

**Gaps.**
- A person added by mistake, or twice, stays. There is no delete and no merge. Once a role or an act points at the duplicate, the record is split between two pages. Confirmed that no page deletes or merges.
- The seed does not match a person made on the site to its own row for the same person (section 2d).

**Interactions.** Roles (2), holdings (3), asks by name (7), acts (8) and proposals (16, 17) point at a person.

## 2b. Seat

Governs the seats of a body: what exists to be held, which chart it is drawn in, and whether it counts toward a majority.

**Where.** `seats` (`migrations/0001_init.sql`), schema `shared/schema.ts`. `src/lib/seat-form.ts`, `src/components/SeatForm.tsx` (`SeatsForm` adds many, `SeatForm` edits one), pages `src/routes/_editor.editors.bodies.$slug.seats.new.tsx` and `src/routes/_editor.editors.seats.$seatId.tsx`, the list on the body's page (`src/routes/_editor.editors.bodies.$slug.index.tsx`). Drawn by `src/components/Hemicycle.tsx`.

**States.** Stored: `body_id`, `chamber`, `region`, `label`, `is_voting`, `next_election_on`. Derived: held, undecided or vacant on the viewed day (section 2); whether it has ever had a claim (`seatClaims`, `src/lib/seat-form.ts`, over every role, ended ones included); whether it is drawn (`is_voting`, `src/components/Hemicycle.tsx`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → seats | "Add the seats": one seat per line, up to 500, sharing a chamber, a vote and an election day. One commit. | editor | sync room (editor role). Database: the body must exist. Field checks in the browser (`seatsProblems`, `src/lib/seat-form.ts`). |
| change label, region, chamber, vote, election day | seat form | editor | same (`seatProblems`, `src/lib/seat-form.ts`) |
| chamber renamed | the body's chamber rename (section 2c) | editor | same |
| seat → removed | "Remove this seat", offered only when no role names the seat (`src/routes/_editor.editors.seats.$seatId.tsx`) | editor | browser, and the database: `roles.seat_id` references `seats` (`migrations/0001_init.sql`), so a delete of a seat with a role fails. That D1 enforces foreign keys is **not verified** here; the repository's migration test is built on it (`scripts/migrations.test.ts`) and `worker/tracker.ts` handles the failure. |
| seat written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- A seat's body never changes. The form does not offer it (`src/lib/seat-form.ts`); the sync room would accept it.
- A seat that has had a claim stays on file. Browser and database, as above.
- Labels are distinct within a body. Not enforced. The bulk form does not compare lines with each other or with seats on file. Links that find a seat on a question's page search by label (`src/routes/_editor.editors.roles.new.tsx`).
- A seat's chamber is one of its body's chambers. There is no such list: a chamber is whatever name a seat carries (section 2c). Typing a name no seat has makes a chamber, with a chart of its own (`src/components/SeatForm.tsx`).
- The majority line depends only on how many voting seats the chamber has and on the question's own threshold, never on how many are held. The question's page counts every voting seat, vacant and undecided ones included, and gives the count to `Hemicycle` (`votingSeats`). Only held seats are drawn, and the chart says how many are not. When fewer are held than are needed, the chart says so and draws no line. Held by construction, and tested in `test/e2e/bodies.spec.ts`.
- `next_election_on` is a date. Browser only. It is read only while it is ahead of the site's day (`nextTermStart`, `src/lib/role-form.ts`).

**Gaps.**
- A chamber name typed with a different spelling or case makes a second chamber and a second chart. The form lists the body's chambers as suggestions and accepts anything. Confirmed.

**Interactions.** Roles (2) hang from seats. `seats.chamber` decides which seats a question narrowed to a chamber is put to (`src/lib/build-tracker.ts`). `next_election_on` feeds a candidate's default start (2).

## 2c. Body, its next term, and its chambers

Governs the bodies questions are put to, the one future changeover each can name, and the chamber names that divide a body.

**Where.** `bodies` (`migrations/0001_init.sql`, `next_term_on` and `next_term_label` from `migrations/0005_offices_and_terms.sql`), schema `shared/schema.ts`. `src/lib/body-form.ts`, `src/components/BodyForm.tsx`, pages `src/routes/_editor.editors.bodies.index.tsx`, `_editor.editors.bodies.new.tsx`, `_editor.editors.bodies.$slug.index.tsx`. Chambers have no table: `seats.chamber`, `questions.chamber` and `offices.chamber` hold a name, matched by equality. `chambersIn` reads a body's chambers from its seats (`src/lib/role-form.ts`); `chamberUse`, `renameProblems` and `renameChamber` (`src/lib/seat-form.ts`) read and rewrite all three; the rename form is `src/routes/_editor.editors.bodies.$slug.index.tsx`.

**States.**
- Stored per body: `name`, `slug`, `jurisdiction`, `description`, `sort`, `is_demo`, `next_term_on`, `next_term_label`.
- Derived per body: whether anything hangs from it (`bodyDependents`, `src/lib/body-form.ts`); whether its next term is still ahead of the site's day, which is when pages offer the next-term view (section 4).
- Stored per party of a body: the colour an editor chose (`party_colors`, `migrations/0036_party_colors.sql`), as no row or one row. An editor adds, changes or removes it on the body's page (`partyColorWrites`, `src/lib/parties.ts`); with no row, `bodyParties` gives the party a colour by its rank. The database refuses text that is not `#rrggbb`. A row outlives the last role with that party name and stays listed until it is removed; while it exists the body cannot be removed.
- Derived per chamber: it exists while a seat, a question listed under the body, or an office of the body names it.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → body | "Add the body". Random id, slug from the name, never `new` (`src/lib/body-form.ts`), `is_demo` false. | editor | sync room (editor role). The database's `UNIQUE` on `slug` refuses a clash the browser missed. Field checks in the browser (`bodyProblems`, `src/lib/body-form.ts`). |
| change name, jurisdiction, description, order | body form | editor | same |
| no next term ↔ next term named | set or clear "Starts on" and "Called" | editor | browser: a name needs a day (`src/lib/body-form.ts`) |
| next term ahead → next term passed | the site's day reaches `next_term_on` | nobody | derived (`src/components/QuestionHeader.tsx`, `src/lib/role-form.ts`). The column keeps the passed date. |
| body → removed | "Remove this body", offered only with no seats, no questions listed under it, no questions put to it from another body, and no offices | editor | browser, and the database: `seats`, `questions`, `question_bodies` and `offices` each reference `bodies` (`migrations/0001_init.sql`, `migrations/0006_shared_questions_and_roles_at_large.sql`). D1's enforcement **not verified**, as in 2b. |
| chamber renamed | "Rename the chamber": one update per seat, question and office of this body that names it, in one commit (`src/lib/seat-form.ts`) | editor | sync room only, row by row |
| two chambers → one | rename onto a name the body already has, after a confirm (`src/routes/_editor.editors.bodies.$slug.index.tsx`) | editor | same. Not reversible: nothing records which seats were in which. |
| chamber appears | a seat is saved with a name no seat has (section 2b) | editor | none |
| body written or replaced | a seed run (section 2d); `is_demo` is set only there, and `seed/remove-demo.sql` removes demo bodies | owner, by SQL | database constraints only |

**Invariants.**
- The slug and `is_demo` never change on the site (`src/lib/body-form.ts`). The sync room would accept a change.
- A question's chamber is a chamber of every body it is put to. **Not enforced, and not always possible.** A question put to two bodies carries one chamber name, compared with each body's seats (`src/lib/build-tracker.ts`). The rename leaves a question listed under another body alone, and changes a question listed here that is also put elsewhere (`src/lib/seat-form.ts`); the page says which (`src/routes/_editor.editors.bodies.$slug.index.tsx`).
- An office's chamber is a chamber of its body. Browser only (`src/lib/office-form.ts`). Nothing but lists reads it.
- `next_term_on` is ahead of today. **Not checked.** A past day is stored and never offered.

**Gaps.**
- A chamber is a string repeated on three tables, with no row of its own. Renaming is a rewrite of every row that carries it, built from the rows the editor's browser holds. A seat another editor saves under the old name while the rename is in flight keeps the old name, and the old chamber then still exists with one seat. Suspected.
- The rename is one POST. party-db 0.2.0 refuses a POST of more than 1,000 operations (`node_modules/party-db/src/server/core.ts`), so a chamber named on more than 1,000 seats, questions and offices together cannot be renamed; nothing in `renameChamber` splits the write or says so. Suspected: the limit was read, the refusal was not run.
- A body names one next term. When that day passes, the seeded roles change over by their own dates, and nothing prompts for the term after: the toggle goes away, "someone running" falls back to no start date, and the body's description keeps whatever it said. Confirmed by reading.

**Interactions.** Seats (2b), offices (3a) and questions (5 to 7) hang from a body. `next_term_on` is the day behind the next-term view (4) and a candidate's default start (2). The news search skips demo bodies (`worker/news.ts`).

## 2d. Where a row came from: the seed or the site

Governs which rows a seed run writes over. Bodies, seats, people, roles, offices, holdings, questions and their links arrive two ways, and the two writers share the tables.

**Where.** `scripts/build-seed.ts` turns `seed/data/*.json` into `seed/out/seed.sql` and one file per data set; `pnpm db:seed` and `pnpm db:seed:preview` run it with `wrangler d1 execute` (`package.json`). `seed/remove-demo.sql`. The rule is described in `README.md` and tested in `scripts/migrations.test.ts`. On the site, every `new…` function takes a random UUID: `newBody` (`src/lib/body-form.ts`), `newSeats` (`src/lib/seat-form.ts`), `newPerson` (`src/lib/person-form.ts`), `newRole` (`src/lib/role-form.ts`), `newOffice` (`src/lib/office-form.ts`), `holdingInserts` (`src/lib/office-form.ts`).

**States.** Not stored. A row is the seed's if its id has the seed's shape (`us-congress:CA-12`, a Bioguide id, `elect-<slug>`, `<office>:<person>`), and the site's if its id is a UUID. No column says which, and nothing reads the difference except the seed's own SQL.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → seeded row | a seed run: `INSERT OR REPLACE` by id (`scripts/build-seed.ts`) | owner, by SQL | database constraints |
| seeded row edited on the site | any editor form | editor | sync room |
| edited seeded row → as the data file has it | the next run of that data set replaces the whole row. Kept: a body's next term, when the asks file is run alone (`scripts/build-seed.ts`); a person an editor added to a seeded ask. | owner | none; the README lists what is lost |
| site row replaced by a seeded row | the seed inserts a body, question or person whose slug a site row has: `OR REPLACE` deletes the site row, or the run stops on a foreign key if anything points at it | owner | database |
| seeded row no longer in the data file | nothing. The seed has one `DELETE`, for its own `question_deciders` rows (`scripts/build-seed.ts`). | — | — |
| demo rows → removed | `seed/remove-demo.sql` | owner | database |

**Invariants.**
- A seed run never touches a row made on the site, apart from the slug clash above. Holds because the id shapes do not overlap. Tested (`scripts/migrations.test.ts`).
- A seed run writes past the sync log (`scripts/build-seed.ts`). Open pages do not show the rows until they reload, and the Worker's kept record does not see them until the next logged write (`worker/record.ts`, section 30).

**Gaps.**
- A role the data file stops listing stays, open-ended. When a refreshed roster drops a member and lists a successor in the same seat, the seat has two certain holders, the case section 2 has no guard for. The seed tests load a fresh database, so they do not meet it. Confirmed that the seed emits nothing to end or remove such a role; the outcome depends on the data and was not run.
- An editor's change to a seeded row lasts until that data set is seeded again: a seeded holding an editor ended comes back in effect, beside the successor the editor added (`scripts/migrations.test.ts` tests exactly this). Confirmed.
- A person added on the site and later listed by a data file is two people, or stops the run on the slug (`README.md`). Nothing merges them (2a).

**Interactions.** Every section in this part has the seed as a second writer. The Worker's kept record (30) and the sync log (28) do not see seed writes.

## 3. Office holding, and who an ask is put to

Governs who holds each key office on a day, and so who an ask of that office is put to.

**Where.** `office_holders` (`migrations/0005_offices_and_terms.sql`, `source_id` from `migrations/0006_shared_questions_and_roles_at_large.sql`, `certainty` from `migrations/0008_certainty.sql`), schema `shared/schema.ts`. `question_offices` (`migrations/0005_offices_and_terms.sql`), `question_deciders` (`migrations/0004_evidence_model.sql`). Writes: `src/lib/office-form.ts` (`holdingProblems`, `sourceFor`, `holdingSource`, `holdingInserts`, `holdingEdits`, `endHolding`), `HoldingForm` (`src/components/OfficeForm.tsx`), pages `src/routes/_editor.editors.offices.$officeId.holders.new.tsx` and `src/routes/_editor.editors.holdings.$holdingId.tsx`. Readers: `sittingByOffice` (`src/lib/build-tracker.ts`), `sittingFor`, `appliesTo`, `tenuresOn`, `isPutTo`, `tenuresHeldBy`, `keyPerson` and `peopleOf`, `questionsOf`. The rule again in SQL: which asks are put to which people, for the article reader (`worker/reader.ts`), and who the news search looks for (`roster`, `worker/news.ts`). Who holds an office is also worked out in two lists for editors: `OfficeList` (`src/components/OfficeForm.tsx`) and the question form (`src/components/QuestionForm.tsx`).

**States.** Stored: the holding's dates, certainty and source. Derived: its stage; "sitting" (in effect on the viewed day); whether an ask applies to a person today (named in `question_deciders`, or sitting in an office in `question_offices`); whether an ask is theirs at all (`isPutTo`: a claim on a seat it is put to, and named, sitting, or a holder at any time).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → holding | "Add the holding", from the office's page. The person is someone on file or added in the same commit; a source address is matched to a source on file or added in the same commit (`src/lib/office-form.ts`). | editor | sync room (editor role). Database: the office, the person and the source must exist; `certainty` is one of three. Dates and the address are checked in the browser (`holdingProblems`, `src/lib/office-form.ts`). |
| change dates, certainty, source | holding form | editor | same |
| open-ended → ended | "End the holding" writes `ends_on`, the site's day by default | editor | same; not compared with the start |
| ended → open-ended | clear the end date in the form | editor | same |
| holding → deleted | no page does this (a search of `src/` finds no delete on `office_holders`) | — | the sync room would accept an editor's delete; no table references a holding |
| ahead → sitting → ended | time | nobody | derived |
| ask put to an office or a person, or no longer | the question form writes `question_offices` and `question_deciders` (`src/lib/question-form.ts`) | editor | sync room; `UNIQUE` on each pair |
| holding written or replaced | a seed run (`scripts/build-seed.ts`, section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- A holding's office and person never change. The form does not offer it (`src/lib/office-form.ts`); the sync room would accept it.
- One holder of an office on a day. Not enforced. Every in-effect holder is listed as asked, `possible` ones included, each with a certainty tag (`src/lib/build-tracker.ts`). Adding a holder does not end the one before.
- An office holder has a seat in the body the ask is viewed through. **Not enforced, and relied on**: `keyPerson` returns nothing for a holder with no role in that body (`src/lib/build-tracker.ts`), and `isPutTo` is false for them. The holding form offers every person on file and can add a new one with no seat (`src/components/OfficeForm.tsx`).
- A person's record on an ask stays theirs outside their tenure (`src/lib/build-tracker.ts`).
- A holding's source is a row in `sources`, one per address (`sourceFor` goes through `sourceAddress`). A source with no address is kept while the field is empty (`src/lib/office-form.ts`).

**Gaps.**
- A holder with no seat is invisible as asked. The office's page lists them as its holder and the ask's page says "Nobody holds the role this is asked of" (`src/routes/q.$slug.index.tsx`). An at-large office is where this is most likely: its holder may sit in no body at all. Confirmed by reading `HoldingForm` and `keyPerson`.
- A holding cannot be removed, and every holding counts, whatever its dates. One entered for the wrong person can only be given an end date. It still makes the ask theirs for `isPutTo`, so proposals about them on the ask are taken (`worker/tracker.ts`), the news search looks for them (`worker/news.ts`), and their page for the ask opens (`src/routes/q.$slug.$decider.tsx`). It also stops the office being removed (3a) and counts against deleting their role (2). Confirmed.
- Succession is two writes, as for seats: nothing ends the sitting holder when the next is added, and an ask is then put to both. Confirmed.
- Three lists answer "who holds this office" by three rules: the tracker (viewed day, every certainty), `OfficeList` (viewed day, certain and likely only, else "Vacant"), the question form (the site's today, every certainty). An office with only a possible holder reads "Vacant" to an editor while the ask is put to that holder. Confirmed.
- The news search's `roster` is a second copy of `isPutTo` in SQL, and differs: it does not narrow to the question's chamber, which `claimsOn` does (`src/lib/build-tracker.ts`). For a question narrowed to one chamber the search looks for members of the other; a proposal about one is then refused (`worker/tracker.ts`) and, coming from the search or the model, dropped without a message (`worker/tracker.ts`). Confirmed that the SQL has no chamber test; what a run spends on such people was not traced.
- An ask whose office has nobody sitting on the viewed day is put to nobody; the page says so. A proposal on that ask is still taken for anyone who has held or will hold the office. A new review written through the sync room is held to the same (section 10).

**Interactions.** Decides `isAsk` (section 7) and who evidence is taken about (16, 17). Time-shifted by section 4. A holding's source is a row of section 18 that no proposal made.

## 3a. Office

Governs the key roles that asks are put to. An office outlives its holders.

**Where.** `offices` (`migrations/0006_shared_questions_and_roles_at_large.sql`, which rebuilt the table of 0005 so `body_id` may be null), schema `shared/schema.ts`. `src/lib/office-form.ts`, `OfficeForm` and `OfficeList` (`src/components/OfficeForm.tsx`), pages `src/routes/_editor.editors.offices.new.tsx` and `src/routes/_editor.editors.offices.$officeId.index.tsx`, listed on a body's page (`src/routes/_editor.editors.bodies.$slug.index.tsx`) and, for those held at large, on the bodies page (`src/routes/_editor.editors.bodies.index.tsx`).

**States.** Stored: `body_id` (null is held at large), `chamber`, `label`, `sort`. Derived: who sits in it on the viewed day (section 3); whether anything hangs from it (`officeDependents`, `src/lib/office-form.ts`: any holding, of any date, or any ask).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → office | "Add the office", in the body named by `?in=`, or at large without it (`src/routes/_editor.editors.offices.new.tsx`) | editor | sync room (editor role). Database: the body, if any, must exist. Field checks in the browser (`officeProblems`, `src/lib/office-form.ts`). |
| change name, chamber, order | office form | editor | same |
| chamber renamed | the body's chamber rename (section 2c) | editor | same |
| office → removed | "Remove this office", offered only with no holding and no ask | editor | browser, and the database: `office_holders` and `question_offices` reference `offices` (`migrations/0005_offices_and_terms.sql`). D1's enforcement **not verified**, as in 2b. |
| office written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- An office's body never changes, and an office at large has no chamber (`src/lib/office-form.ts`). The sync room would accept either.
- An office's chamber is one its body has, or the one it already carries (`src/components/OfficeForm.tsx`). Browser only.

**Gaps.**
- An office that has ever had a holding cannot be removed, because a holding cannot be (section 3). Confirmed.

**Interactions.** Holdings and asks hang from it (3). An office at large shows with its holder in every body they sit in (`tenuresHeldBy`, `src/lib/build-tracker.ts`).

## 4. The viewed day (`as`) and the next-term view

Governs which day every dated row and closing date is evaluated on in the browser.

**Where.** The `as` search parameter (`src/routes/__root.tsx`), `TrackerProvider` (`src/lib/tracker.tsx`, the day at `src/lib/tracker.tsx`), `today` (`src/lib/tracker.tsx`), `TermToggle` (`src/components/QuestionHeader.tsx`, on a question's header at and once per body on a person's page, `src/routes/p.$slug.tsx`), the banner `ViewedDay` (`src/routes/__root.tsx`, shown at `src/routes/__root.tsx`). `bodies.next_term_on` and `next_term_label` (section 2c).

**States.** Not stored. Two views: today (no `as`), or a named day. There is one `as` for the whole site, so it applies to every body at once. "Next term" is offered for a body only while its `next_term_on` is after the site's day (`src/components/QuestionHeader.tsx`), and its button reads as pressed whenever the viewed day is on or after that day.

**Transitions.** Any reader presses "Now" or the next-term button, follows a link that carries `as`, or types one. `as` is kept on every link by `retainSearchParams` (`src/routes/__root.tsx`), including links into editor pages. "Back to today" on the banner clears it.

**What follows the viewed day.** Sections 1, 2, 3 and 5; a commitment's lapse (section 8); footing's clock (section 14, `src/lib/build-tracker.ts`). The editor pages too, apart from the review queue: a seat's or office's "Held by" and "Vacant", and the words beside each claim, are worked out on the viewed day.

**What does not.** Acts are not filtered by the viewed day, so a past day still counts acts dated after it. The banner says only seats, key roles and closing dates follow the day (`src/routes/__root.tsx`). The Worker never sees `as`: the MCP tools, the feed and the news search always use today (section 4a).

**Invariants.**
- `as` is a day that exists. `isCalendarDay` (`shared/schema.ts`) checks it as the address is read (`src/routes/__root.tsx`), and any other value is dropped, so the page shows today. Tested in `shared/site-day.test.ts` and `test/e2e/viewed-day.spec.ts`.
- The review queue is always worked through as of today. The root ignores `as` while `/news/review`, `/news/review/other` or `/q/<slug>/review` is open: the tracker is built for today and the banner is not shown. `as` stays in the address, so links out of the queue return to the viewed day. Tested in `test/e2e/viewed-day.spec.ts`.

**Gaps.**
- The provider reads `today()` when it renders. A tab left open across the site's midnight keeps yesterday until something re-renders the provider. Suspected.
- Some places use today beside values computed on the viewed day: the question form's list of an office's holders (`src/components/QuestionForm.tsx`), the label of the reopen button (`src/components/Asks.tsx`, beside `src/components/Asks.tsx`), and whether the next-term view is offered (`src/components/QuestionHeader.tsx`).

**Interactions.** A time-shifted view of sections 1, 2, 3, 5, 8, 13 and 14. It is not a second set of machines. "Today" is section 4a.

## 4a. The site's day, its time zone and its date style

Governs what "today" is everywhere, in every browser and in the Worker, and how a date is written. The date style is at the end of this section.

**Where.** The `site` table, one row (`migrations/0026_site_time_zone.sql`). `SITE_ID`, `DEFAULT_TIME_ZONE`, `isTimeZone`, `siteSchema`, `dayIn` (`shared/schema.ts`), `siteCollection` (`shared/schema.ts`). Browser: the zone is read in `TrackerProvider` and kept in a module variable that `today()` reads (`src/lib/tracker.tsx`); the setting is `SiteTimeZone` on `/editors/site` (`src/routes/_editor.editors.site.tsx`). Worker: `siteSettings` and `siteDay` (`worker/record.ts`), `currentTracker` (`worker/record.ts`). Tests of `dayIn`: `shared/site-day.test.ts`.

**States.** Stored: `time_zone`, an IANA name, `UTC` to start with. Derived: today, the calendar day at this moment in that zone. A zone the runtime does not know reads as UTC, separately in each runtime (`shared/schema.ts`, `worker/record.ts`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| zone A → zone B | the select on `/editors/site` | editor | sync room (editor role, update only: no rule lets anyone add or remove a row, and the table's CHECK allows only the id `site`). That the value is a zone is checked in the editor's browser, by the list it offers and by `siteSchema`; the Worker does not check what is written (`worker/record.ts`). |
| today → tomorrow | midnight in the zone | nobody | derived wherever it is asked for |

**What today decides.** Every stage in sections 1 to 3 when no `as` is set; whether a question is open (5); the dates forms start with (ending a role or holding, closing a question); a candidate's default start; which hot questions the news search takes (`worker/news.ts`); the day the Worker's kept record is built on (`worker/record.ts`).

**Invariants.**
- One row. Database.
- The browser and the Worker agree on the zone. Holds while both runtimes know the name. Not enforced: the select lists the zones the editor's browser knows (`src/routes/_editor.editors.site.tsx`), and a name the Worker's runtime does not know would read as UTC there and as itself in browsers. Suspected; which names differ between runtimes was not checked.
- A zone can be chosen only once the `site` row has arrived in the browser: `/editors/site` shows the setting when the tracker is ready (`src/routes/_editor.editors.site.tsx`), because an update to a row that is not there throws and saves nothing. Tested (`test/e2e/editors.spec.ts`).

**Gaps.**
- Changing the zone moves today at that moment, by up to a day in either direction, for everyone. Roles and holdings that started or ended on the boundary change stage, and a question whose closing day is the boundary opens or closes. Nothing warns. Confirmed from `dayIn`; this is the setting's purpose, and the page says what it decides (`src/routes/_editor.editors.site.tsx`).
- The browser and the Worker take today at different moments: the scheduled news search from the cron's scheduled time (`worker/index.ts`, `worker/news.ts`), one an editor starts from the time of the request, MCP on each call through the kept record (`worker/mcp.ts`), the Atom feed when it is built and then cached for five minutes (`worker/feed.ts`).
- A change of zone made outside the sync room, by SQL, is not seen by the Worker's kept record until the next logged write, since the zone is kept with it (`worker/record.ts`). Confirmed by reading.
- Times the database stamps are UTC and are shown by their UTC day (`formatDate`, `shared/dates.ts`), while "last seen" on `/editors/accounts` uses the site's zone (`src/routes/_editor.editors.accounts.index.tsx`). Near midnight the two calendars differ by a day.

**Interactions.** Supplies the day to section 4 when no `as` is set, and to the Worker's record (30), the news search (20) and the feed (23).

---

# Part B. Questions

### The site's date style

**Where.** `site.date_style` (`migrations/0033_site_date_style.sql`, default changed in `migrations/0037_day_first_dates.sql`). `DATE_STYLES`, `DEFAULT_DATE_STYLE`, `dateStyleOf` (`shared/schema.ts`, beside `siteSchema`). `datesIn(style)` in `shared/dates.ts` writes and reads every date. Browser: `useDates` (`src/lib/tracker.tsx`), the field `DayInput` (`src/components/DayInput.tsx`), the setting `SiteDateStyle` on `/editors/site` (`src/routes/_editor.editors.site.tsx`). Worker: `siteSettings` (`worker/record.ts`), for the Atom feed's text (`worker/atom.ts`) and the month in a news search (`worker/news.ts`). Tests: `shared/dates.test.ts`, `test/worker/dates.test.ts`, `test/e2e/dates.spec.ts`.

**States.** Stored: `day_first` (31-08-2025, 31 Aug 2025), `month_first` (08/31/2025, Aug 31, 2025), `year_first` (2025-08-31, 2025 Aug 31). It starts as `day_first`. Any other value reads as `day_first`, in each runtime, through `dateStyleOf`.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| style A → style B | the select on `/editors/site` | editor | sync room, as for the zone. That the value is a known style is checked only in the editor's browser. |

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

Governs whether a question is open on a day. Closing stops the scheduled news search and changes where the question is listed and how commitments on it are read. It does not stop evidence: a closed question takes proposals and reviews as an open one does (`shared/schema.ts`).

**Where.** `questions.status`, `closed_on`, `closed_note` (`migrations/0004_evidence_model.sql`), schema `shared/schema.ts`. The rule is `isOpenOn` (`shared/schema.ts`).

- Writes: `CloseQuestion` (`src/components/Asks.tsx`), which is shown on the edit page of any question (`src/routes/_editor.q.$slug.edit.tsx`), on the board of a question or measure and on an ask's page (`EditorTools`, `src/routes/q.$slug.index.tsx`), and on a person's page for an ask (`src/routes/q.$slug.$decider.tsx`). A new measure's "Closes on" (`src/lib/question-form.ts`, `src/lib/question-form.ts`; the field at `src/components/QuestionForm.tsx`). The seed, which writes all three columns for every question it holds (`scripts/build-seed.ts`; closed rows at `scripts/build-seed.ts` and from the data files at `scripts/build-seed.ts`, `scripts/build-seed.ts`).
- Readers in the tracker: `isOpen` (`src/lib/build-tracker.ts`), `byOpenThenSort`, which puts open asks before closed ones (`src/lib/build-tracker.ts`, `src/lib/build-tracker.ts`), `entryOf` (`src/lib/build-tracker.ts`), and `questionsOf`, with `closedBeforeThem` (`src/lib/build-tracker.ts`, `src/lib/build-tracker.ts`).
- Readers in pages: `AskStatus` and `ClosedNote` (`src/components/Asks.tsx`, `src/components/Asks.tsx`), the dimmed card of a closed ask (`src/components/Asks.tsx`), the "closed" tag on the edit page's list of sub-questions (`src/routes/_editor.q.$slug.edit.tsx`), the home page's "Open questions" (`src/routes/index.tsx`), the default "To" day of a past-coverage search (`src/routes/_editor.q.$slug.past.tsx`), and the list on `/editors/questions`, which prints the stored `status` (`src/routes/_editor.editors.questions.tsx`).
- Readers in the Worker: MCP `list_questions` (`worker/mcp.ts`, `worker/mcp.ts`). The same rule in SQL, three times: `worker/news.ts`, `worker/reader.ts`, `worker/reader.ts`.

**States.**
- Stored: `status` in open, resolved, lapsed (CHECK at `migrations/0004_evidence_model.sql`); `closed_on`; `closed_note`.
- Derived on a day: open if `status = 'open'`, or if `closed_on` is set and after the day. So there are four effective states: open; open with a closing date ahead; closed as resolved; closed as lapsed.
- The day differs by reader. A page uses the viewed day (section 4). The reopen button's label uses today on the site's calendar (`src/components/Asks.tsx`). The Worker uses today on the site's calendar: the MCP tools through `currentTracker` (`worker/record.ts`), the news search (`worker/news.ts`), the reader's context (`worker/news.ts`, `worker/news.ts`).
- `decides_on` (`migrations/0012_review_model.sql`, `shared/schema.ts`) is a fourth date on the row, the day a decision is expected. The question form edits it and the review card prints it (`src/components/review/ReviewEntry.tsx`). No rule reads it and its passing changes nothing.

What each effective state does:

| | Open, or closing ahead | Closed |
| --- | --- | --- |
| Proposals and reviews | taken | taken (`evidenceRefusal`, `src/lib/evidence.ts`, does not read `status`) |
| Scheduled news search, if in the news (section 6) | searched | not searched (`worker/news.ts`) |
| Past-coverage search | allowed | allowed (`worker/news.ts`) |
| MCP `list_questions` | listed | left out; a closed top-level question is left out with everything under it (`worker/mcp.ts`) |
| A person's page | under "Questions" | under "Past questions", or not at all if it closed on or before the day their role started (`src/lib/build-tracker.ts`) |
| Review card, "Related proposals" | offered | offered (`src/lib/review-form.ts`) |
| The home page's "Open questions" | listed | left out; counted in "Browse all", which leads to a page that lists it (`src/routes/index.tsx`) |
| As a sub-question or linked question in the reader's context | given to the model | given only for past coverage (`worker/reader.ts`, `worker/reader.ts`) |
| A commitment read through it on its parent | holds | lapsed as "closed" (`src/lib/build-tracker.ts`) |
| A commitment on its own record | withdrawal read on the viewed day | withdrawal read on the closing day (`src/lib/build-tracker.ts`) |

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| open → resolved or lapsed, with a date | "Close this question/measure/ask" | editor | sync room. The date is required by the input's `required` attribute only (`src/components/Asks.tsx`). Any day is accepted, past or ahead. |
| new measure → lapsed with a date | "Closes on" when a measure is made | editor | sync room. The form checks that it is a date (`src/lib/question-form.ts`), not that it lies ahead, so a measure can be made already closed. |
| closed, or closing ahead → open | "Reopen" / "Remove the closing date" clears all three fields (`src/components/Asks.tsx`) | editor | sync room |
| closing ahead → closed | time, at midnight on the site's calendar | nobody | derived |
| any → what the seed file holds | running a seed file | whoever runs it | none; the write does not go through the sync room (section 30) |

There is no control to change a closing date or note in place: the editor reopens and closes again. Nothing checks the state being left: a close sent for a question that is already closed replaces its date and note.

**Invariants.**
- A status other than open has a `closed_on`. Not enforced by a constraint or the schema (`closed_on` is nullable in both). With a null date, `isOpenOn` reads the question as closed on every day, `entryOf` falls back to the viewed day for its lapse rules (`src/lib/build-tracker.ts`), and every commitment read through it on its parent is lapsed on every day (`src/lib/build-tracker.ts`).
- `status = 'open'` has no `closed_on`. Not enforced. `isOpenOn` ignores a date there; the past-coverage page's default "To" day reads it whatever the status (`src/routes/_editor.q.$slug.past.tsx`).
- `closed_on` is a calendar day. The schema types it as a string and the column has no check; it is compared as text. Only the day fields (`src/components/DayInput.tsx`) keep it a day.
- A closed question's commitments are read as they stood on its closing day: `entryOf` uses that day for a withdrawal and for the closing of the sub-question a reading came through (`src/lib/build-tracker.ts`). Nothing else is frozen. The standing and the footing are worked out on the viewed day from every dated act, including one dated after the closing day (`src/lib/build-tracker.ts`, `src/lib/build-tracker.ts`), which is what lets an act found late count.
- Closing writes the three columns and nothing else. No sub-question, proposal, review or link row changes. What is under the question is archived with it by a derived rule (section 6), so reopening brings each one back as it was.
- The dialog that closes a question says how many questions under it stop taking evidence, before the editor confirms (`StopsUnder`, `src/components/Asks.tsx`). Tested in `test/e2e/editors.spec.ts`.

**Gaps.**
- Closing a question writes nothing on what is under it. A measure or ask left open under a closed question is archived for as long as that question is closed (section 6), and its own `status` still says open. Its page and tab still work.
- The lists and the evidence rule disagree on a closed question. `propose` takes an item on it (`worker/tracker.ts`). MCP `list_questions`, whose description says evidence can be sent on what it lists, does not list it, so an agent finds its id only by already knowing its slug (`worker/mcp.ts`, `worker/mcp.ts`). Confirmed.
- "Resolved" with a date ahead is accepted by the dialog and shows as "Closes" until the day comes (`src/components/Asks.tsx`). The list on `/editors/questions` prints the stored status, so a measure with its closing date ahead reads "Lapsed" there while every other page treats it as open (`src/routes/_editor.editors.questions.tsx`). Confirmed.
- The label on the reopen button uses today (`src/components/Asks.tsx`); the note beside it uses the viewed day (`src/components/Asks.tsx`).
- The open rule is written four times: `isOpenOn` and three SQL copies (`worker/news.ts`, `worker/reader.ts`, `worker/reader.ts`). They agree at this commit, including on a null date, where `closed_on > ?` is not true.
- Running a seed file again restores the file's `status`, `closed_on` and `closed_note` on each question it holds, because the seed replaces whole rows (`scripts/build-seed.ts`, `scripts/build-seed.ts`). A close or reopen made on the site is lost for those rows. Confirmed for the row it writes; the seed script was not read in full.

**Interactions.** Decides a commitment's "closed" lapse on the parent (section 8). Decides the scheduled search with section 6; section 6's "takes evidence" does not read it. Time-shifted by section 4.

## 6. Question archiving, and news-search eligibility

Governs whether a question is listed, whether it takes new proposals, and which searches read articles for it.

**Where.** `questions.archived_at` (`migrations/0023_editor_roles.sql`, `shared/schema.ts`), `questions.is_hot` (`migrations/0001_init.sql`, `shared/schema.ts`).

- Writes: Archive and Unarchive on `/editors/questions` (`src/routes/_editor.editors.questions.tsx`); `is_hot` through the question form (`src/lib/question-form.ts`, `src/lib/question-form.ts`, `src/lib/question-form.ts`; the box at `src/components/QuestionForm.tsx`); the seed, which writes `archived_at` as null and `is_hot` from its file on every question it holds (`scripts/build-seed.ts`).
- The evidence rule: `takesEvidenceOn` and its refusal text (`shared/schema.ts`). Callers: `evidenceRefusal` (`src/lib/evidence.ts`), which `propose` (`worker/tracker.ts`) and the room's check of a new review (`checkReviews`, `worker/signed-writes.ts`) read; `planPastSearch` (`worker/news.ts`), the person's page (`src/routes/q.$slug.$decider.tsx`), the edit page (`src/routes/_editor.q.$slug.edit.tsx`), the past-coverage page (`src/routes/_editor.q.$slug.past.tsx`, `src/routes/_editor.q.$slug.past.tsx`).
- Lists that read the evidence rule, all through `isListed` (`src/lib/build-tracker.ts`): the home page's questions, the review card's "Related proposals", a person's questions (`questionsOf`), `nearbyStandings`, the `/news` filter's sub-questions, and MCP `list_questions` with its sub-questions. The two lists on `/editors/questions` put what is under an archived question with it, and leave what is under a closed one beside it.
- Lists that read `archived_at` directly, on top-level questions only: `questionsIn`, `questionsOf`. A body's page for editors reads it on each sub-question, so an editor still finds the ones under a closed question there.
- The rule in SQL: `takesEvidenceSql` and `openSql` (`worker/question-rules.ts`), used by the scheduled query (`worker/news.ts`) and the reader's context (`worker/reader.ts`). `planPastSearch` reads the two rows in SQL and calls `takesEvidenceOn`.
- Searches: the scheduled query (`worker/news.ts`), `planPastSearch` (`worker/news.ts`) behind `POST /api/editor/past-search` (`worker/index.ts`, `worker/index.ts`), `dryRunArticle` (`worker/news.ts`), and the sub-questions and linked questions the reader is given (`worker/reader.ts`, `worker/reader.ts`).
- Readers of `is_hot` besides the scheduled query: the home page's order (`src/routes/index.tsx`), the review queue's list of questions (`src/lib/queue-filter.ts`), the reader trial's choice of question (`src/routes/_reviewer.news.review.tsx`), the list on `/editors/questions` (`src/routes/_editor.editors.questions.tsx`).

**States.**
- Stored: archived or not. `archived_at` is a time from the editor's browser clock, or null; only whether it is null is read. In the news or not.
- Derived, listed: top-level and not archived.
- Derived, takes evidence on a day: not archived, and the question it is under neither archived nor closed on that day. A top-level question's own status is not part of it, so a closed main question takes evidence and what is under it does not. `rootOf` goes up one level. Pages that offer a control use the site's today, as the Worker does; lists use the viewed day.
- Derived, per search:

| Search | Started by | The question must be | Sub-questions and linked questions given to the model |
| --- | --- | --- | --- |
| Scheduled news search | the Worker on a schedule, or an editor | in the news, not archived, in a body that is not a demo, open today, and not under a question that is closed or archived. | those that take evidence and are open today |
| Past coverage | an editor, from the question's edit page (`src/routes/_editor.q.$slug.edit.tsx`) | one that takes evidence (`worker/news.ts`). Open or closed, in the news or not, demo body or not. | those that take evidence, open or closed |
| Reader trial | anyone signed in (`worker/index.ts`) | on file (`worker/news.ts`). Nothing is written. | those open today |

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| not archived ↔ archived | Archive / Unarchive on `/editors/questions`, on any row: the list holds measures and asks as well as top-level questions (`src/routes/_editor.editors.questions.tsx`) | editor | sync room |
| in the news ↔ not | the question form's box, on any question | editor | sync room |
| searched on schedule ↔ not | either of the above, closing or reopening (section 5), the body's demo flag, or a closing date passing | editor, or time | derived |
| any → not archived, and the file's `is_hot` | running a seed file | whoever runs it | none |

**Invariants.**
- An archived question's page still works. No route refuses it. Where an ask or measure is shown beside others, one that is archived, on its own or with the question above it, carries the tag "Archived" (`AskStatus`); its own page does not say so. On a person's page there, "Add to the record" is hidden.
- Archiving is independent of status: any combination is allowed.
- The review card offers a related question exactly when it takes evidence, closed or not, and marks a closed one with `AskStatus`. Tested in `src/lib/review-form.test.ts` and `test/e2e/flows.spec.ts`.
- The home page's "Open questions" holds only top-level questions that are open on the viewed day and not archived. Tested in `test/e2e/home.spec.ts`.
- A question that is archived, or is under one that is closed or archived, takes no new proposal and is not searched, given to the model, offered on a review card or listed. Enforced by the Worker in `propose` for every origin (`evidenceRefusal`, `src/lib/evidence.ts`): a person or agent is told why, and an automated item is left out. `planPastSearch` refuses the search before anything is fetched. The pages hide their controls with the same function. Tested in `test/worker/proposals.test.ts`, `news.test.ts`, `past-search.test.ts`, `mcp.test.ts` and `src/lib/build-tracker.test.ts`.
- Archiving a question that has others under it asks the editor to confirm, and says how many stop taking evidence. Tested in `test/e2e/editors.spec.ts`.
- Archiving removes nothing. The record, the standings, proposals already waiting and comments stay and still count; unarchiving brings back every list entry.
- "In the news" is the stored flag, not the derived "searched on schedule". It stays set on a closed or archived question, and the list on `/editors/questions` prints it as "In the news" for a question the search no longer reads (`src/routes/_editor.editors.questions.tsx`).

**Gaps.**
- The evidence rule binds proposals and new reviews. A review already on file can be changed on an archived question (section 10), and a proposal that was waiting when its question was archived can still be published.
- An archived measure or ask keeps its tab (`src/components/QuestionHeader.tsx`), its card on the question's page, tagged (`src/components/QuestionSteps.tsx`), and its key-people cards, dimmed and tagged. The form for a party's or bloc's position lists measures without reading the rule (`src/lib/group-form.ts`).
- The scheduled query has no `parent_id` filter and the form offers "In the news" on any question (`src/components/QuestionForm.tsx`), so a measure or ask marked as in the news is searched as a question of its own (section 20). `alreadyHandled` counts a proposal on a sub-question of the searched question as handled, and not one on its parent (`worker/news.ts`), so one article can be read for a question and again for its sub-question. The queue's list of questions shows only top-level ones marked as in the news (`src/lib/queue-filter.ts`), and shows them when archived or closed. Confirmed.
- The home page orders questions by in the news, then demo, then `sort` (`src/routes/index.tsx`). `sort` is numbered within a body (`src/lib/question-form.ts`), so with more than one real body, questions of different bodies tie and the two shown depend on the order the rows arrive in. Confirmed.
- Running a seed file again clears `archived_at` and restores the file's `is_hot` on each question it holds (`scripts/build-seed.ts`). Confirmed for the row it writes.

**Interactions.** Section 20 reads the scheduled and past-coverage rules and section 22 the trial. Section 16 applies "takes evidence". Section 5 supplies "open". Section 7a reads "takes evidence" for what the review card offers.

## 7. What kind of question a row is

Governs how a question is counted, where it sits under another, and who it is put to. Links between questions that are not parent and child are section 7a.

**Where.** `questions.kind` (`migrations/0001_init.sql`, `shared/schema.ts`), `parent_id` (`migrations/0001_init.sql`), `chamber` (`migrations/0001_init.sql`), `against_parent` (`migrations/0030_framed_questions.sql`, `shared/schema.ts`), `question_bodies` (`migrations/0006_shared_questions_and_roles_at_large.sql`), `question_deciders` (`migrations/0004_evidence_model.sql`), `question_offices` (`migrations/0005_offices_and_terms.sql`).

- Derivations: `isAsk` (`src/lib/build-tracker.ts`), `measuresOf` and `asksOf` (`src/lib/build-tracker.ts`), `subQuestionsOf` (`src/lib/build-tracker.ts`), `rootOf` (`src/lib/build-tracker.ts`), `seatsPutTo` (`src/lib/build-tracker.ts`), `appliesTo` (`src/lib/build-tracker.ts`), `isPutTo` (`src/lib/build-tracker.ts`), `nounOf` (`src/lib/question-form.ts`).
- "Is an ask" a second and third time, in SQL: `worker/reader.ts`, `worker/news.ts`. "The parent, or itself" in SQL: `worker/news.ts`, and one level down at `worker/news.ts`.
- Writes: `newQuestionRows` (`src/lib/question-form.ts`), `questionEdits` (`src/lib/question-form.ts`), the review card's short form through `relatedQuestionRows` (`src/lib/question-form.ts`), a chamber rename, which rewrites `questions.chamber` on the questions listed under the body (`src/lib/seat-form.ts`), and the seed.
- Where a new question is placed: the search of `/questions/new` (`src/routes/_editor.questions.new.tsx`).

**States.**
- Stored: `kind` is `position` or `formal_act`.
- Derived placement: top-level (no parent); measure (a parent, and no rows in `question_deciders` or `question_offices`); ask (a parent, and at least one such row).
- Kind and placement are independent. The form starts a measure as `formal_act`, and anything else as `position` (`src/components/QuestionForm.tsx`); either can be changed. The seed holds measures that are `position` (`scripts/build-seed.ts`).
- Derived verb (`frameQuestions`, `shared/framing.ts`): `support` on a top-level question; on a sub-question the parent's verb, or the other one when `against_parent` is set. A loop of parents ends at the question it started from. Every reading and standing is about the question asked with its verb, and labels are worded from the two together (`stanceLabel`, `src/lib/position.ts`).
- Names for the two directions: none, or both `support_label` and `oppose_label` (`migrations/0034_question_direction_labels.sql`), shown in place of "Supports" and "Opposes" wherever `stanceLabel` words a position. They name supporting and opposing the thing in the title, so a change of `against_parent` does not swap them. Only a `position` question has them: the form clears them on a `formal_act` question, and clears `act_label` on a `position` one (`labelsOf`, `src/lib/question-form.ts`). That both are given or neither is checked in the browser only (`questionProblems`); one alone is used for its own side.
- What `kind` decides: on a `formal_act` question a person is listed from the acts that bind them and still hold, and a position set by hand is not read (`src/lib/build-tracker.ts`); the labels read "Has not" and the question's `act_label` (`src/lib/position.ts`); the model is told the question asks whether they did it (`worker/reader.ts`); the review card offers no hand-set position (`src/components/review/ReviewEntry.tsx`).
- What placement decides: a measure is put to every seat in its bodies and chamber and an ask only to the people it names or who hold an office it names (section 3); a board is drawn for a measure and a list for an ask (`src/routes/q.$slug.index.tsx`); an aligned reading on a sub-question carries up to its parent (section 11).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| made as a question, measure or ask | the question form | editor | sync room. The page refuses to open the form under a question that itself has a parent (`src/routes/_editor.questions.new.tsx`). |
| position ↔ formal_act | the form's "What it asks" | editor | sync room; the form warns when readings exist (`src/components/QuestionForm.tsx`) |
| measure ↔ ask | adding the first, or removing the last, link row | editor | The form refuses to save an ask with nobody to put it to (`src/lib/question-form.ts`), and edits the links only when the question is already an ask (`src/lib/question-form.ts`, `src/lib/question-form.ts`). So the form cannot turn one into the other. A direct write can. |
| `against_parent` set or cleared | the form's "It goes against" box, on any question with a parent (`src/components/QuestionForm.tsx`) | editor | sync room; the form warns when readings exist |
| `chamber` changed | the form, or a chamber rename in the body | editor | sync room |
| slug, body, parent, order | never, by the form | — | browser only (`src/lib/question-form.ts`) |
| removed | never: no page deletes a question, and archiving (section 6) is the only way to retire one | — | the sync room would accept a delete from an editor; the foreign keys refuse it while any row points at the question |

**Invariants.**
- `isAsk` does not look at `parent_id`. A top-level question with a link row would count as an ask. The form never makes one (`src/lib/question-form.ts`).
- `against_parent` is written as false on a question with no parent (`newQuestionRows`, `questionEdits`). Browser only. The verb of a top-level question is `support` whatever the column holds. `implies_on_parent` is still a column, read only by code deployed before `migrations/0030_framed_questions.sql`.
- Sub-questions are one level deep. `rootOf` goes up one level (`src/lib/build-tracker.ts`); readings carry up any number of levels (section 11); the evidence rule looks at one parent (section 6). Nothing in the database prevents a deeper tree or a question that is its own ancestor; `questionFamily` and the `/news` filter walk any depth and stop on a loop (`src/lib/feed.ts`, `src/routes/news.tsx`).
- A sub-question is listed under its parent's body (`src/lib/question-form.ts`, `src/lib/question-form.ts`). The other bodies it is put to start as the parent's (`src/components/QuestionForm.tsx`) and are then edited apart from it. Not enforced.
- `chamber` names a chamber that seats in the question's bodies have. It is matched as text (`src/lib/build-tracker.ts`, `src/lib/build-tracker.ts`); nothing ties it to a seat. A question whose chamber matches no seat has an empty board.
- A slug is unique (`migrations/0001_init.sql`). The form picks a free one from its local copy (`src/lib/form-input.ts`); the constraint refuses a clash between two editors.
- One link row per question and person, and per question and office (`migrations/0004_evidence_model.sql`, `migrations/0005_offices_and_terms.sql`). An office with an ask put to it cannot be deleted (foreign key; `src/lib/office-form.ts`), so an ask does not lose its last link that way.

**Gaps.**
- Changing `kind` on a question with a record changes every standing on it at once: a formal-act question reads only acts that bind (section 13) and ignores any position set by hand (`src/lib/build-tracker.ts`). The set-position rows stay. Confirmed.
- Changing `against_parent` on a sub-question changes its verb and that of everything under it at once, so every reading there says the opposite of the thing it is about. The stored alignments do not change. The form says so before it is saved.
- "Is an ask" is worked out in three places from the two link tables (`src/lib/build-tracker.ts`, `worker/reader.ts`, `worker/news.ts`), and what the form treats as fixed when a question is made (`Placement`, `src/lib/question-form.ts`) is stored nowhere. The three agree at this commit.
- The edit form's chamber select offers the chambers of the body the question is listed under (`src/components/QuestionForm.tsx`, `src/components/QuestionForm.tsx`). When the stored chamber is not one of them, or the body has no chambers left, saving any edit writes the chamber as null and puts the question to the whole body (`src/lib/question-form.ts`, `src/lib/question-form.ts`). Suspected: it depends on the select falling back to its first option.
- The roster the news search builds for a question ignores its chamber, where the tracker applies it; section 20 has the detail. `propose` applies the tracker's rule, so nothing wrong is queued (`worker/tracker.ts`).

**Interactions.** Decides which rule section 13 applies, whether section 15 is honoured, and what section 11 carries to a parent. Section 3 works out who an ask is put to. Section 6's evidence rule and section 5's closing both treat a sub-question apart from its parent. Section 7a links questions that are not parent and child.

## 7a. Question relations and nearby questions

Governs which other questions an act on one question may also be read on, and whose record on another question is shown as a hint.

**Where.** `question_relations` (`migrations/0012_review_model.sql`), schema `shared/schema.ts`.

- Writes: the relation row in `newQuestionRows` (`src/lib/question-form.ts`), reached from the question form opened with `linkTo` (`src/routes/_editor.questions.new.tsx`, `src/components/QuestionForm.tsx`, `src/components/QuestionForm.tsx`) and from the review card's "Add a related question" (`src/lib/question-form.ts`, `src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`). The seed (`scripts/build-seed.ts`).
- Readers in the tracker: `relatedTo` (`src/lib/build-tracker.ts`), `nearbyFor` (`src/lib/build-tracker.ts`), `nearbyStandings` (`src/lib/build-tracker.ts`).
- Readers in pages: the review card's "Related proposals" through `relatedChoices` (`src/lib/review-form.ts`, `src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`); the board's list (`src/routes/q.$slug.index.tsx`, `src/routes/q.$slug.index.tsx`, `src/routes/q.$slug.index.tsx`, `src/routes/q.$slug.index.tsx`); the edit page's list of links (`src/routes/_editor.q.$slug.edit.tsx`); the landscape page, which counts smaller steps and lists related questions without counting them (`landscapeQuestions`, `src/lib/landscape.ts`).
- Reader in the Worker: the linked questions the model is given, in SQL (`worker/reader.ts`), and how the prompt names them (`worker/reader.ts`, `worker/reader.ts`).

**States.**
- Stored, per row: `question_id`, `related_id`, `kind` in smaller_step, related (CHECK at `migrations/0012_review_model.sql`), `sort`. For a smaller step, `question_id` is the fuller proposal and `related_id` the step.
- Derived, per question (`relatedTo`): its smaller steps; the fuller proposal it is a step of; its related questions, from rows in either direction. In that order, then by `sort`.
- Derived, per question and person (`nearbyFor`): the question's family (the main question, the measures under it in the person's chamber, the asks put to them on the viewed day), then the links of the main question, then the links of the question itself. The question itself is left out, and so is an ask not put to them.
- A linked question is a top-level question: no parent, the same body and chamber as the question it was linked to when made (`src/lib/question-form.ts`, `src/lib/question-form.ts`), and the same `sort` (`src/lib/question-form.ts`). It has its own page, its own card on `/questions`, and its own scheduled search if marked as in the news.
- A relation carries no reading. Nothing counts from one end to the other, unlike a sub-question and its parent (section 11). What a relation does: the review card offers the other question for the same act; the board shows a person's standing there as a hint; the model is given the other question and told that support for a smaller step is not support for the main question; the landscape page averages a person's positions on a question and on its smaller steps, which changes neither.

The four readers apply different filters:

| Reader | Direction | Body | Status | Archived |
| --- | --- | --- | --- | --- |
| `relatedTo`, the edit page | both | any | any | included |
| `relatedChoices`, the review card | both | any | any | left out, and so is what is under one |
| `nearbyStandings`, the board | both | any | any; only where the person has a record | left out |
| the reader's context | rows where the question read for is `question_id` | the same body | open today; any for past coverage | as section 6's gap describes |

On the board, holders with no record who have a record on a nearby question are listed first in their group, each with those standings on their card (`src/routes/q.$slug.index.tsx`). Nothing from a nearby question is counted toward the question itself.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → linked: a new question and its relation, in one transaction | the question form with `linkTo`, or the review card's short form | editor | sync room; the database keeps the pair unique, the kind one of two, and both ends on file (`migrations/0012_review_model.sql`) |
| linked → not linked; smaller step ↔ related; two questions already on file → linked | no page does it | — | the sync room would accept any of them from an editor |

**Invariants.**
- A pair is unique in one direction (`migrations/0012_review_model.sql`). A row each way between two questions is allowed, and `relatedTo` would then list the other question twice.
- Nothing prevents a question being related to itself, or a loop of smaller steps. `nearbyFor` never offers the question itself (`src/lib/build-tracker.ts`).
- Both ends are in the same body. The form only (`src/lib/question-form.ts`); the reader's SQL requires it (`worker/reader.ts`) and the tracker does not.
- Both ends exist. Foreign keys; `relatedTo` also skips a missing end (`src/lib/build-tracker.ts`).

**Gaps.**
- A relation is written once and cannot be changed on the site: no page removes a link, changes its kind, or links two questions that already exist. The only write is the insert beside a new question (`src/lib/question-form.ts`; no other write to `question_relations` in `src/`). A link made by mistake stays, and the question made with it can only be archived. Confirmed by search.
- The tracker and the reader disagree on which questions are linked. The reader lists only rows where the question it reads for is `question_id` (`worker/reader.ts`), so when the search reads for a smaller step, the fuller proposal is not given to the model, while the review card offers it for the same act (`src/lib/build-tracker.ts`). Confirmed.
- The review card links a new question to the main question, even when the card's entry is on a sub-question (`src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`). The form's `linkTo` accepts any question (`src/routes/_editor.questions.new.tsx`), while the edit page lists and offers links on top-level questions only (`src/routes/_editor.q.$slug.edit.tsx`), so a link made to a sub-question is listed on no edit page. Confirmed.
- The review card's short form does not run the question form's checks. Its two fields are `required`, which spaces satisfy; the names are then trimmed, and a question with an empty title and the slug `question` is written (`src/lib/question-form.ts`, `src/lib/form-input.ts`, `src/components/review/ReviewEntry.tsx`). Confirmed in the code; not run.
- The review card's new question is committed at once and is not undone if the card is abandoned (`src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`). The card takes the new question as a related reading before the commit is confirmed (`src/components/review/ReviewEntry.tsx`); what a failed commit leaves in the entry is section 32's.
- `nearbyFor` takes a main question's measures by chamber and not by body (`src/lib/build-tracker.ts`), where `questionsOf` also requires the measure to be put to the person's body and seat (`src/lib/build-tracker.ts`). A linked question is offered whatever its chamber, since `appliesTo` is true for anything that is not an ask (`src/lib/build-tracker.ts`, `src/lib/build-tracker.ts`). `propose` checks `isPutTo`; the review card's related readings do not pass through `propose`. Suspected: whether a reading on a question not put to the person can be published from the card depends on `src/lib/review-plan.ts`, which was not read.
- `relatedChoices` offers what takes evidence (section 6).

**Interactions.** Section 32 offers these questions on the review card and section 10 writes the reviews. Section 21 gives the model the linked questions. Section 13 supplies the standings shown as hints. Sections 5 and 6 decide which of them each reader keeps.

---

# Part C. The record

## 8. Act: date, kind, withdrawal, lapse and "on the record"

Governs what one act is and whether it still binds.

**Where.** `acts` (`migrations/0004_evidence_model.sql`; `kind` CHECK at `migrations/0007_act_nature.sql`; `withdrawn_on` at `migrations/0007_act_nature.sql`; `occurred_on` made nullable at `migrations/0022_reviews_come_in.sql`). Schema `shared/schema.ts`. Derivation: `entryOf` (`src/lib/build-tracker.ts`), `dated` (`src/lib/build-tracker.ts`). Writes: `propose` (`worker/tracker.ts`), `planReview` (`src/lib/review-plan.ts`), `WithdrawAct` (`src/components/MergeAct.tsx`).

**States.**
- Stored: `kind` in says, commits, does; `occurred_on` or null; `withdrawn_on` or null; `primary_source_id` or null.
- Derived per act and question on a day:
  - undated: `occurred_on` is null. Shown last on the record with "not counted until dated" (`src/components/RecordItem.tsx`), counted toward no standing and no footing.
  - `lapse`: `withdrawn` if the act is a commitment and `withdrawn_on <= day`; else `closed` if it is a commitment read through a sub-question that is closed on that day; else none. The day is the question's closing day if it has closed, otherwise the viewed day (`src/lib/build-tracker.ts`).
  - `onRecord`: dated, the reading's weight is concrete, and the act is a use of office, or a commitment with no lapse (`src/lib/build-tracker.ts`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → act | a proposal with a reading comes in | member, agent, the Worker's news reader | the Worker: the question is not archived and is put to the person (`evidenceRefusal`, `src/lib/evidence.ts`) |
| none → act | publishing a lead or an added entry | editor | sync room (`src/lib/review-plan.ts`) |
| facts changed (kind, date, words) | publishing a card whose entry differs from the act that came in | editor | sync room (`src/lib/review-plan.ts`) |
| in force → withdrawn | "Withdrawn on" with a date | editor | sync room; the control is offered only for a commitment (`src/components/MergeAct.tsx`) |
| withdrawn → in force | "Undo the withdrawal" | editor | sync room |
| in force → closed (on the parent) | the sub-question closes | time or editor | derived |

No page deletes an act. No page sets `primary_source_id`: `propose` and `planReview` write null, and only the seed sets one (`scripts/build-seed.ts`).

**Invariants.**
- Only a commitment can be withdrawn. The control enforces it; the database and the schema do not. `entryOf` ignores `withdrawn_on` on other kinds. Three places print "withdrawn" for any act that has the date, whatever its kind and whatever the day: the Atom feed (`worker/atom.ts`), the story card (`src/components/Story.tsx`) and the person's page (`src/routes/p.$slug.tsx`).
- `withdrawn_on` is on or after `occurred_on`. Not enforced anywhere. The date input has no bounds (`src/components/MergeAct.tsx`).
- An act's person never changes. No page offers it; `planReview` never writes `decider_id` on an act on file.
- A concrete reading belongs to a commitment or a use of office. See section 12: not enforced.
- `onRecord` does not look at whether the reading was given directly. A use of office, or a commitment on an open measure, read on the parent through a sub-question is on the record on the parent. The comment on `Signal` says "read directly" (`shared/standing.ts`).
- The withdrawal controls exist only on a record entry of `/q/<slug>/<person>` (`src/routes/q.$slug.$decider.tsx`). An act with no reading on any question (every counting review says nothing) has no page where it can be withdrawn or marked as the same as another.
- A lapse of `closed` stops `onRecord` but not the position: `calculate` passes `inForce: e.lapse !== 'withdrawn'` (`src/lib/build-tracker.ts`), so a commitment on a measure that has closed still counts toward the parent's standing as a concrete act. The owner has decided this is right.

**Gaps.**
- An editor who changes an act's kind from commits to says on a card leaves `withdrawn_on` in place (`src/lib/review-plan.ts` writes kind, date and words only). The record stops treating it as withdrawn; the feed, the story card and the person's page still say it was. Confirmed by reading; needs that sequence.
- An act dated in the future is accepted from a reader or an agent (`shared/schema.ts`; the form's date input has no upper bound, `src/components/SubmitEvidence.tsx`) and from an editor (`src/components/review/ReviewEntry.tsx`). The model path drops a date after the later of the site's day and the page's own date (`worker/reader.ts`, `worker/reader.ts`). A future act is the most recent act.
- An undated act an editor has published is in the published feed. The Atom feed prints its date as "on null" (`worker/atom.ts`; `buildStories` does not leave undated acts out, `src/lib/feed.ts`). Confirmed by reading.
- A date is compared as a string and never checked by the sync room (section 13), so an editor's write made outside the pages can store any text in `occurred_on` or `withdrawn_on`.

**Interactions.** Sections 11, 13 and 14 read it. Section 9 can show it as another act. Section 5 decides the `closed` lapse. Section 23 prints the act in a story.

## 9. Same-act marks

Governs which acts are shown as one.

**Where.** `same_acts` (`migrations/0021_reviews.sql`), schema `shared/schema.ts`, access `shared/schema.ts`. Derivation: `asShown` (`src/lib/build-tracker.ts`). Writes: `MergeAct` (`src/components/MergeAct.tsx`), `planReview` (`src/lib/review-plan.ts`). The review desk starts an entry whose act has since been marked as a report of the act it is shown as (`src/routes/_reviewer.news.review.tsx`).

**States.** Stored: a mark from one act to another, or none. Derived: the act an act is shown as (the end of its chain); for a loop, every act in it is shown as itself (`src/lib/build-tracker.ts`).

**Transitions.** Editor chooses "Same act as" on a record entry, or picks an act on file in a review card (insert, or update if a mark already exists and points elsewhere). Editor presses "Separate" on the entry of the act the mark points at (delete). Sync room enforces the editor role (`shared/schema.ts`), tested (`test/worker/sync.test.ts`, `test/worker/sync.test.ts`).

**Precedence when acts are shown as one.**
- Reports: one per source; the shown act's own report wins (`src/lib/build-tracker.ts`). A report moved from another act keeps that act's words as its excerpt when they differ.
- Reviews: one per reviewer and question; the reviewer's review of the shown act wins, otherwise their most recently updated (`src/lib/build-tracker.ts`). This is decided before a stopped review is left out (section 11).
- Decisions: every decision made on any of the acts bears on the shown act (`src/lib/build-tracker.ts`). One stands per question: the latest made on the shown act itself, or where there is none, the latest made on an act shown as it (section 10a). A stopped decision is left out before this is decided, unlike a review.
- Primary source: the shown act's, else the first found among the acts shown as it (`src/lib/build-tracker.ts`).
- Kind, date, words and `withdrawn_on`: the shown act's own. The other act's are not read.

**Invariants.**
- An act is not marked as itself. Database CHECK (`migrations/0021_reviews.sql`).
- An act has at most one mark. Primary key on `act_id`.
- Both acts belong to the same person. Browser only: both pickers list one person's acts (`src/components/MergeAct.tsx`, `src/components/review/ReviewEntry.tsx`). Across people, the reviews of one person's act would count on another's.
- No loops. Not enforced by the database or the room; handled when read (tested, `src/lib/build-tracker.test.ts`). The pages cannot make one: both pickers list `actsByDecider`, which holds only acts shown as themselves, and such an act has no mark of its own. Two editors marking two acts as each other at the same moment could. Confirmed by reading both pickers.
- `marked_by` is the person whose session wrote the mark, or last changed it, and `marked_at` is the Worker's time when they did, whatever the browser sent. Sync room (`SignedWrites`, `worker/signed-writes.ts`); tested (`test/worker/sync.test.ts`).

**Gaps.**
- A mark changes which reviews and decisions count without touching any of them. Marking an act with only a member's review as the same as one an editor decided makes the first read as published on that question (section 11) while its proposal is still pending (section 16). The code expects this (`src/lib/review-plan.ts`).
- Separating restores each act's own reviews and decisions; a decision made on the shown act while they were merged stays there.
- "Separate" is offered only for a mark that points straight at the shown act (`src/components/MergeAct.tsx`). In a chain, the first link is reachable only after the later one is separated.
- A reviewer whose reviews were left stopped (section 11) and who reviews an act marked as another gets no count for the new review if they have an older, stopped review of the shown act: the review of the shown act wins first and is then left out. Confirmed by reading `asShown` and `stoppedWork`; needs that sequence.

**Interactions.** Sits in front of sections 10, 10a, 11, 11a, 17 and 23.

## 10. Review: one reviewer's judgement

Governs what one identity says an act shows on one question.

**Where.** `reviews` (`migrations/0021_reviews.sql`; nullable answers at `migrations/0022_reviews_come_in.sql`; `based_on` with ON DELETE SET NULL at `migrations/0024_review_based_on.sql`). Schema `shared/schema.ts`. Access `shared/schema.ts`. Writes: `propose` (`worker/tracker.ts`), `OwnReview` (`src/components/OwnReview.tsx`), `newReview` (`src/lib/own-review.ts`). Publishing a card writes no review: it writes a decision (section 10a).

**States.** Stored, per reviewer, act and question: no row; a row giving a direction and a weight; a row with both null ("says nothing on this question"). `based_on` holds the id of the review it was confirmed from, or null. `created_at` and `updated_at` are set by whoever writes the row: the Worker for a proposal, the browser for everything else.

Derived, per row: copied or not. Migration 0031 copied each review by someone who was an editor that day into a decision with the same id, and left the review. `buildTracker` leaves out a review that has a decision's id while its `updated_at` equals that decision's `decided_at` (`src/lib/build-tracker.ts`). Once its author changes it, it is their review again.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → gives a reading | sending a proposal | member, agent, news reader, or an editor using the same form | the Worker: the question is not archived and is put to the person (`worker/tracker.ts`) |
| none → gives a reading, `based_on` set | "Confirm" on a record entry | member | sync room: owner only |
| none → gives a reading or says nothing | a member's card in the review queue (section 31): one row for each act and question answered, with `based_on` set as for "Review it yourself" (`planReadings`, `src/lib/member-review.ts`) | member | sync room: owner only, and the checks on a new review below |
| none → gives a reading or says nothing | "Review it yourself"; `based_on` is set when the answers saved equal the review offered to confirm (`src/components/OwnReview.tsx`) | member | sync room: owner only |
| a copied row → their review again | "Review it yourself" or "Confirm" by someone whose review migration 0031 copied; the stored row is changed, not a second one added (`src/components/OwnReview.tsx`, `src/components/OwnReview.tsx`) | the author, now a member | sync room: owner only; a second row would be refused by the UNIQUE index |
| change, or remove | "Change", "Remove" | the author | sync room: owner only |
| `based_on` → null | the confirmed review is removed | its author | database, ON DELETE SET NULL; tested (`test/worker/sync.test.ts`) |

The owner rule was read in `party-db` 0.2.0. An insert or update whose `reviewer_id` is not the writer's id is refused, and an insert that leaves it out is stamped (`node_modules/party-db/src/server/access.ts`). An update or delete is also checked against the stored row's `reviewer_id`, inside the write queue (`node_modules/party-db/src/server/access.ts`, `node_modules/party-db/src/server/core.ts`). An editor's role gives no pass: the rule names no role.

**Invariants.**
- One review per reviewer, act and question. Database UNIQUE (`migrations/0021_reviews.sql`), tested (`test/worker/sync.test.ts`).
- Direction and weight are both set or both null. A zod refinement (`shared/schema.ts`). No database CHECK: each column is independently nullable (`migrations/0022_reviews_come_in.sql`). The sync room does not apply the schema to a write: `handleWrite` checks the channel, the shape of each op, the access rule and the owner, then hands the row to the database (`node_modules/party-db/src/server/core.ts`, read in full; the adapter was read by search only). A trigger refuses a new review with a weight and no direction, which is what a tab opened before `migrations/0030_framed_questions.sql` would leave behind (`reviews_need_a_direction`). Any other row with one of the two is accepted from its author. `summarize` skips it (`shared/standing.ts`).
- Only the author changes a review. Sync room, tested (`test/worker/sync.test.ts`, `test/worker/sync.test.ts`).
- When a review is first stored, its act is by a person the question is put to, and the question takes evidence. One rule for both ways in (`evidenceRefusal`, `src/lib/evidence.ts`): `propose` applies it to each item, and the sync room to each new review a session writes, refusing the whole write with 400 (`checkReviews`, `worker/signed-writes.ts`). Tested (`test/worker/sync.test.ts`). A review on file can be changed or removed after the question stops taking evidence. The pages offer no first review where the room would refuse one (`OwnReview`, `askedOf`).
- One person adds at most 200 reviews an hour through the room (`MAX_REVIEWS_AN_HOUR`, `worker/signed-writes.ts`), answered with 429 past that. Counted from the rows on file, so a review that was removed is not counted. Tested.
- `based_on` names a review of the same act on the same question. Not enforced: the foreign key accepts any review.
- A deactivated account writes no review. The room's `auth` refuses a session whose account is banned (`worker/tracker.ts`); a ban also ends the person's sessions (section 24).
- No review is written through the room with an API key, the agent's own included: the room's `auth` takes no key (section 28). An agent's reviews are the ones `propose` writes. Tested (`test/worker/agent-keys.test.ts`).

**Gaps.**
- A member can choose any weight, including concrete and presumed, for any act kind (`src/components/OwnReview.tsx`). See section 12.
- "Change" keeps `based_on` (`src/components/OwnReview.tsx`), so a review made by confirming another can later say something else and is still listed as "Made by confirming" that review (section 11a). Confirmed.
- When a confirmed review is removed, the database clears `based_on` on the copies and the room logs only the delete. A browser that already holds a copy keeps the old id and shows "Made by confirming a review that has since been removed" (`src/lib/reviewers.ts`); a browser that loads afterwards shows no line. Suspected: the client's handling of the delete was not read.
- An editor has no control to review an act as themselves: `OwnReview` returns nothing for an editor (`src/components/OwnReview.tsx`), and their queue gives them the card that publishes. Their review is written only when they send a proposal, and it counts as a member's. A member who is made an editor loses the control over the reviews they wrote as a member, which go on counting as a member's (section 11).
- The copied rows are still on file. The review a confirmation points at (`reviewById`, `src/lib/build-tracker.ts`) and the reading a proposal's sender gave (`reviewBy`, `src/lib/build-tracker.ts`) are looked up among all stored reviews, copied ones included, so both go on working for a row whose reading is now a decision. Deleting the copied rows needs those two lookups to go to the decision with the same id first. Until they are deleted, the UNIQUE index refuses a current editor a review of their own on an act and question they decided before the migration.
- Code deployed before migration 0031 writes an editor's verdict as their review: production until its deploy finishes, a Preview of a branch that has not merged `main`, and a browser tab opened before the deploy. Such a row counts as a member's review. Where it changes a copied row, the copied decision still stands and the changed row is listed under it as not counted.

**Interactions.** With section 10a, the input to sections 11 and 11a. Written by section 16's intake. In section 31 an editor's publish writes decisions, and a member's card writes reviews.

## 10a. Decision: an editor's ruling

Governs what an editor has ruled an act shows on one question, and which ruling stands.

**Where.** `decisions` (`migrations/0031_decisions.sql`), filled once from editors' reviews (`migrations/0031_decisions.sql`), and rebuilt with the direction as `alignment` (`migrations/0032_decision_alignment.sql`). Schema `shared/schema.ts`. Access `shared/schema.ts`. Written by `decide` in `planReview` (`src/lib/review-plan.ts`) and by the seed (`scripts/build-seed.ts`). Read by `standingAmong` (`src/lib/build-tracker.ts`) and `readingGroups` (`src/lib/build-tracker.ts`).

**States.** Stored, per row: an act, a question, a direction and a weight or both null ("says nothing on this question"), `decided_by` and `decided_at`. Any number of rows per act and question. Derived, per row (`NotStanding`, `src/lib/build-tracker.ts`):
- standing: the one its act and question go by.
- `stopped`: its author's work was stopped (section 11).
- `replaced`: a later decision on the same act and question stands.
- `decided_here`, for a decision carried up from a sub-question: the question has a decision of its own.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → a decision giving a reading | publishing a card, one row per act and question it is read on | editor | sync room: an insert needs the `editor` role, read from the session on that POST (`shared/schema.ts`); tested (`test/worker/sync.test.ts`, `test/worker/sync.test.ts`) |
| none → a decision that the act says nothing | dismissing an entry, or taking a question off an entry (`src/lib/review-plan.ts`) | editor | the same |
| standing → replaced | a later decision on the same act and question | editor | derived: the latest by `decided_at`, then by id (`laterDecision`, `src/lib/build-tracker.ts`) |
| standing → stopped, and back | the author is deactivated with "Stop counting", or reactivated with "Count them again" (section 24) | editor | derived (`stoppedWork`, `src/lib/build-tracker.ts`) |
| a row changed or removed | none | nobody | sync room: the collection has no update or delete rule, which party-db resolves to nobody; tested for a signed-out reader, a member and the editor who made it (`test/worker/sync.test.ts`) |
| editors' reviews → decisions | migration 0031, once per database | the build (section 35) | copies each review whose author's `people.role` was `editor`, with the same id, dated `updated_at`; tested (`scripts/migrations.test.ts`) |

**Invariants.**
- Only someone who holds the editor role when they write adds a decision. Sync room. Tested for a signed-out reader, a member, an agent's key, an editor's key (`test/worker/agent-keys.test.ts`), someone who was an editor and is a member again, and a member whose `people.role` copy says editor (`test/worker/sync.test.ts`, `test/worker/sync.test.ts`, `test/worker/sync.test.ts`).
- A decision is never changed or removed. Sync room, tested. A direct write to the database is not bound by it.
- Direction and weight are both set or both null. Database CHECK (`migrations/0032_decision_alignment.sql`), tested (`test/worker/sync.test.ts`).
- `decided_by` is the person whose session wrote the row, whatever the browser sent. Sync room (`SignedWrites`, `worker/signed-writes.ts`): party-db stamps an author only for its 'owner' rule, which any signed-in person meets, so the adapter does it. Tested (`test/worker/sync.test.ts`).
- `decided_at` is the Worker's time when the room stores the row, or one millisecond after the latest on its act and question where that is ahead. Held by the same class, inside party-db's queue of writes; tested (`test/worker/sync.test.ts`, `test/worker/sync.test.ts`). `decide` gives the row a time by the same rule (`src/lib/review-plan.ts`), which the page shows until the room answers.
- The act, the question and `decided_by` exist. Foreign keys with no ON DELETE action, so an act or question with a decision cannot be deleted, as with a review.
- One decision stands per act as shown and question: the latest whose author's work is not stopped. Two are never averaged. Held in `standingAmong`; tested (`src/lib/build-tracker.test.ts`, `src/lib/build-tracker.test.ts`).
- Where acts are marked as the same, a decision made on the act shown stands over one made on an act shown as it, whichever is later (`src/lib/build-tracker.ts`); tested (`src/lib/build-tracker.test.ts`). This keeps the "says nothing" decision written on an incoming act from standing over the record of the act it was found to be (section 9).
- Whether a decision stands does not depend on its author's role. Nothing the tracker is given about a person includes a role (`Reviewer`, `src/lib/build-tracker.ts`). Tested in the tracker (`src/lib/build-tracker.test.ts`), through the Worker with real role changes (`test/worker/mcp.test.ts`) and in a browser (`test/e2e/reviewers.spec.ts`).
- A replay of the seed changes what a seeded decision says and leaves its time (`scripts/build-seed.ts`); tested (`scripts/migrations.test.ts`). A review that migration 0031 copied stays left out only while its time equals its decision's (section 10).
- An editor publishing writes their own decision unless the one standing is theirs and says the same (`src/lib/review-plan.ts`). Tested (`src/lib/review-plan.test.ts`).

**Gaps.**
- A decision on file from before the room set these two columns keeps the name and the time its browser gave it.
- The skip and the one-millisecond rule read the decisions made on the act the row is written to, not on acts shown as it or that it is shown as. A decision written on an act shown as another does not stand while the shown act has a decision of its own.
- No page lets an editor decide again on an act with no waiting card: a reviewed card is read-only (`src/components/review/CardStack.tsx`). The route is a later card that reports the same act.
- A decision is not checked against whether the question is put to the act's person or takes evidence. The foreign keys only need the act and the question to exist. The review card offers only related questions put to the person; that is the browser.
- Stopping an editor's work sets what they decided back to an earlier decision by someone else, or to no decision, while the proposals they reviewed stay `reviewed` (section 16).
- Who decided is public: the table is read by everyone, and each decision is listed by display name where an act has a reading (section 11a).

**Interactions.** Stands over section 10 in section 11. Written by section 31's publish. Stopped by section 24. Read by sections 11, 11a, 17 and 23.

## 11. Reading: what the decisions and reviews come to, and the editors' verdict

Governs what an act shows on a question, and whether an editor has checked it.

**Where.** Not stored (the `readings` table was dropped at `migrations/0021_reviews.sql`). `reviewerTiers` (`src/lib/build-tracker.ts`), `stoppedWork` (`src/lib/build-tracker.ts`), `standingAmong` (`src/lib/build-tracker.ts`), `readingGroups` (`src/lib/build-tracker.ts`), `summaryOf` (`src/lib/build-tracker.ts`), `readingsFrom` and `readingsOf` (`src/lib/build-tracker.ts`), `average` and `summarize` (`shared/standing.ts`), `REVIEWER_TIERS` (`shared/standing.ts`), `editorsVerdict` (`src/lib/build-tracker.ts`), `decidedAs` (`src/lib/build-tracker.ts`), `saidNothingOn` (`src/lib/build-tracker.ts`), `reviewToConfirm` (`src/lib/own-review.ts`). What the tracker is given about a person is `Reviewer` (`src/lib/build-tracker.ts`): id, kind and the two stop columns, and no role.

**States.** All derived.
- Per reviewer: a tier, which is their `people.kind`: `person` or `agent`. A reviewer with no row counts as an agent, the lower tier. Neither `role` nor `deactivated_at` plays a part.
- Per review and per decision: stopped or not, from its author's `people.reviews_stopped_at` and `deactivated_at`, compared with the review's `updated_at` or the decision's `decided_at`:

  | `reviews_stopped_at` | `deactivated_at` | Which of their reviews and decisions are stopped |
  | --- | --- | --- |
  | null | any | none |
  | a time | set, and not after it | all of them, whatever time they carry |
  | a time | null, or set and after it | those written at or before `reviews_stopped_at` |

  The second row is a deactivation with "Stop counting". The third is a reactivation with "Leave them stopped", or a later deactivation with "Keep counting" after one. Section 24 owns how the two columns are written (`syncAccount`, `worker/tracker.ts`).
- Per decision: standing or not (section 10a).
- Per act and question: no reading, or a reading with an alignment (five values), a weight, and `via_question_id` when everything it rests on was carried up from a sub-question.
- Editors' verdict per act and question: `waiting` (no decision stands), `published` (the standing decision gives an alignment), `turned_down` (it says nothing). It reads the decision made on that question, following same-act marks, and not one carried up from a sub-question.
- `checked` on a record entry: the verdict is `published` on the question, or on the sub-question the reading came through (`src/lib/build-tracker.ts`).
- "Reviewed as saying nothing" (`saidNothingOn`): an act of the person's with no reading on the question, that has reviews that count on the question or on a sub-question, and no decision there. Listed under the record with the control to review it.

**Rules, in order.**
0. Same-act marks are applied first (section 9). A review that migration 0031 copied into a decision is left out while it is as it was copied (section 10). Stopped reviews and decisions stay in the act's group, marked `stopped`, and decide nothing below.
1. If a decision stands on the act and question, the reading is that decision: its alignment and weight, or no reading when it says nothing. No review is counted.
2. A standing decision of `aligned` on a sub-question, with a clear or concrete weight, also stands as `aligned` at that weight on every question above it, up to and not including the first that has a standing decision of its own (`readingGroups`, `src/lib/build-tracker.ts`). Several carried up to one question are averaged. If none gives an alignment, rule 1 leaves no reading.
3. Where no decision stands, take the first tier that has any review: person, then agent.
4. If every review in that tier says nothing, there is no reading, whatever the lower tier says.
5. Otherwise average the alignments given on a scale from -2 to +2, halves rounding toward mixed, and average the weights, rounding down.
6. A review of `aligned` on a sub-question also counts as `aligned` on every question above it, by the same reviewer and at the same weight, if its weight is clear or concrete, no decision stands on the sub-question, and the reviewer is in the top tier that counts on the sub-question. It stops before the first question above that the reviewer has reviewed the act on directly, and at the first that has a standing decision, where it is listed as not counting (`readingGroups`, `src/lib/build-tracker.ts`). A stopped review, or a says-nothing review, there by the same reviewer still blocks it.

**Transitions.** A new decision (section 10a), any change to a review (section 10), a same-act mark (section 9), a question's parent (section 7), or an author's `deactivated_at` or `reviews_stopped_at` (section 24). A change of role is not one. A browser rebuilds the tracker when a person's kind or either stop column changes, and not on a new display name or role (`src/lib/tracker.tsx`).

**Invariants.**
- A decision or a review counts the same after its author's role changes. Held: no role reaches the tracker. Tested (`src/lib/build-tracker.test.ts`, `test/worker/mcp.test.ts`).
- A standing decision leaves every review of the pair out, an editor's own review included. Tested (`src/lib/build-tracker.test.ts`, `src/lib/build-tracker.test.ts`).
- Within the tier that counts, "says nothing" loses to any alignment: reviews with no alignment are dropped before averaging (`shared/standing.ts`).
- Deactivation does not change a tier or what stands. Whether a deactivated person's work counts is `reviews_stopped_at`, set only when the editor chooses to stop it. The retired `editors` identity is deactivated, and its decisions stand.
- A stopped review counts toward no reading in any tier, does not carry up from a sub-question, does not make an act "reviewed as saying nothing", and is not offered to confirm. A stopped decision is as if it had not been made: an earlier decision by someone else stands again, or the reviews decide. Tested (`src/lib/build-tracker.test.ts`).
- The reading and the list of who reviewed it (section 11a) come from the same groups (`src/lib/build-tracker.ts`, `src/lib/build-tracker.ts`).

**Gaps.**
- A decision made on a question stands over one carried up to it, whichever is later (`readingGroups`, `src/lib/build-tracker.ts`). An editor who turns an act down on the parent and later publishes it on a measure leaves it off the parent.
- A question whose reading is carried up from a sub-question has no decision made on it, so `editorsVerdict` there is `waiting` while the entry is marked checked through the sub-question.
- One reviewer's `aligned` on two sub-questions of one parent counts twice in the parent's average (`readingGroups` groups by act and question, not by reviewer).
- The stop compares against `reviews.updated_at`, which the author's browser sets, and `decisions.decided_at`, which the room sets (section 10a). A reactivated person whose reviews were left stopped makes an old review count again by changing it. A decision cannot be changed. While they stay deactivated, everything of theirs is stopped whatever time it carries.
- An act whose only reviews are stopped has no reading, so its list of reviews (`reviewersOf`) is empty and the stopped review is shown only on `/editors/accounts/<id>`.
- Stopping an editor's work sets the verdict on what they decided back to an earlier decision or to `waiting`, while the proposals stay `reviewed` (section 16).
- An editor who uses "Add to the record" or the MCP tool has their review written by the Worker under their own id (`worker/index.ts`, `worker/tracker.ts`). It counts as a member's review and is not checked until an editor decides on its card, their own decision included. Nothing stops an editor publishing their own proposal.
- The news reader is an account like any other in `/editors/accounts` (`src/routes/_editor.editors.accounts.index.tsx` leaves out only `editors`). Deactivating it with "Stop counting" stops every review the news search writes from then on as well, because `propose` writes as `news-reader` without reading its row (`worker/tracker.ts`). Those acts have no reading until an editor decides, while a waiting story still shows the claim and says it counts (`src/components/Story.tsx`). The derived effect is confirmed by reading; whether Better Auth accepts the ban for that account was not run.
- The `editors` identity holds every decision copied from the reviews migrated from the old `readings` table. Its controls are hidden in the browser only (`src/routes/_editor.editors.accounts.$personId.tsx`). A role change sent to Better Auth's admin routes for `editors` no longer alters a reading. A ban with `reviews: 'stop'` is not refused by the Worker's hook (`worker/auth.ts`) and would stop all of them. Suspected: Better Auth's handling of that call was not read.
- Only `aligned` on a sub-question carries up. A decision or review of `against` on a measure says nothing on the parent.
- The verdict is computed in one function and read by the record's "not checked" tag, the published feed, the waiting list, the queue's tags and the intake repeat rule, so those agree with each other. They can disagree with `proposals.status` (section 16).

**Interactions.** Feeds sections 11a, 13, 14, 17 and 23. Depends on sections 7, 9, 10, 10a and 24.

## 11a. Whether one review counts, and whether one decision stands

Governs what is said of each single decision and review behind a reading: that it stands or counts, or why it does not.

**Where.** Not stored. `NotCounted`, `ReviewerRow`, `NotStanding`, `DecisionRow`, `Reviewers` (`src/lib/build-tracker.ts`), `reviewersOf` (`src/lib/build-tracker.ts`), `notStandingOf` (`src/lib/build-tracker.ts`). Wording: `src/lib/reviewers.ts`. Shown by `ReviewedBy` (`src/components/ReviewedBy.tsx`) on a record entry (`src/components/RecordItem.tsx`), a story's reading line (`src/components/Story.tsx`) and a person's page (`src/routes/p.$slug.tsx`); returned by the MCP `get_record` tool (`worker/mcp.ts`); and listed per person on `/editors/accounts/<id>` by `postedBy` (`src/lib/posted.ts`), whose count the deactivation dialog quotes (`src/components/AccountControls.tsx`).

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
- `no_reading`, on `/editors/accounts/<id>` only: the review is not in the list for its act and question. That is the case when the pair has no reading, and also when the review was set aside by a same-act mark in favour of the reviewer's review of the shown act.

A review's states are checked in that order (`src/lib/build-tracker.ts`). Each review row also carries `confirms` (from `based_on`), `via` when it was given on a sub-question and counts here by carrying up, and the alignment and weight it has on this question; a decision row carries `via` and the alignment and weight the same way. Decisions are listed first, the standing ones before the others and then the latest first. Reviews follow, those that count first, then by tier, then by `created_at`.

`/editors/accounts/<id>` lists a person's decisions apart from their reviews, each as standing or with the reason it does not stand on its own act and question.

**Transitions.** The same as section 11, plus a review's `based_on`.

**Invariants.**
- A decision listed under a reading that comes from reviews is there only because it is stopped, and a member's review listed under a reading that comes from agents likewise (`src/lib/reviewers.ts`). Held: an unstopped one would decide the reading, or leave none.
- The pages and the MCP tool give the same list in the same words. Held: both call `reviewersOf`, and the tool's description of the rule follows `ORDER_NOTE` (`src/lib/reviewers.ts`, `worker/mcp.ts`); tested for a decision and for a stopped member (`test/worker/mcp.test.ts`, `test/worker/mcp.test.ts`).
- A deactivated account's name is not shown beside its decision or review, except `editors` (`nameHidden`, `shared/schema.ts`). The list in a browser and the MCP tool both go through `shownName` (`src/lib/reviewers.ts`, `worker/mcp.ts`, `worker/mcp.ts`).
- A decider is listed as having decided as an editor, whatever they are now (`deciderOf`, `src/lib/reviewers.ts`).

**Gaps.**
- There is a list only where there is a reading. An act an editor turned down, or one whose counting tier all said nothing, shows nobody: `reviewersOf` returns nothing without a summary (`src/lib/build-tracker.ts`). Who turned an act down is visible only to an editor, on the page at `/editors/accounts/<id>` of whoever decided it.
- A reviewer whose account holds the editor role is listed beside their review as a member, since the label is the tier (`TIER_LABEL`, `src/lib/reviewers.ts`).
- `postedBy` reports `no_reading` for a review that a same-act mark set aside, although the act has a reading there (`src/lib/posted.ts`). Confirmed by reading; needs a reviewer with reviews on both acts.
- `postedBy` says of a decision made on an act shown as another whether it stands on the shown act (`src/lib/build-tracker.ts`).
- `created_at`, which orders the reviews, is set by the author's browser.
- "Made by confirming" follows `based_on` and not the answers (section 10).

## 12. Weight and direction scales

Not a machine of its own. Two ordered scales that sections 10, 11 and 13 share, and one coupling rule between weight and act kind that nothing enforces.

**Where.** `POSITIONS` (`shared/schema.ts`), `DIRECTIONS` (`shared/schema.ts`), `WEIGHTS` (`shared/schema.ts`), `OWN_WEIGHTS` (`shared/schema.ts`), `carriesUp` (`shared/schema.ts`), `usualWeight` (`shared/schema.ts`), `withWeight` (`src/lib/review-form.ts`). Database CHECKs on `reviews.alignment` (`migrations/0030_framed_questions.sql`), `reviews.weight` (`migrations/0022_reviews_come_in.sql`) and both columns of `decisions` (`migrations/0032_decision_alignment.sql`). `reviews.position` and `set_positions.position` hold the same answer in the values used before (`support`, `lean_support`, `mixed`, `lean_oppose`, `oppose`); triggers copy a write of either column to the other until a later migration drops the old one.

**Scales.**
- A review's or a decision's direction is one of four: aligned, lean_aligned, mixed, against, each said of the question as it is asked (section 7). A reading or a standing is one of five: those plus lean_against, which only an average or a calculation produces. A position set by hand can be any of the five (`shared/schema.ts`).
- Weight, lowest first: presumed, passing, clear, concrete. `summarize` and the array order define the ranking.

**The coupling rule.** "Concrete" means a vote, a signature, a pledge or another use of office. Three pieces of code assume a concrete reading belongs to a `commits` or `does` act:
- `onRecord` requires both (`src/lib/build-tracker.ts`).
- `calculatePosition` looks only at the weight (`shared/standing.ts`).
- A formal-act standing looks only at `onRecord` (`src/lib/build-tracker.ts`).

**Where the rule is and is not applied.**

| Writer | What it does |
| --- | --- |
| reader form, MCP | no weight sent; `usualWeight` gives clear for says, concrete otherwise (`worker/tracker.ts`) |
| article reader | the model picks any of passing, clear, concrete for any kind (`worker/reader.ts`); the prompt describes concrete as a use of office (`worker/reader.ts`); the answer is not checked against the kind |
| review card | choosing concrete turns `says` into `does` (`src/lib/review-form.ts`); the kind can then be set back to `says` (`src/components/review/ReviewEntry.tsx`); choosing a lower weight does not change the kind. For an entry that reports an act already on file the kind is not written (`src/lib/review-plan.ts`), so a `says` act on file takes a concrete review with no change of kind |
| "Record what it says of them, as presumed" on a card | kind says, weight presumed (`src/lib/review-form.ts`) |
| member's own review | any of the four weights for any act (`src/components/OwnReview.tsx`) |
| database | each column checked on its own |

**Gaps.** Confirmed by reading:
- A `says` act read as concrete decides a position question as a concrete act, and is not on the record for footing or for a formal-act question.
- A `does` act read as clear on a formal-act question leaves the person as "Has not".
- `presumed` is meant for someone else's account of a person (`shared/schema.ts`); a member can give it to the person's own words.

## 13. Standing: where someone is listed

Governs the position shown for a person on a question.

**Where.** Not stored. `calculatePosition` (`shared/standing.ts`), `together` (`shared/standing.ts`), `newestOf` (`shared/standing.ts`), `calculate` (`src/lib/build-tracker.ts`), `agreed` (`src/lib/build-tracker.ts`), `listingFor` (`src/lib/build-tracker.ts`), `Standing` (`src/lib/position.ts`), `standingLabel` (`src/lib/position.ts`). Also built in the Worker for the MCP tools (`currentTracker`, `worker/record.ts`; `worker/mcp.ts`).

**States.** Six: aligned, lean_aligned, mixed, lean_against, against, unknown. Each listing carries three values: `calculated`, `set` (section 15) and `standing`, which is the set position if one exists, otherwise the calculated one. `listingFor` also takes an entry not on file yet and acts to leave out, which is how a review card and a waiting story show where publishing would leave someone (`src/lib/review-form.ts`, `src/lib/feed.ts`).

**Rules on a position question**, over the person's dated readings on that question, each marked in force unless its commitment is withdrawn:
1. Readings not in force are left out.
2. If any are concrete, take the most recent day's concrete readings. They give their shared position, a lean if they share only a side, or mixed.
3. If the most recent day's clear readings after that concrete day include one on another side, move one step toward the middle.
4. With no concrete reading, the most recent day's clear readings decide, combined as in 2.
5. With neither, the most recent day's passing readings, as a lean at most.
6. With none of those, the most recent day's presumed readings, as a lean at most.
7. Nothing counted: unknown.

**Rule on a formal-act question.** Take the entries that are on the record (section 8). None: unknown, shown as "Has not". All one position: that position. More than one: mixed. There is no recency rule, and a set position is ignored (`src/lib/build-tracker.ts`).

**Transitions.** Any change to sections 8 to 11, 15, 7 (kind), 5 (through lapse) or the viewed day.

**Invariants.**
- The same function gives the same answer in the browser and the MCP tools. Held: both call `buildTracker` over every public table and `people`; the MCP tools always on the site's day, a browser on the viewed day. The Atom feed builds its own tracker from fewer tables, without `set_positions` (`worker/feed.ts`, `worker/feed.ts`); it prints readings and reads verdicts, not standings.
- Dates are compared as strings, so every date must be `YYYY-MM-DD`. The reader form and the model path check the format (`shared/schema.ts`, `worker/reader.ts`). An editor's write through the sync room is not checked for it: the room does not apply the schema (section 10). The pages write dates from date inputs.
- A standing reads readings whether or not an editor has checked them. Anything that comes in counts at once: a proposal of a `commits` or `does` act gets concrete weight (`worker/tracker.ts`) and, if it is the most recent concrete act, decides the standing and the seat chart before any editor has seen it. The README and the pages say so (`src/routes/q.$slug.$decider.tsx`, `src/components/Story.tsx`).

**Gaps.**
- "Most recent" is by day. Two acts on one day are combined, not ordered. A clear statement on the same day as the concrete act does not move the result (`shared/standing.ts`).
- Step 3 compares sides, and mixed is its own side, so a clear mixed statement after a concrete yes moves the result to "probably yes".
- The record is not cut at any day. `calculate` takes every dated entry on the question, including an act dated after the viewed day and an act dated after a closed question's closing day (`src/lib/build-tracker.ts`, `src/lib/build-tracker.ts`). Only the lapse of a commitment is read as of the closing day (section 8). Confirmed by reading.
- A reading on a question counts for whoever the act belongs to, whether or not the question is put to them (section 10).

**Interactions.** Read by sections 2 (seat rows), 15, 23, 31 and 32, and by the MCP tools. `nearbyStandings` reads a person's standing on the questions near one, as a hint beside their name under "No record yet"; it changes no standing (`src/lib/build-tracker.ts`, `src/routes/q.$slug.index.tsx`).

## 14. Footing

Governs how solid a standing's evidence is.

**Where.** Not stored. `footingOf` (`shared/standing.ts`), thresholds `FRESH_DAYS` and `STALE_DAYS` (`shared/standing.ts`), `NEEDS_ATTENTION` (`shared/standing.ts`), called from `contender` (`src/lib/build-tracker.ts`).

**States.** Six, derived from the dated entries on the person's record on the question and a clock: unknown (no entries), on_record (any entry is on the record), stale (newest older than 730 days), sparse (one entry), fresh (newest within 180 days), established (otherwise). Checked in that order.

**Transitions.** A new or re-dated act; a review that changes a reading's weight; a withdrawal; a sub-question closing; time.

**Invariants.** `on_record` never goes stale (`shared/standing.ts`).

**Gaps.**
- The clock is midnight UTC of the viewed day (`src/lib/build-tracker.ts`), so the next-term view ages every footing forward and a past view makes later acts look fresh.
- Footing counts every dated entry: a withdrawn commitment, a presumed reading and an unchecked reading each count as an item (`src/lib/build-tracker.ts`). A person whose only entry is a withdrawn commitment has a standing of unknown and a footing of sparse or fresh. Confirmed.
- `onRecord` does not look at `checked`, so a proposal of a vote that no editor has seen gives a footing of "On the record" at once. Confirmed by reading `entryOf`.
- Footing is computed from the record even when a position is set by hand, so a set position can show beside "No evidence".

**Interactions.** Reads sections 8 and 11. Time-shifted by section 4. The question page's "thin" filter uses `NEEDS_ATTENTION` (`src/routes/q.$slug.index.tsx`).

## 15. Position set by hand, and keep, lift or set

Governs the override editors place on a calculated standing, and what happens when a later act points across it.

**Where.** `set_positions` (`migrations/0012_review_model.sql`), schema `shared/schema.ts`, access `shared/schema.ts`. Readers: `listingFor` (`src/lib/build-tracker.ts`), `acrossFor` (`src/lib/build-tracker.ts`), `isAcross` (`shared/standing.ts`). Decision: `PositionDecision` (`src/lib/review-plan.ts`), `decisionOf` (`src/lib/review-form.ts`), `proposalIsAcross` (`src/lib/review-form.ts`), the desk's `decide` (`src/components/review/CardStack.tsx`), the write (`src/lib/review-plan.ts`), the panel (`src/components/review/ReviewEntry.tsx`), "Set our position" (`src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`).

**States.** Stored per person and question: not set, or set with a position, a reason and a time. Derived for an incoming reading: across (the set position and the reading are on opposite sides; mixed is across from nothing) or not.

**Transitions.** Every one is written by publishing a review card. A search of `src/` and `worker/` finds no other write to `set_positions`.

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| not set → set | "Set our position" on an entry, with a reason, then publish | editor | sync room; the reason is required in the browser (`src/lib/review-form.ts`) |
| set → set (new position or reason, new time) | the same link, or "Set a new position" on an across card | editor | same |
| set → set (reason reworded, time kept, or nothing written) | "Keep our position" on an across card; it is the choice a card starts with (`src/lib/review-form.ts`) | editor | same |
| set → not set | "Lift our position" on an across card | editor | same |

**Invariants.**
- One set position per person and question. Database UNIQUE (`migrations/0012_review_model.sql`), tested (`scripts/migrations.test.ts`). The room takes the writes from an editor and refuses a member, tested (`test/worker/sync.test.ts`).
- The row's id is `question_id:decider_id`. `buildTracker` finds a set position only by that id (`src/lib/build-tracker.ts`, `src/lib/build-tracker.ts`). The card and the seed follow it (`src/lib/review-plan.ts`, `scripts/build-seed.ts`); nothing enforces it.
- Set positions exist only on position questions. The link is offered only there (`src/components/review/ReviewEntry.tsx`); a kind change can leave one behind (section 7).
- A set position is written only together with an act being published. A dismissed entry carries no decision (`src/lib/review-form.ts`).
- A reading across a set position is decided on by an editor before the page changes. Held for the page (the set position is what shows), and for the card's main question only: see the gaps.

**Gaps.**
- A set position can be lifted only from a card that sits across from it. With no such card waiting there is no control to lift it, and none to reword its reason. Confirmed: "Lift" is offered only inside the across panel (`src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`).
- The across check looks only at the entry's main question and main reading (`src/components/review/CardStack.tsx`, `src/lib/review-form.ts`). A reading on a related question chosen under "Related proposals", or a reading a measure implies on its parent, is published with no decision asked even when it sits across from a set position there. A cosponsorship is the usual case: the entry is on the measure, which is a formal-act question where `listingFor` returns no set position, so `across` is always undefined. An entry whose main question is left out is not checked at all (`src/lib/review-form.ts`). Confirmed.
- "Keep" with no new reason writes nothing, so nothing records that an editor looked. "Keep" with a new reason does not change `set_at` (`src/lib/review-plan.ts`), so the page shows the new reason under the old date.
- A set position stays when the person's record changes in any other way: an act withdrawn, a member's review, a same-act mark. Only an incoming proposal is checked against it.
- A row written with any other id is ignored by the listing and then blocks the card's insert through the UNIQUE constraint. Suspected; needs a write outside the pages.

**Interactions.** Overrides section 13. Sorted to the front of the queue (section 31). Shown as a notice on waiting stories (section 23, `src/lib/feed.ts`) and to the sender (`src/components/SubmitEvidence.tsx`). Counted among what a role keeps reachable when an editor deletes it (`src/lib/role-form.ts`).

---

# Part D. What comes in

## 16. Proposal

Governs one suggested set of changes from one source, from arrival to an editor's review.

**Where.** `proposals` (`migrations/0004_evidence_model.sql`; `unread` at `migrations/0012_review_model.sql`; `reviewed_by` at `migrations/0023_editor_roles.sql`). Schema `shared/schema.ts`, collection `shared/schema.ts`. Writes: `propose` (`worker/tracker.ts`, the work in `proposeInTurn`, `worker/tracker.ts`), `planReview` (`src/lib/review-plan.ts`, the proposal's own row at). Callers of `propose`: the reader form (`handleProposal`, `worker/index.ts`), MCP `submit_evidence` (`worker/mcp.ts`), the news search and the past-coverage search (`worker/news.ts`).

**States.**
- Stored: `status` in pending, reviewed (CHECK at `migrations/0004_evidence_model.sql`); `origin` in reader, news_search, partner, model; `submitted_by`, a person's id (the news search writes as `news-reader`, `worker/tracker.ts`); `unread`, a reason code or null; `reviewed_at`, `reviewed_by`.
- `origin` splits pending proposals into two kinds: a lead that names people and claims nothing (`news_search`, `isUnreadLead`, `shared/schema.ts`), and a proposal with acts (`reader`, `model`). No code writes `partner`. A person and an agent both arrive as `reader`; the sender's kind is on `people`.
- `unread` reasons (`shared/schema.ts`): refused (the site answered 401, 403 or 429), unreachable (a fetch error or another status), not_an_article (a type the reader does not read, or too large), no_text (conversion failed or under 200 characters), model_failed (the model call failed, answered out of shape, or the question had gone). Mapped at `worker/article.ts` and `worker/news.ts`.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → pending | a post to `/api/proposals`, MCP `submit_evidence`, or a news run (scheduled, an editor's, or a past-coverage search) | member, agent, editor, the Worker | the Worker: session required and 6 posts a minute per address (`readerPost`, `worker/index.ts`; `worker/mcp.ts`), input schema (`proposalInputSchema`, `shared/schema.ts`), at most 500 pending (`worker/tracker.ts`), the question not archived and put to the person (`evidenceRefusal`, `src/lib/evidence.ts`), the repeat rule (section 17) |
| none → nothing, answered as a duplicate | every item was a repeat, or (for the search and the model) refused | same | the Worker: the source is still catalogued and `queued` is 0 (`worker/tracker.ts`) |
| pending → reviewed | Publish or Dismiss on an editor's card. A member's card writes reviews and leaves the proposal pending (section 31) | editor | sync room (editor role). Nothing checks that the status was pending. |
| reviewed → pending | no page does it | — | the sync room would accept it from an editor |

**Invariants.**
- `reviewed_by` is the person whose session set the proposal reviewed, whatever the browser sent. Sync room (`SignedWrites`, `worker/signed-writes.ts`); tested (`test/worker/sync.test.ts`). `reviewed_at` is set by the browser.
- `reviewed_at` and `reviewed_by` are set exactly when status is reviewed. `planReview` writes all three together (`src/lib/review-plan.ts`); no constraint.
- `unread` is one of the five reasons. Schema only; the column has no CHECK (`migrations/0012_review_model.sql`).
- A proposal's source exists. Foreign key. The queue still handles a missing one (`src/components/review/CardStack.tsx`).
- A proposal, its source row or source update, its acts, reports, sender's reviews, items, notes, contexts and mentions are one commit (`worker/tracker.ts`). Confirmed for `party-db` 0.2.0: `commit` runs in the room's serialized section and the D1 adapter sends every batch as one `d1.batch`, which a constraint failure rolls back whole (`node_modules/party-db/src/server/core.ts`, `node_modules/party-db/src/server/d1-adapter.ts`).
- `propose`, `catalogue`, `notePageFacts` and `readdressSources` run one at a time in the room (`inTurn`, `worker/tracker.ts`), so one call's pending count, repeat check and commit finish before the next call reads. A call queued behind one that threw still runs.

**Gaps.**
- An editor's write through the room can still land between a call's read and its commit: `inTurn` orders the Worker's own calls only. A source added at the same address in that gap fails the commit on the unique address and the call is tried once more (`worker/tracker.ts`).
- Two editors can publish the same pending card. See the interactions section at the end.
- Who is refused: an item whose question is archived, or sits under one that is closed or archived, or is not put to the person; a closed question still takes evidence itself (`takesEvidenceOn`, `shared/schema.ts`; `isPutTo`, `src/lib/build-tracker.ts`). Someone who typed it in is told why with a 400; the search's and the model's refused items are left out and the rest queued (`worker/tracker.ts`). The rule is read from the record the Worker keeps built on the site's day (`currentTracker`, `worker/record.ts`; `siteDay`, `worker/record.ts`). The day does not change the answer: a claim on a seat or a tenure in an office counts whenever it was held. Confirmed.
- The kept record is rebuilt only when `party-db`'s log has moved. `propose` re-reads it when a question or person is unknown (`worker/tracker.ts`), and not when a row written past the log changed who a question is put to or whether it is archived; that is seen after the next logged write (section 30).
- A proposal whose sender is an editor waits like anyone's: `propose` writes the sender's review (`worker/tracker.ts`), which counts as a member's and is not checked until an editor decides on the card (section 11). The sender can be the editor who decides.
- A duplicate is answered "We already have that source in the queue" (`src/components/SubmitEvidence.tsx`) whatever stood in the way, including an item an editor published or one from a reviewed proposal.

**Interactions.** Creates rows of sections 8, 10, 17 and 18 in one commit, and may move the source's address (section 18a). Section 20's skip rule reads `status`, `origin` and `reviewed_at`.

## 17. Proposal item and claim, and the rule for a repeat

Governs each thing a proposal put forward, and whether a new item is a repeat of an earlier one.

**Where.** `proposal_items` (`migrations/0004_evidence_model.sql`, reduced at `migrations/0022_reviews_come_in.sql`), schema `shared/schema.ts`. `proposal_notes`, `proposal_contexts`, `proposal_mentions` hang off it. Derivation: `claimOf` (`src/lib/claims.ts`), `cameInOf` (`src/lib/claims.ts`). Repeat rule: `alreadyProposed` (`worker/leads.ts`), applied at `worker/tracker.ts`. Writes: `propose` (`worker/tracker.ts`), `planReview` (`src/lib/review-plan.ts`).

**States.** The item's own status column was dropped (`migrations/0022_reviews_come_in.sql`). What remains:
- Stored: `act_id` (null on a lead; a foreign key to `acts` since `migrations/0022_reviews_come_in.sql`), `excerpt` (set on a lead, cleared when the lead is published).
- Derived claim verdict:
  - a lead, or an item whose act is not in the record the caller built: `turned_down` if the proposal is reviewed, otherwise `waiting` (`src/lib/claims.ts`);
  - an item with an act: the editors' verdict on that act and the item's question (section 11).

So the lifecycle across tables is: lead → (published: an act, report and decision are written and the item is pointed at the act) or (dismissed: only the proposal's status changes); item with an act → published or turned down by an editor's decision, or neither while it waits.

**The repeat rule.** A new item is dropped if the same source row already has an item for the same person and question and either the new one is automated (news search or model, `isAutomated`, `worker/leads.ts`), or the earlier one was not turned down, or the words are the same string. So a reader can bring a better quote after a rejection; the search cannot. "The same source" is the row `filed` finds: the one stored at the page's canonical address, or else the one stored at or remembered for the address given (section 18a). Inside one reading the model is held to the same rule: one act per person and question (`worker/reader.ts`).

**Invariants.**
- Items that share an `act_id` describe one act. Relied on by `draftEntries` (`src/lib/review-form.ts`).
- A lead's act, when published, takes the item's id as its id (`src/lib/review-form.ts`). Not stated anywhere; it is why two editors publishing one lead collide.
- An item's person and question match its act's. Not enforced; `propose` writes them together.

**Gaps.**
- A claim's verdict and its proposal's status are two separate facts and can disagree: a pending proposal whose act reads as `published` (a same-act mark, or a decision made through another card that reports the act), or a reviewed proposal whose act reads as `waiting` (the work of the editor who decided it was stopped, or the card was reviewed by code deployed before migration 0031). The waiting feed requires both pending and `waiting` (`src/lib/feed.ts`); the queue goes by status alone. Confirmed.
- "Turned down" in the repeat rule is derived from the standing decision, so the rule's answer changes when a later decision is made or the decider's work is stopped.
- Where one page has two source rows that have not been merged (section 18a), the rule sees only the items of the row it was handed. A reader's address resolves to the row stored at that address and the search's to the row at the canonical address, so the same person and question can be queued once on each. Confirmed by reading `sourceAt` and `filed` (`worker/tracker.ts`); not run.

**Interactions.** Read by sections 23, 31 and 32, and by the role dependents count (section 2).

## 18. Source: catalogued, reported, dated

Governs one page's row: whether it backs anything, and where its publish date came from. Its address is section 18a.

**Where.** `sources` (`migrations/0004_evidence_model.sql`, `published_on_from` at `migrations/0017_source_published_from.sql`), schema `shared/schema.ts`. Precedence: `PUBLISHED_ON_FROM` (`shared/schema.ts`), `replacesPublishedOn` (`shared/schema.ts`), `isPublishDay` (`shared/schema.ts`), `latestDayAnywhere` (`shared/schema.ts`). Writers in the room: `propose` (`worker/tracker.ts`), `catalogue` (`worker/tracker.ts`), `notePageFacts` (`worker/tracker.ts`), `setArchiveUrl` (`worker/tracker.ts`); all of them build the date write with `updateOf` (`worker/tracker.ts`). Writers in the browser: the card's date control (`src/lib/review-plan.ts`, `src/components/review/ReviewCard.tsx`), the archive address (`src/components/ArchiveControls.tsx`), a holding's citation (`sourceFor`, `src/lib/office-form.ts`). Date finders: `readPage` and `publishedAmong` (`worker/publish-date.ts`), `pageFacts` (`worker/article.ts`), `fetchPageFacts` (`worker/article.ts`), `hitPublished` (`worker/leads.ts`).

**States.**
- Derived: catalogued only (no report points at it: an article the reader read and found nothing in, a page behind a lead, a holding's citation) or reported (at least one report). The archiving pass calls a reported source "published" (`worker/archive.ts`).
- Stored date provenance: null (nothing known), search, page, editor. `published_on` may be null with provenance `editor`, which means "an editor says it is not known" and keeps automated dates off.
- Stored `archive_url`: none or an address (section 19).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → row | first proposal or first read of the page; an editor citing it for a holding | the Worker; editor through the room | unique address (`migrations/0004_evidence_model.sql`); in the Worker a clash is retried once (`worker/tracker.ts`) |
| catalogued → reported | a report is written at intake (`worker/tracker.ts`), or on publish for a lead or an added entry (`src/lib/review-plan.ts`) | the Worker, editor | derived |
| date: null → search → page | the search result's date, then the page's own | the Worker | `replacesPublishedOn`: strictly higher only |
| date of a reader's source: null → page | after the form is answered, the page is fetched for its date and address (`worker/index.ts`) | the Worker | only when the source has nothing as sure as a page date (`undated`, `worker/tracker.ts`) |
| date: any → editor (a day, or not known) | the card's date control, written when the card is published or dismissed | editor | sync room; the day's range is checked in the browser's plan (`src/lib/review-plan.ts`) |

**Invariants.**
- An automated date never replaces an editor's. Held in the Worker (`worker/tracker.ts`).
- `published_on` and `published_on_from` move together. Held by the Worker's writers and the card; the two columns are independent in the database.
- A publish day is between 1991-01-01 and the latest day it is anywhere (UTC+14), because a publisher dates a page on its own calendar. Applied to a page's date (`worker/publish-date.ts`, called with `latestDay` at `worker/article.ts`) and an editor's (`src/lib/review-plan.ts`). Not applied to a search result's date, which is checked for shape only (`worker/leads.ts`). Confirmed.
- The reader keeps an act's date after the site's day only when it is the day the page itself is dated (`worker/reader.ts`).

**Gaps.**
- A reader's source is dated after the response, in `waitUntil`. If that fetch fails the source stays undated with no retry; a later news read of the same page, or an editor, is what dates it.
- MCP `submit_evidence` never fetches the page: `worker/mcp.ts` calls `propose` and nothing after it. An agent's source keeps no date and the address the agent gave. Confirmed.
- "Reported" happens at intake, so the archiving pass picks up sources from submissions no editor has reviewed. The README defines a published source as one with a report (`README.md`).
- An editor's date is written only with the card's verdict; a card left open keeps it in component state (section 31).

**Interactions.** Section 18a moves its address. Section 19 archives it. Section 21 points at it. Section 23 groups stories by it.

## 18a. Source address: stored, remembered, clashing

Governs which address a source row is stored under, which other addresses lead to it, and what happens when two rows turn out to be one page.

**Where.** `sources.url` (unique, `migrations/0004_evidence_model.sql`), `source_addresses` (`migrations/0027_source_addresses.sql`; not synced to browsers). The form: `sourceAddress` (`shared/schema.ts`), the tracking parameters it drops (`shared/schema.ts`), `canonicalAddress` (`shared/schema.ts`). The page's own address: `readPage` (`worker/publish-date.ts`, `rel="canonical"` then `og:url` at), `pageFacts` (`worker/article.ts`). In the room: `filed` (`worker/tracker.ts`), `sourceAt` (`worker/tracker.ts`), `updateOf` (`worker/tracker.ts`), `remember` and `rememberAll` (`worker/tracker.ts`), `notePageFacts` (`worker/tracker.ts`), `readdressSources` (`worker/tracker.ts`, at most `MAX_READDRESSED` = 200 moves a pass, `worker/tracker.ts`). Entry points: `propose` and `catalogue`; the reader's page fetch (`worker/index.ts`); the news cron, before the search (`worker/index.ts`). Other lookups by address: `alreadyHandled` (`worker/news.ts`), the reader trial's key (`worker/index.ts`), a holding's citation (`src/lib/office-form.ts`), the seed (`scripts/build-seed.ts`).

**States.** No column holds a state; all are derived from `sources.url` and `source_addresses`.

Of a source row:
- no address: `url` is null, a document with no public address. Nothing here touches it.
- stored in an older form: `url` differs from `sourceAddress(url)`. Rows written before `migrations/0027`, until the pass moves them.
- stored at its normalised address: the page has not said otherwise, because it was never fetched, could not be read, gave no address, or gave one that is not believed.
- stored at the address the page names for itself. Nothing in the row tells this from the state above.
- clashing: the address it would move to is held by another row. It stays where it is, and its own address is written to `source_addresses` against the holder. The pair is found by the query in `migrations/0027_source_addresses.sql`.

Of an address: unknown; the `url` of a source; remembered for a source; or both at once, which is the mark of a clash.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → stored | `propose` or `catalogue` finds no row at the canonical address and none at the address given | the Worker | `filed`; unique address; retried once |
| stored → moved to the page's own address | a read, or a reader's page fetch, gives a canonical address no row holds, and the row is the one found under the address given | the Worker | one commit that changes `url` and keeps the id (`updateOf`); the old and the given address are then remembered |
| older form → normalised | the news cron's pass, oldest first, 200 a pass | the Worker on a schedule | each move its own commit; of several rows that come to one free address the oldest moves (`worker/tracker.ts`) |
| → clashing | the pass finds the address held (`worker/tracker.ts`); a reader's page names an address another row holds (`worker/tracker.ts`); a read finds a row at the canonical address while another is stored at the address given (`worker/tracker.ts`) | the Worker | `INSERT OR IGNORE` into `source_addresses`; neither row changes |
| address → remembered | any of the above where the address given is not the address stored | the Worker | primary key on `url`, and `INSERT OR IGNORE`: the first source an address is remembered for keeps it |
| clashing → merged | no code | — | — |

**Invariants.**
- One row per stored address. Database constraint.
- The Worker normalises before it stores or compares: every caller listed above goes through `sourceAddress`. Confirmed by reading each.
- A row stored at an address is found before a row the address is only remembered for (`ORDER BY url = ?1 DESC`, `worker/tracker.ts`).
- A page's stated address is believed only when it is http(s), on the same site as the address asked for or a subdomain or parent of it, and not the home page for an inner page. It is checked against the address asked for, not where a redirect ended (`worker/article.ts`). A page with almost no text gives none (`worker/article.ts`). `http` is not made `https` and `www.` is not removed (`shared/schema.ts`).
- A move keeps the row's id, so its reports, proposals, article reads and archive attempts stay with it.
- The moves run in turn with `propose` and `catalogue` (`inTurn`).

**Gaps.**
- A clash has no way out. Nothing merges two rows, no page lists the pairs, and the pass reports only a count to the log each day (`worker/index.ts`). Until someone merges by hand, each row keeps its own reports, proposals, reads and archive attempts; the repeat rule (section 17), the story grouping (section 23) and the archiving pass (section 19) treat them as two sources. `alreadyHandled` is the one rule that looks across both. Confirmed.
- New evidence keeps landing on the duplicate: a reader's or an agent's address resolves to the row stored at it, even when that address is also remembered for the row at the canonical address. Confirmed by reading `sourceAt`.
- The canonical address is learned only by fetching. An agent's source is never fetched (section 18) and a lead whose page could not be fetched has none, so one page under `http` and `https`, or with and without `www.`, is two rows until a read supplies the page's own address.
- The browser has its own lookup: `sourceFor` matches a citation against `sources.url` alone, since `source_addresses` is not synced. An address the Worker would resolve through a remembered one gets a new row there, written through the room. Confirmed by reading; not run.
- A remembered address is never dropped or pointed elsewhere. A site that names one address for several inner pages (the check rejects only the home page and other sites) files them as one source, and later results under any of them are skipped as already read. Suspected; depends on what real pages state.
- The sync room accepts an editor's write of any `url`. No page writes one except the holding form, which normalises.
- The pass runs only from the news cron. Cron Triggers do not fire on a Preview (`README.md`), so rows there stay in the older form. Not verified.

**Interactions.** Decides which row sections 16 to 18 and 21 write to. Section 19 looks a page up in the archive by the stored address.

## 19. Wayback archive attempt

Governs the effort to get an archived copy of each reported source.

**Where.** `archive_attempts` (`migrations/0011_archive_attempts.sql`; `source_id` is the key and not a foreign key), `sources.archive_url`. All of `worker/archive.ts`: `step` (`worker/archive.ts`), `settle` (`worker/archive.ts`), the due rule (`worker/archive.ts`), `archiveSources` (`worker/archive.ts`), `archiveNow` (`worker/archive.ts`). Entry points: the cron (`worker/index.ts`, `ARCHIVE_CRON` at `worker/archive.ts`, `wrangler.jsonc`), `POST /api/archive` (`worker/index.ts`), the button (`src/components/ArchiveControls.tsx`, shown at).

**States.** Stored in `archive_attempts.outcome`, with `attempts`, `next_try_at`, `job_id`:

| State | Meaning | Due again |
| --- | --- | --- |
| (no row) | never tried | now |
| requested | Save Page Now accepted a job | at once |
| failed | no capture yet | 12 h, doubling: 12, 24, 48, 96, 192 |
| no_key | nothing found and no key to ask with | 7 days, or as soon as a key exists |
| gave_up | refused by the archive, or six failures in a row | never |
| archived | an address was stored on the source | never |

A run can also end in `stop` (the archive is down, rate-limiting or refusing the key). That writes nothing for the source it was on (`worker/archive.ts`). A manual request for a source with no address answers `no_url` and writes nothing (`worker/archive.ts`).

**Transitions.** One `step` per source: if a job was requested and there is a key, ask its status; else look for an existing capture near the time recorded (or the time asked); if found → archived; if a job had been asked for and nothing appeared → failed; if no key → no_key; else request a capture → requested. The scheduled pass then waits 90 seconds and asks each new job once (`worker/archive.ts`).

| Who | How |
| --- | --- |
| the Worker on a schedule | every six hours, the five oldest due sources (`worker/archive.ts`) |
| member | "Archive now": answered from the last attempt after `gave_up` or during a back-off (`worker/archive.ts`), five a minute per person across both tools (`worker/index.ts`) |
| editor | "Archive now": ignores back-off; or types an address, written straight to `sources.archive_url` |

**Invariants.**
- An address already on a source is never replaced by the pass (`worker/tracker.ts`).
- A source with an address is never asked about again (`worker/archive.ts`).
- The same source is not archived by two manual requests at once (section 22).
- The crons the code names are the crons `wrangler.jsonc` schedules. Held by a test (`test/worker/archive.test.ts`); a cron the handler does not know runs neither pass (`worker/index.ts`).

**Gaps.**
- `archive_attempts.outcome = 'archived'` and `sources.archive_url` null can both be true after an editor removes the address. The pass never picks it up again (no `next_try_at`); "Archive now" still works for it, and the README says so (`README.md`). Confirmed.
- `archiveNow` clears the candidate's outcome before stepping (`worker/archive.ts`), so a job already in flight is not asked about and, with a key, a second capture is requested. A member can do this too: a `requested` row is due at once, so the back-off check passes. Confirmed.
- The scheduled pass takes no claim, so it and a manual request can work one source at the same time. The last `INSERT OR REPLACE` wins the attempt row. `setArchiveUrl` reads the address and then commits, outside `inTurn`, so two finds can both write. Confirmed that no claim is taken; the outcome of a real overlap is suspected.
- Every write of a scheduled run carries the time the run was scheduled (`worker/index.ts`, `worker/archive.ts`), so back-off is counted from the start of the run, including for a job settled after the 90-second wait.
- A member is told a `no_key` source "was asked recently" for seven days even after a key is set (`worker/archive.ts`); the pass picks it up at once.
- The lookup uses the source's stored address. A source moved to its canonical address (section 18a) after a capture was requested under the old one is looked up under the new one, and can count as a failure. Suspected.

**Interactions.** Reads section 18's "reported". Writes through the room so browsers see the address.

## 20. News run

Governs one run of the news search: scheduled, started by an editor for every question in the news, or started by an editor as a search of past coverage for one question (section 20a).

**Where.** `news_runs` (`migrations/0016_news_run_steps.sql`), `news_run_steps` (`migrations/0016_news_run_steps.sql`), types `shared/news-run.ts`. `runNewsSearch` (`worker/news.ts`), `runPastSearch` (`worker/news.ts`), `recorded` (`worker/news.ts`), `runLog` (`worker/news.ts`), `queueState` (`worker/news.ts`), `searchNews` (`worker/news.ts`), `searchQuestion` (`worker/news.ts`), `listRuns` and `runWithSteps` (`worker/news.ts`). Entry points: the cron (`worker/index.ts`; `NEWS_CRON`, `worker/news.ts`; `wrangler.jsonc`), `POST /api/editor/news-search` (`worker/index.ts`), `POST /api/editor/past-search` (`worker/index.ts`). Reading it back: `GET /api/editor/news-runs` and `/news-runs/<id>` (`worker/index.ts`), `runStatus` (`src/lib/news-trace.ts`), `applyStep` (`src/lib/news-trace.ts`), `useStartedRun` and `NewsRunView` (`src/components/NewsSearch.tsx`), `/editors/news-runs` (`src/routes/_editor.editors.news-runs.tsx`).

**States.**
- Stored `outcome`: running, skipped, searched, stopped, failed. Stored `started_by`: cron, editor.
- Derived kind: a search of past coverage is an editor's run whose first step, the plan, carries `past`. The list reads it with `json_extract` from the step at `seq` 0 (`worker/news.ts`). No column on the run holds it.
- Derived in the browser: a run still `running` an hour after it started is shown as not finished (`src/lib/news-trace.ts`). The row is never updated. Within a run's trace, an article is `reading` until its `read` step arrives (`src/lib/news-trace.ts`).
- Derived, whether the queue is attended (`queueState`): nothing automated is pending, or an automated proposal was reviewed in the last day. Automated means origin `news_search` or `model`, whichever kind of run queued it.
- Inside a run, in memory (`RunSoFar`, `worker/news.ts`): `reads` (up to 15), `modelDown`, `tried`, `deferred`. One per run, shared by every question the run searches.

- Stored settings, one row of `reader_settings` (`migrations/0035_reader_settings.sql`): `frequency` in hourly, six_hourly, twice_daily, daily, asked, starting as daily, where any other value reads as daily (`frequencyOf`, `shared/news-run.ts`); and `name_near_quote` (section 21), off at the start. Read by `readerSettings` and written by `saveReaderSettings` (`worker/reader-settings.ts`), behind `POST /api/editor/news-reader`. An editor changes them on `/editors/news-reader`.
- Derived, whether a scheduled search is due (`searchIsDue`, `shared/news-run.ts`): one of the frequency's hours has begun since the last run started by the cron, whatever came of it, or there has been none. Never for `asked`. The cron fires every hour. A firing that is not due writes no run.

**Transitions.**

| Transition | When |
| --- | --- |
| → running | the row is written first, in the background (`worker/news.ts`) |
| → skipped, or skipped again | a scheduled run that is due, and the queue is not attended (`recordSkip`, `worker/news.ts`). If the last scheduled run was skipped too, its row is moved to now and no row is added. An editor's run of either kind is never skipped. |
| running → searched | every query ran and the report has no error |
| running → stopped | a search call failed, the queue was full (429 from `propose`), or a model call failed |
| running → failed | the run threw |

Each firing of the cron first moves source addresses (section 18a), whether or not a search is due. A run searches each question that is in the news, not archived, not in a demo body, and open or closing after the site's day, with four queries naming the month in the site's time zone (`worker/news.ts`).

Per search hit that names one to three people on the roster (`peopleInHit`, `worker/leads.ts`; a person is found by their name, their sort name or one of their other names, `rosterMatcher`, `worker/leads.ts`): skip if tried this run or already handled (section 21); defer if 15 articles were read or the model is down; else read it and record a step.

**Invariants.**
- Steps are written in order, one at a time (`worker/news.ts`).
- An editor's run that cannot be recorded still runs. A scheduled one does not, since without its row it would be due again every hour (`worker/news.ts`).
- Only an editor starts a run by hand: both endpoints sit behind the `/api/editor/` role check, read from the session (`worker/index.ts`).
- A scheduled run is awaited by the handler; an editor's run is awaited by its request, which stays open until the run ends (`answerWhenRun`, `worker/index.ts`).

**Gaps.**
- Nothing stops two runs at once, and there are now three ways to start one: the cron, "Search the news now", and a past-coverage search. The only guard is the button a browser disables while its own run is going. For the news search that holds over a visit to another page (`newsSearchRun`, `src/components/NewsSearch.tsx`, `src/routes/_editor.q.$slug.past.tsx`). Each run has its own cap of 15 reads, so overlapping runs multiply fetches and model calls. Two runs that reach one article for one question both find it not handled, both fetch it and both call the model. `propose` then takes them in turn: the second run's automated items are repeats and are dropped, so one proposal is queued, and the second run records the read as `no_acts`, usually over the first run's `queued` row (`INSERT OR REPLACE`, `worker/news.ts`). Confirmed by reading every step; not run.
- An editor's run lives as long as its request. A request that ends early leaves the row `running`, shown after an hour as not finished. In the browser any answer to the request frees the button, and a failed one shows "could not be started" while the run may still be going (`useStartedRun`, `src/components/NewsSearch.tsx`). Suspected: how long the platform keeps a Worker after its client goes was not verified.
- After a model call fails, later hits are deferred and nothing is queued for them (`worker/news.ts`). The run page says they are left for the next run.
- A run id the browser sends twice would fail the first insert quietly, attach steps to the earlier run where their sequence numbers are free, and overwrite its outcome. The id is checked for shape only (`worker/index.ts`), on both endpoints.
- The roster query takes everyone with any role in the question's bodies and ignores the question's chamber (`worker/news.ts`); `rosterOf` in the browser applies the chamber (`src/lib/build-tracker.ts`). The reading context then lets every person passed in be read on the question itself (`worker/reader.ts`). `propose` refuses such an item, since `isPutTo` applies the chamber, so nothing wrong is queued; the cost is a fetch and a model call, and a read recorded as `no_acts`. Confirmed.
- A sub-question marked in the news is searched as a question of its own, unless the question above it is closed or archived. The form offers the checkbox on every question (`src/components/QuestionForm.tsx`).
- The skip rule compares `reviewed_at`, which the reviewing editor's browser stamps (`src/components/review/CardStack.tsx`), with the Worker's clock. A browser clock a day or more out moves the rule by as much. Confirmed.
- A skipped scheduled run needs an editor's review of an automated proposal to resume. If the only waiting automated proposals are ones no editor will review, the search stays off; an editor's manual run still works. What a past-coverage search queues counts too (`README.md`).
- If the plan step is not written, a past-coverage run reads as a plain editor's run and is left off its question's list. Steps are written best-effort.
- Nothing deletes old runs or steps. The list shows the latest 60 (`worker/news.ts`).

**Interactions.** Reads section 6 (eligibility), section 16 (the skip rule). Writes sections 16, 18, 18a and 21. The browser's following of a run is in section 34.

## 20a. Past-coverage search request

Governs what an editor asks for when searching an earlier stretch of time for one question, up to the run it starts.

**Where.** The page (`src/routes/_editor.q.$slug.past.tsx`), linked from the question's edit page (`src/routes/_editor.q.$slug.edit.tsx`). `pastSearchSchema` (`shared/news-run.ts`), `MAX_PAST_MONTHS` (`shared/news-run.ts`), `monthSpan` (`shared/news-run.ts`), `pastMonths` (`shared/news-run.ts`), `isOnSite` (`shared/news-run.ts`). `startPastSearch` (`worker/index.ts`), `planPastSearch` (`worker/news.ts`), `pastQueries` (`worker/news.ts`), `searchPast` (`worker/news.ts`).

**States.**
- A request is refused before any run exists, or accepted and becomes a run of section 20. Refusals: 401 or 403 (not an editor), 400 (a bad run id, input the schema rejects, a first day after today, an archived question or one under a closed or archived question), 404 (no such question), 503 (the check itself failed). A 500 is left to mean a run that was recorded and holds its own outcome (`worker/index.ts`).
- Derived from the range: the months searched, each once, up to today and at most 12.
- On the page, in component state: the form's four fields, the problems the schema found, the run this page started, and the list of earlier searches for the question, read again when a run starts and when it ends (`src/routes/_editor.q.$slug.past.tsx`).

**How it differs from the scheduled run.**

| | Scheduled or "Search the news now" | Past coverage |
| --- | --- | --- |
| Who starts it | the cron, or an editor | an editor only |
| Questions | every question in the news that is open or closes later, not archived, not in a demo body | one question the editor chose, open or closed, not archived and not under a closed or archived one; being in the news is not required and a demo body is not excluded |
| Queries | four fixed ones per question, naming the current month | the editor's words plus each month of the range and the site, if given |
| Hits read | any that name one to three people on the roster | the same, and only those on the site when one is given (`worker/news.ts`) |
| What the model is told | open sub-questions and linked questions; a seat or office held on the day | also closed ones; a seat or office held at any time (`pastCoverage`, `worker/reader.ts`) |
| Skipped when the queue is unattended | the scheduled run only | never |
| Run row, steps, read cap, read log, `propose` | shared: one `searchQuestion` serves both (`worker/news.ts`) | shared |

**Invariants.**
- A refused request records no run and makes no search: the check runs before `runLog` (`worker/index.ts`). Held by tests (`test/worker/past-search.test.ts`).
- One schema checks the input in the browser and in the Worker (`src/routes/_editor.q.$slug.past.tsx`, `worker/news.ts`), and one function decides whether the question takes evidence in both (`takesEvidenceOn`, `src/routes/_editor.q.$slug.past.tsx`, `worker/news.ts`).
- A run makes at most 12 searches (the schema's check and `pastMonths`).
- The same search run again carries on: it reads what `alreadyHandled` has not seen for the question (section 21).

**Gaps.**
- No lock against another run of any kind (section 20).
- The dates choose month names only. Results are not filtered by date, so articles from outside the range are read (`README.md`).
- A demo body's question can be searched; the scheduled search excludes demo bodies (`worker/news.ts`). `planPastSearch` does not read the body. Confirmed.
- Running a search again repeats every search call before it reaches unread results.

**Interactions.** Starts a run of section 20. Reads section 6 (archived). The page's form is a component flow for section 34.

## 21. Article read: one article for one question

Governs whether an article has been looked at for a question, and what came of it.

**Where.** `article_reads` (`migrations/0018_reads_point_at_sources.sql`; the key is the source row and the question). `alreadyHandled` (`worker/news.ts`), `recordRead` (`worker/news.ts`), `readOneArticle` (`worker/news.ts`), `fetchArticle` (`worker/article.ts`), `readingContext` (`worker/reader.ts`), `readArticle` (`worker/reader.ts`), `draftFromReading` (`worker/reader.ts`), `leadFromHit` (`worker/leads.ts`).

**States.**
- In memory, the outcome of one read (`ArticleOutcome`, `worker/news.ts`): `acts`, `no_acts`, `not_read` (with an `unread` reason, and whether the model call itself failed).
- Stored per source and question: `queued`, `no_acts`, `not_read`.
- Step outcomes shown to the editor (`shared/news-run.ts`): queued, lead, nothing, failed.
- Per act the model returns: kept, or dropped for one of six reasons, checked in this order (`worker/reader.ts`): a person the article was not read for; a question not put to that person; words not in the article; when editors ask for it, the person not named within 300 characters of the words (`isNamedNear`, `worker/quote-rules.ts`); a repeat of a person and question; past eight acts. A kept act's date after the last day an act can have is dropped and the act kept undated (`worker/reader.ts`).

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
- A kept act's words are in the fetched text. Checked after folding case, spaces, quote marks and dashes, and needing ten characters (`worker/reader.ts`). No setting turns this off.
- A kept act is on a question the context lists for its person (`worker/reader.ts`), and `propose` checks again against the built record (section 16).
- A read counts toward the run's 15 as soon as it starts, whether or not the page could be fetched (`worker/news.ts`).

**Gaps.**
- `not_read` is final. An article that could not be fetched once, or that met a failed model call, is never tried again for that question, even if the cause was temporary (a timeout, a 429, a spending limit). The read row and the lead's item each block it. Confirmed.
- Who a question is put to is worked out three times: the roster query (`worker/news.ts`), the reading context's SQL (`worker/reader.ts`) and `isPutTo` in the built record. They differ. The SQL ignores the main question's chamber. On an ordinary run it counts a seat or office only if held on the day, where `isPutTo` counts one held at any time. It lists a sub-question or linked question that is open even when archived: the archived test applies only to closed ones on a past search (`worker/reader.ts`). `propose` is the last check, so the looser side costs a read and the stricter side loses acts. Confirmed.
- An article first seen under another address is read once more before its canonical address shows it is on file; the address is then remembered.
- An item on a linked question, queued while the article was read for another question, makes `alreadyHandled` skip that article when the linked question is itself searched, though it was never read for that question's roster. Confirmed for the query (`worker/news.ts`); how often it loses anything is suspected.
- A full queue is found only after an article has been fetched and read, and that read is not recorded.
- "The question no longer exists" is recorded with the reason `model_failed` (`worker/news.ts`).
- The model path can attach a concrete weight to a `says` act (section 12).
- The reader trial (`dryRunArticle`, `worker/news.ts`) shares `readOneArticle` and writes nothing to `article_reads`; its result is kept in `tool_runs` (section 22).

**Interactions.** Driven by sections 20 and 20a. Writes sections 16 to 18a.

## 22. Tool run: one reader trial or one archive request at a time

Governs the claim a signed-in person's request takes while it runs, and the reuse of a reader trial's answer.

**Where.** `tool_runs` (`migrations/0023_editor_roles.sql`). `claimRun`, `finishRun`, `dropRun` (`worker/tool-runs.ts`). Callers: `toolUser`, `handleReadArticle`, `handleArchive` (`worker/index.ts`). The trial's form (`ReadArticleTrial`, `src/routes/_reviewer.news.review.tsx`) and what it shows (`trialView`, `src/lib/reader-trial.ts`).

**States.** Per tool and target, derived from the row and the clock: free (no row, or a running row older than five minutes, or a finished row with no result, or a reader-trial result older than a day); running; finished with a reusable result (reader trial only). A trial's target is the question id and the page's normalised address as given (`worker/index.ts`); an archive request's is the source id.

**Transitions.** Claim (one statement, so two requests cannot both claim, `worker/tool-runs.ts`); finish with a result or with none; drop. An archive request always drops its row when it ends (`worker/index.ts`). A change of the news reader's quote rule drops every reader trial's row, so one still running stores no answer (`saveReaderSettings`, `worker/reader-settings.ts`), since its answer was given under the other rule. A reader trial keeps its result unless it returned an error, and drops the row if it threw (`worker/index.ts`).

**Who.** Any signed-in person. Members are limited to five a minute across both tools; editors are not (`worker/index.ts`).

**Invariants.** One running request per target for five minutes. Held by the single statement.

**Gaps.**
- A request whose Worker stops mid-way leaves a running row that blocks the target for five minutes. A request still running after five minutes can be claimed again while the first goes on.
- A trial that could not read the page is kept and reused like one that could: `not_read` carries no `error`, so it is stored (`worker/index.ts`, `worker/news.ts`). A page that timed out, or a model call that failed, is answered from the store for a day. The answer carries `reused_from`, which the page does not show. Confirmed.
- A reused answer is up to a day old and does not reflect a changed roster or new sub-questions.
- The comment in `src/lib/reader-trial.ts` names the endpoint `/api/editor/read-article`; the route is `/api/read-article` (`worker/index.ts`).

**Interactions.** Guards sections 19 and 21's manual entry points only. The scheduled archive pass and the news runs take no claim.

## 23. News feed entry

Governs what appears in `/news` and the Atom feed, as a published story or a waiting one.

**Where.** Not stored. `buildStories` (`src/lib/feed.ts`), `buildWaiting` (`src/lib/feed.ts`), `mergeFeed`, `feedPage`, `pageHolding` (`src/lib/feed.ts`), the page (`src/routes/news.tsx`), the cards (`src/components/Story.tsx`), the Atom feed (`worker/feed.ts`, `worker/atom.ts`).

**States.**
- A report is in a published story when its act has a reading on a matching question whose editors' verdict is `published` (`src/lib/feed.ts`). Stories are keyed by source row and the report's creation time (`src/lib/feed.ts`).
- An item is in a waiting story when its proposal is pending, it has an act, its claim's verdict is `waiting` and the claim has a reading (`src/lib/feed.ts`).
- A story item is "new" if its act was created at or after its report; otherwise it is shown as "already on the record" (`src/lib/feed.ts`, `src/components/Story.tsx`, `worker/atom.ts`). It is not new when the report was written later than the act: an editor published an entry as an act already on file, or a same-act mark shows a later report under an older act.
- A linked proposal (`?proposal=`) is: waiting (opened and scrolled to), reviewed (a note says so), or absent (`src/routes/news.tsx`).
- A published story's time is the first editor's decision that one of its acts says something (`firstPublished` and `storyTimes`, `src/lib/feed.ts`), and never before its report was written. Where acts are marked as the same, it is the first moment the decisions and marks on file by then showed the act as published, so an act published by a mark takes the time of the mark. A waiting story's time is when its proposal came in. The feed is in order of those times, newest first.
- In the address: `recordOnly` (no proposal table is loaded) and `before`, a cursor that names a place in the order and not a story (`src/lib/feed.ts`).

**Transitions.** Follows sections 9, 11, 16 and 17.

**Invariants.**
- The Atom feed never carries anything waiting: it loads no proposal tables (`worker/feed.ts`).
- `/news` and the Atom feed time a story the same way: both call `buildStories`. The time is worked out from every report on file, so a filter does not change it. Tested (`src/lib/feed.test.ts`, `test/worker/feed.test.ts`, `test/e2e/feed.spec.ts`).
- An Atom entry's `updated` does not move back. Stopped and replaced publishing decisions still count toward the time, so a story that leaves the feed when its decisions do, and returns, has the time it had. Its `id` holds the time the report was written, which does not change (`worker/atom.ts`).

**Gaps.**
- A second person published from the same proposal a week later joins the story where it already is. Neither its place on `/news` nor its entry's `updated` shows that it changed.
- Acts marked as the same are timed from the marks and stops on file now, which do not keep their history (sections 9 and 24). Separating two acts, pointing a mark at another act, a mark that drops a second report from one source, and stopping the same editor's work a second time can each move a story published that way up the feed.
- A publishing decision whose author's work was stopped still counts when its act is marked the same as a waiting one, so the waiting act is timed by the mark even if it is published later. Leaving such decisions out would move an entry's `updated` back when the work is restored.
- A decision copied by migration 0031 has the time its review was last changed, so a review corrected before then times its story by the correction.
- Membership follows the editors' verdict, so a story leaves the published feed when the work of the editor who decided it is stopped and no earlier decision stands (section 11). An editor's own submission waits like anyone's (section 16).
- The Atom feed prints "on null" for an act with no date (`worker/atom.ts`); the page shows such an act as undated (`src/components/Story.tsx`). An undated act can be published: the form's date is optional (`shared/schema.ts`) and the model's can be null. Confirmed.
- One page with two unmerged source rows (section 18a) is two stories.
- The Atom feed is cached for five minutes per filter pair (`worker/feed.ts`).

**Interactions.** A read-only view over sections 9, 11, 13, 15, 16, 17 and 18.

---

# Part E. People who sign in

Read for this part, beside the app's own code: `party-db` 0.2.0 (`node_modules/party-db/src/server/core.ts`, `access.ts`, `d1-adapter.ts`, `statements.ts`, `columns.ts`, `party-db-server.ts`, `src/client/party-db.ts`, `sync-client.ts`, `collection.ts`), and from Better Auth 1.7.27 the admin plugin (`node_modules/better-auth/dist/plugins/admin/admin.mjs`, `routes.mjs`, `has-permission.mjs`, `schema.mjs`), the email one-time-code plugin (`dist/plugins/email-otp/index.mjs`, `routes.mjs`), the rate limiter (`dist/api/rate-limiter/index.mjs`), the session route (`dist/api/routes/session.mjs`) and the API key plugin (`node_modules/@better-auth/api-key/dist/index.mjs`, the session hook, key validation, and the create and delete routes). Library paths below are given from `node_modules/`.

## 24. Account role and deactivation

Governs who is a member, who is an editor, who can sign in, whether a deactivated person's reviews and decisions count, and how the first editor is made.

**Where.** Better Auth: `auth_users.role`, `banned`, `banReason`, `banExpires` (`migrations/0023_editor_roles.sql`), `isAnonymous` (`migrations/0020_agents.sql`). Public copy: `people.role`, `people.deactivated_at` (`migrations/0023_editor_roles.sql`), `people.reviews_stopped_at` (`migrations/0025_reviews_stopped.sql`), `people.kind` (`migrations/0020_agents.sql`). View `active_editors` (`migrations/0023_editor_roles.sql`), triggers (`migrations/0023_editor_roles.sql`). `roleOf` (`shared/account-roles.ts`), `ROLE_RIGHTS` (`shared/account-roles.ts`), the two sets of choices (`shared/account-roles.ts`). The admin plugin (`worker/auth.ts`), the request hooks (`worker/auth.ts`), the database hooks (`worker/auth.ts`), `isAgent`, `isLastEditor`, `hasActiveEditor` (`worker/auth.ts`), `grantFirstEditor` (`worker/auth.ts`), `sessionOf` and `isBanned` (`worker/auth.ts`), `signedInAccount` and `signedInPerson` (`worker/auth.ts`). `handleSetup` (`worker/index.ts`). `addPerson` and `syncAccount` (`worker/tracker.ts`), the room's `auth` hook (`worker/tracker.ts`). `stoppedWork` (`src/lib/build-tracker.ts`), `nameHidden` (`shared/schema.ts`). Pages: the Accounts table on `/editors/accounts` (`src/routes/_editor.editors.accounts.index.tsx`), one account and what it posted (`src/routes/_editor.editors.accounts.$personId.tsx`, `postedBy` in `src/lib/posted.ts`), the Deactivate and Reactivate dialog (`src/components/AccountControls.tsx`), the browser's `isLastEditor` (`src/lib/auth.ts`).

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
- The retired `editors` identity is an editor who is banned (`migrations/0023_editor_roles.sql`). The news reader is an agent row, `news-reader` (`migrations/0022_reviews_come_in.sql`).

The dialog in `AccountControls` holds: closed; open with no choice; open with a choice; busy; closed with an error under the button. A deactivated person whose reviews were never stopped has no dialog: Reactivate sends `leave` at once (`src/components/AccountControls.tsx`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → member | first sign-in, or an agent's sign-up; the `user.create.after` hook calls `addPerson` (`worker/auth.ts`), which writes role member | the person; the Worker | Better Auth's admin plugin gives a new account its default role, member (`better-auth/dist/plugins/admin/admin.mjs`) |
| member → editor | the role select on `/editors/accounts` (`src/routes/_editor.editors.accounts.index.tsx`) | editor | Better Auth's right `set-role` (`plugins/admin/routes.mjs`); the hook refuses a role that is not exactly one of the two, and an agent (`worker/auth.ts`) |
| no editor → first editor | `POST /api/setup` | a signed-in person, not an agent (`worker/index.ts`) | one SQL statement (`worker/auth.ts`); `FIRST_EDITOR_EMAIL` if set |
| editor → member | the same select | editor | hook (`worker/auth.ts`) and trigger refuse the last editor who can act |
| active → deactivated | Deactivate (a ban), choosing `keep` or `stop` | editor, never on their own account (`plugins/admin/routes.mjs`) | Better Auth's right `ban`; `hooks.before` refuses a ban without a choice (`worker/auth.ts`). The ban deletes the person's sessions (`plugins/admin/routes.mjs`). `stop` sets `reviews_stopped_at` to the deactivation time; `keep` leaves it as it was |
| deactivated → active | Reactivate, choosing `restore` or `leave` when their reviews were stopped | editor | Better Auth; `restore` clears `reviews_stopped_at`, `leave` or no choice keeps it (`worker/tracker.ts`) |
| ban or unban → public copy | the request's `hooks.after` calls `syncAccount` with the choice (`worker/auth.ts`): one write of role, `deactivated_at` and `reviews_stopped_at`, then the person's sockets are closed | the Worker | tested (`test/worker/roles.test.ts`) |
| any other change to the account → public copy | the `user.update.after` hook calls `syncAccount` without a choice (`worker/auth.ts`) | the Worker | tested for a role (`test/worker/roles.test.ts`) |
| ban expired → active | the person's next sign-in, if the ban carried an expiry (`plugins/admin/admin.mjs`) | the person | Better Auth; see Gaps |

An editor's rights through Better Auth's admin routes are `set-role` and `ban` only (`shared/account-roles.ts`). Read in `plugins/admin/routes.mjs`: listing or getting users, creating, updating, removing and impersonating users, setting a password and revoking sessions each need a right editors do not hold, and answer 403. `/admin/update-user` checks the right `update` before it looks at a role or a ban in its body (`routes.mjs`), so it is not a second way to change either. Better Auth's own `/delete-user` is off unless enabled in config (`better-auth/dist/api/routes/update-user.mjs`), and this app does not enable it. `role`, `banned`, `banReason` and `banExpires` cannot be set by a person on their own account (`plugins/admin/schema.mjs`, `input: false`). So an account is never deleted, and its role and ban change only through the routes in the table.

**Invariants.**
- At least one editor who can act, once there is one. Three layers: the pages disable the controls (`src/routes/_editor.editors.accounts.index.tsx`, `src/routes/_editor.editors.accounts.$personId.tsx`), the hook refuses with a reason, the triggers refuse inside the write. Tested (`test/worker/roles.test.ts`, `scripts/migrations.test.ts`). The pages work it out from the public copy and the Worker from `active_editors`.
- Only one person becomes the first editor. One statement; tested (`test/worker/roles.test.ts`, `test/worker/first-editor.test.ts`).
- An agent is never an editor. The hook (`worker/auth.ts`, reading `auth_users.isAnonymous`) and `/api/setup` (`worker/index.ts`, reading `people.kind`, and refusing any request with a key); no database rule. The page shows an agent's role as text (`src/routes/_editor.editors.accounts.index.tsx`).
- `people.role` and `people.deactivated_at` equal the Better Auth values. Kept by hooks only. Nobody writes `people` through the sync room (`shared/schema.ts`, tested at `test/worker/sync.test.ts`).
- The Worker and the sync room read the role from the session, never from the public copy (`worker/auth.ts`, `worker/tracker.ts`). The session's user is read from the database on each request: this app does not turn on Better Auth's cookie cache (`better-auth/dist/api/routes/session.mjs`). A request with an API key is given the member role whatever its owner's is (`roleIn`, `worker/auth.ts`; section 26). The public copy of the role is read for display only. `people.kind` and the two stop columns, also public copies, are what section 11 reads.
- A deactivated account has no session anywhere. A ban deletes its sessions and refuses a new one (`plugins/admin/routes.mjs`, `plugins/admin/admin.mjs`). Better Auth's API key plugin builds a session from a key without creating one, so that check never runs for a key (`@better-auth/api-key/dist/index.mjs`); `sessionOf` checks `banned` itself (`worker/auth.ts`), the room's `auth` hook takes no key and checks `banned` on a session (`worker/tracker.ts`), and `route` reads the session of any key sent to Better Auth's own routes first (`worker/index.ts`). Tested (`test/worker/roles.test.ts`, `test/worker/mcp.test.ts`).
- A deactivated person's display name is not shown: comments, the list of deciders and reviewers, and `get_record` show "A deactivated account" or null (`nameHidden`; `src/components/Discussion.tsx`, `shownName`, `src/lib/reviewers.ts`, `worker/mcp.ts`, `worker/mcp.ts`). The retired `editors` identity keeps its name. Editors still see the name on `/editors/accounts`.
- The deactivation and the stopping of reviews reach every browser as one update, so none sees the person deactivated with their reviews still counting. Tested (`test/worker/roles.test.ts`).

**Gaps.**
- Nothing protects the two built-in identities. The hooks do not name them (`worker/auth.ts`), and the Accounts table leaves out only `editors` (`src/routes/_editor.editors.accounts.index.tsx`). An editor's direct request to `/api/auth/admin/unban-user` for `editors` makes it an editor who can act; the last-editor checks then count it, so the last person who is an editor can make themselves a member, after which no one can sign in as an editor and `/api/setup` answers that no setup is needed. `/api/auth/admin/set-role` for `editors` changes no reading, since no reading reads a role. The news reader is listed with a Deactivate button; deactivating it with `stop` stops every reading it has given and will give from counting, and the search goes on writing as it (`worker/tracker.ts`). Confirmed by reading the hooks, the routes and the trigger; not run.
- `addPerson` always writes `role: 'member'` and no deactivation (`worker/tracker.ts`), and `syncAccount` returns without writing when the person has no public row (`worker/tracker.ts`). If the row is missing when a role is granted and is added later by the fallback in `signedInPerson` (`worker/auth.ts`), the copy says member while Better Auth says editor. The person can act as an editor everywhere, and what they decide stands; pages that show the copy call them a member. Confirmed as a code path; it needs the first `addPerson` to have failed.
- `handleSetup` grants the role with raw SQL, which runs no Better Auth hook, then calls `syncAccount` itself (`worker/index.ts`). If that call fails, a second `POST /api/setup` answers 409 and nothing copies the role. The person can repair it by choosing Editor on their own row, which the page allows while the copy says member. Confirmed as a code path.
- A ban can carry an expiry. The page sends none (`src/components/AccountControls.tsx`) and the config sets no default, but the route takes `banExpiresIn` (`plugins/admin/routes.mjs`) and the hook does not refuse it. After the expiry a person is reactivated by their next sign-in, with their reviews left as they were; until then `banned` is still set, so the copy says deactivated. An agent is never reactivated this way, because a key makes no session. Confirmed by reading; not run.
- The choice for the reviews travels as an extra field, `reviews`, in the ban and unban requests. The plugin ignores it, so the request hooks carry it. The routes do not check the account's current state: a second ban with `stop` of someone already deactivated, or an unban with `restore` of someone active, changes `reviews_stopped_at` alone. No control sends either. Confirmed by reading.
- On the pages, reviews can be stopped or restored only while deactivating or reactivating.
- A deactivated person's name is still in the synced `people` row, which every reader is sent.
- "Last seen" on `/editors/accounts` is the `updatedAt` of the person's latest session (`worker/index.ts`). Better Auth moves that time when it extends a session, at most once a day (`better-auth/dist/context/create-context.mjs`, `api/routes/session.mjs`). It is missing after a sign-out or a ban, and for an agent, whose key makes no session row. Confirmed by reading.

**Interactions.** Section 11 reads `people.role`, `kind` and the two times. Section 28 closes sockets on a change. Section 33 drives the first-editor transition. Section 26 covers keys.

## 25. Sign-in code and session

Governs how a reader becomes signed in, and stays so.

**Where.** Better Auth's email one-time-code plugin (`worker/auth.ts`), `auth_verifications`, `auth_sessions` (`migrations/0014_reader_identity.sql`), `SIGN_IN_CODE_MINUTES` (`shared/schema.ts`), `sendCode` (`worker/auth.ts`), the route guard (`worker/index.ts`). Browser: `CodeSignIn` (`src/components/SignIn.tsx`), the one dialog and what opens it (`src/components/SignIn.tsx`), `SignedInOnly` (`src/components/SignIn.tsx`), the session subscription (`src/lib/auth.ts`), `useSession` and `useSignedIn` (`src/lib/auth.ts`), `postAsReader` (`src/lib/auth.ts`). `CodeSignIn` is also the first two steps of `/setup` (`src/routes/setup.tsx`).

**States.**
- Server, per email address: no code; a code outstanding (five minutes, with a count of wrong tries kept beside it in `auth_verifications.value`); used; locked after three wrong tries; expired.
- Server, per browser: no session; a session (seven days, extended when it is used more than a day after it was last extended; `better-auth/dist/context/create-context.mjs`); a session ended by sign-out, by a ban, or by expiry.
- Browser session: pending; nobody; someone, with their id, email address and role. The person's public row is a separate read and can arrive later (`src/lib/auth.ts`).
- Browser dialog: closed; asking for an email; asking for the code; each with busy and error. It holds a title and what to do once signed in.

**Transitions.**

| Transition | Trigger | Enforced |
| --- | --- | --- |
| no code → code sent | "Email me a code" | 6 posts a minute per IP address in the Worker (`worker/index.ts`), then Better Auth's 3 a minute per IP address on that route (section 26a). A new code is made on each ask (`plugins/email-otp/routes.mjs`) |
| code → session | the right code | Better Auth: the code is taken out of the table before it is compared, so it works once and two tries cannot race (`plugins/email-otp/routes.mjs`); a new account is made for a new address (`routes.mjs`) |
| code → locked | a third wrong try | Better Auth (`routes.mjs`); tested (`test/worker/identity.test.ts`) |
| code → refused | the right code for a deactivated account | the admin plugin refuses the session (`plugins/admin/admin.mjs`); tested (`test/worker/roles.test.ts`) |
| session → none | "Sign out", deactivation, or seven days unused | Better Auth |
| code step → email step | "Use another address" | browser |

On any change of the signed-in id the browser resets its sync (`src/lib/auth.ts`). A 401 on a post made with `postAsReader` makes the browser re-read the session (`src/lib/auth.ts`). When the room closes the person's sockets after a role change or a deactivation, the browser re-reads the session (`src/lib/auth.ts`).

The IP address and browser string on a session row are cleared once the sign-in is more than 14 days old (`SIGN_IN_DETAILS_DAYS`, `shared/instance.ts`), by `clearSignInDetails` (`worker/sign-in-details.ts`) at the start of each scheduled pass. The session goes on. Tested (`test/worker/private-details.test.ts`). No cron runs on a Preview, so nothing is cleared there.

**Invariants.**
- A code works once.
- The email address is never sent to a browser other than its owner's: `people` has no such column (`shared/schema.ts`), and an editor's rights include no route that returns one (tested at `test/worker/roles.test.ts`, `test/worker/identity.test.ts`).
- Reading the session is never refused for being too frequent (`worker/auth.ts`; `better-auth/dist/api/rate-limiter/index.mjs`; tested at `test/worker/identity.test.ts`).
- Every Worker route and every room connection and write reads the session afresh; none trusts a role or id sent by the browser.

**Gaps.**
- The code is sent in `waitUntil` and failures are only logged (`worker/auth.ts`, `worker/auth.ts`). With `EMAIL_FROM` unset the dialog moves to the code step and no code arrives.
- The dialog shows "That code did not work" for every refusal except too many tries (`src/components/SignIn.tsx`): an expired code, a third request in a minute from one address, and a deactivated account, which Better Auth answers with its own reason. A deactivated person is not told why they cannot sign in. Confirmed by reading.
- The dialog's `then` callback (open the form, focus the comment box) runs when the sign-in call returns, before the person's row has synced; the forms that need the row wait on `peopleReady` (`src/components/Discussion.tsx`).
- The code is kept in `auth_verifications` as plain text (`plugins/email-otp/index.mjs`; the README's local sign-in steps read it from there).

**Interactions.** Creates the `people` row (section 24), opens section 27's dialog, changes section 28's connection. Section 26a holds the limits.

## 26. Agent sign-up and API key

Governs how an agent gets an identity and proves it.

**Where.** `sign_up` (`worker/mcp.ts`), `whoami` (`worker/mcp.ts`), who sent a request (`worker/mcp.ts`), the anonymous and API-key plugins (`worker/auth.ts`), `auth_api_keys` (`migrations/0020_agents.sql`), `KeyRefused` and `sessionOf` (`worker/auth.ts`), the blocked routes and the key check on Better Auth's own routes (`worker/index.ts`), the answer to a refused key (`worker/index.ts`).

**States.**
- Account: none; an account with a name and a key. In between, while `sign_up` runs: an account with no name, then a name and no key.
- Key, as Better Auth validates it on each request (`@better-auth/api-key/dist/index.mjs`): valid; unknown; disabled; expired (the key is deleted when found expired); over its limit of 120 requests a minute (`worker/auth.ts`). A key made by `sign_up` has no expiry.
- Key whose owner is deactivated: Better Auth accepts it and the Worker refuses it (section 24).

A key becomes a session inside Better Auth's request hook: the key is validated, its owner is read from `auth_users`, and a session object is built with the key as its token. No row is written to `auth_sessions` (`@better-auth/api-key/dist/index.mjs`). The owner's ban is therefore read afresh on every request. That session also names the owner's role, which the Worker does not use for a key (see Invariants).

**Transitions.** `sign_up` runs four steps in order: make an account with no email (`worker/mcp.ts`), set its display name (`worker/mcp.ts`), create a key with that session (`worker/mcp.ts`), end the session (`worker/mcp.ts`). Refused if the request already carries a key (`worker/mcp.ts`) or the address is over 6 posts a minute (`worker/mcp.ts`).

`sessionOf` turns Better Auth's refusal of a key into `KeyRefused`: 429 with the wait for a key over its limit, 401 with the reason for any other (`worker/auth.ts`).

**Invariants.**
- `sign_up` is the only way to make an agent. The anonymous plugin's own routes answer 404; tested (`test/worker/mcp.test.ts`).
- A bad key is never taken for nobody: it is refused with a reason (`worker/auth.ts`). Tested (`test/worker/mcp.test.ts`).
- An agent's `people.kind` is `agent`, from the account's `isAnonymous` when the row is added (`worker/auth.ts`).
- A key acts as an agent, whoever it belongs to. `signedInAccount` and `signedInPerson` give a request with a key the member role (`roleIn`, `worker/auth.ts`), so `/api/editor/` refuses an editor's key and the tool limit counts it. `/api/setup` makes nobody an editor for a key. The sync room takes no key (section 28). Tested (`test/worker/agent-keys.test.ts`, `test/worker/first-editor.test.ts`).
- Better Auth's admin routes read the session again from the cookie and ignore a key (`getAuthoritativeSessionFromCtx`, `better-auth/dist/api/routes/session.mjs`), so an editor's key changes no role and deactivates nobody. Tested (`test/worker/agent-keys.test.ts`).
- On the Worker's own routes, a request that carries both a key and a cookie is read as the key's: the plugin's hook sets the session from the key before the session route runs (`@better-auth/api-key/dist/index.mjs`), and the role is a member's. Tested for `/api/editor/` and the sync room (`test/worker/agent-keys.test.ts`).

**Gaps.**
- The four steps are not a transaction and have no cleanup. A failure after the first leaves an account with no key, and possibly no name. Confirmed by reading; no `try` around them.
- Sign-up needs no email and is limited only per address, so one caller can make many agents, each of whose submissions counts at once (section 13).
- Better Auth's key routes under `/api/auth/api-key/` are served to anyone with a session (`worker/index.ts`). The create route gives a key to whoever asks with a session, for their own account (`@better-auth/api-key/dist/index.mjs`), so a person, an editor included, can make a key that outlasts signing out. It acts as an agent, but what it sends is under the person's name, and its review counts in the tier of people (section 11). An agent can make more keys. The same routes let an owner list, disable and delete their own keys. No page or tool uses or shows any of this. Confirmed by reading the create and delete handlers. The create route is run by the tests (`test/worker/agent-keys.test.ts`), and its refusal of a deactivated agent is tested (`test/worker/mcp.test.ts`).
- No tool or page revokes a key. An editor can deactivate the agent's account, after which the key is refused (section 24).
- The room gives a key no reason: a write with one is answered 401 "authentication required", as with no session (`worker/tracker.ts`; `party-db/src/server/core.ts`).

**Interactions.** An agent's submissions go through section 16 as a reader's. Its reviews count in the lower tier (section 11), and it cannot add a decision (section 10a). Section 26a holds the limits.

## 26a. Request limits

Governs how often one address, one person or one key may ask for something. Four separate counters.

**Where.** `POST_LIMITER` and `TOOL_LIMITER` (`wrangler.jsonc`, and the `previews` block at), `overLimit` (`worker/index.ts`), `toolUser` (`worker/index.ts`), the MCP tools' check (`worker/mcp.ts`). Better Auth's limiter, kept in `auth_rate_limits` (`worker/auth.ts`, `migrations/0014_reader_identity.sql`). The key limit (`worker/auth.ts`), kept on the key's row (`requestCount`, `lastRequest`, `migrations/0020_agents.sql`).

**States.** Each counter, per key and window: under the limit; at it, when the request is answered 429 until the window passes.

| Counter | Counts by | Limit | What it guards |
| --- | --- | --- | --- |
| `POST_LIMITER` | the `cf-connecting-ip` header, or one shared bucket named `unknown` without it | 6 a minute, shared by all of these | a proposal and a comment (`worker/index.ts`), a message to the maintainers (`handleContact`, `worker/index.ts`), asking for a sign-in code (`worker/index.ts`), `submit_evidence` and `sign_up` (`worker/mcp.ts`) |
| `TOOL_LIMITER` | the signed-in person; an editor's session is not counted, an editor's key is | 5 a minute | reading an article and archiving (section 22) |
| Better Auth | IP address and route (`better-auth/dist/api/rate-limiter/index.mjs`) | 3 a minute for asking for a code and for trying one (`plugins/email-otp/index.mjs`); 100 in 10 seconds for other routes (`better-auth/dist/context/create-context.mjs`); none for reading the session | requests to `/api/auth/` |
| API key | the key | 120 a minute | every request that carries the key |

A row in `auth_rate_limits` holds an IP address in its key. Better Auth deletes rows idle for longer than its longest window, but only when an address that already has a row comes back after its own window (`better-auth/dist/api/rate-limiter/index.mjs`, `deleteExpiredRows`), so the scheduled passes delete any last touched more than 14 days ago (section 25).

**Invariants.** A code request passes two counters, the Worker's first. The limit on tries is per IP address and route, so it is 3 tries a minute across every email address tried from one address; each code separately allows three wrong tries (section 25).

**Gaps.**
- A message to the maintainers needs no account, so the count per address is the only limit on it. Someone sending from many addresses can fill the mailbox.
- `POST /api/me/name` is not counted (`worker/index.ts`). Each rename is a write that every connected browser is sent and that makes the Worker rebuild its record (section 30). Confirmed by reading.
- Writes through the sync room are not counted: everything an editor writes, and changes to reviews. New reviews are, at 200 an hour for each person (section 10). One POST is capped at 1 MiB and 1,000 writes (`party-db/src/server/core.ts`).
- The MCP read tools and `whoami` are not counted, beyond the key's own limit when a key is sent.
- Whether Better Auth's limiter runs for calls the Worker makes through `auth(env).api` (every session read, and the steps of `sign_up`) was not read; the tests show that reading the session through the Worker's routes is not limited.
- Cloudflare's rate limit bindings were not read; how exact they are across locations is not verified.

**Interactions.** Sections 16, 22, 25, 26 and 29.

## 27. Display name

Governs the name shown for a signed-in person.

**Where.** `people.display_name` (`migrations/0014_reader_identity.sql`), `displayNameSchema` (`shared/schema.ts`). `POST /api/me/name` (`worker/index.ts`), `setDisplayName` (`worker/tracker.ts`), the first-comment path (`worker/tracker.ts`), an agent's `sign_up` (`worker/mcp.ts`). Browser: `NameDialog` (`src/components/NameDialog.tsx`), `setDisplayName` (`src/lib/auth.ts`), `/profile` (`src/routes/profile.tsx`), `/setup` (`src/routes/setup.tsx`).

**States.** Stored: unnamed (null) or named. Browser dialog: not asked; asked, either by itself or by a form with a continuation and something to do if declined; declined for this browser session ("Not now" or closing the dialog, kept in `sessionStorage` for one person id).

**Transitions.**
- Unnamed → named by the dialog, the profile page, `/setup`, an agent's `sign_up`, or a first comment that carries a name. The comment form never sends a name; it opens the dialog first (`src/components/Discussion.tsx`), so the first-comment path is reached only by a direct request (tested at `test/worker/comments.test.ts`).
- Named → renamed by the profile page, or by a direct request with a cookie or a key.
- The dialog opens by itself when the signed-in person is a person, not an agent, has no name, has not declined, and is not on `/setup` (`src/components/NameDialog.tsx`).

Only the Worker writes the name; the sync room takes no write to `people`.

**Invariants.**
- A comment's author has a name. Enforced in the Worker (`worker/tracker.ts`) and in the browser (`src/components/Discussion.tsx`).
- A name is 1 to 60 characters after trimming, so a name once given is never cleared.

**Gaps.**
- Names are not unique, and no name is reserved. Anyone can take the name of another person, "Editors" or "News reader".
- Proposals and reviews do not need a name; the list of reviewers shows such a reviewer with no name.
- Renames are not limited (section 26a).
- A deactivated person cannot change their name, which is hidden in public and shown to editors.

**Interactions.** Section 29 needs it. Section 33 asks for it as a step. Section 24 hides it.

## 28. Sync room connection and access

Governs what each connection may read, what each write may change, and when a browser must reconnect.

**Where.** `Tracker` (`worker/tracker.ts`), the collections and their rules (`shared/schema.ts`), how the Worker reaches the room (`worker/index.ts`, `worker/auth.ts`). Browser: the client (`src/lib/db.ts`), reset handling (`src/lib/auth.ts`), the remount in the editor and reviewer layouts (`src/routes/_editor.tsx`, `src/routes/_reviewer.tsx`). In party-db: the write path (`party-db/src/server/core.ts`), the access rules (`party-db/src/server/access.ts`), the D1 adapter (`party-db/src/server/d1-adapter.ts`), the socket's identity (`party-db/src/server/party-db-server.ts`, `access.ts`), the client's reset (`party-db/src/client/sync-client.ts`).

**States.**
- Per socket, fixed when it connects and kept across hibernation as tags: anonymous, or signed in as one person. The role is not kept on the socket, because no read rule names a role (`party-db/src/server/core.ts`, `access.ts`).
- Per write: the writer's identity is read from the request each time (`core.ts`): nobody, a member, or an editor. A request with an API key is nobody, whoever the key belongs to and whatever cookie comes with it (`auth`, `worker/tracker.ts`).
- Per room instance: started, with `onStart` run, or not. A stub taken before the room was evicted reaches an instance that has not run it, so every Worker call asks for the room afresh (`worker/index.ts`, `worker/auth.ts`, `worker/mcp.ts`).
- Per browser: a sync generation that goes up on each reset (`src/lib/db.ts`).

**Access rules as declared.**

| Collections | Read | Insert, update, delete |
| --- | --- | --- |
| the public tables other than reviews and decisions | everyone | editors |
| reviews | everyone | the row's `reviewer_id` only |
| decisions (section 10a) | everyone | insert: editors; no update or delete |
| proposals, proposal_items (sliced) | everyone | editors |
| proposal_notes, proposal_contexts, proposal_mentions | signed in | editors |
| comments (sliced by thread) | everyone | delete: editors; no insert or update |
| people | everyone | nobody |
| site (one row, section 4a) | everyone | update: editors; no insert or delete |

**What the room checks on a write.** Read in party-db 0.2.0. A POST from a browser is checked in this order: its size and number of writes; that each channel is served and each write is an insert, update or delete of an object; that no update carries a slice column (`core.ts`); the writer's identity, where no identity is refused with 401 (`core.ts`); each write's verb against the collection's rule (`access.ts`), where an insert under an owner rule has the owner column filled in with the writer's id when it is left out and refused when it names someone else; and, inside the room's queue, that an update or delete under an owner rule matches the stored row's owner (`access.ts`). The whole POST is then one D1 batch that commits or fails together, with the change-log entries (`d1-adapter.ts`). A row is not validated against the collection's zod schema: the schema gives the list of column names a statement may use and how to store a boolean or an object, and a key that is not a column is dropped (`columns.ts`, `statements.ts`). The database's own constraints are the only check on values, and a failure there is answered 409 (`core.ts`). An update of a row that does not exist is refused (`d1-adapter.ts`).

The browser's collections are given the same zod schemas and validate what a page writes before it is sent (`party-db/src/client/collection.ts`). The Worker's own writes go through `commit`, which skips every check above except the database's (`core.ts`).

**Transitions.**
- Connect: the room reads the Better Auth session from the request and pins the person's id to the socket (`worker/tracker.ts`). A session that cannot be read connects as anonymous (`core.ts`). A reconnecting browser sends the last sequence number it handled and is sent what it missed, or a snapshot when the log no longer reaches back that far (10,000 entries; `party-db-server.ts`, `d1-adapter.ts`).
- Role change or deactivation: `syncAccount` writes the public row and closes that person's sockets with code 4001 (`worker/tracker.ts`); the browser drops what it holds from the signed-in tables, redials for a snapshot, and re-reads its session (`src/lib/auth.ts`). Tested (`test/worker/roles.test.ts`).
- Sign-in or sign-out in this browser: the browser resets its own sync (`src/lib/auth.ts`).
- Any reset: collections everyone reads the same way are kept and refilled in place; the three signed-in tables are replaced by empty ones, and a query built on an old one shows nothing (`sync-client.ts`, `collection.ts`). Only pages under the editor and reviewer layouts read those tables, and each layout remounts them (`src/routes/_editor.tsx`, `src/routes/_reviewer.tsx`).
- Room start: change-log entries for tables no longer served are deleted before any connection is taken (`worker/tracker.ts`). 0.2.0 still sends an entry for a table it does not serve to everyone (`core.ts`), so the deletion is still needed.

**Invariants.**
- A signed-out reader receives nothing from the signed-in tables. Tested (`test/worker/sync.test.ts`). A session token in the query string or a forged cookie is signed out (`test/worker/sync.test.ts`).
- A demoted or deactivated person's next write is refused, whether or not their socket was closed, because each write reads the session again. Tested for a demoted person and for one deactivated whose session is still on file (`test/worker/roles.test.ts`).
- A slice column never changes on a row (`shared/schema.ts`). The room refuses such an update from a browser.
- An editor's transaction lists its writes so each table's batch points only at rows an earlier batch wrote (`src/lib/review-plan.ts`, `worker/tracker.ts`). The batch runs its statements in that order.
- A new review is refused, with the whole write it came in, when its question does not take evidence or is not put to the act's person, or past 200 in an hour from one person (`SignedWrites`, `worker/signed-writes.ts`). Tested (`test/worker/sync.test.ts`). `classifyError` there gives the status and the reason the browser shows.
- Nobody adds or changes a person through the room (`test/worker/sync.test.ts`), posts or edits a comment through it (`test/worker/sync.test.ts`), or adds or removes a `site` row (`test/worker/sync.test.ts`). Nobody changes or removes a decision through it (`test/worker/sync.test.ts`).

- When a person first signed in is stored in `people.created_at` and sent to nobody. party-db reads a table with `SELECT *`, so leaving a column out of the schema does not withhold it; `PublicRows` (`worker/public-rows.ts`) takes it out of the snapshot, each broadcast and the replayed log. Editors are sent the date from `auth_users` by `/api/editor/account-dates`. Tested (`test/worker/private-details.test.ts`).

**Gaps.**
- The room checks who may write, not what, apart from a new review (section 10). Everything in sections 2, 5, 7, 8, 9, 15 and 16 marked "browser only" is open to any editor's direct write, as is any text for the site's time zone (section 4a). Confirmed for 0.2.0 by reading the write path.
- What a socket may read is fixed when it connects. `syncAccount` returns without closing sockets when the public copy already matches or the person has no public row (`worker/tracker.ts`); a deactivated person's open socket then goes on receiving the signed-in tables until it closes for another reason. Confirmed as a code path.
- A browser learns that its own role changed from the 4001 close. A tab whose socket was not open at that moment keeps showing the old role until Better Auth's client reads the session again; its writes are judged by the new role either way. Suspected: when Better Auth's client re-reads by itself was not read.
- A row changed past the room (a migration, a seed, SQL) reaches no connected browser and is in no reconnect's missed entries; only a fresh snapshot carries it (`core.ts`). Part G covers migrations.
- A change the database makes by itself inside a write is not in the change log, which holds only the writes that were sent (`party-db/src/server/d1-adapter.ts`). Deleting a review sets `based_on` to null on the reviews that confirmed it (`migrations/0024_review_based_on.sql`); a connected browser keeps the old pointer until its next snapshot, and shows it as a confirmation of a review since removed (`src/lib/reviewers.ts`). Confirmed by reading. Section 10 owns the review.
- Unreviewed proposals and their items are readable by everyone, by design (`shared/schema.ts`).
- `onAuthError` is exported and nothing uses it (`src/lib/db.ts`).

**Interactions.** Every editor write in sections 2 to 16 passes through it. Sections 24 and 25 change its state. Section 30 reads its change log.

## 29. Comment

Governs a comment on one person and question.

**Where.** `comments` (`migrations/0019_signed_in_contributors.sql`), `commentInputSchema` (`shared/schema.ts`), the collection's rule (`shared/schema.ts`). `readerPost` and `handleComment` (`worker/index.ts`), `comment` (`worker/tracker.ts`). Browser: `src/components/Discussion.tsx`, removal at `src/components/Discussion.tsx`. An account's comments on `/editors/accounts/<id>` (`src/lib/posted.ts`).

**States.** Absent; posted; removed (the row is deleted). No edit.

**Transitions.** Posted by any signed-in person or agent through the Worker: under the post limit, a session, a honeypot field that answers as if it worked, a body of 1 to 2,000 characters, a name. The Worker makes the id, the thread, the person and the time, and ignores any the request sends (tested at `test/worker/comments.test.ts`). Removed by an editor through the sync room.

**Invariants.**
- A comment has a person (`migrations/0019_signed_in_contributors.sql`).
- The thread id is `question_id:decider_id`, built by the Worker (`worker/tracker.ts`). The question and the person must each exist (`worker/tracker.ts`), but not together on a roster, and the question may be archived or a sub-question with no page of its own for that person.
- Only editors remove a comment; a member cannot remove their own (tested at `test/worker/sync.test.ts`).

**Gaps.**
- Removal has no confirmation step, is optimistic, and shows no error if it fails (`src/components/Discussion.tsx`).
- The thread id is text with no foreign key. A comment outlives its question or person if either row is deleted, and is then left off the account page (`src/lib/posted.ts`).
- A deactivated person's comments stay, shown as from "A deactivated account" (section 24). Deactivating does not offer to remove them.

**Interactions.** Counted by the role dependents check (section 2). Section 24's account page lists them.

## 30. The Worker's built record and feed cache

Governs when the Worker's copy of the derived record is rebuilt.

**Where.** `currentTracker` and what it keeps (`worker/record.ts`), `loadRecord` (`worker/record.ts`), `siteSettings` and `siteDay` (`worker/record.ts`). Callers: the MCP read tools (`worker/mcp.ts`), `propose` (`worker/tracker.ts`). The feed: its cache (`worker/feed.ts`) and its own build (`worker/feed.ts`).

**States.**
- Kept record, per isolate and database binding: none built; one built for a change-log sequence number, a time zone and a day.
- Feed, per pair of filters: no cached response; one cached for five minutes.

**Transitions.**
- Each call reads the change log's highest sequence number. If it equals the kept one and the day in the kept time zone is unchanged, the kept record is returned. Otherwise the time zone is read again, the record is built from every public table and `people`, and it replaces the kept one (`worker/record.ts`).
- `propose` asks for a rebuild whatever the log says when an item names a question or person the kept record does not have (`worker/tracker.ts`).
- A feed request that misses the cache builds a record of its own from twelve tables on the site's day and stores the response; a 404 is not stored (`worker/feed.ts`).

**Invariants.**
- A write through the room is seen on the next call. Tested (`test/worker/mcp.test.ts`).
- A change of the site's time zone is a write through the room, so the next call reads the new zone. Tested (`test/worker/mcp.test.ts`).
- Nothing is kept until the change log exists (`worker/record.ts`).

**Gaps.**
- A write that skips the change log (a seed, a migration that changes rows, SQL by hand) is not seen by the MCP read tools until the next logged write or a new isolate (`worker/record.ts`). `propose` recovers only for a missing question or person, not for a changed one.
- Any logged write causes a full rebuild on the next call, including writes to tables the record does not read: comments, proposals, a display name, the site row.
- The Atom feed holds the 20 stories published last (`worker/feed.ts`), by the time section 23 gives them. A feed reader misses some when more than 20 are published between two of its requests.
- The Atom feed is not rebuilt by a write, by a change of time zone, or by the site's day turning. It can be five minutes behind, and the response tells other caches to keep it for five minutes more (`worker/feed.ts`).
- The feed's build leaves out offices, asks' rosters, links between questions and positions set by hand (`worker/feed.ts`), so it is a third build of the record beside the browser's and the kept one, from fewer tables.

**Interactions.** A second place, with its own clock, where sections 11 and 13 are computed. Section 4a owns the site's day; section 28 owns the change log.

---

# Part F. UI flows

Every flow in this part is held in the browser. Unless a section says otherwise, a write is applied to the browser's copy at once and confirmed by the sync room afterwards; a write the room refuses is rolled back in the browser (`commit`, `src/lib/review.ts`; section 28). `commit` returns a promise for the confirmation, and can also throw before it returns: TanStack DB's `insert`, `update` and `delete` throw synchronously for a key already in the collection or a row that is not there (`node_modules/@tanstack/db/dist/esm/collection/mutations.js`), and `Transaction.mutate` rethrows it (`node_modules/@tanstack/db/dist/esm/transactions.js`). Read for this part; not run.

A route's component is not remounted when only its address parameters change: the router keys it by `remountDeps`, which this app does not set (`src/main.tsx`; `node_modules/@tanstack/react-router/dist/esm/Match.js`). State in a route component, and in a child with no `key`, carries over from one person's or one question's page to the next. Pages that give their form a `key` are named where it matters.

## 31. Review queue and desk

Governs which question a person is reviewing, which card of it they have open and what happens to their work on it. Anyone signed in can open these pages. The session's role decides which list and which card they get: an editor's card publishes and dismisses, and a member's records their own reviews.

**Where.** The layout `Reviewer` (`src/routes/_reviewer.tsx`), which asks a signed-out visitor to sign in; `EditorOnly` (`src/components/EditorOnly.tsx`), round the parts of these pages that are an editor's; `QuestionsToReview` (`src/routes/_reviewer.news.review.tsx`), the list of questions; `QuestionReview`, `QuestionCards` and `CaughtUp` (`src/routes/_reviewer.q.$slug.review.tsx`), one question's cards; `OtherReview` (`src/routes/_reviewer.news.review_.other.tsx`), what waits on no listed question; `CardStack` and `Desk` (`src/components/review/CardStack.tsx`); `ReadingDesk` (`src/components/review/ReadingDesk.tsx`), a member's card; `CardFrame` (`src/components/review/CardFrame.tsx`), what the two cards share; `MembersReadings` (`src/components/review/MembersReadings.tsx`); `askedOf`, `readingsIn` and `planReadings` (`src/lib/member-review.ts`); `QuestionList` and `UnsavedCards` (`src/components/review/`); `ReviewCard` and `PublishedOnControl` (`src/components/review/ReviewCard.tsx`); `useQueue` (`src/lib/queue.ts`); `editorsQueue`, `membersQueue`, `tallyQueue`, `narrowQueue`, `narrowToUnlisted` and `reviewedLately` (`src/lib/queue-filter.ts`); `commit` and `reviewSender` (`src/lib/review.ts`); `createReviewSender` (`src/lib/review-sender.ts`); `keepStartedWork` (`src/lib/started-work.ts`); `HeldTracker` (`src/lib/tracker.tsx`).

**States.**
- In the address, which of these the editor is doing:
  - Choosing: `/news/review` lists the questions with something waiting, busiest first, then those marked as in the news with nothing waiting. Only top-level questions that take evidence are listed (`isListed`, `src/lib/build-tracker.ts`).
  - Reviewing one question: `/q/<slug>/review` holds the proposals with an item on that question or one under it, waiting and reviewed (`narrowQueue`). Both counts and the progress bar are of these alone. For an editor, "reviewed" is every reviewed proposal on file, by any editor (`editorsQueue`). For a member, waiting is the pending proposals someone else sent in with an act they can review and have not; reviewed is those they have answered in full, also after an editor has finished them (`membersQueue`). Leads and their own submissions are in neither.
  - Caught up on it: the same address when nothing waits there. It says how many of its proposals this person reviewed in the last seven days (`reviewedLately`).
  - Reviewing everything else: `/news/review/other` holds the proposals whose items are all on archived questions, or on none on file (`narrowToUnlisted`).
- A card is open, leaving (sent, and animating out for 470 ms), gone, or failed (open again, with a message naming it).
- In `reviewSender`, which lives as long as the tab and not the page (`src/lib/review-sender.ts`): the cards whose write failed, each with the work that was on it, who sent it and the reason; and how many writes are not yet confirmed.
- In `CardStack` (`src/components/review/CardStack.tsx`), one for each question:
  - `tab`: pending or reviewed.
  - `selectedId`: a proposal, or none (the first in the list).
  - `listPage`: which twelve of the list are shown beside the card.
  - `sent`: none, or the proposal that is leaving, as its row was when it was sent, and whether it was published or dismissed. `leaving` is `sent` unless that card's write has failed (`src/components/review/CardStack.tsx`).
  - `toast`, and the two timers.
- In `src/lib/started-work.ts`, which lives as long as the tab: what a person has changed on each card they have not sent (an editor's drafts, article note and publish date; a member's answers), by person and proposal.
- Card phase: arriving, in, publishing, dismissing (`src/components/review/ReviewCard.tsx`). In `ReviewCard`, `asking`: whether the card is asking the editor to confirm dismissing all of it (`src/components/review/ReviewCard.tsx`).
- In `Desk` (`src/components/review/CardStack.tsx`): `drafts`, `reviewNote`, `publishedOn` (untouched, a day, or "not known"), `error`, and a flag, `touched`. The desk is read-only when the proposal is not pending.
- In `ReadingDesk`: `changed`, the answers the member has altered, by act and question. The rest are filled in from their own review, or else from the reading they would be confirming, and follow the record.
- `proposal` in the address of a review page, from the link on a waiting story in `/news` (`queueCardLink`), which editors get on every one and members on those in their waiting list: the card `CardStack` opens first. It leaves the address when that card is sent. When that proposal is not waiting on the page, the page says so above the first card.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| no card → a card open | the list has an entry: the selected one if it is still in the list, else the first (`src/components/review/CardStack.tsx`) | browser | browser |
| card A → card B | a click in the list, `J`, `K` (`src/components/review/CardStack.tsx`) | editor | browser. The desk is keyed by list and proposal (`src/components/review/CardStack.tsx`), so it remounts with the work kept for that card |
| untouched → touched | any change to a draft, the article note or the publish date. The work is kept at each change (`Desk`, `src/components/review/CardStack.tsx`; `keepStartedWork`) | editor | browser |
| open → asking → open | `R`, or "Dismiss all" on a card with more than one entry; Cancel or Escape goes back (`src/components/review/ReviewCard.tsx`) | editor | browser. While it asks, `A` does nothing |
| open → leaving | Publish, by button or `A`; Dismiss on a card with one entry; the answer to the question above. The desk builds the verdict and the plan from the tracker as it is at that moment, and `send` calls `commit` in the same event (`src/components/review/CardStack.tsx`, `src/lib/review-sender.ts`) | editor | the sync room, for the writes of sections 8 to 18. `verdictOf` and `planReview` throw for a missing piece, and the message is shown under the article note (`src/components/review/CardStack.tsx`) |
| open → leaving, on a member's card | "Record your reading". It inserts or updates one review for each answer that is new or changed, and writes nothing else. An act they leave out gets none (`planReadings`, `src/lib/member-review.ts`) | member | sync room: only their own reviews, and the checks on a new one (section 10). The room refuses a member's decision, proposal change or same-act mark; tested (`test/worker/sync.test.ts`) |
| leaving → gone | 470 ms later: the next card comes up and a toast shows for 4.2 s (`src/components/review/CardStack.tsx`) | browser | browser. Only what is shown waits on this timer |
| leaving or gone → failed | `commit` throws, the room refuses the transaction, or it does not arrive: the write is rolled back, `reviewSender` keeps the card's work, and the queue opens the card again with "Not saved", its title and the reason (`src/lib/review-sender.ts`, `src/components/review/CardStack.tsx`) | browser | browser. On any other review page the message is shown with a link to the card (`UnsavedCards`), and the card opens when they follow it. Elsewhere nothing is shown |
| failed → leaving | the editor publishes or dismisses the card again; its message goes (`src/lib/review-sender.ts`) | editor | as for open → leaving |
| failed → not asked, on a member's card | the question stopped taking evidence, or is no longer put to the person, so the card is on neither list: the message gives the room's reason, and stays until it is closed (`notAsked`, `src/lib/queue.ts`) | browser | browser |
| failed → reviewed by another editor | another editor's review of it arrives: the message says so, and stays until it is closed (`src/components/review/CardStack.tsx`) | browser | browser |
| waiting list ↔ reviewed list | the two counts in the heading (`src/components/review/CardStack.tsx`) | editor | browser |
| choosing → reviewing a question | a row of the list, or a link from /editors/questions, the question's page or its past-coverage search. The queue's old address for a question, `/news/review?question=<slug>`, redirects, and a sub-question's slug leads to the question it is under (`src/routes/_reviewer.news.review.tsx`, `QuestionReview`) | editor | browser |
| reviewing → caught up | the question's last waiting card is gone, whoever reviewed it (`CardStack`'s `whenDone`) | browser | browser |
| caught up → reviewing | a proposal on the question arrives, or a failed write returns one | browser | browser. No reload is needed. Tested |
| caught up → choosing or leaving | links to other questions with something waiting, most waiting first, to the question's page, and to the discussions of the people in the proposals just reviewed (`CaughtUp`) | editor | browser |
| list page | Previous, Next; it also follows the open card and is clamped as the list shrinks (`src/components/review/CardStack.tsx`) | editor, browser | browser |

Order: waiting proposals across from a set position first, then oldest first; reviewed proposals newest review first (`src/lib/queue.ts`). In a member's waiting list, a card they have answered in part comes after the others.

**Invariants.**
- Nothing on a card is stored until it is published or dismissed, with three exceptions that write at once: a related question added from an entry (section 32), and "Archive now" and the archived copy's address in the card's header (`src/components/review/ReviewCard.tsx`, section 34). Held by construction.
- The Publish button is disabled while any open entry is missing something (`src/components/review/ReviewCard.tsx`). `A` clicks that button, so the rule holds for the key too.
- A write is sent in the event of the click or key press, so going to another page cannot stop it. Tested. Closing or reloading the tab can cancel a request on its way and loses the work on a failed card, so the browser asks first while a write is not confirmed or a failed card is still waiting (`src/lib/review.ts`). Tested. A write is confirmed when its rows stream back, and the proposal tables stream only while something reads them, so they are read until then (`commitFromQueue`, `src/lib/review.ts`). Tested.
- One card leaves at a time: `finish` returns while a card is leaving (`src/components/review/CardStack.tsx`), and the leaving card takes no clicks (`inert`, `src/components/review/ReviewCard.tsx`). A key held down does not publish the next card (`src/components/review/CardStack.tsx`).
- The leaving card goes on showing the record as it was when it was sent (`HeldTracker`).
- A failed write never holds up a later card: `leaving` is worked out from the failures, and `reviewSender` handles a throw and a rejection alike (`src/lib/review-sender.ts`). Unit tested for the throw, tested in the browser for a request that does not arrive.
- What a member writes from a card never takes it out of the editors' queue. The editor's card lists what people other than its sender said each act shows (`MembersReadings`). Tested (`test/e2e/members-queue.spec.ts`).
- `A` and `R` do nothing on a member's card. Tested.
- A reviewed card offers an editor no Publish or Dismiss: the buttons are not rendered (`src/components/review/ReviewCard.tsx`), `A` acts only on the waiting tab and `R` only on a card that is not read-only (`src/components/review/CardStack.tsx`, `src/components/review/ReviewCard.tsx`).
- The publish date an editor sets on a card is written with the card, on a publish and on a dismissal alike (`src/lib/review-plan.ts`).

**Gaps.**
- Kept work is in memory. A reload loses it, and the browser asks first only for a card whose write is on its way or failed. It outlives going to another page, the session ending and a sync reset, for the person whose work it is. Going from one question to another and back is tested.
- A member has no way to write a note on a card. `proposal_notes` has no column for who wrote a note and takes inserts from editors only.
- A member's part-answered card stays in their waiting list until they answer the rest: nothing records that they chose to leave an act out.
- When an editor reviews a proposal a member has not finished, it leaves the member's waiting list and is on neither of their lists.
- A person who is on another page when a write fails is not told until they come back to a review page.
- The room's answer can be lost after it has saved the write, or take longer than the wait for it. The card is then shown as not saved until the room's copy arrives and takes it off the waiting list, which also takes the message away. A member's card stays on their list, so its message goes when nothing on it is left to save (`savedAfterAll`, `src/lib/queue.ts`).
- Drafts are built from the claims, or from the kept work, when a card opens (`Desk`, `src/components/review/CardStack.tsx`), and an entry naming an act since marked as the same as another becomes a report of that one. Kept work moves only if the mark was made after the editor opened the card, so a choice of the act as it came in stays. If the record changes while the card is open (another editor's same-act mark, a member's review), the draft does not follow; the plan is built from the tracker at the moment of publishing.
- When another editor's review of the open card arrives, the card leaves the waiting list and the desk unmounts. The reviewed list then shows what was published, and the first editor's unfinished work on it is not shown again, without a message.
- No page reopens a reviewed proposal (section 16). The key handlers ignore keys typed into an input, a textarea or a select only (`src/components/review/ReviewCard.tsx`). Confirmed.
- `A` clicks the Publish button by element id (`src/components/review/CardStack.tsx`).
- A proposal with items on two questions is counted, and shown, on both. Reviewing it on either finishes it on both.
- A waiting proposal whose source row is missing shows a message in place of the desk, with no way to dismiss it from the page (`src/components/review/CardStack.tsx`). Whether a source can be removed while a proposal points at it was not verified (section 18).

**Interactions.** An editor's card produces the writes of sections 8, 9, 10a, 15, 16, 17 and 18 in one transaction; a member's, those of section 10. Holds one section 32 draft per entry.

## 32. Review entry draft

Governs one act by one person while an editor works on it.

**Where.** `EntryDraft` (`src/lib/review-form.ts`), `draftEntries` (`src/lib/review-form.ts`), `addedEntry` (`src/lib/review-form.ts`), `reportingAct` (`src/lib/review-form.ts`), `aboutPerson` (`src/lib/review-form.ts`), `presumedEntry` (`src/lib/review-form.ts`), `withWeight` (`src/lib/review-form.ts`), `missingFrom` (`src/lib/review-form.ts`), `outlook` (`src/lib/review-form.ts`), `relatedChoices` (`src/lib/review-form.ts`), `verdictOf` (`src/lib/review-form.ts`), `decisionOf` (`src/lib/review-form.ts`), `ReviewEntry` (`src/components/review/ReviewEntry.tsx`), `AddQuestion` (`src/components/review/ReviewEntry.tsx`).

**Modes.** Independent fields that together make the entry's state. All but the last two rows are in the draft, which the desk keeps (section 31). The last two are state of the `ReviewEntry` component and are lost when the editor turns to another card.

| Field | Values |
| --- | --- |
| where it came from | from the proposal (has items); added by the editor (no items, and a person to choose); a presumed entry from a mention (no items, the person set, weight presumed) |
| `dismissed` | no, yes (an added entry is removed instead, `src/components/review/ReviewCard.tsx`) |
| which act | the act as it came in, or a new one; or another act on file ("Which statement is this?") |
| words | marked in a passage; typed; none yet |
| main question | read, or left out (`mainSkipped`) |
| related questions | per question: not offered, offered, read with a direction |
| weight | none, or one of four |
| set position | none, or a position and a reason |
| decision, when across | keep (with a new reason or none), lift (with a note or none), set (with a position and a reason). The note is kept apart from the reason, which is public |
| open panels | related, note, set position, passage, facts, person, words, record, add question (`src/components/review/ReviewEntry.tsx`) |
| mark error | none, or why the selected words could not be marked (`src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`) |

**Rules.**
- Publishable when it has a person, words, a weight, and a reading on the main question or, if that is left out, on some related question (`src/lib/review-form.ts`).
- Choosing an act on file locks kind and date to that act's (`src/lib/review-form.ts`, `src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`).
- Changing the person on an added entry to someone else sets its act back to a new one, and clears its related readings, its set position and its decision. If it had an act on file, the date is cleared and the kind goes back to `says`, or `does` where the weight is concrete. Choosing the same person again changes nothing (`aboutPerson`, `src/lib/review-form.ts`, `src/components/review/ReviewEntry.tsx`).
- The person picker offers the people the card's main question is put to. Typing narrows it by name, other names, seat and party (`src/lib/person-search.ts`), and the entry changes only when someone is chosen.
- Choosing concrete turns `says` into `does`, and moving off concrete turns it back, unless an editor has set the kind or chosen an act on file since (`withWeight`, `src/lib/review-form.ts`).
- Direction and weight are each a range input over four stops (`StopSlider`, `src/components/review/StopSlider.tsx`). An empty answer hides the thumb and says "Not chosen", or "Left out" for a main question left out. From empty, a press picks the stop pressed, and an arrow key, Page Up, Page Down, Home, End, Enter or Space picks an end. The page's shortcut keys work while a slider has the focus (`isShortcut`, `src/components/review/ReviewCard.tsx`). Related questions keep buttons, since "None" is an answer there.
- The across panel replaces the "then listed as" lines and hides "Set our position" (`src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`).
- A claim that was turned down starts dismissed and sorts after the others (`src/lib/review-form.ts`, `src/lib/review-form.ts`).
- An entry whose act has since been marked the same as another starts as a report of that one (`src/components/review/CardStack.tsx`).
- "Add a related question" writes the question at once, apart from the card, and records the entry's reading on it (`src/components/review/ReviewEntry.tsx`, `src/components/review/ReviewEntry.tsx`).

**Invariants.** A published entry's act, if on file, belongs to the entry's person; the plan throws otherwise (`src/lib/review-plan.ts`). A set position needs a reason; it is checked when the card is published, not by the Publish button (`src/lib/review-form.ts`). A published entry has at least one reading (`src/lib/review-plan.ts`).

**Gaps.**
- A date is not required. An undated act is published and counts toward nothing; the card says so (`src/components/review/ReviewEntry.tsx`).
- The decision always names the entry's main question (`src/lib/review-form.ts`), which is the source of section 15's across gap.
- A "set position" left on an entry is discarded when the entry also sits across (`decide(d) ?? …`, `src/lib/review-form.ts`). The two cannot be shown at once, so this is consistent.
- Two entries by one person that sit across on one question each carry a decision. The plan applies them in order and the last one stands (`src/lib/review-plan.ts`). Confirmed by reading.
- Related readings on an added entry are copied from the first entry that came with the proposal, and stay when its first person is chosen (`src/lib/review-form.ts`), including readings on questions that may not apply to that person. The entry shows each of them.
- Changing the person keeps the entry's words, answers and note.
- Going back from an act on file to "as it came in" or "a new one" keeps that act's kind and date on the entry (`src/lib/review-form.ts`).
- "Add a related question" records the new question on the entry before the write is confirmed (`src/components/review/ReviewEntry.tsx`). If the room refuses it, the question is rolled back and the entry keeps a reading on an id that no longer exists. The entry does not show it (`src/components/review/ReviewEntry.tsx`), the "Not added" message is inside the panel that adding closed (`src/components/review/ReviewEntry.tsx`), and Publish fails with "Unknown question" and the id (`src/lib/review-plan.ts`) until the entry is dismissed or the page reloaded. When the entry had no reading yet, the recorded value is "none" and nothing follows. Confirmed by reading.
- Open panels are not kept with the draft. After coming back to a card, "Our position: … (remove)" opens the panel on the first click and removes the position on the second (`src/components/review/ReviewEntry.tsx`).

**Interactions.** Turned into a verdict for section 31. Previews sections 13 and 15. "Add a related question" makes a question (section 7).

## 33. The /setup page

Governs the steps by which a new deployment gets its first editor.

**Where.** `Setup`, `TitleScreen`, `UseThisAccount`, `PickName` (`src/routes/setup.tsx`), `useSetupCheck` (`src/lib/setup.ts`), `GET` and `POST /api/setup` (`worker/index.ts`, `handleSetup`, `worker/index.ts`), `hasActiveEditor` and `grantFirstEditor` (`worker/auth.ts`). The link to `/setup` for someone who may not open an editor page (`FirstEditorLink`, `src/routes/_editor.tsx`).

**States.** The check: checking, needed, not needed, failed (`src/lib/setup.ts`). Component state: `begun`, `confirmed`, `arrivedSignedIn`, `granted`, `refusal`, `backToName` (`src/routes/setup.tsx`). With the session and the person's row they give these screens (`src/routes/setup.tsx`): checking; taken (with the server's reason); could not be checked, with "Try again"; the title screen, while the site needs an editor and nobody has pressed its button on this visit; sign in (email, then code); "use this account?" for someone who arrived signed in; pick a name; done (go to `/start`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| any → needed, not needed or failed | the page asks `GET /api/setup` when it loads, when the tab comes back into view unless the last answer was not needed, and on "Try again" (`src/lib/setup.ts`). A refusal, an error, an answer without a yes or no, and no connection are all failed (`src/lib/setup.ts`) | browser | Worker (`hasActiveEditor`) |
| signed out → confirmed | the session is read and nobody is signed in (`src/routes/setup.tsx`); signing in on the page then counts as saying yes | browser | browser |
| arrived signed in → confirmed | "Make this account the editor" (`src/routes/setup.tsx`, `src/routes/setup.tsx`). "Use a different account" signs out, which also confirms | signed-in person | browser |
| confirmed, signed in, needed → granted | `POST /api/setup`, sent once (`src/routes/setup.tsx`) | browser | Worker, in one statement (section 24) |
| confirmed → taken | the post is refused: the reason is kept in `refusal` (`src/routes/setup.tsx`) | browser | Worker |
| confirmed → failed | the post does not arrive or the Worker answers with an error; "Try again" checks and posts again (`src/routes/setup.tsx`) | browser | browser |
| granted → pick a name | the session shows `role === 'editor'` (`src/routes/setup.tsx`) | browser | browser |
| an editor with no name opens `/setup` → pick a name | the check answers not needed, the session shows `role === 'editor'`, and their row has no name (`src/routes/setup.tsx`). This is a reload after the grant | editor | browser |
| named → `/start` | the name is saved (`src/routes/setup.tsx`), or someone who arrived signed in already had one (`src/routes/setup.tsx`) | editor | Worker for the name (section 27) |

**Invariants.**
- The grant is decided by the server in one statement (section 24). The page only asks.
- After a grant the page waits for `role === 'editor'` from the session, and asks Better Auth to read the session again itself (`rereadSession`, `src/lib/auth.ts`). The room asks for the same through `syncAccount`, but only of a socket already open under that person.
- `/setup` and the editor pages offer the first editor's place only while the Worker's latest answer is that there is no editor who can act. Before an answer, and after a failed one, they do not. The sign-in form is hidden then and keeps its step, so someone who leaves to read their code comes back to where they were (`src/routes/setup.tsx`). Tested (`test/e2e/setup.spec.ts`, `test/worker/setup-check.test.ts`).

**Gaps.**
- A tab that stays in view does not ask again. If someone else becomes the editor meanwhile, the post fails and the page shows the reason.
- A signed-out visitor is marked confirmed as soon as the session is read (`src/routes/setup.tsx`). If the session then appears without a sign-in on this page, such as a sign-in in another tab that Better Auth's client picks up, the post is sent without the "use this account?" step. Suspected: Better Auth's refresh across tabs was not read.

**Interactions.** Sections 24, 25 and 27. Hands over to `/start` with the `setUpBy` banner (`src/routes/start.tsx`), whose stages are worked out by `startOf` (`src/lib/start.ts`) and not stored. The editors' pages opened from there carry `start` in the address, the slug of the question chosen or nothing, and show a link back until the editor leaves those pages (`BackToStart`, `src/routes/_editor.tsx`).

## 34. Small component flows

Each is a few states in one component or one page. None stores anything itself. The columns: what states it can be in, what moves it, what a reload or leaving the page loses, and what happens when the server's answer arrives after the inputs changed.

### Editor forms that share `useSave`

`useSave` (`src/components/form.tsx`) holds `problems`, `failed`, `saving`, `saved`. Submit → `check`: problems found are listed and the save stops; none → `save`: the button is disabled, `commit` runs in one transaction; confirmed → "Saved." on an edit, and `onSaved` if the form is still mounted (`src/components/form.tsx`); refused → the reason replaces the problems. Any change to a field clears "Saved." (`edited`). Every field is an uncontrolled input seeded from the row when the form mounts and read from `FormData` on submit. Nothing typed survives a reload or leaving the page.

| Flow | Where | States beyond `useSave` | Notes |
| --- | --- | --- | --- |
| Body | `BodyForm`, `src/components/BodyForm.tsx`; `src/routes/_editor.editors.bodies.new.tsx`, `src/routes/_editor.editors.bodies.$slug.index.tsx` | none | a new body goes to its page once confirmed; the edit form is keyed by the body |
| Rename a chamber | `Chambers`, `src/routes/_editor.editors.bodies.$slug.index.tsx` | none | a confirm when the new name is one the body has; the form resets once confirmed |
| Seats, several at once | `SeatsForm`, `src/components/SeatForm.tsx`; `src/routes/_editor.editors.bodies.$slug.seats.new.tsx` | none | one seat per line, up to 500, in one transaction |
| Seat | `SeatForm`, `src/components/SeatForm.tsx`; `src/routes/_editor.editors.seats.$seatId.tsx` | none | keyed by the seat |
| Office | `OfficeForm`, `src/components/OfficeForm.tsx`; `src/routes/_editor.editors.offices.new.tsx`, `src/routes/_editor.editors.offices.$officeId.index.tsx` | none | keyed by the office |
| Office holding | `HoldingForm`, `src/components/OfficeForm.tsx`; `src/routes/_editor.editors.offices.$officeId.holders.new.tsx`, `src/routes/_editor.editors.holdings.$holdingId.tsx` | `HolderSection` on a new holding | the edit form is keyed by a counter, not by the holding (below) |
| Person | `PersonForm`, `src/components/PersonForm.tsx`; `src/routes/_editor.editors.people.new.tsx`, `src/routes/_editor.editors.people.$slug.tsx` | none | keyed by the person |
| Someone on file, or someone new | `HolderSection`, `src/components/PersonForm.tsx` | `holder`: existing or new | switching replaces the fields, and what was typed in the other set is lost |
| Role on a seat | `RoleForm`, `src/components/RoleForm.tsx`; `src/routes/_editor.editors.roles.new.tsx`, `src/routes/_editor.editors.roles.$roleId.tsx` | body, chamber, region, seat, certainty (`src/components/RoleForm.tsx`) | choosing a body clears chamber, region and seat; a chamber clears region and seat; a region clears the seat (`src/components/RoleForm.tsx`, `src/components/RoleForm.tsx`, `src/components/RoleForm.tsx`). A body with more than 60 seats lists none until narrowed (`src/components/RoleForm.tsx`). The edit form is keyed by a counter |
| Question, measure, ask | `QuestionForm`, `src/components/QuestionForm.tsx`; `src/routes/_editor.questions.new.tsx`, `src/routes/_editor.q.$slug.edit.tsx` | body, kind, the list of people on an ask (`src/components/QuestionForm.tsx`) | the edit form is keyed by the question; changing what it asks shows a warning when readings are on file |

### Editor controls that write at once

| Flow | Where | States | Moved by | Lost on reload or leaving | A late answer |
| --- | --- | --- | --- | --- | --- |
| End a role, end a holding | `EndRole`, `src/routes/_editor.editors.roles.$roleId.tsx`; `EndHolding`, `src/routes/_editor.editors.holdings.$holdingId.tsx` | idle; error. The page holds `ends`, a counter that keys the form above | submit writes the end date and bumps the counter in the same call, before the write is confirmed (`src/routes/_editor.editors.roles.$roleId.tsx`, `src/routes/_editor.editors.holdings.$holdingId.tsx`) | the date typed | on a refusal the row goes back to no end date and the form above, already remounted, still shows the date |
| Remove a body, seat, office; delete a role | `DeleteBody`, `src/routes/_editor.editors.bodies.$slug.index.tsx`; `DeleteSeat`, `src/routes/_editor.editors.seats.$seatId.tsx`; `DeleteOffice`, `src/routes/_editor.editors.offices.$officeId.index.tsx`; `DeleteRole`, `src/routes/_editor.editors.roles.$roleId.tsx` | not allowed (something depends on it); allowed; error. `DeleteRole` also has "checking" while it loads what depends on the role | a confirm, then a delete that is not applied in the browser until the room confirms it, then a move to the list | nothing | the page stays on the row until the answer; a refusal is shown |
| Close or reopen a question | `CloseQuestion`, `src/components/Asks.tsx` | dialog closed; dialog open; error. No saving state | submit writes status, date and note; the button outside the dialog reopens | the dialog's fields | the write shows at once, which swaps the dialog for the reopen button; on a refusal the dialog comes back with the error and empty fields (`src/components/Asks.tsx`, `src/components/Asks.tsx`). Section 5 |
| Archive or unarchive a question | `QuestionRow`, `src/routes/_editor.editors.questions.tsx` | idle; error | one click, with a dialog first when questions under it would stop taking evidence | nothing | a refusal moves the row back and shows why. Section 6 |
| The site's time zone | `SiteTimeZone`, `src/routes/_editor.editors.site.tsx` | not shown until the site's row arrives; idle; error | choosing a zone writes it at once; the select shows the stored zone | nothing | a refusal moves the select back and shows why. Every page's "today" follows the stored zone (section 1) |
| The site's date style | `SiteDateStyle`, `src/routes/_editor.editors.site.tsx` | disabled until the site's row arrives; idle; error | choosing a style writes it at once; the select shows the stored style | nothing | a refusal moves the select back and shows why. Section 4a |
| The news reader's settings | `Choices`, `src/routes/_editor.editors.news-reader.tsx` | idle; saving, with both controls disabled; error | choosing how often, or ticking the rule, posts it to the Worker at once; the controls show the stored settings | nothing | the answer holds the settings as stored, and replaces what the page shows; a refusal leaves the controls as they were and shows why. Section 20 |
| Withdraw a commitment | `WithdrawAct`, `src/components/MergeAct.tsx` | idle; error | a date and Save, or "Undo the withdrawal" | the date typed | a refusal is shown. Section 8 |
| Mark as the same act, separate | `MergeAct`, `src/components/MergeAct.tsx` | idle; error | choosing an act, with a confirm, writes the mark; "Separate" deletes it with no confirm | nothing | the error is component state. Section 9 |
| Archived copy of a source | `ArchiveControls`, `src/components/ArchiveControls.tsx` | idle; busy; note; error | "Archive now" posts to the Worker (anyone signed in); "Save" writes the address (editors) | the address typed | the address input is remounted when the stored address changes, which drops a half-typed one (`src/components/ArchiveControls.tsx`). Section 19 |
| Remove a comment | `Discussion`, `src/components/Discussion.tsx` | none | one click, no confirm | nothing | a refusal puts the comment back with no message. Section 29 |

### Editor controls that call Better Auth or a Worker route

| Flow | Where | States | Moved by | Lost on reload or leaving | A late answer |
| --- | --- | --- | --- | --- | --- |
| Change an account's role | `AccountRow`, `src/routes/_editor.editors.accounts.index.tsx` | idle; busy; error | the select calls `setRole`; it shows the public row's role, so it shows the old one until the room sends the new | nothing | a refusal is shown under the row. Disabled for the last editor, an agent and a deactivated account. Section 24 |
| Deactivate or reactivate, with what happens to their reviews | `AccountControls`, `src/components/AccountControls.tsx`; forms at `src/components/AccountControls.tsx`; also on `src/routes/_editor.editors.accounts.$personId.tsx` | dialog closed; open with no choice; open with a choice; busy; error | Deactivate opens the dialog: keep counting or stop. Reactivate opens it only when their reviews were stopped: count again or leave stopped; otherwise it reactivates at once (`src/components/AccountControls.tsx`). The submit button is disabled until a choice is made | the choice | the dialog's form is chosen by the row's `deactivated_at`, which arrives through the room, not by the answer (`src/components/AccountControls.tsx`). Section 24 |
| When each account joined and was last seen | `useAccountDates`, `src/components/AccountControls.tsx` | not loaded; loaded | fetched once when /editors/accounts opens | refetched | a failed fetch shows "Not recorded" for everyone |
| Following a run the page started | `useStartedRun`, `src/components/NewsSearch.tsx`; `useEditorJson`, `src/components/NewsSearch.tsx`; `NewsSearch`, `src/components/NewsSearch.tsx` | no run; starting (an id chosen, no row yet); running, read every 1.5 s; finished; could not start | the button picks a run id and posts it; the request stays open for the whole run; "Close" puts a finished run away. Finished comes from the run's row (`runStatus`, `src/lib/news-trace.ts`), which includes "an hour old and still running" | which run the page was following; the run is still listed on /editors/news-runs | each fetch belongs to one effect and is dropped once the path changes (`src/components/NewsSearch.tsx`). Section 20 |
| Search past coverage | `PastSearchPage`, `src/routes/_editor.q.$slug.past.tsx`; `EarlierSearches`, `src/routes/_editor.q.$slug.past.tsx` | the form's four fields; problems; the run being followed, as above; the list of earlier searches, read every 5 s while one is unfinished and again when a run starts or ends (`src/routes/_editor.q.$slug.past.tsx`) | submit checks the fields against the shared schema, then starts a run; the Worker checks again and a refusal shows as "could not be started"; "Fill in the form with this search" copies an earlier search into the fields | the fields and the run being followed | the page is keyed by the question (`src/routes/_editor.q.$slug.past.tsx`). An archived question shows a note in place of the form. Section 20 |
| The page of runs | `NewsRuns`, `src/routes/_editor.editors.news-runs.tsx` | in the address: `?run=`, else the newest | the list is read every 5 s while a run is unfinished, the chosen run every 1.5 s | nothing | as for a started run |
| Try the article reader | `ReadArticleTrial`, `src/routes/_reviewer.news.review.tsx`; `trialView`, `src/lib/reader-trial.ts` | idle; running; a message or a reading | submit posts the address and the question; any input clears the result | the result | the fields are not disabled while it runs, and the answer is shown whatever they hold by then. Sections 21 and 22 |

### Readers' and members' flows

| Flow | Where | States | Moved by | Lost on reload or leaving | A late answer |
| --- | --- | --- | --- | --- | --- |
| Add to the record | `SubmitEvidence`, `src/components/SubmitEvidence.tsx`; opened from `src/routes/q.$slug.$decider.tsx`, `src/routes/q.$slug.$decider.tsx` | idle; sending; sent (duplicate or not, with a link and whether the link was copied); error | submit posts; "Done" closes; "Send another" returns to the form | everything typed | the dialog keeps its content mounted through a close, so a half-written form and the "sent" screen both persist until "Done" or "Send another". The "sent" screen checks the reading against a set position. Section 16 |
| A member's own review | `OwnReview`, `src/components/OwnReview.tsx`; `AnswersForm`, `src/components/OwnReview.tsx` | no review (with or without a reading to confirm); editing; has a review; a failure message | Confirm, Save, Change, Remove (with a confirm). The write shows at once and the form closes | the answers being edited | the failure is kept outside the component, by reviewer, act and question, because saving can move the act and remount it (`src/components/OwnReview.tsx`). Hidden from editors. Section 10 |
| Post a comment | `Discussion`, `src/components/Discussion.tsx` | idle; sending; error; waiting on the name dialog | submit posts; someone with no name is asked for one first and the comment is sent once it is saved (`src/components/Discussion.tsx`) | the text | the box is cleared on success only. Section 29 |
| Display name on the profile | `DisplayName`, `src/routes/profile.tsx` | shown; editing; saving; error | Change, Save, Cancel | the text | the name shown comes from the room. Section 27 |

### Dialogs for the whole page, and view state

| Flow | Where | States | Notes |
| --- | --- | --- | --- |
| Sign-in dialog | `openSignIn`, `SignInDialog`, `src/components/SignIn.tsx`; `CodeSignIn`, `src/components/SignIn.tsx` | closed; asked, with a title and a continuation; inside it: email, code (holding the email), busy, error | module-level state shared across the page. Closing the dialog unmounts the steps, so someone who closes it after asking for a code starts again from the email. Sections 25 and 27 |
| Name dialog | `askForName`, `NameDialog`, `src/components/NameDialog.tsx`; `NameForm`, `src/components/NameDialog.tsx` | closed; asked, with a continuation and a decline; saving; error. "Not now" is kept per person in `sessionStorage` | opens by itself for a signed-in person with no name, except on /setup. Section 27 |
| A form only a signed-in person sees | `SignedInOnly`, `src/components/SignIn.tsx` | session pending; signed out (a prompt); signed in (the form) | derived from the session on every render |
| Modal | `Modal`, `src/components/Modal.tsx` | closed; open | a native dialog; content is unmounted when closed unless `keepMounted` |
| Feed paging and filters | `src/lib/feed.ts`, `src/routes/news.tsx`; filters at `src/routes/news.tsx`, `src/routes/news.tsx` | in the address: question, body, record only, a cursor, a linked proposal | a cursor names a place in the order, so it survives the story being reviewed. Changing a filter drops the cursor and the linked proposal. Section 23 |
| A waiting story, a folded story | `WaitingStoryCard`, `src/components/Story.tsx`; `Folded`, `src/components/Story.tsx` | closed; open | a linked waiting story starts open and is scrolled to |
| Who reviewed an act | `ReviewedBy`, `src/components/ReviewedBy.tsx` | closed; open (a native `details`) | no state of its own; what it lists is derived (section 11) |
| A seat on the chart | `Hemicycle`, `src/components/Hemicycle.tsx`, `src/components/Hemicycle.tsx` | none; hovered; pinned | with a mouse a click opens the seat's page; with a finger the first tap names the seat and a second tap on it opens the page |
| A chart settling | `Hemicycle`, `src/components/Hemicycle.tsx`; `Board`, `src/routes/q.$slug.index.tsx` | settling; settled | `Board` asks for it the first time it draws a question's charts, and a timer ends it. A filter, a change of body or day, or a synced row does not start it again |
| Board, seat and people filters | `src/routes/q.$slug.index.tsx`, `src/routes/q.$slug.index.tsx`; `src/routes/_editor.editors.bodies.$slug.index.tsx`, `src/routes/_editor.editors.bodies.$slug.index.tsx`; `src/routes/_editor.editors.people.index.tsx` | the board's filters, whether its charts are coloured by party, and the seat list's filters are in the address; the people search on /editors/people is component state | section 4 for `as` and `body` |

**Gaps.**
- An edit form sends back fields its editor did not touch. The inputs hold the row as it was when the form mounted, and the edit is the difference between the inputs and the row as it is at submit (`changedFields`, `src/lib/form-input.ts`). If another editor changed a field in between, the stale input differs from the row and is written over it, with no notice. This holds for the body, seat, office, holding, person, role and question forms. Confirmed by reading.
- A throw from `commit` leaves a `useSave` form disabled. `save` sets `saving` and then calls `commit` with no guard (`src/components/form.tsx`); if `commit` throws before returning (see the top of this part), `saving` stays set and the button stays disabled until the form is remounted. Each step read; not run.
- A save with nothing changed sends no write and says "Saved." (`src/components/form.tsx`; an empty transaction completes at once, `node_modules/@tanstack/db/dist/esm/transactions.js`).
- "End the role" and "End the holding" reset the form above before the write is confirmed (`src/routes/_editor.editors.roles.$roleId.tsx`, `src/routes/_editor.editors.holdings.$holdingId.tsx`). Neither disables its button while sending; the section turns to "Ends on …" at once because the write shows in the browser first.
- The role and holding edit forms are keyed by that counter and not by the row (`src/routes/_editor.editors.roles.$roleId.tsx`, `src/routes/_editor.editors.holdings.$holdingId.tsx`), so moving between two roles' pages without leaving the route would keep the first one's fields. No link on these pages goes from one role or holding to another, so this is not reached today.
- The Deactivate dialog can render the Reactivate form with no stop date. The dialog picks its form from the row's `deactivated_at` (`src/components/AccountControls.tsx`), and `ReactivateForm` formats `reviews_stopped_at` without checking it (`src/components/AccountControls.tsx`; `formatDate` slices its argument, `shared/dates.ts`). With the dialog open on an active account, a deactivation that keeps the reviews counting, made by another editor, flips the form and throws in render. Confirmed by reading. The same editor choosing "Keep counting" reaches it if the room's row arrives before the answer to the request, which is the order the Worker sends them in (`worker/auth.ts`). Suspected: not run, and the end-to-end test deactivates with "Stop counting" only (`test/e2e/deactivate.spec.ts`, read by search).
- "Add to the record" and the comment box carry over between people. The person's page on a question is one route component, and `SubmitEvidence` (kept mounted) and `Discussion` have no key (`src/routes/q.$slug.$decider.tsx`, `src/routes/q.$slug.$decider.tsx`). After a link to another person or another measure on the same route, text typed for the first is still in the form and is sent with the second's ids (`src/components/SubmitEvidence.tsx`, `src/components/Discussion.tsx`); a "sent" screen left open shows under the second person's name. Confirmed by reading.
- A session that ended elsewhere costs the reader what they typed. The post answers 401, the session is fetched again, and `SignedInOnly` replaces the form with the sign-in prompt (`src/lib/auth.ts`, `src/components/SignIn.tsx`). This holds for "Add to the record" and for a comment. Confirmed by reading.
- A started run's page knows only the run's row. The answer to the post is ignored when it is 200 or 500 (`src/components/NewsSearch.tsx`). If the row was never written (a run that cannot be recorded still runs, `worker/news.ts`), the page stays on "Starting the news search" with the button disabled until a reload. Confirmed by reading; the failing insert was not produced.
- After a refused start the page keeps asking for the run every 1.5 s until "Close" or a new start, because the poll stops only for a finished row (`src/components/NewsSearch.tsx`). The page of runs does the same for a `?run=` id that names no run, and shows "Syncing" (`src/routes/_editor.editors.news-runs.tsx`). Confirmed by reading.
- `MergeAct` keeps its error in the component. Marking an act as the same as another can take its row off the page, and a refusal that arrives after that is not shown; `OwnReview` avoids this with a module-level map. Suspected: whether the row is unmounted depends on how the record regroups, which was not traced.
- Closing a question has no saving state, and a refused close reopens the dialog with its fields reset (`src/components/Asks.tsx`).
- The sign-in continuation runs even if the dialog was closed while the code was being checked (`src/components/SignIn.tsx`, `src/components/SignIn.tsx`).
- The comment form, the reader form, the archive button, the name forms and the account controls each disable themselves while sending. The controls that write at once do not need to: the row changes in the browser first.

**Interactions.** Each flow names the section whose rules it writes under. Sections 25, 27 and 28 for the session and the room.

---

# Part G. Building, deploying and testing

These lifecycles run outside the app. Their rules live in `package.json` scripts, `wrangler.jsonc`, the test configuration and the Workers Builds settings in the Cloudflare dashboard. The dashboard settings are not in the repository and were not read.

## 35. Migration: from a file to the two remote databases

Governs how a schema change reaches the database Previews share and then production.

**Where.** The files in `migrations/`, from `0001_init.sql` on. Scripts: `preview:ci` and `deploy:ci` (`package.json`), `db:migrate`, `db:migrate:remote`, `db:migrate:preview` (`package.json`). The Preview database's own config: `wrangler.preview-migrations.jsonc`. The rule in words: `CLAUDE.md` ("A schema change is a new file in `migrations/`") and `README.md`. Tests: `scripts/migrations.test.ts`, which applies each file in one transaction to an in-memory SQLite with foreign keys on (`scripts/migrations.test.ts`).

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
| written → applied to the Preview database | a push to any branch; `preview:ci` runs `db:migrate:preview`, then `wrangler preview` | the build | the script order (`package.json`). That a build runs this script is a dashboard setting; not verified. |
| applied to the Preview database → applied to production | a merge to `main`; `deploy:ci` runs `db:migrate:remote`, then `wrangler deploy` | the build | the script order (`package.json`) |
| applied → not applied | nothing. There are no down migrations and no script that removes one. | — | — |

**Invariants.**
- A migration leaves the code already deployed working. Not enforced. It is a written rule (`CLAUDE.md`), because Previews from other branches, and production until its deploy finishes, run older code against the new schema.
- Each file applies cleanly after the ones before it, and the seed loads into the result. Tested (`scripts/migrations.test.ts`, "the seed" at).
- No two files share a number, apart from `0027_other_names.sql` and `0027_source_addresses.sql`, which do not depend on each other and apply in name order. Tested (`scripts/migrations.test.ts`, "the files in migrations/").
- A file is not edited after it has been applied anywhere. Not enforced and not written down.

**Gaps.**
- The Preview database receives a migration from a branch that may never merge. If the branch is abandoned, or its file is edited or renamed after a push, the Preview database keeps the first version and no later build corrects it. Confirmed from the scripts: nothing un-applies. The only repair is by hand.
- `deploy:ci` migrates and then deploys with `&&`. If the deploy step fails, production has the new schema and the old code, with no rollback. This is the case the "must leave the deployed code working" rule exists for; nothing tests a migration against the previous release's code.
- `0031_decisions.sql` is the one migration so far that depends on what the deployed code goes on doing. It copies editors' reviews into `decisions` once. Code deployed before it still writes an editor's verdict as a review, and nothing copies those afterwards (section 10, and interaction 13 below). Its rows are also written past the change log (section 30).
- The decisions migration was renamed and edited after a push, which the invariant above says is not done. It was pushed as `0028_decisions.sql` and applied to the Preview database under that name; `main` then took 0028, 0029 and 0030. The file creates the table and its indexes only where they are missing and copies only reviews that have no decision yet, so it applied to the Preview database a second time, as `0031_decisions.sql`, without changing a row it wrote the first time. The Preview database's list of applied files keeps the old name as well. `0032_decision_alignment.sql` then rebuilds the table on both databases with the direction as `alignment`, the name reviews took in `0030_framed_questions.sql`, and copies no review; tested (`0032_decision_alignment` in `scripts/migrations.test.ts`).
- The Worker tests apply every migration to an empty database (`test/worker/apply-migrations.ts`), and the migration tests load rows for some files only. A migration that fails on rows production has, and no test loads, is first met by the production build.

**Interactions.** The sync room serves whatever tables its build lists (section 28) and prunes the change log to those tables on start (section 36). The seed (section 2d) writes to the same databases by hand.

## 36. Production and Previews

Governs which database, scheduled work and sign-in hosts a deployed build has.

**Where.** `wrangler.jsonc`: the top level is production; the `previews` block (`wrangler.jsonc`) is every Preview. The scheduled handler: `worker/index.ts`. The room's start: `onStart` (`worker/tracker.ts`).

**States.** A build is production or a Preview. Not stored; it follows from which block of the config the build used.

| | Production | A Preview |
| --- | --- | --- |
| Database | `sporelight` (`wrangler.jsonc`) | `sporelight-preview`, one for all Previews (`wrangler.jsonc`) |
| Scheduled passes | the news search, whose cron fires every hour and searches when due (section 20), and the archiving pass every six hours (`wrangler.jsonc`), each after clearing old sign-in details (section 25) | none declared: the `previews` block has no `triggers` |
| Sign-in hosts | `sporelight.emju.in` (`wrangler.jsonc`) | `*.sporelight.emju.in` (`wrangler.jsonc`) |
| Rate-limit counters | namespaces 1001 and 1003 | namespaces 1002 and 1004, shared by all Previews |
| AI Gateway | `sporelight` | the same gateway, so the same spending limits |

**Transitions.** A push makes or replaces a branch's Preview. A merge to `main` replaces production. Both are builds (section 35).

**Invariants.**
- A binding the Worker reads and the `previews` block lacks is undefined on a Preview at runtime, not a build error (`wrangler.jsonc`). Not enforced; a new binding has to be added twice.
- All Previews read and write one database, whatever their branch's code expects of it.

**Gaps.**
- The hourly pass that moves stored source addresses to the form `sourceAddress` gives, `readdressSources`, is called only from the scheduled handler (`worker/index.ts`). With no cron on a Preview it never runs there. Intake looks a source up by the normalised address only (`sourceAt`, `worker/tracker.ts`), so it does not find a row stored in the old form: it files a second row for the same page beside it, and nothing on a Preview moves or pairs the two (section 18a). Confirmed that there is one caller and that the lookup is by the normalised address; that Cloudflare runs no cron for a Preview is not verified.
- Each room deletes, on start, every change-log entry for a table its build does not serve (`worker/tracker.ts`). The Previews share one database and so one `_oplog`. A Preview built from a branch without a new table deletes the log entries a newer branch's Preview wrote for that table. Confirmed for the delete. The effect is suspected: party-db sends a reconnecting client the log entries after its cursor (`node_modules/party-db/src/server/core.ts`), so that client would miss the deleted changes until it loads a full snapshot. Whether two Previews run separate rooms was not verified.
- Two Previews with separate rooms each order their own intake (`inTurn`, `worker/tracker.ts`) and neither sees the other's writes until a client reconnects. Suspected, for the same reason.
- The Worker's kept record is keyed on the highest `_oplog` sequence number (`worker/record.ts`). `_oplog.seq` is `AUTOINCREMENT` (`node_modules/party-db/src/server/d1-adapter.ts`), so a pruned entry's number is not reused and the key cannot repeat for different contents. Confirmed.

**Interactions.** Sections 18, 19 and 20 (the scheduled passes), 28 (the room and its log), 30 (the kept record), 35.

## 37. Test databases

Governs what state a test starts from.

**Where.** `test:e2e` and `db:reset` (`package.json`), `playwright.config.ts`, `test/e2e/global-setup.ts`, `vitest.config.ts`, `test/worker/apply-migrations.ts`, `.github/workflows/ci.yml`.

**States and transitions.**

| Suite | Start state | How it gets there | Shared between |
| --- | --- | --- | --- |
| Browser flows (`test/e2e/`) | local database wiped, migrated, seeded, plus the made-up council in `test/e2e/fixture.json`, plus one editor | `db:reset` removes `.wrangler/state`; the fixture is loaded; `globalSetup` signs in, sets a name and posts to `/api/setup` | every spec, in order, with one worker |
| The empty site (`test/e2e/empty-site.spec.ts`) | a local database with every migration applied and nothing else, on a second dev server | `db:reset:empty` removes `.wrangler/empty` | its one flow |
| Worker tests (`test/worker/`) | an empty database with every migration applied | a setup file run for each test file | the tests in one file (`README.md`) |
| Unit tests | none | — | — |

CI runs the checks and the browser flows on pull requests and on pushes to `main`, and deploys nothing (`.github/workflows/ci.yml`).

**Invariants.**
- Each test sets up the state it depends on (`CLAUDE.md`). Not enforced: tests in a file, and all browser specs, share a database, so a test can pass only because an earlier one left a row.
- The browser flows' editor is the site's first editor, made the way a new deployment's is.

**Gaps.**
- `pnpm test:e2e` deletes the developer's local database before it runs (`package.json`). `CLAUDE.md` says so; nothing asks first.
- The browser specs run in file order against one database with no reset between them, so a spec's result can depend on the specs before it. Not verified for any particular spec: the specs were not read.

**Interactions.** Section 33 (the `/setup` page) is exercised by `globalSetup`. Section 35 for what the tests do and do not prove about a migration.

---

# Across all of them

## Ranking

Stake is what a reader or an editor would be misled about if the machine were wrong. Unenforced is the share of its rules that hold only because a page never does otherwise, or that nothing checks at all.

| # | Machine | At stake if wrong | Unenforced | Why it ranks here |
| --- | --- | --- | --- | --- |
| 10 | Review (with intake, 16) | every standing | high | any signed-in person can put a reading at any weight on an act whose person the question is put to, from the queue or the record; it counts at once where no editor has decided |
| 15 | Position set by hand | the positions editors vouch for by name | high | across check on one question only; no way to lift without a card; id by convention |
| 8, 12 | Act, and the weight and kind coupling | standing and "on the record" | high | several functions assume a rule no writer is held to |
| 2, 2d | Role and seat, and the seed as a second writer | who is shown as holding a seat; whether a person's page exists | high | one holder per seat is not enforced; a seed run never ends a role its data file drops, and replaces whole rows editors changed |
| 24 | Account role and deactivation | who can publish | low for the authority, medium for the public copy | trigger, hook and tests for the authority; the built-in identities are not protected from the admin routes; the copy is kept by hooks with two unguarded paths |
| 28 | Sync room | who may write, and what | low for who, high for what | access is tested; the room does not validate a row's values, so every form rule binds only the form |
| 10a, 11 | Decision, reading and the editors' verdict | every standing, the "checked" mark, the published feed | low for who may decide, medium for who and when a decision says | adding a decision needs the role and is tested; the name and the time on it come from the editor's browser, and the time decides which one stands |
| 5, 6 | Question status, and archiving | what counts as open; which lists show a question; what is searched | medium | closed-needs-a-date is an HTML attribute; the open and evidence rules are repeated in SQL, in one file |
| 16, 17 | Proposal and claim | the queue; duplicates | medium | status and verdict can disagree; the repeat rule is per source row |
| 3, 3a | Office holding, and office | who an ask is put to | medium | no one-holder rule; a holder with no seat is not shown; a holding cannot be deleted |
| 31, 32 | Review queue and entry draft | an editor's unsaved work; which act a published entry names | medium | work is in memory only; an entry moved to another person keeps the first person's act |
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
   3. The card computes `across` on the entry's question, the measure. A measure is a formal-act question, for which `listingFor` returns no set position (`src/lib/build-tracker.ts`), so `across` is undefined (`src/components/review/CardStack.tsx`). The queue does not sort the card first and the card shows no decision.
   4. The editor publishes. The record on the parent now has a concrete aligned act; the page still shows "Opposes" with the old reason and that the record alone works out to "Supports". No card will offer "Lift" until some later proposal on the parent itself points across.
   
   The same holds for any reading added under "Related proposals".

2. **One post changes a standing and a seat chart.** Confirmed; this is the documented design, listed because of what it rests on.
   1. An agent calls `sign_up` (no email, limited per address) and gets a key.
   2. It calls `submit_evidence` with `kind: does`, any quote of ten characters, any URL and today's date, for a person the question is put to, on a question that is not archived (`evidenceRefusal`, `src/lib/evidence.ts`).
   3. `propose` gives it concrete weight (`worker/tracker.ts`). With no editor or member review of that new act, the agent tier decides its reading. As the most recent concrete act it decides the standing (`shared/standing.ts`); `onRecord` is true, so footing reads "On the record".
   4. It stays so until an editor dismisses the card.

3. **Two editors publish the same card.** Suspected: the code allows it and it was not run.
   1. Both have the card open. Editor A publishes `aligned`; editor B, a moment later and before A's change arrives, dismisses.
   2. For a proposal with acts, both commits succeed: each adds its own decisions, and each sets the proposal reviewed. `reviewed_by` is whoever wrote last.
   3. Two decisions are on the act and question, an `aligned` and a says-nothing. The room dates each as it stores it (section 10a), so the one that reached it last stands, and its editor is recorded as the reviewer.
   4. If instead both publish with different directions, the one stored last stands. The two are not averaged.
   5. For a lead, both plans insert an act with the same id (the item's id, `src/lib/review-form.ts`); the second commit fails on the primary key and that editor's card comes back with an error.

4. **The public copy of a role falls out of step.** Confirmed as code paths; each needs one failure first.
   - `POST /api/setup` grants the role in SQL, then `syncAccount` fails (`worker/index.ts`). A retry answers 409. Better Auth says editor, `people.role` says member.
   - A person's `people` row is missing when their role changes; `syncAccount` returns without writing (`worker/tracker.ts`); `signedInPerson` later adds the row as a member (`worker/auth.ts`, `worker/tracker.ts`).
   
   In both, the person publishes as an editor and what they decide stands, because the room reads the session. Pages that show the copy call them a member.

5. **Weight and kind disagree.** Confirmed.
   1. The model returns a statement (`says`) with weight `concrete`; nothing checks the pair (`worker/reader.ts`).
   2. On a position question it decides the standing as a concrete act and supersedes an earlier vote.
   3. It is not on the record (`src/lib/build-tracker.ts`), so footing does not say "On the record", and on a formal-act question it would leave the person as "Has not".
   
   A member can reach the same state with "Review it yourself" on any act.

6. **A measure closes and its commitments still decide the parent.** Confirmed.
   1. A person cosponsors a bill; the aligned reading carries up to the parent with concrete weight.
   2. The bill's measure closes. On the parent the entry's lapse becomes `closed`, so it is no longer on the record.
   3. `calculate` still counts it as in force (`src/lib/build-tracker.ts`), so it is still the most recent concrete act and still decides the standing, now with a footing drawn from dated signals only. The owner has decided this is right: it is dated history of where the person stood, and only a withdrawal ends it.

7. **A closing date and two clocks.** Suspected.
   1. A measure closes on a date ahead. The browser treats it as open until the site's day passes that day; so does the Worker.
   2. The review queue is not affected: it ignores `as` and works as of today (section 4).

8. **A failed read is final, and a failed model call ends the run's reading.** Confirmed.
   1. A model call fails. `modelDown` is set and that one article is queued as a lead, with an `article_reads` row whose outcome is `not_read`.
   2. Every later hit in the run is deferred (`worker/news.ts`), and nothing is queued for them. The run page says "Articles found after this are left for the next run" (`src/components/NewsSearch.tsx`).
   3. The next run meets the first article again. `alreadyHandled` finds its row, whatever the outcome (`worker/news.ts`), and skips it. A timeout or a refused fetch is final in the same way.

9. **A removed archive address is never looked for again.** Confirmed.
    1. The pass archives a source: `archive_attempts.outcome = 'archived'`, no `next_try_at`.
    2. An editor removes the address.
    3. The due rule needs no attempt row, or a `next_try_at` in the past, or `no_key` (`worker/archive.ts`). None holds. Only "Archive now" will look again.

10. **A refreshed roster leaves a seat with two certain holders.** Confirmed that nothing prevents it; the outcome depends on the data and was not run.
    1. The seed loads a roster. A member leaves and the data file is refreshed: it drops the member and lists a successor in the same seat.
    2. The seed writes the successor's role. It has no statement that ends or removes the first role (section 2d), and the role form does not end the current holder when an editor adds the next one (section 2).
    3. The seat has two in-effect certain roles. The first in sort order is the incumbent; the other is listed as someone who may hold the seat.

11. **A sub-question in the news under an archived parent was searched every day.** Fixed: the daily query reads the question above (section 6).

12. **A publish from a tab opened before migration 0031's deploy is not a decision.** Confirmed by reading; not run.
    1. An editor has the review queue open in a tab loaded before the deploy that reads `decisions`. Its code publishes by writing the editor's review.
    2. The room accepts the review: its author writes it. The proposal is set `reviewed`.
    3. Code that reads `decisions` counts that review as a member's. The act reads as not checked and is not in the published feed, and its card is no longer waiting.
    4. Where the review is one the migration copied, the tab's write changes that row. The copied decision still stands with the old answers, and the change is listed under it as a review that does not count (section 10).
    
    The same holds for production between the migration and the end of its deploy, and for a Preview of a branch that has not merged `main` (section 35).

13. **A migration is applied and the deploy after it fails.** Confirmed from the scripts; not run.
    1. A merge to `main` runs `deploy:ci`: `db:migrate:remote`, then `wrangler deploy` (`package.json`).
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
| 18a Source address | an hourly pass of 200 moves, each its own commit; a clash that nothing merges |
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
| 31 The queue | two editors on one card; work held in memory; several writes unconfirmed at once |
| 33, 34 The other UI flows | each waits on a server answer |
| 35, 36 Migrations and Previews | builds from several branches applying to one database; rooms from different builds sharing one change log |

The stored status columns that do have a database CHECK are: `questions.status`, `roles.certainty`, `roles.contest`, `acts.kind`, `reviews.position`, `reviews.alignment`, `reviews.weight`, `proposals.status`, `proposals.origin`, `sources.published_on_from`, `sources.kind`, `people.kind`, `people.role`, `article_reads.outcome`, `archive_attempts.outcome`, `news_runs.outcome`, `news_runs.started_by`, `tool_runs.tool`, `question_relations.kind`, `set_positions.position`, `questions.kind`, `questions.implies_on_parent`, `office_holders.certainty`. Each check covers one column's set of values. None covers a pair of columns or a transition, apart from `same_acts` (an act is not itself), the single-row checks on `site` and `reader_settings`, and the two keep-one-editor triggers.
