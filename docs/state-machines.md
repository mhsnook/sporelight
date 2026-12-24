# State machines in Sporelight

An inventory of every state machine, explicit or implicit, found by reading the code. Parts A, B, C and G were read at `main` commit `c42d69b` on 24 December 2026, and their line numbers are for that commit. Parts D, E and F, and the closing part, were read at commit `bf651e6` on 19 December 2026 and corrected by some later pull requests; their line numbers are for the older commit, and statements in them have not been checked against `c42d69b`. Line numbers will drift. Nothing was run.

## How to read this

- A reference such as `worker/tracker.ts:71` is a path and line in that checkout. Every reference was checked against the file after this was written.
- "Stored" means a column holds the state. "Derived" means it is worked out from other rows or from a date each time it is needed.
- "Who" uses five actors: a signed-out reader, a member (any signed-in person who is not an editor), an agent (a `people.kind = 'agent'` account using an API key), an editor, and the Worker on a schedule.
- "Enforced" names the layer that refuses a bad transition: a database constraint, the Worker, the sync room's access rules, or only the browser. Editors write to the public collections straight through the sync room (`shared/schema.ts:621-645`), so a rule that lives only in a form does not bind an editor's write made any other way.
- "Confirmed" means the code path was read end to end. "Suspected" means the code allows it but the outcome depends on something not read or not run. "Not verified" marks a claim whose proof lies outside what was read.

### What was not read, and what could not be determined

- `party-db` 0.2.0 was read for Parts A, B and C: `src/server/core.ts` and `d1-adapter.ts` in full, `access.ts` in part. Its write handler checks the channel, the access policy and the owner column against the stored row, commits one POST as one D1 batch, and does not validate a row against the collection's zod schema. Parts D, E and F were written from a copy of 0.1.0 and say "not verified" where they rely on it.
- Better Auth's internals (how a ban ends sessions, whether `banExpires` is ever set, how an API key becomes a session) were not read.
- Read only by search, not in full: `src/routes/index.tsx`, `src/routes/questions.tsx`, `src/routes/p.$slug.tsx`, `src/routes/_editor.admin.people.new.tsx`, `src/components/QuestionCard.tsx`, `src/components/Hemicycle.tsx`, `src/lib/hemicycle.ts`, `scripts/build-seed.ts`. Test files were read by test name only, and the Playwright flows not at all.
- For Parts A, B and C, each part's own section lists what was read in part. Cloudflare's own behaviour (whether a Preview runs cron triggers, whether two Previews share a Durable Object, what Workers Builds is set to run) was not checked.

### Contents

Part A, the body and its dates: 1 Dated-row stage · 2 Role and seat · 2a Person · 2b Seat · 2c Body, next term and chambers · 2d Seed row or site row · 3 Office holding and asks · 3a Office · 4 The viewed day · 4a The site's day and time zone

Part B, questions: 5 Status and closing · 6 Archiving and news eligibility · 7 What kind of question a row is · 7a Question relations and nearby questions

Part C, the record: 8 Act · 9 Same-act marks · 10 Review · 11 Reading and the editors' verdict · 11a Whether one review counts · 12 Weight and direction scales · 13 Standing · 14 Footing · 15 Position set by hand

Part D, what comes in: 16 Proposal · 17 Proposal item and claim · 18 Source · 19 Archive attempt · 20 News run · 21 Article read · 22 Tool run · 23 News feed entry

Part E, people who sign in: 24 Account role and deactivation · 25 Sign-in code and session · 26 Agent sign-up and key · 27 Display name · 28 Sync room connection and access · 29 Comment · 30 The Worker's built record and feed cache

Part F, UI flows: 31 Review queue and desk · 32 Review entry draft · 33 The /setup page · 34 Small component flows

Part G, building, deploying and testing: 35 Migration · 36 Production and Previews · 37 Test databases

Then: ranking, error-prone interactions, pure versus concurrent. That closing part does not yet cover the sections added on 24 December.

Sections 1 to 37 describe 44 machines and one shared rule set (section 12). A section numbered with a letter was added after the first inventory, so the original numbers did not move. Section 34 groups nine small component flows.

---

# Part A. The body and its dates

## 1. Dated-row stage

Governs whether a row with `starts_on` and `ends_on` holds on a given day. Roles and office holdings both use it, so it is one machine with two users.

**Where.** `roles.starts_on`, `roles.ends_on` (`migrations/0005_offices_and_terms.sql:7-8`), `office_holders.starts_on`, `office_holders.ends_on` (`migrations/0005_offices_and_terms.sql:29-30`). Predicates: `inEffect` (`shared/schema.ts:104-105`), `stillAhead` (`shared/schema.ts:109-110`), `neverHeld` (`shared/schema.ts:113`). Ordering by stage: `stage` and `byClaim` (`src/lib/build-tracker.ts:490-498`). The same rule written again:

- In words, for a seat: `claimLabel`, `claimTag`, `spanOf` (`src/lib/position.ts:136-172`).
- In words, for an office: `holdingLabel` (`src/lib/office-form.ts:148-159`).
- Inline in the tracker: "has ended" as `ends_on <= asOf` (`src/lib/build-tracker.ts:707`).
- In SQL, for the article reader: roles at `worker/reader.ts:53`, office holders at `worker/reader.ts:63`. Both are switched off by the `pastCoverage` flag, which counts a seat or office whenever it was held (`worker/reader.ts:32-36`).
- In SQL, in a test helper: `scripts/migrations.test.ts:550`.

The form check for the two dates is shared by roles and holdings: `dateProblems` and `isDay` (`src/lib/form-input.ts:11-21`).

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
- `ends_on > starts_on` for a row that is ever in effect. **Browser only, and only for a new role or holding** (`src/lib/form-input.ts:19`). An edit may set an end on or before the start on purpose, which is the "never held" state. "End the role" and "End the holding" write an end date without comparing it with the start (`src/routes/_editor.roles.$roleId.tsx:59-63`, `src/routes/_editor.holdings.$holdingId.tsx:49-53`).
- Dates are `YYYY-MM-DD` strings compared as text. The forms check the pattern and that `Date.parse` accepts the string (`src/lib/form-input.ts:11`, `:17-18`). Nothing in the database or the Worker does: the columns are plain `TEXT` with no CHECK. In V8, `Date.parse('2026-02-31')` is a number (3 March), so `isDay` accepts a day that does not exist. Checked by evaluating the expression in Node 22, not in a browser.

**Gaps.**
- The rule exists in at least six places: the three predicates, two families of English labels (`claimLabel`/`claimTag`/`spanOf` and `holdingLabel`), an inline comparison in `questionsOf`, and two SQL predicates in the article reader. They agree today: each tests "ended" as `ends_on <= day` before "ahead" as `starts_on > day`, which gives the same three-way split as `stage`. A change to one does not change the others, and no test runs the TypeScript and the SQL over the same rows. Confirmed by reading each.
- The stage follows time; `certainty` does not. A `possible` claim whose start day arrives becomes in effect as someone who "may hold the seat", and stays so until an editor ends it or makes it certain (section 2).

**Interactions.** Feeds sections 2 and 3. The day comes from section 4, and "today" from section 4a.

## 2. Role: a claim on a seat, and who a seat shows as its holder

Governs who is shown as holding, possibly holding, or due to hold each seat.

**Where.** `roles` (`migrations/0001_init.sql:32-39`, dates from 0005, `certainty` from `migrations/0008_certainty.sql:10`, `contest` from `migrations/0009_one_kind_of_claim.sql:23`). Schema `shared/schema.ts:78-99`. Seat rows: `board` (`src/lib/build-tracker.ts:591-605`), `rolesInEffect` and `upcomingBySeat` (`src/lib/build-tracker.ts:319-324`), `roleIn` (`src/lib/build-tracker.ts:611-616`), `claimsOn` (`src/lib/build-tracker.ts:502-512`), `rosterOf` (`src/lib/build-tracker.ts:477-486`). Writes: `newRole`, `roleInserts`, `roleEdits`, `endRole` (`src/lib/role-form.ts:92-111`), the form `src/components/RoleForm.tsx:68-81`, ending and deleting `src/routes/_editor.roles.$roleId.tsx:57-132`, the page for a new role `src/routes/_editor.roles.new.tsx`, defaults for someone running `nextTermStart` and `runningFor` (`src/lib/role-form.ts:70-81`). The delete guard: `roleDependents` (`src/lib/role-form.ts:149-174`).

**States.**
- Stored per role: `certainty` (certain, likely, possible), `contest` (primary, general, runoff, recount, or null), `affiliation`, the two dates.
- Derived per role: its stage (section 1).
- Derived per seat on the viewed day (`src/lib/build-tracker.ts:600-602`): `incumbent` is the first in-effect role, surest first, whose certainty is not `possible`; `alternates` are the other in-effect roles; `upcoming` are roles ahead. The question page then splits seats into held (`src/routes/q.$slug.index.tsx:38`), undecided (no incumbent, some alternates, `:46`) and vacant (neither, `:48`).
- Derived per role, for deleting: whether anything depends on it (`roleDependents`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → role | "Add the role", reached from a seat's page, a person's page, or "Add someone running" on a question's page (`src/routes/q.$slug.index.tsx:374-381`). The person is someone on file or is added in the same commit (`src/lib/role-form.ts:100-102`). | editor | sync room (editor role). Database: the seat and the person must exist (`migrations/0001_init.sql:34-35`), and `certainty` and `contest` must be one of their values (CHECKs in 0008 and 0009). Every other field check is in the browser (`roleProblems`, `src/lib/role-form.ts:55-61`). |
| change certainty, contest, dates, affiliation | role form | editor | same |
| open-ended → ended | "End the role" writes `ends_on`, the site's day by default (`src/routes/_editor.roles.$roleId.tsx:80`) | editor | same; the date is not compared with the start |
| ended → open-ended | clear the end date in the form | editor | same |
| role → deleted | "Delete this role", offered only when `roleDependents` finds nothing | editor | sync room only. The guard is computed in the browser. No table has a foreign key to `roles`, so the database never refuses. |
| ahead → in effect → ended | time | nobody | derived |
| role written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- A certain claim names no contest. **Browser only** (`src/lib/role-form.ts:59`). The CHECK constraints allow any pair.
- At most one certain or likely holder of a seat on a day. **Not enforced anywhere** for roles made on the site. The role form shows who holds the seat (`src/components/RoleForm.tsx:101`, `:149`) and does not stop or warn. A seed test checks the seeded data only (`scripts/migrations.test.ts:553-560`). With two, the first in sort order is the incumbent and the other is listed after "or", as someone who may hold the seat (`src/routes/q.$slug.index.tsx:338-349`).
- A person has at most one seat in a body at a time. **Not enforced.** `roleIn` takes the first match, surest first. A seed test checks the seeded data only (`scripts/migrations.test.ts:562-569`).
- A role's seat and person never change. The form does not offer it (`EDITABLE`, `src/lib/role-form.ts:104`); the sync room would accept it from an editor.
- A role can be deleted only when its person keeps another role in the same body, or has nothing in that body for a page to show: readings, proposal items, mentions, set positions, asks by name, offices of that body, comments (`src/lib/role-form.ts:156-172`). **Browser only.**

**Gaps.**
- A new holder does not end the old one. Succession is two separate writes, "End the role" on one page and "Add the role" on another, with nothing tying them. Between them, or if the first is forgotten, the seat has two certain holders. Confirmed that no code path ends one role when another is added.
- Nothing settles a claim when its contest is over. A `possible` or `likely` claim that reaches its start day becomes an alternate on today's board ("may hold the seat, general election pending", `src/lib/position.ts:153-154`) and stays there until an editor ends it or makes it certain. No page lists claims that are in effect and not certain. Confirmed from `inEffect` and `board`.
- Deleting a role through any path but the page skips the dependents check. A person's page under a question is reached through a role (`src/routes/q.$slug.$decider.tsx:32-37`), so their record, comments and set position become unreachable, though the rows stay. Confirmed that the guard is browser-only.
- The dependents check reads proposal items, mentions and comments as loaded at that moment (`src/routes/_editor.roles.$roleId.tsx:95-101`). A proposal arriving between the check and the click is not seen. Suspected.
- `roleDependents` counts offices of the role's body only (`src/lib/role-form.ts:162`). Someone whose only tie to the body is this role and who holds an office at large can have the role deleted, after which the ask put to that office no longer reaches them in this body (`keyPerson`, section 3). Confirmed by reading; not run.
- `runningFor` uses the site's day to choose the next term's start (`src/routes/_editor.roles.new.tsx:64`). With neither a seat election day nor a body's next term ahead, the claim has no start and is in effect at once as a possible holder; the form's hint says so (`src/routes/_editor.roles.new.tsx:29`).

**Interactions.** Seat rows carry each person's standing (13) and footing (14). The roster for a question (who can be read on it) is everyone with any role, past or future, on a seat the question is put to (`src/lib/build-tracker.ts:477-486`); the news search has its own SQL for this (section 3). Office holders appear in a body only through a role there (section 3). A role points at a person (2a) and a seat (2b), and a seat with any role cannot be removed.

## 2a. Person: the row a claim or a holding points at

Governs the people who can hold a seat or an office. These are `deciders`, not accounts (section 24).

**Where.** `deciders` (`migrations/0001_init.sql:11-18`), schema `shared/schema.ts:54-62`. `src/lib/person-form.ts`, `src/components/PersonForm.tsx` (`PersonForm` `:8-30`, `PersonPicker` `:52-81`), pages `src/routes/_editor.admin.people.new.tsx` and `src/routes/_editor.admin.people.$slug.tsx`, the search on `/admin` (`src/routes/_editor.admin.index.tsx:84-125`). A person is also made in the same commit as a new role (`src/lib/role-form.ts:100-102`) or a new holding (`src/lib/office-form.ts:133`).

**States.** Stored: `name`, `sort_name`, `url`, `slug`, `external_id`. Derived: whether they have any role. Someone with no role is on no question's board, is on no roster, and cannot be proposed about (`isPutTo` needs a claim, `src/lib/build-tracker.ts:580`); their `/p/$slug` page still opens.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → person | "Add the person", or "Someone new" in the role or holding form | editor | sync room (editor role). The slug is chosen in the browser from the people it has loaded (`src/lib/person-form.ts:39`); the database's `UNIQUE` on `slug` refuses a clash the browser missed, and the whole commit fails with it. |
| change name, sort name, link | person form | editor | sync room; field checks in the browser (`personProblems`, `src/lib/person-form.ts:18-25`) |
| person → deleted | no page does this (a search of `src/` finds no delete on `deciders`) | — | the sync room would accept an editor's delete; the database refuses while a role, holding, ask by name, act, set position, proposal item or mention points at the person |
| person written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- The slug never changes: it is the page address. The form does not offer it (`src/lib/person-form.ts:49-54`); the sync room would accept a change.
- `external_id` is the seed's link to an outside roster and is null for anyone added on the site (`src/lib/person-form.ts:42`).
- One row per real person. **Not enforced.** Two people may share a name, and the picker tells them apart by slug (`personChoices`, `src/lib/role-form.ts:38-44`). Nothing merges two rows for one person, and nothing removes one.
- The link is an http(s) address. **Browser only.**

**Gaps.**
- A person added by mistake, or twice, stays. There is no delete and no merge. Once a role or an act points at the duplicate, the record is split between two pages. Confirmed that no page deletes or merges.
- The seed does not match a person made on the site to its own row for the same person (section 2d).

**Interactions.** Roles (2), holdings (3), asks by name (7), acts (8) and proposals (16, 17) point at a person.

## 2b. Seat

Governs the seats of a body: what exists to be held, which chart it is drawn in, and whether it counts toward a majority.

**Where.** `seats` (`migrations/0001_init.sql:20-29`), schema `shared/schema.ts:64-73`. `src/lib/seat-form.ts:1-106`, `src/components/SeatForm.tsx` (`SeatsForm` `:50-76` adds many, `SeatForm` `:79-108` edits one), pages `src/routes/_editor.admin.bodies.$slug.seats.new.tsx` and `src/routes/_editor.seats.$seatId.tsx`, the list on the body's page (`src/routes/_editor.admin.bodies.$slug.index.tsx:119-180`). Drawn by `src/components/Hemicycle.tsx`.

**States.** Stored: `body_id`, `chamber`, `region`, `label`, `is_voting`, `next_election_on`. Derived: held, undecided or vacant on the viewed day (section 2); whether it has ever had a claim (`seatClaims`, `src/lib/seat-form.ts:106`, over every role, ended ones included); whether it is drawn (`is_voting`, `src/components/Hemicycle.tsx:32`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → seats | "Add the seats": one seat per line, up to 500, sharing a chamber, a vote and an election day. One commit. | editor | sync room (editor role). Database: the body must exist. Field checks in the browser (`seatsProblems`, `src/lib/seat-form.ts:68-72`). |
| change label, region, chamber, vote, election day | seat form | editor | same (`seatProblems`, `src/lib/seat-form.ts:63-66`) |
| chamber renamed | the body's chamber rename (section 2c) | editor | same |
| seat → removed | "Remove this seat", offered only when no role names the seat (`src/routes/_editor.seats.$seatId.tsx:92`) | editor | browser, and the database: `roles.seat_id` references `seats` (`migrations/0001_init.sql:34`), so a delete of a seat with a role fails. That D1 enforces foreign keys is **not verified** here; the repository's migration test is built on it (`scripts/migrations.test.ts:11-14`) and `worker/tracker.ts:216` handles the failure. |
| seat written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- A seat's body never changes. The form does not offer it (`src/lib/seat-form.ts:97-103`); the sync room would accept it.
- A seat that has had a claim stays on file. Browser and database, as above.
- Labels are distinct within a body. **Not enforced.** The bulk form does not compare lines with each other or with seats on file. Links that find a seat on a question's page search by label (`src/routes/_editor.roles.new.tsx:68`).
- A seat's chamber is one of its body's chambers. There is no such list: a chamber is whatever name a seat carries (section 2c). Typing a name no seat has makes a chamber, with a chart of its own (`src/components/SeatForm.tsx:8-31`).
- `next_election_on` is a date. **Browser only.** It is read only while it is ahead of the site's day (`nextTermStart`, `src/lib/role-form.ts:70-72`).

**Gaps.**
- The majority line counts held seats, not seats. `Hemicycle` is given only the seats that have an incumbent (`src/routes/q.$slug.index.tsx:38`, `:103`) and, where the question sets no threshold, draws the line at half of those plus one (`src/components/Hemicycle.tsx:44`). A chamber with vacant or undecided seats shows a smaller majority than it has: the seed's own test expects 433 held voting House seats on the next-term day (`scripts/migrations.test.ts:571-581`), which puts the line at 217 where a majority of 435 is 218. A body whose seats are being filled in shows a majority of however many have been entered. Confirmed by reading; not run.
- A chamber name typed with a different spelling or case makes a second chamber and a second chart. The form lists the body's chambers as suggestions and accepts anything. Confirmed.

**Interactions.** Roles (2) hang from seats. `seats.chamber` decides which seats a question narrowed to a chamber is put to (`src/lib/build-tracker.ts:471-474`, `:592`). `next_election_on` feeds a candidate's default start (2).

## 2c. Body, its next term, and its chambers

Governs the bodies questions are put to, the one future changeover each can name, and the chamber names that divide a body.

**Where.** `bodies` (`migrations/0001_init.sql:1-9`, `next_term_on` and `next_term_label` from `migrations/0005_offices_and_terms.sql:12-13`), schema `shared/schema.ts:40-52`. `src/lib/body-form.ts`, `src/components/BodyForm.tsx`, pages `src/routes/_editor.admin.bodies.index.tsx`, `_editor.admin.bodies.new.tsx`, `_editor.admin.bodies.$slug.index.tsx`, the summary on `/admin` (`src/routes/_editor.admin.index.tsx:49-80`). Chambers have no table: `seats.chamber`, `questions.chamber` and `offices.chamber` hold a name, matched by equality. `chambersIn` reads a body's chambers from its seats (`src/lib/role-form.ts:123`); `chamberUse`, `renameProblems` and `renameChamber` (`src/lib/seat-form.ts:108-149`) read and rewrite all three; the rename form is `src/routes/_editor.admin.bodies.$slug.index.tsx:50-117`.

**States.**
- Stored per body: `name`, `slug`, `jurisdiction`, `description`, `sort`, `is_demo`, `next_term_on`, `next_term_label`.
- Derived per body: whether anything hangs from it (`bodyDependents`, `src/lib/body-form.ts:86-94`); whether its next term is still ahead of the site's day, which is when pages offer the next-term view (section 4).
- Derived per chamber: it exists while a seat, a question listed under the body, or an office of the body names it.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → body | "Add the body". Random id, slug from the name, never `new` (`src/lib/body-form.ts:20`, `:61-73`), `is_demo` false. | editor | sync room (editor role). The database's `UNIQUE` on `slug` refuses a clash the browser missed. Field checks in the browser (`bodyProblems`, `src/lib/body-form.ts:34-45`). |
| change name, jurisdiction, description, order | body form | editor | same |
| no next term ↔ next term named | set or clear "Starts on" and "Called" | editor | browser: a name needs a day (`src/lib/body-form.ts:43`) |
| next term ahead → next term passed | the site's day reaches `next_term_on` | nobody | derived (`src/components/QuestionHeader.tsx:65`, `src/lib/role-form.ts:71`). The column keeps the passed date. |
| body → removed | "Remove this body", offered only with no seats, no questions listed under it, no questions put to it from another body, and no offices | editor | browser, and the database: `seats`, `questions`, `question_bodies` and `offices` each reference `bodies` (`migrations/0001_init.sql:22`, `:46`, `migrations/0006_shared_questions_and_roles_at_large.sql:10`, `:32`). D1's enforcement **not verified**, as in 2b. |
| chamber renamed | "Rename the chamber": one update per seat, question and office of this body that names it, in one commit (`src/lib/seat-form.ts:143-149`) | editor | sync room only, row by row |
| two chambers → one | rename onto a name the body already has, after a confirm (`src/routes/_editor.admin.bodies.$slug.index.tsx:64`) | editor | same. Not reversible: nothing records which seats were in which. |
| chamber appears | a seat is saved with a name no seat has (section 2b) | editor | none |
| body written or replaced | a seed run (section 2d); `is_demo` is set only there, and `seed/remove-demo.sql` removes demo bodies | owner, by SQL | database constraints only |

**Invariants.**
- The slug and `is_demo` never change on the site (`src/lib/body-form.ts:75-81`). The sync room would accept a change.
- A question's chamber is a chamber of every body it is put to. **Not enforced, and not always possible.** A question put to two bodies carries one chamber name, compared with each body's seats (`src/lib/build-tracker.ts:471-474`). The rename leaves a question listed under another body alone, and changes a question listed here that is also put elsewhere (`src/lib/seat-form.ts:110-115`); the page says which (`src/routes/_editor.admin.bodies.$slug.index.tsx:78-91`).
- An office's chamber is a chamber of its body. **Browser only** (`src/lib/office-form.ts:26`). Nothing but lists reads it.
- `next_term_on` is ahead of today. **Not checked.** A past day is stored and never offered.

**Gaps.**
- A chamber is a string repeated on three tables, with no row of its own. Renaming is a rewrite of every row that carries it, built from the rows the editor's browser holds. A seat another editor saves under the old name while the rename is in flight keeps the old name, and the old chamber then still exists with one seat. Suspected.
- The rename is one POST. party-db 0.2.0 refuses a POST of more than 1,000 operations (`node_modules/party-db/src/server/core.ts:119`, `:416-419`), so a chamber named on more than 1,000 seats, questions and offices together cannot be renamed; nothing in `renameChamber` splits the write or says so. Suspected: the limit was read, the refusal was not run.
- A body names one next term. When that day passes, the seeded roles change over by their own dates, and nothing prompts for the term after: the toggle goes away, "someone running" falls back to no start date, and the body's description keeps whatever it said. Confirmed by reading.

**Interactions.** Seats (2b), offices (3a) and questions (5 to 7) hang from a body. `next_term_on` is the day behind the next-term view (4) and a candidate's default start (2). The news search skips demo bodies (`worker/news.ts:259`).

## 2d. Where a row came from: the seed or the site

Governs which rows a seed run writes over. Bodies, seats, people, roles, offices, holdings, questions and their links arrive two ways, and the two writers share the tables.

**Where.** `scripts/build-seed.ts` turns `seed/data/*.json` into `seed/out/seed.sql` and one file per data set; `pnpm db:seed` and `pnpm db:seed:preview` run it with `wrangler d1 execute` (`package.json:23-27`). `seed/remove-demo.sql`. The rule is described in `README.md:147` and tested in `scripts/migrations.test.ts:351-630`. On the site, every `new…` function takes a random UUID: `newBody` (`src/lib/body-form.ts:63`), `newSeats` (`src/lib/seat-form.ts:77`), `newPerson` (`src/lib/person-form.ts:38`), `newRole` (`src/lib/role-form.ts:93`), `newOffice` (`src/lib/office-form.ts:37`), `holdingInserts` (`src/lib/office-form.ts:122`).

**States.** Not stored. A row is the seed's if its id has the seed's shape (`us-congress:CA-12`, a Bioguide id, `elect-<slug>`, `<office>:<person>`), and the site's if its id is a UUID. No column says which, and nothing reads the difference except the seed's own SQL.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → seeded row | a seed run: `INSERT OR REPLACE` by id (`scripts/build-seed.ts:37-39`) | owner, by SQL | database constraints |
| seeded row edited on the site | any editor form | editor | sync room |
| edited seeded row → as the data file has it | the next run of that data set replaces the whole row. Kept: a body's next term, when the asks file is run alone (`scripts/build-seed.ts:271`); a person an editor added to a seeded ask (`:302`). | owner | none; the README lists what is lost |
| site row replaced by a seeded row | the seed inserts a body, question or person whose slug a site row has: `OR REPLACE` deletes the site row, or the run stops on a foreign key if anything points at it | owner | database |
| seeded row no longer in the data file | nothing. The seed has one `DELETE`, for its own `question_deciders` rows (`scripts/build-seed.ts:302`). | — | — |
| demo rows → removed | `seed/remove-demo.sql` | owner | database |

**Invariants.**
- A seed run never touches a row made on the site, apart from the slug clash above. Holds because the id shapes do not overlap. Tested (`scripts/migrations.test.ts:482-490`, `:506-519`, `:533-543`).
- A seed run writes past the sync log (`scripts/build-seed.ts:1-5`). Open pages do not show the rows until they reload, and the Worker's kept record does not see them until the next logged write (`worker/record.ts:51-55`, section 30).

**Gaps.**
- A role the data file stops listing stays, open-ended. When a refreshed roster drops a member and lists a successor in the same seat, the seat has two certain holders, the case section 2 has no guard for. The seed tests load a fresh database, so they do not meet it. Confirmed that the seed emits nothing to end or remove such a role; the outcome depends on the data and was not run.
- An editor's change to a seeded row lasts until that data set is seeded again: a seeded holding an editor ended comes back in effect, beside the successor the editor added (`scripts/migrations.test.ts:533-543` tests exactly this). Confirmed.
- A person added on the site and later listed by a data file is two people, or stops the run on the slug (`README.md:147`). Nothing merges them (2a).

**Interactions.** Every section in this part has the seed as a second writer. The Worker's kept record (30) and the sync log (28) do not see seed writes.

## 3. Office holding, and who an ask is put to

Governs who holds each key office on a day, and so who an ask of that office is put to.

**Where.** `office_holders` (`migrations/0005_offices_and_terms.sql:25-33`, `source_id` from `migrations/0006_shared_questions_and_roles_at_large.sql:16`, `certainty` from `migrations/0008_certainty.sql:11`), schema `shared/schema.ts:127-136`. `question_offices` (`migrations/0005_offices_and_terms.sql:37-42`), `question_deciders` (`migrations/0004_evidence_model.sql:17-23`). Writes: `src/lib/office-form.ts:54-145` (`holdingProblems`, `sourceFor`, `holdingSource`, `holdingInserts`, `holdingEdits`, `endHolding`), `HoldingForm` (`src/components/OfficeForm.tsx:64-125`), pages `src/routes/_editor.offices.$officeId.holders.new.tsx` and `src/routes/_editor.holdings.$holdingId.tsx`. Readers: `sittingByOffice` (`src/lib/build-tracker.ts:332-335`), `sittingFor` (`:562-565`), `appliesTo` (`:567-568`), `tenuresOn` (`:572-575`), `isPutTo` (`:580`), `tenuresHeldBy` (`:584-585`), `keyPerson` and `peopleOf` (`:619-632`), `questionsOf` (`:672-725`). The rule again in SQL: which asks are put to which people, for the article reader (`worker/reader.ts:56-65`), and who the news search looks for (`roster`, `worker/news.ts:35-51`). Who holds an office is also worked out in two lists for editors: `OfficeList` (`src/components/OfficeForm.tsx:128-135`) and the question form (`src/components/QuestionForm.tsx:55-56`).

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
| ask put to an office or a person, or no longer | the question form writes `question_offices` and `question_deciders` (`src/lib/question-form.ts:163-164`, `:214-224`) | editor | sync room; `UNIQUE` on each pair |
| holding written or replaced | a seed run (`scripts/build-seed.ts:272-284`, section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- A holding's office and person never change. The form does not offer it (`src/lib/office-form.ts:54`, `:140-143`); the sync room would accept it.
- One holder of an office on a day. **Not enforced.** Every in-effect holder is listed as asked, `possible` ones included, each with a certainty tag (`src/lib/build-tracker.ts:629`). Adding a holder does not end the one before.
- An office holder has a seat in the body the ask is viewed through. **Not enforced, and relied on**: `keyPerson` returns nothing for a holder with no role in that body (`src/lib/build-tracker.ts:619-624`), and `isPutTo` is false for them. The holding form offers every person on file and can add a new one with no seat (`src/components/OfficeForm.tsx:67`, `:81-82`).
- A person's record on an ask stays theirs outside their tenure (`src/lib/build-tracker.ts:570-575`).
- A holding's source is a row in `sources`, one per address (`sourceFor` goes through `sourceAddress`). A source with no address is kept while the field is empty (`src/lib/office-form.ts:99-111`).

**Gaps.**
- A holder with no seat is invisible as asked. The office's page lists them as its holder and the ask's page says "Nobody holds the role this is asked of" (`src/routes/q.$slug.index.tsx:248`). An at-large office is where this is most likely: its holder may sit in no body at all. Confirmed by reading `HoldingForm` and `keyPerson`.
- A holding cannot be removed, and every holding counts, whatever its dates. One entered for the wrong person can only be given an end date. It still makes the ask theirs for `isPutTo`, so proposals about them on the ask are taken (`worker/tracker.ts:57-64`), the news search looks for them (`worker/news.ts:46`), and their page for the ask opens (`src/routes/q.$slug.$decider.tsx:36-37`). It also stops the office being removed (3a) and counts against deleting their role (2). Confirmed.
- Succession is two writes, as for seats: nothing ends the sitting holder when the next is added, and an ask is then put to both. Confirmed.
- Three lists answer "who holds this office" by three rules: the tracker (viewed day, every certainty), `OfficeList` (viewed day, certain and likely only, else "Vacant"), the question form (the site's today, every certainty). An office with only a possible holder reads "Vacant" to an editor while the ask is put to that holder. Confirmed.
- The news search's `roster` is a second copy of `isPutTo` in SQL, and differs: it does not narrow to the question's chamber, which `claimsOn` does (`src/lib/build-tracker.ts:471-474`, `:502-512`). For a question narrowed to one chamber the search looks for members of the other; a proposal about one is then refused (`worker/tracker.ts:62`) and, coming from the search or the model, dropped without a message (`worker/tracker.ts:125-128`). Confirmed that the SQL has no chamber test; what a run spends on such people was not traced.
- An ask whose office has nobody sitting on the viewed day is put to nobody; the page says so. A proposal on that ask is still taken for anyone who has held or will hold the office. A review written through the sync room is not checked against any of this (section 10).

**Interactions.** Decides `isAsk` (section 7) and who evidence is taken about (16, 17). Time-shifted by section 4. A holding's source is a row of section 18 that no proposal made.

## 3a. Office

Governs the key roles that asks are put to. An office outlives its holders.

**Where.** `offices` (`migrations/0006_shared_questions_and_roles_at_large.sql:30-40`, which rebuilt the table of 0005 so `body_id` may be null), schema `shared/schema.ts:115-125`. `src/lib/office-form.ts:6-52`, `OfficeForm` and `OfficeList` (`src/components/OfficeForm.tsx:13-55`, `:128-152`), pages `src/routes/_editor.offices.new.tsx` and `src/routes/_editor.offices.$officeId.index.tsx`, listed on a body's page (`src/routes/_editor.admin.bodies.$slug.index.tsx:182-193`) and, for those held at large, on the bodies page (`src/routes/_editor.admin.bodies.index.tsx:49-54`).

**States.** Stored: `body_id` (null is held at large), `chamber`, `label`, `sort`. Derived: who sits in it on the viewed day (section 3); whether anything hangs from it (`officeDependents`, `src/lib/office-form.ts:46-52`: any holding, of any date, or any ask).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → office | "Add the office", in the body named by `?in=`, or at large without it (`src/routes/_editor.offices.new.tsx:8-19`) | editor | sync room (editor role). Database: the body, if any, must exist. Field checks in the browser (`officeProblems`, `src/lib/office-form.ts:22-29`). |
| change name, chamber, order | office form | editor | same |
| chamber renamed | the body's chamber rename (section 2c) | editor | same |
| office → removed | "Remove this office", offered only with no holding and no ask | editor | browser, and the database: `office_holders` and `question_offices` reference `offices` (`migrations/0005_offices_and_terms.sql:27`, `:40`). D1's enforcement **not verified**, as in 2b. |
| office written or replaced | a seed run (section 2d) | owner, by SQL | database constraints only |

**Invariants.**
- An office's body never changes, and an office at large has no chamber (`src/lib/office-form.ts:37`, `:40-43`). The sync room would accept either.
- An office's chamber is one its body has, or the one it already carries (`src/components/OfficeForm.tsx:18`). **Browser only.**

**Gaps.**
- An office that has ever had a holding cannot be removed, because a holding cannot be (section 3). Confirmed.

**Interactions.** Holdings and asks hang from it (3). An office at large shows with its holder in every body they sit in (`tenuresHeldBy`, `src/lib/build-tracker.ts:584-585`).

## 4. The viewed day (`as`) and the next-term view

Governs which day every dated row and closing date is evaluated on in the browser.

**Where.** The `as` search parameter (`src/routes/__root.tsx:16-23`), `TrackerProvider` (`src/lib/tracker.tsx:24-84`, the day at `src/lib/tracker.tsx:56`), `today` (`src/lib/tracker.tsx:17`), `TermToggle` (`src/components/QuestionHeader.tsx:61-85`, on a question's header at `:37` and once per body on a person's page, `src/routes/p.$slug.tsx:53`), the banner `ViewedDay` (`src/routes/__root.tsx:92-105`, shown at `src/routes/__root.tsx:115`). `bodies.next_term_on` and `next_term_label` (section 2c).

**States.** Not stored. Two views: today (no `as`), or a named day. There is one `as` for the whole site, so it applies to every body at once. "Next term" is offered for a body only while its `next_term_on` is after the site's day (`src/components/QuestionHeader.tsx:65`), and its button reads as pressed whenever the viewed day is on or after that day (`:66`).

**Transitions.** Any reader presses "Now" or the next-term button, follows a link that carries `as`, or types one. `as` is kept on every link by `retainSearchParams` (`src/routes/__root.tsx:22`), including links into editor pages. "Back to today" on the banner clears it.

**What follows the viewed day.** Sections 1, 2, 3 and 5; a commitment's lapse (section 8); footing's clock (section 14, `src/lib/build-tracker.ts:554-557`). The editor pages too: a seat's or office's "Held by" and "Vacant", and the words beside each claim, are worked out on the viewed day.

**What does not.** Acts are not filtered by the viewed day, so a past day still counts acts dated after it. The banner says only seats, key roles and closing dates follow the day (`src/routes/__root.tsx:98`). The Worker never sees `as`: the MCP tools, the feed and the news search always use today (section 4a).

**Invariants.**
- `as` is a real date. Only the pattern `\d{4}-\d{2}-\d{2}` is checked (`src/routes/__root.tsx:19`). `?as=2026-13-45` passes. The tracker compares it as text and builds; `footingOf` is given an invalid `Date`, so no record is ever fresh or stale (`shared/standing.ts:35-40`); and the banner calls `formatDate`, which throws a `RangeError` (`src/lib/position.ts:99`). Confirmed by evaluating `new Date(...)` and the formatter in Node 22; the app was not run, `src/` defines no error component, and what the router shows in its place was not read. `?as=2026-02-31` is read by V8 as 3 March; other engines were not checked.

**Gaps.**
- The provider reads `today()` when it renders. A tab left open across the site's midnight keeps yesterday until something re-renders the provider. Suspected.
- An editor who opens the review queue with `as` set reviews against the viewed day: which related questions are offered as open (`src/lib/review-form.ts:170-174`), which seat a person resolves to (`src/components/review/ReviewEntry.tsx:156`), and the "then listed as" preview (`outlook`, `src/lib/review-form.ts:156-166`). The banner is shown. A search of `src/lib/review-plan.ts` finds no use of the viewed day in what is written; that file was not read end to end for this part (section 31).
- Some places use today beside values computed on the viewed day: the question form's list of an office's holders (`src/components/QuestionForm.tsx:56`), the label of the reopen button (`src/components/Asks.tsx:90`, beside `src/components/Asks.tsx:148`), and whether the next-term view is offered (`src/components/QuestionHeader.tsx:64-65`).

**Interactions.** A time-shifted view of sections 1, 2, 3, 5, 8, 13 and 14. It is not a second set of machines. "Today" is section 4a.

## 4a. The site's day and its time zone

Governs what "today" is everywhere: in every browser and in the Worker.

**Where.** The `site` table, one row (`migrations/0026_site_time_zone.sql:5-10`). `SITE_ID`, `DEFAULT_TIME_ZONE`, `isTimeZone`, `siteSchema`, `dayIn` (`shared/schema.ts:460-490`), `siteCollection` (`shared/schema.ts:686`). Browser: the zone is read in `TrackerProvider` and kept in a module variable that `today()` reads (`src/lib/tracker.tsx:14-17`, `:45-46`); the setting is `SiteTimeZone` on `/admin` (`src/routes/_editor.admin.index.tsx:299-331`). Worker: `siteTimeZone` and `siteDay` (`worker/record.ts:37-44`), `currentTracker` (`worker/record.ts:56-71`). Tests of `dayIn`: `shared/site-day.test.ts`.

**States.** Stored: `time_zone`, an IANA name, `UTC` to start with. Derived: today, the calendar day at this moment in that zone. A zone the runtime does not know reads as UTC, separately in each runtime (`shared/schema.ts:483`, `worker/record.ts:40`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| zone A → zone B | the select on `/admin` | editor | sync room (editor role, update only: no rule lets anyone add or remove a row, and the table's CHECK allows only the id `site`). That the value is a zone is checked in the editor's browser, by the list it offers and by `siteSchema`; the Worker does not check what is written (`worker/record.ts:37`). |
| today → tomorrow | midnight in the zone | nobody | derived wherever it is asked for |

**What today decides.** Every stage in sections 1 to 3 when no `as` is set; whether a question is open (5); the dates forms start with (ending a role or holding, closing a question); a candidate's default start; which hot questions the news search takes (`worker/news.ts:254-262`); the day the Worker's kept record is built on (`worker/record.ts:66-68`).

**Invariants.**
- One row. Database.
- The browser and the Worker agree on the zone. Holds while both runtimes know the name. **Not enforced**: the select lists the zones the editor's browser knows (`src/routes/_editor.admin.index.tsx:300`), and a name the Worker's runtime does not know would read as UTC there and as itself in browsers. Suspected; which names differ between runtimes was not checked.

**Gaps.**
- Changing the zone moves today at that moment, by up to a day in either direction, for everyone. Roles and holdings that started or ended on the boundary change stage, and a question whose closing day is the boundary opens or closes. Nothing warns. Confirmed from `dayIn`; this is the setting's purpose, and the page says what it decides (`src/routes/_editor.admin.index.tsx:314`).
- The browser and the Worker take today at different moments: the scheduled news search from the cron's scheduled time (`worker/index.ts:230`, `worker/news.ts:254`), one an editor starts from the time of the request, MCP on each call through the kept record (`worker/mcp.ts:44`), the Atom feed when it is built and then cached for five minutes (`worker/feed.ts:20`, `:33`).
- A change of zone made outside the sync room, by SQL, is not seen by the Worker's kept record until the next logged write, since the zone is kept with it (`worker/record.ts:64-65`). Confirmed by reading.
- Times the database stamps are UTC and are shown by their UTC day (`formatDay`, `src/lib/position.ts:101`), while "last seen" on `/admin` uses the site's zone (`src/routes/_editor.admin.index.tsx:133-137`). Near midnight the two calendars differ by a day.

**Interactions.** Supplies the day to section 4 when no `as` is set, and to the Worker's record (30), the news search (20) and the feed (23).

---

# Part B. Questions

## 5. Question status and closing

Governs whether a question is open on a day. Closing stops the daily news search and changes where the question is listed and how commitments on it are read. It does not stop evidence: a closed question takes proposals and reviews as an open one does (`shared/schema.ts:496-498`).

**Where.** `questions.status`, `closed_on`, `closed_note` (`migrations/0004_evidence_model.sql:6-8`), schema `shared/schema.ts:173-175`. The rule is `isOpenOn` (`shared/schema.ts:457-458`).

- Writes: `CloseQuestion` (`src/components/Asks.tsx:63-141`), which is shown on the edit page of any question (`src/routes/_editor.q.$slug.edit.tsx:46-53`), on the board of a question or measure and on an ask's page (`EditorTools`, `src/routes/q.$slug.index.tsx:286-302`), and on a person's page for an ask (`src/routes/q.$slug.$decider.tsx:115-120`). A new measure's "Closes on" (`src/lib/question-form.ts:117`, `src/lib/question-form.ts:133-134`; the field at `src/components/QuestionForm.tsx:254-258`). The seed, which writes all three columns for every question it holds (`scripts/build-seed.ts:52-55`; closed rows at `scripts/build-seed.ts:229-231` and from the data files at `scripts/build-seed.ts:470-472`, `scripts/build-seed.ts:530-532`).
- Readers in the tracker: `isOpen` (`src/lib/build-tracker.ts:361`), `byOpenThenSort`, which puts open asks before closed ones (`src/lib/build-tracker.ts:362`, `src/lib/build-tracker.ts:369-372`), `entryOf` (`src/lib/build-tracker.ts:385-397`), and `questionsOf`, with `closedBeforeThem` (`src/lib/build-tracker.ts:672-725`, `src/lib/build-tracker.ts:681`).
- Readers in pages: `AskStatus` and `ClosedNote` (`src/components/Asks.tsx:14-23`, `src/components/Asks.tsx:145-164`), the dimmed card of a closed ask (`src/components/Asks.tsx:38`), the "closed" tag on the edit page's list of sub-questions (`src/routes/_editor.q.$slug.edit.tsx:93`), `relatedChoices` on the review card (`src/lib/review-form.ts:170-174`), the default "To" day of a past-coverage search (`src/routes/_editor.q.$slug.past.tsx:37`), and the admin list, which prints the stored `status` (`src/routes/_editor.admin.index.tsx:333`, `src/routes/_editor.admin.index.tsx:351`).
- Readers in the Worker: MCP `list_questions` (`worker/mcp.ts:76`, `worker/mcp.ts:80`). The same rule in SQL, three times: `worker/news.ts:259`, `worker/reader.ts:45`, `worker/reader.ts:70`.

**States.**
- Stored: `status` in open, resolved, lapsed (CHECK at `migrations/0004_evidence_model.sql:6`); `closed_on`; `closed_note`.
- Derived on a day: open if `status = 'open'`, or if `closed_on` is set and after the day. So there are four effective states: open; open with a closing date ahead; closed as resolved; closed as lapsed.
- The day differs by reader. A page uses the viewed day (section 4). The reopen button's label uses today on the site's calendar (`src/components/Asks.tsx:90`). The Worker uses today on the site's calendar: the MCP tools through `currentTracker` (`worker/record.ts:56-71`), the news search (`worker/news.ts:253-254`), the reader's context (`worker/news.ts:150`, `worker/news.ts:322`).
- `decides_on` (`migrations/0012_review_model.sql:72`, `shared/schema.ts:177`) is a fourth date on the row, the day a decision is expected. The question form edits it and the review card prints it (`src/components/review/ReviewEntry.tsx:180`). No rule reads it and its passing changes nothing.

What each effective state does:

| | Open, or closing ahead | Closed |
| --- | --- | --- |
| Proposals and reviews | taken | taken (`refusalOf`, `worker/tracker.ts:57-64`, does not read `status`) |
| Daily news search, if in the news (section 6) | searched | not searched (`worker/news.ts:259`) |
| Past-coverage search | allowed | allowed (`worker/news.ts:276-291`) |
| MCP `list_questions` | listed | left out; a closed top-level question is left out with everything under it (`worker/mcp.ts:76-80`) |
| A person's page | under "Questions" | under "Past questions", or not at all if it closed on or before the day their role started (`src/lib/build-tracker.ts:681-698`) |
| Review card, "Related proposals" | offered | not offered (`src/lib/review-form.ts:173`) |
| As a sub-question or linked question in the reader's context | given to the model | given only for past coverage (`worker/reader.ts:45`, `worker/reader.ts:70`) |
| A commitment read through it on its parent | holds | lapsed as "closed" (`src/lib/build-tracker.ts:392`) |
| A commitment on its own record | withdrawal read on the viewed day | withdrawal read on the closing day (`src/lib/build-tracker.ts:388-392`) |

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| open → resolved or lapsed, with a date | "Close this question/measure/ask" | editor | sync room. The date is required by the input's `required` attribute only (`src/components/Asks.tsx:122`). Any day is accepted, past or ahead. |
| new measure → lapsed with a date | "Closes on" when a measure is made | editor | sync room. The form checks that it is a date (`src/lib/question-form.ts:86`), not that it lies ahead, so a measure can be made already closed. |
| closed, or closing ahead → open | "Reopen" / "Remove the closing date" clears all three fields (`src/components/Asks.tsx:89`) | editor | sync room |
| closing ahead → closed | time, at midnight on the site's calendar | nobody | derived |
| any → what the seed file holds | running a seed file | whoever runs it | none; the write does not go through the sync room (section 30) |

There is no control to change a closing date or note in place: the editor reopens and closes again. Nothing checks the state being left: a close sent for a question that is already closed replaces its date and note.

**Invariants.**
- A status other than open has a `closed_on`. Not enforced by a constraint or the schema (`closed_on` is nullable in both). With a null date, `isOpenOn` reads the question as closed on every day, `entryOf` falls back to the viewed day for its lapse rules (`src/lib/build-tracker.ts:390`), and every commitment read through it on its parent is lapsed on every day (`src/lib/build-tracker.ts:392`).
- `status = 'open'` has no `closed_on`. Not enforced. `isOpenOn` ignores a date there; the past-coverage page's default "To" day reads it whatever the status (`src/routes/_editor.q.$slug.past.tsx:37`).
- `closed_on` is a calendar day. The schema types it as a string and the column has no check; it is compared as text. Only the date inputs keep it a day.
- A closed question's commitments are read as they stood on its closing day: `entryOf` uses that day for a withdrawal and for the closing of the sub-question a reading came through (`src/lib/build-tracker.ts:388-392`). Nothing else is frozen. The standing and the footing are worked out on the viewed day from every dated act, including one dated after the closing day (`src/lib/build-tracker.ts:438-439`, `src/lib/build-tracker.ts:554-557`), which is what lets an act found late count.
- Closing writes the three columns and nothing else. No sub-question, proposal, review or link row changes.

**Gaps.**
- Closing a question does not close what is under it. A measure or ask can be open under a closed parent. On a person's page `questionsOf` then lists the closed parent under "Past questions" and lists nothing beneath it, open or not (`src/lib/build-tracker.ts:687-692`). MCP `list_questions` leaves the closed parent out with its open sub-questions (`worker/mcp.ts:76-80`). The sub-question's own page and tab still work and it still takes proposals. Confirmed.
- The lists and the evidence rule disagree on a closed question. `propose` takes an item on it (`worker/tracker.ts:57-64`). MCP `list_questions`, whose description says evidence can be sent on what it lists, does not list it, so an agent finds its id only by already knowing its slug (`worker/mcp.ts:68`, `worker/mcp.ts:76`). The review card offers only open questions as "Related proposals" (`src/lib/review-form.ts:173`), so an editor can read a late-found act on a closed measure only when the proposal came in on that measure; a reading it came in with on a closed related question shows as a stray (`src/components/review/ReviewEntry.tsx:173-176`). Confirmed.
- "Resolved" with a date ahead is accepted by the dialog and shows as "Closes" until the day comes (`src/components/Asks.tsx:148-151`). The admin list prints the stored status, so a measure with its closing date ahead reads "Lapsed" there while every other page treats it as open (`src/routes/_editor.admin.index.tsx:351`). Confirmed.
- The label on the reopen button uses today (`src/components/Asks.tsx:90`); the note beside it uses the viewed day (`src/components/Asks.tsx:148`).
- The open rule is written four times: `isOpenOn` and three SQL copies (`worker/news.ts:259`, `worker/reader.ts:45`, `worker/reader.ts:70`). They agree at this commit, including on a null date, where `closed_on > ?` is not true.
- Running a seed file again restores the file's `status`, `closed_on` and `closed_note` on each question it holds, because the seed replaces whole rows (`scripts/build-seed.ts:37-39`, `scripts/build-seed.ts:52-55`). A close or reopen made on the site is lost for those rows. Confirmed for the row it writes; the seed script was not read in full.

**Interactions.** Decides a commitment's "closed" lapse on the parent (section 8). Decides the daily search with section 6; section 6's "takes evidence" does not read it. Decides what section 7a offers on the review card. Time-shifted by section 4.

## 6. Question archiving, and news-search eligibility

Governs whether a question is listed, whether it takes new proposals, and which searches read articles for it.

**Where.** `questions.archived_at` (`migrations/0023_editor_roles.sql:32`, `shared/schema.ts:179`), `questions.is_hot` (`migrations/0001_init.sql:54`, `shared/schema.ts:168`).

- Writes: Archive and Unarchive on `/admin` (`src/routes/_editor.admin.index.tsx:338-341`, `src/routes/_editor.admin.index.tsx:369-371`); `is_hot` through the question form (`src/lib/question-form.ts:63`, `src/lib/question-form.ts:129`, `src/lib/question-form.ts:188`; the box at `src/components/QuestionForm.tsx:237-242`); the seed, which writes `archived_at` as null and `is_hot` from its file on every question it holds (`scripts/build-seed.ts:52-55`).
- The evidence rule: `takesEvidenceOn` and its refusal text (`shared/schema.ts:496-499`). Callers: `refusalOf` in `propose` (`worker/tracker.ts:57-64`), `planPastSearch` (`worker/news.ts:276-291`), the person's page (`src/routes/q.$slug.$decider.tsx:64`), the edit page (`src/routes/_editor.q.$slug.edit.tsx:58`), the past-coverage page (`src/routes/_editor.q.$slug.past.tsx:25`, `src/routes/_editor.q.$slug.past.tsx:75-76`).
- Lists that read `archived_at`: `questionsIn` (`src/lib/build-tracker.ts:358`), `questionsOf` (`src/lib/build-tracker.ts:675`), `nearbyStandings` (`src/lib/build-tracker.ts:665`), MCP `list_questions` (`worker/mcp.ts:76`), the admin page's two lists (`src/routes/_editor.admin.index.tsx:255-256`).
- Searches: the daily query (`worker/news.ts:256-260`), `planPastSearch` (`worker/news.ts:276-291`) behind `POST /api/editor/past-search` (`worker/index.ts:52-60`, `worker/index.ts:192-197`), `dryRunArticle` (`worker/news.ts:321-338`), and the sub-questions and linked questions the reader is given (`worker/reader.ts:45`, `worker/reader.ts:70`).
- Readers of `is_hot` besides the daily query: the home page's order (`src/routes/index.tsx:240`), the review queue's list of questions (`src/lib/queue-filter.ts:17`), the reader trial's choice of question (`src/routes/_editor.news.review.tsx:455-457`), the admin list (`src/routes/_editor.admin.index.tsx:355`).

**States.**
- Stored: archived or not. `archived_at` is a time from the editor's browser clock, or null; only whether it is null is read. In the news or not.
- Derived, listed: top-level and not archived.
- Derived, takes evidence: not archived, and its parent not archived. `rootOf` goes up one level (`src/lib/build-tracker.ts:468`); `planPastSearch` joins the parent in SQL to the same effect (`worker/news.ts:283-284`). Status is not part of it.
- Derived, per search:

| Search | Started by | The question must be | Sub-questions and linked questions given to the model |
| --- | --- | --- | --- |
| Daily news search | the Worker on a schedule, or an editor | in the news, not archived, in a body that is not a demo, open today (`worker/news.ts:259`). The parent is not looked at. | those open today (`worker/reader.ts:45`, `worker/reader.ts:70`) |
| Past coverage | an editor, from the question's edit page (`src/routes/_editor.q.$slug.edit.tsx:58-70`) | one that takes evidence (`worker/news.ts:289`). Open or closed, in the news or not, demo body or not. | those not archived, and any that are open (see the gaps) |
| Reader trial | anyone signed in (`worker/index.ts:88-105`) | on file (`worker/news.ts:323-324`). Nothing is written. | those open today |

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| not archived ↔ archived | Archive / Unarchive on `/admin`, on any row: the list holds measures and asks as well as top-level questions (`src/routes/_editor.admin.index.tsx:250`) | editor | sync room |
| in the news ↔ not | the question form's box, on any question | editor | sync room |
| searched daily ↔ not | either of the above, closing or reopening (section 5), the body's demo flag, or a closing date passing | editor, or time | derived |
| any → not archived, and the file's `is_hot` | running a seed file | whoever runs it | none |

**Invariants.**
- An archived question's page still works. No route reads `archived_at` to refuse, and the question's pages show no sign that it is archived. On a person's page there, "Add to the record" is hidden (`src/routes/q.$slug.$decider.tsx:64`, `src/routes/q.$slug.$decider.tsx:154-162`).
- Archiving is independent of status: any combination is allowed.
- An archived question, and a question under an archived one, takes no new proposal. Enforced by the Worker in `propose` for every origin (`worker/tracker.ts:57-64`, `worker/tracker.ts:119-128`): a person or agent is told why, and an automated item is left out. `planPastSearch` refuses the search before anything is fetched (`worker/news.ts:289`). The pages hide their controls with the same function.
- Archiving removes nothing. The record, the standings, proposals already waiting and comments stay and still count; unarchiving brings back every list entry.
- "In the news" is the stored flag, not the derived "searched daily". It stays set on a closed or archived question, and the admin list prints it as "In the news" for a question the search no longer reads (`src/routes/_editor.admin.index.tsx:355`).

**Gaps.**
- The home page lists archived and closed questions. "Open questions" takes every top-level question, in the news first, and shows the first two; "Browse all" counts them all (`src/routes/index.tsx:238-240`, `src/routes/index.tsx:248`). An archived question marked as in the news is shown first. Confirmed.
- The evidence rule binds proposals only. A review is written through the sync room, whose rule checks the author and nothing about the question (`shared/schema.ts:643`). On an archived question's record each act still shows the member's own-review control (`src/routes/q.$slug.$decider.tsx:172`), and the review card offers an archived question as a "Related proposal", because `nearbyFor` and `relatedChoices` do not read `archived_at` (`src/lib/build-tracker.ts:646-661`, `src/lib/review-form.ts:170-174`). A proposal that was waiting when its question was archived can still be published. Confirmed that the controls are offered; `src/components/OwnReview.tsx` and `src/lib/review-plan.ts` were searched for a check and not read in full, so the write itself is suspected.
- Archiving a sub-question takes it off no list. `archived_at` is read on top-level rows only (`src/lib/build-tracker.ts:358`, `src/lib/build-tracker.ts:675`, `worker/mcp.ts:76`). An archived measure or ask keeps its tab (`src/components/QuestionHeader.tsx:15-16`), its key-people cards (`src/lib/build-tracker.ts:635-636`), its line on a person's page (`src/lib/build-tracker.ts:699-711`), its place under its parent in MCP `list_questions` (`worker/mcp.ts:80`) and in the `/news` filter (`src/routes/news.tsx:175`). What archiving it does: no new proposals, no line in `nearbyStandings`, and no daily search of its own. Confirmed.
- The daily query does not look at the parent (`worker/news.ts:256-260`). A sub-question marked as in the news under an archived parent is still searched: each article that names someone is fetched and read by the model, `propose` then leaves every item out because the parent is archived, and the read is recorded as finding nothing (`worker/news.ts:239-243`). The reads count toward the run's limit of 15. Confirmed.
- The archived test in the reader's context is grouped with the wrong term: `(?3 AND q.archived_at IS NULL) OR q.status = 'open' OR q.closed_on > ?2` (`worker/reader.ts:45`, `worker/reader.ts:70`). For the daily search and the trial, an archived sub-question or linked question that is open is given to the model. For past coverage, only one that is both archived and closed is left out. An act the model returns on such a question takes one of the eight places for an article (`worker/reader.ts:354`) and is then left out by `propose`. Confirmed from the SQL.
- The daily query has no `parent_id` filter and the form offers "In the news" on any question (`src/components/QuestionForm.tsx:237-242`), so a measure or ask marked as in the news is searched as a question of its own (section 20). `alreadyHandled` counts a proposal on a sub-question of the searched question as handled, and not one on its parent (`worker/news.ts:102-103`), so one article can be read for a question and again for its sub-question. The queue's list of questions shows only top-level ones marked as in the news (`src/lib/queue-filter.ts:17`), and shows them when archived or closed. Confirmed.
- The home page orders questions by in the news, then demo, then `sort` (`src/routes/index.tsx:240`). `sort` is numbered within a body (`src/lib/question-form.ts:113-116`), so with more than one real body, questions of different bodies tie and the two shown depend on the order the rows arrive in. Confirmed.
- Running a seed file again clears `archived_at` and restores the file's `is_hot` on each question it holds (`scripts/build-seed.ts:52-55`). Confirmed for the row it writes.

**Interactions.** Section 20 reads the daily and past-coverage rules and section 22 the trial. Section 16 applies "takes evidence". Section 5 supplies "open". Section 7a offers questions without reading `archived_at`.

## 7. What kind of question a row is

Governs how a question is counted, where it sits under another, and who it is put to. Links between questions that are not parent and child are section 7a.

**Where.** `questions.kind` (`migrations/0001_init.sql:48`, `shared/schema.ts:162`), `parent_id` (`migrations/0001_init.sql:47`), `chamber` (`migrations/0001_init.sql:53`), `implies_on_parent` (`migrations/0007_act_nature.sql:38`, `shared/schema.ts:184`), `question_bodies` (`migrations/0006_shared_questions_and_roles_at_large.sql:7-12`), `question_deciders` (`migrations/0004_evidence_model.sql:17-23`), `question_offices` (`migrations/0005_offices_and_terms.sql:37-42`).

- Derivations: `isAsk` (`src/lib/build-tracker.ts:360`), `measuresOf` and `asksOf` (`src/lib/build-tracker.ts:363-372`), `subQuestionsOf` (`src/lib/build-tracker.ts:382`), `rootOf` (`src/lib/build-tracker.ts:468`), `seatsPutTo` (`src/lib/build-tracker.ts:471-474`), `appliesTo` (`src/lib/build-tracker.ts:567-568`), `isPutTo` (`src/lib/build-tracker.ts:580`), `nounOf` (`src/lib/question-form.ts:41`).
- "Is an ask" a second and third time, in SQL: `worker/reader.ts:43`, `worker/news.ts:44`. "The parent, or itself" in SQL: `worker/news.ts:284`, and one level down at `worker/news.ts:103`.
- Writes: `newQuestionRows` (`src/lib/question-form.ts:109-157`), `questionEdits` (`src/lib/question-form.ts:193-226`), the review card's short form through `relatedQuestionRows` (`src/lib/question-form.ts:230-249`), a chamber rename, which rewrites `questions.chamber` on the questions listed under the body (`src/lib/seat-form.ts:143-149`), and the seed.
- Where a new question is placed: the search of `/questions/new` (`src/routes/_editor.questions.new.tsx:32-45`).

**States.**
- Stored: `kind` is `position` or `formal_act`.
- Derived placement: top-level (no parent); measure (a parent, and no rows in `question_deciders` or `question_offices`); ask (a parent, and at least one such row).
- Kind and placement are independent. The form starts a measure as `formal_act` with `implies_on_parent` support, and anything else as `position` (`src/components/QuestionForm.tsx:31-32`); either can be changed. The seed holds measures that are `position` with nothing implied (`scripts/build-seed.ts:456-474`).
- What `kind` decides: on a `formal_act` question a person is listed from the acts that bind them and still hold, and a position set by hand is not read (`src/lib/build-tracker.ts:451-454`); the labels read "Has not" and the question's `act_label` (`src/lib/position.ts:55-56`); the model is told the question asks whether they did it (`worker/reader.ts:169`); the review card offers no hand-set position (`src/components/review/ReviewEntry.tsx:620`).
- What placement decides: a measure is put to every seat in its bodies and chamber and an ask only to the people it names or who hold an office it names (section 3); a board is drawn for a measure and a list for an ask (`src/routes/q.$slug.index.tsx:52`); a sub-question can imply a reading on its parent (section 11).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| made as a question, measure or ask | the question form | editor | sync room. The page refuses to open the form under a question that itself has a parent (`src/routes/_editor.questions.new.tsx:36`). |
| position ↔ formal_act | the form's "What it asks" | editor | sync room; the form warns when readings exist (`src/components/QuestionForm.tsx:142-146`) |
| measure ↔ ask | adding the first, or removing the last, link row | editor | The form refuses to save an ask with nobody to put it to (`src/lib/question-form.ts:87`), and edits the links only when the question is already an ask (`src/lib/question-form.ts:199`, `src/lib/question-form.ts:213`). So the form cannot turn one into the other. A direct write can. |
| `implies_on_parent` set, changed or cleared | the form's "What supporting it says on", on any question with a parent (`src/components/QuestionForm.tsx:243-253`) | editor | sync room |
| `chamber` changed | the form, or a chamber rename in the body | editor | sync room |
| slug, body, parent, order | never, by the form | — | browser only (`src/lib/question-form.ts:188-192`) |
| removed | never: no page deletes a question, and archiving (section 6) is the only way to retire one | — | the sync room would accept a delete from an editor; the foreign keys refuse it while any row points at the question |

**Invariants.**
- `isAsk` does not look at `parent_id`. A top-level question with a link row would count as an ask. The form never makes one (`src/lib/question-form.ts:140-145`).
- `implies_on_parent` is set only on a question with a parent (`src/lib/question-form.ts:138`, `src/lib/question-form.ts:203`). Browser only. It is one of four directions in the schema and the form (`src/lib/question-form.ts:67`); the column's check also admits `lean_oppose` (`migrations/0007_act_nature.sql:38`), which `migrations/0012_review_model.sql:22` rewrote where it was stored.
- Sub-questions are one level deep. `rootOf` goes up one level (`src/lib/build-tracker.ts:468`); implied readings go up one level (`src/lib/build-tracker.ts:211-219`, section 11); the evidence rule looks at one parent (section 6). Nothing in the database prevents a deeper tree or a question that is its own ancestor; `questionFamily` and the `/news` filter walk any depth and stop on a loop (`src/lib/feed.ts:61-70`, `src/routes/news.tsx:165-176`).
- A sub-question is listed under its parent's body (`src/lib/question-form.ts:103`, `src/lib/question-form.ts:112`). The other bodies it is put to start as the parent's (`src/components/QuestionForm.tsx:34`) and are then edited apart from it. Not enforced.
- `chamber` names a chamber that seats in the question's bodies have. It is matched as text (`src/lib/build-tracker.ts:473`, `src/lib/build-tracker.ts:592`); nothing ties it to a seat. A question whose chamber matches no seat has an empty board.
- A slug is unique (`migrations/0001_init.sql:45`). The form picks a free one from its local copy (`src/lib/form-input.ts:32-38`); the constraint refuses a clash between two editors.
- One link row per question and person, and per question and office (`migrations/0004_evidence_model.sql:22`, `migrations/0005_offices_and_terms.sql:41`). An office with an ask put to it cannot be deleted (foreign key; `src/lib/office-form.ts:46-49`), so an ask does not lose its last link that way.

**Gaps.**
- Changing `kind` on a question with a record changes every standing on it at once: a formal-act question reads only acts that bind (section 13) and ignores any position set by hand (`src/lib/build-tracker.ts:451-454`). The set-position rows stay. Confirmed.
- Changing `implies_on_parent` on a sub-question with readings adds, removes or turns every implied reading on its parent at once, since they are worked out and not stored (`src/lib/build-tracker.ts:211-219`). The form warns about `kind` and not about this (`src/components/QuestionForm.tsx:243-253`). Confirmed.
- "Is an ask" is worked out in three places from the two link tables (`src/lib/build-tracker.ts:360`, `worker/reader.ts:43`, `worker/news.ts:44`), and what the form treats as fixed when a question is made (`Placement`, `src/lib/question-form.ts:43-46`) is stored nowhere. The three agree at this commit.
- The edit form's chamber select offers the chambers of the body the question is listed under (`src/components/QuestionForm.tsx:45`, `src/components/QuestionForm.tsx:222-233`). When the stored chamber is not one of them, or the body has no chambers left, saving any edit writes the chamber as null and puts the question to the whole body (`src/lib/question-form.ts:66`, `src/lib/question-form.ts:205`). Suspected: it depends on the select falling back to its first option.
- The roster the news search builds for a question ignores its chamber, where the tracker applies it; section 20 has the detail. `propose` applies the tracker's rule, so nothing wrong is queued (`worker/tracker.ts:62`).

**Interactions.** Decides which rule section 13 applies, whether section 15 is honoured, and what section 11 carries to a parent. Section 3 works out who an ask is put to. Section 6's evidence rule and section 5's closing both treat a sub-question apart from its parent. Section 7a links questions that are not parent and child.

## 7a. Question relations and nearby questions

Governs which other questions an act on one question may also be read on, and whose record on another question is shown as a hint.

**Where.** `question_relations` (`migrations/0012_review_model.sql:61-69`), schema `shared/schema.ts:198-209`.

- Writes: the relation row in `newQuestionRows` (`src/lib/question-form.ts:146-155`), reached from the question form opened with `linkTo` (`src/routes/_editor.questions.new.tsx:38-40`, `src/components/QuestionForm.tsx:66`, `src/components/QuestionForm.tsx:110-122`) and from the review card's "Add a related question" (`src/lib/question-form.ts:230-249`, `src/components/review/ReviewEntry.tsx:494`, `src/components/review/ReviewEntry.tsx:753-797`). The seed (`scripts/build-seed.ts:541-543`).
- Readers in the tracker: `relatedTo` (`src/lib/build-tracker.ts:534-548`), `nearbyFor` (`src/lib/build-tracker.ts:646-661`), `nearbyStandings` (`src/lib/build-tracker.ts:663-667`).
- Readers in pages: the review card's "Related proposals" through `relatedChoices` (`src/lib/review-form.ts:170-174`, `src/components/review/ReviewEntry.tsx:148`, `src/components/review/ReviewEntry.tsx:170-179`); the board's list (`src/routes/q.$slug.index.tsx:40-44`, `src/routes/q.$slug.index.tsx:82-88`, `src/routes/q.$slug.index.tsx:221`, `src/routes/q.$slug.index.tsx:331-336`); the edit page's list of links (`src/routes/_editor.q.$slug.edit.tsx:114-145`).
- Reader in the Worker: the linked questions the model is given, in SQL (`worker/reader.ts:66-73`), and how the prompt names them (`worker/reader.ts:159`, `worker/reader.ts:171`).

**States.**
- Stored, per row: `question_id`, `related_id`, `kind` in smaller_step, related (CHECK at `migrations/0012_review_model.sql:65`), `sort`. For a smaller step, `question_id` is the fuller proposal and `related_id` the step.
- Derived, per question (`relatedTo`): its smaller steps; the fuller proposal it is a step of; its related questions, from rows in either direction. In that order, then by `sort`.
- Derived, per question and person (`nearbyFor`): the question's family (the main question, the measures under it in the person's chamber, the asks put to them on the viewed day), then the links of the main question, then the links of the question itself. The question itself is left out, and so is an ask not put to them.
- A linked question is a top-level question: no parent, the same body and chamber as the question it was linked to when made (`src/lib/question-form.ts:103`, `src/lib/question-form.ts:242`), and the same `sort` (`src/lib/question-form.ts:115`). It has its own page, its own card on `/questions`, and its own daily search if marked as in the news.
- A relation carries no reading. Nothing counts from one end to the other, unlike `implies_on_parent` (section 7). What a relation does: the review card offers the other question for the same act; the board shows a person's standing there as a hint; the model is given the other question and told that support for a smaller step is not support for the main question.

The four readers apply different filters:

| Reader | Direction | Body | Status | Archived |
| --- | --- | --- | --- | --- |
| `relatedTo`, the edit page | both | any | any | included |
| `relatedChoices`, the review card | both | any | open on the viewed day | included |
| `nearbyStandings`, the board | both | any | any; only where the person has a record | left out |
| the reader's context | rows where the question read for is `question_id` | the same body | open today; any for past coverage | as section 6's gap describes |

On the board, holders with no record who have a record on a nearby question are listed first in their group, each with those standings on their card (`src/routes/q.$slug.index.tsx:82-88`). Nothing from a nearby question is counted toward the question itself.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → linked: a new question and its relation, in one transaction | the question form with `linkTo`, or the review card's short form | editor | sync room; the database keeps the pair unique, the kind one of two, and both ends on file (`migrations/0012_review_model.sql:61-68`) |
| linked → not linked; smaller step ↔ related; two questions already on file → linked | no page does it | — | the sync room would accept any of them from an editor |

**Invariants.**
- A pair is unique in one direction (`migrations/0012_review_model.sql:67`). A row each way between two questions is allowed, and `relatedTo` would then list the other question twice.
- Nothing prevents a question being related to itself, or a loop of smaller steps. `nearbyFor` never offers the question itself (`src/lib/build-tracker.ts:655`).
- Both ends are in the same body. The form only (`src/lib/question-form.ts:103`); the reader's SQL requires it (`worker/reader.ts:70`) and the tracker does not.
- Both ends exist. Foreign keys; `relatedTo` also skips a missing end (`src/lib/build-tracker.ts:538-545`).

**Gaps.**
- A relation is written once and cannot be changed on the site: no page removes a link, changes its kind, or links two questions that already exist. The only write is the insert beside a new question (`src/lib/question-form.ts:160-166`; no other write to `question_relations` in `src/`). A link made by mistake stays, and the question made with it can only be archived. Confirmed by search.
- The tracker and the reader disagree on which questions are linked. The reader lists only rows where the question it reads for is `question_id` (`worker/reader.ts:66-73`), so when the search reads for a smaller step, the fuller proposal is not given to the model, while the review card offers it for the same act (`src/lib/build-tracker.ts:542-545`). Confirmed.
- The review card links a new question to the main question, even when the card's entry is on a sub-question (`src/components/review/ReviewEntry.tsx:170`, `src/components/review/ReviewEntry.tsx:494`). The form's `linkTo` accepts any question (`src/routes/_editor.questions.new.tsx:38-40`), while the edit page lists and offers links on top-level questions only (`src/routes/_editor.q.$slug.edit.tsx:56`), so a link made to a sub-question is listed on no edit page. Confirmed.
- The review card's short form does not run the question form's checks. Its two fields are `required`, which spaces satisfy; the names are then trimmed, and a question with an empty title and the slug `question` is written (`src/lib/question-form.ts:237-241`, `src/lib/form-input.ts:33`, `src/components/review/ReviewEntry.tsx:757-772`). Confirmed in the code; not run.
- The review card's new question is committed at once and is not undone if the card is abandoned (`src/components/review/ReviewEntry.tsx:767`, `src/components/review/ReviewEntry.tsx:795`). The card takes the new question as a related reading before the commit is confirmed (`src/components/review/ReviewEntry.tsx:771`); what a failed commit leaves in the entry is section 32's.
- `nearbyFor` takes a main question's measures by chamber and not by body (`src/lib/build-tracker.ts:652`), where `questionsOf` also requires the measure to be put to the person's body and seat (`src/lib/build-tracker.ts:699`). A linked question is offered whatever its chamber, since `appliesTo` is true for anything that is not an ask (`src/lib/build-tracker.ts:567-568`, `src/lib/build-tracker.ts:657`). `propose` checks `isPutTo`; the review card's related readings do not pass through `propose`. Suspected: whether a reading on a question not put to the person can be published from the card depends on `src/lib/review-plan.ts`, which was not read.
- `relatedChoices` filters by the viewed day and does not read `archived_at` (sections 5 and 6).

**Interactions.** Section 32 offers these questions on the review card and section 10 writes the reviews. Section 21 gives the model the linked questions. Section 13 supplies the standings shown as hints. Sections 5 and 6 decide which of them each reader keeps.

---

# Part C. The record

## 8. Act: date, kind, withdrawal, lapse and "on the record"

Governs what one act is and whether it still binds.

**Where.** `acts` (`migrations/0004_evidence_model.sql:40-50`; `kind` CHECK at `migrations/0007_act_nature.sql:15`; `withdrawn_on` at `migrations/0007_act_nature.sql:27`; `occurred_on` made nullable at `migrations/0022_reviews_come_in.sql:52-55`). Schema `shared/schema.ts:256-269`. Derivation: `entryOf` (`src/lib/build-tracker.ts:385-397`), `dated` (`src/lib/build-tracker.ts:435`). Writes: `propose` (`worker/tracker.ts:169`), `planReview` (`src/lib/review-plan.ts:175-186`), `WithdrawAct` (`src/components/MergeAct.tsx:62-90`).

**States.**
- Stored: `kind` in says, commits, does; `occurred_on` or null; `withdrawn_on` or null; `primary_source_id` or null.
- Derived per act and question on a day:
  - undated: `occurred_on` is null. Shown last on the record with "not counted until dated" (`src/components/RecordItem.tsx:42`), counted toward no standing and no footing.
  - `lapse`: `withdrawn` if the act is a commitment and `withdrawn_on <= day`; else `closed` if it is a commitment read through a sub-question that is closed on that day; else none. The day is the question's closing day if it has closed, otherwise the viewed day (`src/lib/build-tracker.ts:390-392`).
  - `onRecord`: dated, the reading's weight is concrete, and the act is a use of office, or a commitment with no lapse (`src/lib/build-tracker.ts:394`).

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → act | a proposal with a reading comes in | member, agent, the Worker's news reader | the Worker: the question is not archived and is put to the person (`refusalOf`, `worker/tracker.ts:57-64`) |
| none → act | publishing a lead or an added entry | editor | sync room (`src/lib/review-plan.ts:180-186`) |
| facts changed (kind, date, words) | publishing a card whose entry differs from the act that came in | editor | sync room (`src/lib/review-plan.ts:175-177`) |
| in force → withdrawn | "Withdrawn on" with a date | editor | sync room; the control is offered only for a commitment (`src/components/MergeAct.tsx:64`) |
| withdrawn → in force | "Undo the withdrawal" | editor | sync room |
| in force → closed (on the parent) | the sub-question closes | time or editor | derived |

No page deletes an act. No page sets `primary_source_id`: `propose` and `planReview` write null, and only the seed sets one (`scripts/build-seed.ts:87`).

**Invariants.**
- Only a commitment can be withdrawn. The control enforces it; the database and the schema do not. `entryOf` ignores `withdrawn_on` on other kinds. Three places print "withdrawn" for any act that has the date, whatever its kind and whatever the day: the Atom feed (`worker/atom.ts:42`), the story card (`src/components/Story.tsx:159`) and the person's page (`src/routes/p.$slug.tsx:161`).
- `withdrawn_on` is on or after `occurred_on`. Not enforced anywhere. The date input has no bounds (`src/components/MergeAct.tsx:84`).
- An act's person never changes. No page offers it; `planReview` never writes `decider_id` on an act on file.
- A concrete reading belongs to a commitment or a use of office. See section 12: not enforced.
- `onRecord` does not look at whether the reading was given directly. A use of office, or a commitment on an open measure, read on the parent through `implies_on_parent` is on the record on the parent. The comment on `Signal` says "read directly" (`shared/standing.ts:26-29`).
- The withdrawal controls exist only on a record entry of `/q/<slug>/<person>` (`src/routes/q.$slug.$decider.tsx:173`). An act with no reading on any question (every counting review says nothing) has no page where it can be withdrawn or marked as the same as another.

**Gaps.**
- An editor who changes an act's kind from commits to says on a card leaves `withdrawn_on` in place (`src/lib/review-plan.ts:176` writes kind, date and words only). The record stops treating it as withdrawn; the feed, the story card and the person's page still say it was. Confirmed by reading; needs that sequence.
- A lapse of `closed` stops `onRecord` but not the position: `calculate` passes `inForce: e.lapse !== 'withdrawn'` (`src/lib/build-tracker.ts:439`), so a commitment on a measure that has closed still decides the parent's standing as a concrete act. This matches the README ("stay as dated history") only if dated history is meant to decide. Confirmed.
- An act dated in the future is accepted from a reader or an agent (`shared/schema.ts:411`; the form's date input has no upper bound, `src/components/SubmitEvidence.tsx:124`) and from an editor (`src/components/review/ReviewEntry.tsx:416`). The model path drops a date after the later of the site's day and the page's own date (`worker/reader.ts:324`, `worker/reader.ts:367`). A future act is the most recent act.
- An undated act an editor has published is in the published feed. The Atom feed prints its date as "on null" (`worker/atom.ts:42`; `buildStories` does not leave undated acts out, `src/lib/feed.ts:88-120`). Confirmed by reading.
- A date is compared as a string and never checked by the sync room (section 13), so an editor's write made outside the pages can store any text in `occurred_on` or `withdrawn_on`.

**Interactions.** Sections 11, 13 and 14 read it. Section 9 can show it as another act. Section 5 decides the `closed` lapse. Section 23 prints the act in a story.

## 9. Same-act marks

Governs which acts are shown as one.

**Where.** `same_acts` (`migrations/0021_reviews.sql:31-37`), schema `shared/schema.ts:307-312`, access `shared/schema.ts:644`. Derivation: `asShown` (`src/lib/build-tracker.ts:119-164`). Writes: `MergeAct` (`src/components/MergeAct.tsx:20-30`), `planReview` (`src/lib/review-plan.ts:168-174`). The review desk starts an entry whose act has since been marked as a report of the act it is shown as (`src/routes/_editor.news.review.tsx:373-376`).

**States.** Stored: a mark from one act to another, or none. Derived: the act an act is shown as (the end of its chain); for a loop, every act in it is shown as itself (`src/lib/build-tracker.ts:121-129`).

**Transitions.** Editor chooses "Same act as" on a record entry, or picks an act on file in a review card (insert, or update if a mark already exists and points elsewhere). Editor presses "Separate" on the entry of the act the mark points at (delete). Sync room enforces the editor role (`shared/schema.ts:644`), tested (`test/worker/sync.test.ts:401`, `test/worker/sync.test.ts:407`).

**Precedence when acts are shown as one.**
- Reports: one per source; the shown act's own report wins (`src/lib/build-tracker.ts:139-148`). A report moved from another act keeps that act's words as its excerpt when they differ.
- Reviews: one per reviewer and question; the reviewer's review of the shown act wins, otherwise their most recently updated (`src/lib/build-tracker.ts:150-162`). This is decided before a stopped review is left out (section 11).
- Primary source: the shown act's, else the first found among the acts shown as it (`src/lib/build-tracker.ts:137`).
- Kind, date, words and `withdrawn_on`: the shown act's own. The other act's are not read.

**Invariants.**
- An act is not marked as itself. Database CHECK (`migrations/0021_reviews.sql:36`).
- An act has at most one mark. Primary key on `act_id`.
- Both acts belong to the same person. Browser only: both pickers list one person's acts (`src/components/MergeAct.tsx:17`, `src/components/review/ReviewEntry.tsx:149`). Across people, the reviews of one person's act would count on another's.
- No loops. Not enforced by the database or the room; handled when read (tested, `src/lib/build-tracker.test.ts:692`). The pages cannot make one: both pickers list `actsByDecider`, which holds only acts shown as themselves, and such an act has no mark of its own. Two editors marking two acts as each other at the same moment could. Confirmed by reading both pickers.
- `marked_by` is whoever the writer says: the collection has no owner column, so the room does not stamp it.

**Gaps.**
- A mark changes which reviews count without touching any review. Marking an act with only a member's review as the same as one the editors published makes the first read as published on that question (section 11) while its proposal is still pending (section 16). The code expects this (`src/lib/review-plan.ts:171`).
- Separating restores each act's own reviews; an editor's review written on the shown act while they were merged stays there.
- "Separate" is offered only for a mark that points straight at the shown act (`src/components/MergeAct.tsx:18`). In a chain, the first link is reachable only after the later one is separated.
- A reviewer whose reviews were left stopped (section 11) and who reviews an act marked as another gets no count for the new review if they have an older, stopped review of the shown act: the review of the shown act wins first and is then left out. Confirmed by reading `asShown` and `stoppedReviews`; needs that sequence.

**Interactions.** Sits in front of sections 10, 11, 11a, 17 and 23.

## 10. Review: one reviewer's judgement

Governs what one identity says an act shows on one question.

**Where.** `reviews` (`migrations/0021_reviews.sql:12-24`; nullable answers at `migrations/0022_reviews_come_in.sql:60-66`; `based_on` with ON DELETE SET NULL at `migrations/0024_review_based_on.sql:4-7`). Schema `shared/schema.ts:290-302`. Access `shared/schema.ts:643`. Writes: `propose` (`worker/tracker.ts:172-173`), `planReview` (`src/lib/review-plan.ts:143-153`), `OwnReview` (`src/components/OwnReview.tsx:44-58`), `newReview` (`src/lib/own-review.ts:25-27`).

**States.** Stored, per reviewer, act and question: no row; a row giving a direction and a weight; a row with both null ("says nothing on this question"). `based_on` holds the id of the review it was confirmed from, or null. `created_at` and `updated_at` are set by whoever writes the row: the Worker for a proposal, the browser for everything else.

**Transitions.**

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| none → gives a reading | sending a proposal | member, agent, news reader, or an editor using the same form | the Worker: the question is not archived and is put to the person (`worker/tracker.ts:57-64`) |
| none → gives a reading, `based_on` set | "Confirm" on a record entry | member | sync room: owner only |
| none → gives a reading or says nothing | "Review it yourself"; `based_on` is set when the answers saved equal the review offered to confirm (`src/components/OwnReview.tsx:63`) | member | sync room: owner only |
| change, or remove | "Change", "Remove" | the author | sync room: owner only |
| none or any → editor's reading or says-nothing | publishing or dismissing a card | editor | sync room: owner only, so an editor writes only their own |
| `based_on` → null | the confirmed review is removed | its author | database, ON DELETE SET NULL; tested (`test/worker/sync.test.ts:371`) |

The owner rule was read in `party-db` 0.2.0. An insert or update whose `reviewer_id` is not the writer's id is refused, and an insert that leaves it out is stamped (`node_modules/party-db/src/server/access.ts:377-395`). An update or delete is also checked against the stored row's `reviewer_id`, inside the write queue (`node_modules/party-db/src/server/access.ts:458-466`, `node_modules/party-db/src/server/core.ts:551-579`). An editor's role gives no pass: the rule names no role.

**Invariants.**
- One review per reviewer, act and question. Database UNIQUE (`migrations/0021_reviews.sql:23`), tested (`test/worker/sync.test.ts:360`).
- Direction and weight are both set or both null. A zod refinement (`shared/schema.ts:302`). No database CHECK: each column is independently nullable (`migrations/0022_reviews_come_in.sql:60-61`). The sync room does not apply the schema to a write: `handleWrite` checks the channel, the shape of each op, the access rule and the owner, then hands the row to the database (`node_modules/party-db/src/server/core.ts:378-517`, read in full; the adapter was read by search only). So a row with one of the two is accepted from its author. `summarize` skips it (`shared/standing.ts:120`); `editorsVerdict` reads only the position (`src/lib/build-tracker.ts:290`).
- Only the author changes a review. Sync room, tested (`test/worker/sync.test.ts:344`, `test/worker/sync.test.ts:351`).
- The reviewed act is by a person the question is put to, and the question takes evidence. Held for what comes in through `propose`. **Not enforced** for a review written through the sync room: the foreign keys only require that the act and the question exist. The review card offers related questions put to the person (`src/lib/build-tracker.ts:657`) and open (`src/lib/review-form.ts:170-174`); that is the browser.
- A review is of an act and a question in the same body. Not enforced; follows from the previous point.
- `based_on` names a review of the same act on the same question. Not enforced: the foreign key accepts any review.
- A deactivated account writes no review. The room's `auth` refuses a session whose account is banned (`worker/tracker.ts:70-73`), tested for an agent's key (`test/worker/mcp.test.ts:225`).

**Gaps.**
- A member can review any act on any question. With no review from a higher tier on that pair, it becomes a reading there (section 11) and so a standing for the act's person on that question (section 13). The page offers the control only on a record entry or a "says nothing" entry (`src/routes/q.$slug.$decider.tsx:172`, `src/routes/q.$slug.$decider.tsx:189`), but the access rule is the only server check. Confirmed for `party-db` 0.2.0 by reading the write path named above.
- The control has no condition on the question. A member can review an act on an archived question, where `propose` refuses evidence (`worker/tracker.ts:61`). Confirmed by reading the page.
- A member can choose any weight, including concrete and presumed, for any act kind (`src/components/OwnReview.tsx:131-137`). See section 12.
- "Change" keeps `based_on` (`src/components/OwnReview.tsx:48`), so a review made by confirming another can later say something else and is still listed as "Made by confirming" that review (section 11a). Confirmed.
- When a confirmed review is removed, the database clears `based_on` on the copies and the room logs only the delete. A browser that already holds a copy keeps the old id and shows "Made by confirming a review that has since been removed" (`src/lib/reviewers.ts:77`); a browser that loads afterwards shows no line. Suspected: the client's handling of the delete was not read.
- No page lets an editor change or remove their own published review. `OwnReview` returns nothing for an editor (`src/components/OwnReview.tsx:36`) and a reviewed card is read-only (`src/routes/_editor.news.review.tsx:367`). The only route is a later card that reports the same act, where `review()` updates the editor's existing row (`src/lib/review-plan.ts:143-150`). A member who is made an editor loses the control over the reviews they wrote as a member, which now count as editors' reviews (section 11).
- An agent's API key gives it a session in the sync room, and so direct review writes under the owner rule: the key plugin is set to stand for its owner's session (`worker/auth.ts:63`) and the room's `auth` passes the request headers to Better Auth (`worker/tracker.ts:70-73`). The refusal after deactivation is tested; the accepted write is not, and the plugin's code was not read.

**Interactions.** The only input to sections 11 and 11a. Written by section 16's intake and by section 31's publish.

## 11. Reading: what the reviews come to, by tier, and the editors' verdict

Governs what an act shows on a question, and whether the editors have checked it.

**Where.** Not stored (the `readings` table was dropped at `migrations/0021_reviews.sql:49`). `reviewerTiers` (`src/lib/build-tracker.ts:170-173`), `stoppedReviews` (`src/lib/build-tracker.ts:180-188`), `readingGroups` (`src/lib/build-tracker.ts:202-222`), `readingsFrom` and `readingsOf` (`src/lib/build-tracker.ts:225-237`), `summarize` (`shared/standing.ts:116-127`), `REVIEWER_TIERS` (`shared/standing.ts:102`), `editorsVerdict` (`src/lib/build-tracker.ts:281-291`), `saidNothingOn` (`src/lib/build-tracker.ts:417-427`), `reviewToConfirm` (`src/lib/own-review.ts:13-22`). The reviewer fields the tracker reads are `Reviewer` (`src/lib/build-tracker.ts:90`): `id`, `role`, `kind`, `deactivated_at`, `reviews_stopped_at`. The browser passes exactly those (`src/lib/tracker.tsx:42-52`); the Worker passes whole `people` rows and always loads them (`worker/record.ts:10-35`).

**States.** All derived.
- Per reviewer: a tier, from their `people` row as it is now: `editor` if `role = 'editor'`, otherwise their `kind` (`person` or `agent`). A reviewer with no row counts as an agent, the lowest tier. `deactivated_at` plays no part in the tier.
- Per review: stopped or not, from its author's `people.reviews_stopped_at` and `deactivated_at`:

  | `reviews_stopped_at` | `deactivated_at` | Which of their reviews are stopped |
  | --- | --- | --- |
  | null | any | none |
  | a time | set, and not after it | all of them, whatever `updated_at` they carry |
  | a time | null, or set and after it | those with `updated_at <= reviews_stopped_at` |

  The second row is a deactivation with "Stop counting". The third is a reactivation with "Leave them stopped", or a later deactivation with "Keep counting" after one. Section 24 owns how the two columns are written (`syncAccount`, `worker/tracker.ts:383-393`).
- Per act and question: no reading, or a reading with a position (five values), a weight, and `via_question_id` when everything it rests on was implied from a sub-question.
- Editors' verdict per act and question: `waiting` (no editor-tier review that counts), `published` (some editor-tier review gives a position), `turned_down` (every editor-tier review says nothing). It reads reviews given directly on that question, following same-act marks, and not a review implied from a sub-question.
- `checked` on a record entry: the verdict is `published` on the question, or on the sub-question the reading came through (`src/lib/build-tracker.ts:395`).
- "Reviewed as saying nothing" (`saidNothingOn`): an act of the person's with no reading on the question, that has reviews that count on the question or on a sub-question, none of them an editor's. Listed under the record with the control to review it.

**Rules, in order.**
0. Same-act marks are applied first (section 9). Then stopped reviews are left out. They stay in the act's group, marked `stopped`, and decide nothing below.
1. Take the first tier that has any review: editor, then person, then agent.
2. If every review in that tier says nothing, there is no reading, whatever a lower tier says.
3. Otherwise average the positions given on a scale from -2 to +2, halves rounding toward mixed, and average the weights, rounding down.
4. A review of `support` on a sub-question whose `implies_on_parent` is set also counts on the parent as that implied direction, by the same reviewer and at the same weight, if its weight is clear or concrete, the reviewer is in the top tier that counts on the sub-question, and the reviewer has no review of the act on the parent directly (`src/lib/build-tracker.ts:211-219`). It carries one level: an implied review is not implied again on the parent's parent. A stopped review, or a says-nothing review, on the parent by the same reviewer still blocks their carry-up (`src/lib/build-tracker.ts:203`).

**Transitions.** Any change to a review (section 10), a same-act mark (section 9), a question's `implies_on_parent` or parent (section 7), or a reviewer's `people.role`, `deactivated_at` or `reviews_stopped_at` (section 24). A browser rebuilds the tracker when any of those `people` fields changes and not on a new display name (`src/lib/tracker.tsx:48`).

**Invariants.**
- A reviewer's tier is the tier they had when they reviewed. **Not held.** The tier is read from the current row; tested as such (`src/lib/build-tracker.test.ts:573`).
- Within the top tier, "says nothing" loses to any position: reviews with no position are dropped before averaging (`shared/standing.ts:120`), and `editorsVerdict` is `published` if any editor review has a position.
- Deactivation does not change a tier: `reviewerTiers` does not read `deactivated_at`. This is how the retired `editors` identity still counts (`migrations/0023_editor_roles.sql:27`). Whether a deactivated person's reviews count is `reviews_stopped_at`, set only when the editor chooses to stop them.
- A stopped review counts toward no reading in any tier, does not make an editors' verdict, does not carry up from a sub-question, does not make an act "reviewed as saying nothing", and is not offered to confirm. Tested (`src/lib/build-tracker.test.ts:1014-1097`).
- An editor-tier account is a person, not an agent. The Worker refuses the role for an agent (`worker/auth.ts:77`); `reviewerTiers` checks the role first and would count an agent with the role as an editor.
- The reading and the list of who reviewed it (section 11a) come from the same groups (`src/lib/build-tracker.ts:279-280`, `src/lib/build-tracker.ts:299-300`).

**Gaps.**
- Making a member an editor turns every review they ever wrote into an editors' review. Their own pending submissions read as `published`, appear in `/news` and the Atom feed as checked, and outrank other members' reviews, with no card reviewed. Confirmed (`src/lib/build-tracker.ts:171`, `src/lib/build-tracker.ts:281-291`, `src/lib/feed.ts:91`).
- Making an editor a member does the reverse: everything they published reads as not checked and leaves the published feed, while the proposals stay `reviewed`. Confirmed by the same lines.
- An editor who uses "Add to the record" or the MCP tool has their review written by the Worker under their own id (`worker/index.ts:146-152`, `worker/tracker.ts:173`). It counts in the editor tier at once, so the act reads as checked and enters the published feed while its proposal is still pending. `propose` does not look at the sender's role. Confirmed by reading.
- Two editors' reviews of one act on one question are averaged. If one published and one dismissed, the published reading stands unchanged. Confirmed. If one editor says nothing on a parent directly and another's support on a sub-question carries up, the parent has a reading marked checked while `editorsVerdict` on the parent is `turned_down`. Confirmed by reading `readingsOf` and `editorsVerdict`; needs two editors.
- One reviewer's support on two sub-questions that both imply something on the parent counts twice in the parent's average (`src/lib/build-tracker.ts:207-221` groups by act and question, not by reviewer; tested at `src/lib/build-tracker.test.ts:620`). The note under the list of reviews says each reviewer counts once (`src/lib/reviewers.ts:59`).
- The stop compares against `reviews.updated_at`, which the author's browser sets. A reactivated person whose reviews were left stopped makes an old review count again by changing it. While they stay deactivated, a forward-dated review is still stopped.
- An act whose only reviews are stopped has no reading, so its list of reviews (`reviewersOf`) is empty and the stopped review is shown only on `/admin/accounts/<id>`.
- Stopping an editor's reviews sets the verdict on what they published back to `waiting`, while the proposals stay `reviewed` (section 16).
- The news reader is an account like any other in `/admin` (`src/routes/_editor.admin.index.tsx:153` leaves out only `editors`). Deactivating it with "Stop counting" stops every review the news search writes from then on as well, because `propose` writes as `news-reader` without reading its row (`worker/tracker.ts:106`). Those acts have no reading, while a waiting story still shows the claim and says it counts (`src/components/Story.tsx:277`). The derived effect is confirmed by reading; whether Better Auth accepts the ban for that account was not run.
- The `editors` identity holds every review migrated from the old `readings` table. Its controls are hidden in the browser only (`src/routes/_editor.admin.accounts.$personId.tsx:44`). A role change to member, or a ban with `reviews: 'stop'`, sent to Better Auth's admin routes for `editors` is not refused by the Worker's hook (`worker/auth.ts:72-86`) and would move or stop all of them. Suspected: Better Auth's handling of those two calls was not read.
- Only `support` on a sub-question carries up. A review of `oppose` on a measure says nothing on the parent, whatever `implies_on_parent` is.
- The verdict is computed in one function and read by the record's "not checked" tag, the published feed, the waiting list, the queue's tags and the intake repeat rule, so those agree with each other. They can disagree with `proposals.status` (section 16).
- The database allows `lean_oppose` in `questions.implies_on_parent` (`migrations/0007_act_nature.sql:38`); the schema allows only the four directions (`shared/schema.ts:184`), and the question form writes only those (`src/lib/question-form.ts:67`). A row holding it would produce an implied reading no review can give.

**Interactions.** Feeds sections 11a, 13, 14, 17 and 23. Depends on sections 7, 9, 10 and 24.

## 11a. Whether one review counts

Governs what is said of each single review behind a reading: that it counts, or why it does not.

**Where.** Not stored. `NotCounted`, `ReviewerRow`, `Reviewers` (`src/lib/build-tracker.ts:243-261`), `reviewersOf` (`src/lib/build-tracker.ts:299-315`). Wording: `src/lib/reviewers.ts`. Shown by `ReviewedBy` (`src/components/ReviewedBy.tsx:7-25`) on a record entry (`src/components/RecordItem.tsx:27`), a story's reading line (`src/components/Story.tsx:175`) and a person's page (`src/routes/p.$slug.tsx:176`); returned by the MCP `get_record` tool (`worker/mcp.ts:171-194`); and, with one more value, listed per person on `/admin/accounts/<id>` by `postedBy` (`src/lib/posted.ts:6-30`), whose count the deactivation dialog quotes (`src/components/AccountControls.tsx:107`).

**States.** Derived per review, act as shown, and question, only where the pair has a reading.
- counts.
- `stopped`: its author's reviews were stopped (section 11).
- `outranked` by a tier: a higher tier's reviews decide the reading.
- `said_nothing`: it gives no position while others in its tier do.
- `no_reading`, on the admin page only: the review is not in the list for its act and question. That is the case when the pair has no reading, and also when the review was set aside by a same-act mark in favour of the reviewer's review of the shown act.

They are checked in that order (`src/lib/build-tracker.ts:310`). Each row also carries `confirms` (from `based_on`), `via` when it was given on a sub-question and counts here by implication, and the position and weight it has on this question. Rows are listed with those that count first, then by tier, then by `created_at`.

**Transitions.** The same as section 11, plus a review's `based_on`.

**Invariants.**
- A row above the tier the reading comes from is there only because it is stopped (`src/lib/reviewers.ts:53-56`). Held: an unstopped review in a higher tier would make that tier the one the reading comes from, or leave no reading.
- The pages and the MCP tool give the same list. Held: both call `reviewersOf`; tested for a stopped member (`test/worker/mcp.test.ts:200`).
- A deactivated account's name is not shown, except `editors` (`nameHidden`, `shared/schema.ts:593`). The list in a browser and the MCP tool both apply it (`src/lib/reviewers.ts:71`, `worker/mcp.ts:177-181`).

**Gaps.**
- There is a list only where there is a reading. An act the editors turned down, or one whose top tier all said nothing, shows nobody: `reviewersOf` returns nothing without a summary (`src/lib/build-tracker.ts:301`). Who turned an act down is visible only to an editor, on the reviewer's admin page.
- `postedBy` reports `no_reading` for a review that a same-act mark set aside, although the act has a reading there (`src/lib/posted.ts:20-24`). Confirmed by reading; needs a reviewer with reviews on both acts.
- `created_at`, which orders the list, is set by the author's browser.
- "Made by confirming" follows `based_on` and not the answers (section 10).

**Interactions.** Reads sections 9, 10, 11 and 24. Feeds the deactivation dialog in section 24.

## 12. Weight and direction scales

Not a machine of its own. Two ordered scales that sections 10, 11 and 13 share, and one coupling rule between weight and act kind that nothing enforces.

**Where.** `POSITIONS` (`shared/schema.ts:4`), `DIRECTIONS` (`shared/schema.ts:21`), `WEIGHTS` (`shared/schema.ts:30`), `OWN_WEIGHTS` (`shared/schema.ts:32`), `carriesUp` (`shared/schema.ts:34`), `usualWeight` (`shared/schema.ts:453`), `withWeight` (`src/lib/review-form.ts:131`). Database CHECKs on `reviews.position` and `reviews.weight` (`migrations/0022_reviews_come_in.sql:60-61`).

**Scales.**
- A review's direction is one of four: support, lean_support, mixed, oppose. A reading or a standing is one of five: those plus lean_oppose, which only an average or a calculation produces. A position set by hand can be any of the five (`shared/schema.ts:217`).
- Weight, lowest first: presumed, passing, clear, concrete. `summarize` and the array order define the ranking.

**The coupling rule.** "Concrete" means a vote, a signature, a pledge or another use of office. Three pieces of code assume a concrete reading belongs to a `commits` or `does` act:
- `onRecord` requires both (`src/lib/build-tracker.ts:394`).
- `calculatePosition` looks only at the weight (`shared/standing.ts:79-96`).
- A formal-act standing looks only at `onRecord` (`src/lib/build-tracker.ts:451-454`).

**Where the rule is and is not applied.**

| Writer | What it does |
| --- | --- |
| reader form, MCP | no weight sent; `usualWeight` gives clear for says, concrete otherwise (`worker/tracker.ts:172`) |
| article reader | the model picks any of passing, clear, concrete for any kind (`worker/reader.ts:121`); the prompt describes concrete as a use of office (`worker/reader.ts:154`); the answer is not checked against the kind |
| review card | choosing concrete turns `says` into `does` (`src/lib/review-form.ts:131`); the kind can then be set back to `says` (`src/components/review/ReviewEntry.tsx:404`); choosing a lower weight does not change the kind. For an entry that reports an act already on file the kind is not written (`src/lib/review-plan.ts:168-177`), so a `says` act on file takes a concrete review with no change of kind |
| "Record what it says of them, as presumed" on a card | kind says, weight presumed (`src/lib/review-form.ts:126-128`) |
| member's own review | any of the four weights for any act (`src/components/OwnReview.tsx:131-137`) |
| database | each column checked on its own |

**Gaps.** Confirmed by reading:
- A `says` act read as concrete decides a position question as a concrete act, and is not on the record for footing or for a formal-act question.
- A `does` act read as clear on a formal-act question leaves the person as "Has not".
- `presumed` is meant for someone else's account of a person (`shared/schema.ts:26`); a member can give it to the person's own words.

## 13. Standing: where someone is listed

Governs the position shown for a person on a question.

**Where.** Not stored. `calculatePosition` (`shared/standing.ts:79-96`), `together` (`shared/standing.ts:57-62`), `newestOf` (`shared/standing.ts:64-67`), `calculate` (`src/lib/build-tracker.ts:438-439`), `agreed` (`src/lib/build-tracker.ts:429-432`), `listingFor` (`src/lib/build-tracker.ts:447-458`), `Standing` (`src/lib/position.ts:3-5`), `standingLabel` (`src/lib/position.ts:54-58`). Also built in the Worker for the MCP tools (`currentTracker`, `worker/record.ts:56-71`; `worker/mcp.ts:207`).

**States.** Six: support, lean_support, mixed, lean_oppose, oppose, unknown. Each listing carries three values: `calculated`, `set` (section 15) and `standing`, which is the set position if one exists, otherwise the calculated one. `listingFor` also takes an entry not on file yet and acts to leave out, which is how a review card and a waiting story show where publishing would leave someone (`src/lib/review-form.ts:156-167`, `src/lib/feed.ts:143`).

**Rules on a position question**, over the person's dated readings on that question, each marked in force unless its commitment is withdrawn:
1. Readings not in force are left out.
2. If any are concrete, take the most recent day's concrete readings. They give their shared position, a lean if they share only a side, or mixed.
3. If the most recent day's clear readings after that concrete day include one on another side, move one step toward the middle.
4. With no concrete reading, the most recent day's clear readings decide, combined as in 2.
5. With neither, the most recent day's passing readings, as a lean at most.
6. With none of those, the most recent day's presumed readings, as a lean at most.
7. Nothing counted: unknown.

**Rule on a formal-act question.** Take the entries that are on the record (section 8). None: unknown, shown as "Has not". All one position: that position. More than one: mixed. There is no recency rule, and a set position is ignored (`src/lib/build-tracker.ts:451-454`).

**Transitions.** Any change to sections 8 to 11, 15, 7 (kind), 5 (through lapse) or the viewed day.

**Invariants.**
- The same function gives the same answer in the browser and the MCP tools. Held: both call `buildTracker` over every public table and `people`; the MCP tools always on the site's day, a browser on the viewed day. The Atom feed builds its own tracker from fewer tables, without `set_positions` (`worker/feed.ts:7`, `worker/feed.ts:20`); it prints readings and reads verdicts, not standings.
- Dates are compared as strings, so every date must be `YYYY-MM-DD`. The reader form and the model path check the format (`shared/schema.ts:411`, `worker/reader.ts:117`). An editor's write through the sync room is not checked for it: the room does not apply the schema (section 10). The pages write dates from date inputs.
- A standing reads readings whether or not an editor has checked them. Anything that comes in counts at once: a proposal of a `commits` or `does` act gets concrete weight (`worker/tracker.ts:172`) and, if it is the most recent concrete act, decides the standing and the seat chart before any editor has seen it. The README and the pages say so (`src/routes/q.$slug.$decider.tsx:199`, `src/components/Story.tsx:277`).

**Gaps.**
- "Most recent" is by day. Two acts on one day are combined, not ordered. A clear statement on the same day as the concrete act does not move the result (`shared/standing.ts:87`).
- Step 3 compares sides, and mixed is its own side, so a clear mixed statement after a concrete yes moves the result to "probably yes".
- The record is not cut at any day. `calculate` takes every dated entry on the question, including an act dated after the viewed day and an act dated after a closed question's closing day (`src/lib/build-tracker.ts:413`, `src/lib/build-tracker.ts:438-439`). Only the lapse of a commitment is read as of the closing day (section 8). Confirmed by reading.
- A reading on a question counts for whoever the act belongs to, whether or not the question is put to them (section 10).

**Interactions.** Read by sections 2 (seat rows), 15, 23, 31 and 32, and by the MCP tools. `nearbyStandings` reads a person's standing on the questions near one, as a hint beside their name under "No record yet"; it changes no standing (`src/lib/build-tracker.ts:663-667`, `src/routes/q.$slug.index.tsx:43`).

## 14. Footing

Governs how solid a standing's evidence is.

**Where.** Not stored. `footingOf` (`shared/standing.ts:32-41`), thresholds `FRESH_DAYS` and `STALE_DAYS` (`shared/standing.ts:3-4`), `NEEDS_ATTENTION` (`shared/standing.ts:44`), called from `contender` (`src/lib/build-tracker.ts:550-559`).

**States.** Six, derived from the dated entries on the person's record on the question and a clock: unknown (no entries), on_record (any entry is on the record), stale (newest older than 730 days), sparse (one entry), fresh (newest within 180 days), established (otherwise). Checked in that order.

**Transitions.** A new or re-dated act; a review that changes a reading's weight; a withdrawal; a sub-question closing; time.

**Invariants.** `on_record` never goes stale (`shared/standing.ts:34`).

**Gaps.**
- The clock is midnight UTC of the viewed day (`src/lib/build-tracker.ts:556`), so the next-term view ages every footing forward and a past view makes later acts look fresh.
- Footing counts every dated entry: a withdrawn commitment, a presumed reading and an unchecked reading each count as an item (`src/lib/build-tracker.ts:555`). A person whose only entry is a withdrawn commitment has a standing of unknown and a footing of sparse or fresh. Confirmed.
- `onRecord` does not look at `checked`, so a proposal of a vote that no editor has seen gives a footing of "On the record" at once. Confirmed by reading `entryOf`.
- Footing is computed from the record even when a position is set by hand, so a set position can show beside "No evidence".

**Interactions.** Reads sections 8 and 11. Time-shifted by section 4. The question page's "thin" filter uses `NEEDS_ATTENTION` (`src/routes/q.$slug.index.tsx:68`).

## 15. Position set by hand, and keep, lift or set

Governs the override editors place on a calculated standing, and what happens when a later act points across it.

**Where.** `set_positions` (`migrations/0012_review_model.sql:47-55`), schema `shared/schema.ts:213-220`, access `shared/schema.ts:638`. Readers: `listingFor` (`src/lib/build-tracker.ts:455-457`), `acrossFor` (`src/lib/build-tracker.ts:462-465`), `isAcross` (`shared/standing.ts:99`). Decision: `PositionDecision` (`src/lib/review-plan.ts:77-80`), `decisionOf` (`src/lib/review-form.ts:232-237`), `proposalIsAcross` (`src/lib/review-form.ts:225-229`), the desk's `decide` (`src/routes/_editor.news.review.tsx:401-404`), the write (`src/lib/review-plan.ts:214-229`), the panel (`src/components/review/ReviewEntry.tsx:534-613`), "Set our position" (`src/components/review/ReviewEntry.tsx:620-632`, `src/components/review/ReviewEntry.tsx:647-676`).

**States.** Stored per person and question: not set, or set with a position, a reason and a time. Derived for an incoming reading: across (the set position and the reading are on opposite sides; mixed is across from nothing) or not.

**Transitions.** Every one is written by publishing a review card. A search of `src/` and `worker/` finds no other write to `set_positions`.

| Transition | Trigger | Who | Enforced |
| --- | --- | --- | --- |
| not set → set | "Set our position" on an entry, with a reason, then publish | editor | sync room; the reason is required in the browser (`src/lib/review-form.ts:192`) |
| set → set (new position or reason, new time) | the same link, or "Set a new position" on an across card | editor | same |
| set → set (reason reworded, time kept, or nothing written) | "Keep our position" on an across card; it is the choice a card starts with (`src/lib/review-form.ts:46`) | editor | same |
| set → not set | "Lift our position" on an across card | editor | same |

**Invariants.**
- One set position per person and question. Database UNIQUE (`migrations/0012_review_model.sql:54`), tested (`scripts/migrations.test.ts:340`). The room takes the writes from an editor and refuses a member, tested (`test/worker/sync.test.ts:99`).
- The row's id is `question_id:decider_id`. `buildTracker` finds a set position only by that id (`src/lib/build-tracker.ts:272`, `src/lib/build-tracker.ts:456`). The card and the seed follow it (`src/lib/review-plan.ts:216`, `scripts/build-seed.ts:545`); nothing enforces it.
- Set positions exist only on position questions. The link is offered only there (`src/components/review/ReviewEntry.tsx:620`); a kind change can leave one behind (section 7).
- A set position is written only together with an act being published. A dismissed entry carries no decision (`src/lib/review-form.ts:183-186`).
- A reading across a set position is decided on by an editor before the page changes. Held for the page (the set position is what shows), and for the card's main question only: see the gaps.

**Gaps.**
- A set position can be lifted only from a card that sits across from it. With no such card waiting there is no control to lift it, and none to reword its reason. Confirmed: "Lift" is offered only inside the across panel (`src/components/review/ReviewEntry.tsx:246-250`, `src/components/review/ReviewEntry.tsx:534`).
- The across check looks only at the entry's main question and main reading (`src/routes/_editor.news.review.tsx:402-403`, `src/lib/review-form.ts:226-228`). A reading on a related question chosen under "Related proposals", or a reading a measure implies on its parent, is published with no decision asked even when it sits across from a set position there. A cosponsorship is the usual case: the entry is on the measure, which is a formal-act question where `listingFor` returns no set position, so `across` is always undefined. An entry whose main question is left out is not checked at all (`src/lib/review-form.ts:157`). Confirmed.
- "Keep" with no new reason writes nothing, so nothing records that an editor looked. "Keep" with a new reason does not change `set_at` (`src/lib/review-plan.ts:223`), so the page shows the new reason under the old date.
- A set position stays when the person's record changes in any other way: an act withdrawn, a member's review, a same-act mark. Only an incoming proposal is checked against it.
- A row written with any other id is ignored by the listing and then blocks the card's insert through the UNIQUE constraint. Suspected; needs a write outside the pages.

**Interactions.** Overrides section 13. Sorted to the front of the queue (section 31). Shown as a notice on waiting stories (section 23, `src/lib/feed.ts:143`) and to the sender (`src/components/SubmitEvidence.tsx:46`). Counted among what a role keeps reachable when an editor deletes it (`src/lib/role-form.ts:168`).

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
- The comment form, the reader form and the archive button each disable themselves while sending; the role "End the role" form does not, and resets the form above before the write is confirmed (`src/routes/_editor.roles.$roleId.tsx:59-63`).
- `SubmitEvidence` is kept mounted through an accidental close (`src/routes/q.$slug.$decider.tsx:199`), so its "sent" state persists until "Done" or "Send another".

---

# Part G. Building, deploying and testing

These lifecycles run outside the app. Their rules live in `package.json` scripts, `wrangler.jsonc`, the test configuration and the Workers Builds settings in the Cloudflare dashboard. The dashboard settings are not in the repository and were not read.

## 35. Migration: from a file to the two remote databases

Governs how a schema change reaches the database Previews share and then production.

**Where.** `migrations/0001_init.sql` to `migrations/0027_source_addresses.sql`. Scripts: `preview:ci` and `deploy:ci` (`package.json:14-15`), `db:migrate`, `db:migrate:remote`, `db:migrate:preview` (`package.json:21-22`, `:26`). The Preview database's own config: `wrangler.preview-migrations.jsonc`. The rule in words: `CLAUDE.md` ("A schema change is a new file in `migrations/`") and `README.md:159`. Tests: `scripts/migrations.test.ts`, which applies each file in one transaction to an in-memory SQLite with foreign keys on (`scripts/migrations.test.ts:11-21`).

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
- A file is not edited after it has been applied anywhere. Not enforced and not written down.

**Gaps.**
- The Preview database receives a migration from a branch that may never merge. If the branch is abandoned, or its file is edited or renamed after a push, the Preview database keeps the first version and no later build corrects it. Confirmed from the scripts: nothing un-applies. The only repair is by hand.
- `deploy:ci` migrates and then deploys with `&&`. If the deploy step fails, production has the new schema and the old code, with no rollback. This is the case the "must leave the deployed code working" rule exists for; nothing tests a migration against the previous release's code.
- Two branches that each add a file with the same number both apply to the Preview database, in push order. On `main` they apply in file-name order. A migration that depends on the other's result can pass on one and fail on the other. Suspected: it follows from the scripts and was not run.
- The Worker tests apply every migration to an empty database (`test/worker/apply-migrations.ts:4`), and the migration tests load rows for some files only. A migration that fails on rows production has, and no test loads, is first met by the production build.

**Interactions.** The sync room serves whatever tables its build lists (section 28) and prunes the change log to those tables on start (section 36). The seed (section 2d) writes to the same databases by hand.

## 36. Production and Previews

Governs which database, scheduled work and sign-in hosts a deployed build has.

**Where.** `wrangler.jsonc`: the top level is production; the `previews` block (`wrangler.jsonc:40-58`) is every Preview. The scheduled handler: `worker/index.ts:229-236`. The room's start: `onStart` (`worker/tracker.ts:75-86`).

**States.** A build is production or a Preview. Not stored; it follows from which block of the config the build used.

| | Production | A Preview |
| --- | --- | --- |
| Database | `sporelight` (`wrangler.jsonc:14`) | `sporelight-preview`, one for all Previews (`wrangler.jsonc:44`) |
| Scheduled passes | the news search daily and the archiving pass every six hours (`wrangler.jsonc:36`) | none declared: the `previews` block has no `triggers` |
| Sign-in hosts | `sporelight.emju.in` (`wrangler.jsonc:28`) | `*.sporelight.emju.in` (`wrangler.jsonc:52`) |
| Rate-limit counters | namespaces 1001 and 1003 | namespaces 1002 and 1004, shared by all Previews |
| AI Gateway | `sporelight` | the same gateway, so the same spending limits |

**Transitions.** A push makes or replaces a branch's Preview. A merge to `main` replaces production. Both are builds (section 35).

**Invariants.**
- A binding the Worker reads and the `previews` block lacks is undefined on a Preview at runtime, not a build error (`wrangler.jsonc:38-39`). Not enforced; a new binding has to be added twice.
- All Previews read and write one database, whatever their branch's code expects of it.

**Gaps.**
- The daily pass that moves stored source addresses to their canonical form, `readdressSources`, is called only from the scheduled handler (`worker/index.ts:234`). With no cron on a Preview it never runs there, so a source stored in the old form on the Preview database stays in it unless intake happens to move it (section 18). Confirmed that there is one caller; that Cloudflare runs no cron for a Preview is not verified.
- Each room deletes, on start, every change-log entry for a table its build does not serve (`worker/tracker.ts:80-85`). The Previews share one database and so one `_oplog`. A Preview built from a branch without a new table deletes the log entries a newer branch's Preview wrote for that table. Confirmed for the delete. The effect is suspected: party-db sends a reconnecting client the log entries after its cursor (`node_modules/party-db/src/server/core.ts:284-307`), so that client would miss the deleted changes until it loads a full snapshot. Whether two Previews run separate rooms was not verified.
- Two Previews with separate rooms each order their own intake (`inTurn`, `worker/tracker.ts:96`) and neither sees the other's writes until a client reconnects. Suspected, for the same reason.
- The Worker's kept record is keyed on the highest `_oplog` sequence number (`worker/record.ts:56-71`). `_oplog.seq` is `AUTOINCREMENT` (`node_modules/party-db/src/server/d1-adapter.ts:76`), so a pruned entry's number is not reused and the key cannot repeat for different contents. Confirmed.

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
- A comment in `.github/workflows/ci.yml:28` names `EDITOR_TOKEN`, which no longer exists in the Worker.

**Interactions.** Section 33 (the `/setup` page) is exercised by `globalSetup`. Section 35 for what the tests do and do not prove about a migration.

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
