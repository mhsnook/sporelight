# Sporelight

A tracker for open questions in front of the people who decide them. For each person and each question it shows where they stand, the statements and acts that position rests on, and how solid that footing is.

The first data set is the United States Congress and Medicare for All. Nothing in the model is specific to either.

## How it works

- **Bodies, seats, roles.** A body (a legislature, a council, a board) has seats. A role is one claim on a seat: who, between which dates, how sure, and what it still depends on. The person who holds a seat today, a member-elect, the leader in a recount and someone running for the seat are all roles, told apart only by those four things. A challenger is a possible holder from the next term, so they sit beside the incumbent they want to replace.
- **Questions, measures and asks.** A question asks where someone stands on a thing ("Whether to support Medicare for All"). A measure is a sub-question about one recordable act, put to everyone in the body or chamber ("Whether to support H.R. 3069", with "Cosponsored" as the label for having done it). An ask is a sub-question put to a key role in the body, or to a person by name ("Whether to support a committee markup", asked of the committee chair). It has its own position scale and record, the people it is put to are shown first on the question's page, and an editor closes it when it is resolved or no longer being asked.
- **How a question is asked.** A question's title is the thing itself ("Medicare for All"), and the site puts "Whether to support" or "Whether to oppose" in front of it. A top-level question is always asked with "support", so it is worded as something to be for. A sub-question can be flagged as going against its parent (`against_parent`), such as an amendment that weakens what the main question is about. It is then asked with the other verb, and flags multiply down the tree: something against an amendment that is itself against the main question is asked with "support" again. The working-out is in `shared/framing.ts`.
- **Aligned or against.** The record stores whether someone is aligned with the question as it is asked, or against it, and the pages word it from the verb: someone aligned with "Whether to oppose the amendment" is shown as "Opposes the amendment", in green. Green always means aligned with the top-level question.
- **Offices and terms.** An office is a key role, such as a committee chair, and it outlives its holders. Seats and offices both have dated holders, and a body can name the day its next term starts. A question's page can then be viewed as the body stands now or as it is expected to stand from that day: seats are filled by whoever holds them then, and an ask of an office is put to whoever sits in it then. Each holder keeps their own position and record on the ask.
- **Likely and possible.** A seat or office can be held certainly, likely or possibly over its dates. That is a fact about the holding, not the person: someone can be certain in the seat they have now and only possible in it after a recount. Whoever is certain or likely is shown as the holder, marked "Likely" where it is not settled. Anyone who may yet hold it is listed beside them, and a seat with only possible holders is listed as not decided.
- **Roles held at large.** An office with no body is a role someone holds in their own right, such as leading an outside organisation. It shows with them in every body they sit in, can link to the source that says they hold it, and can have asks put to it like any other office.
- **Questions put to several bodies.** A question is listed under one body and can be put to others as well. Its page is looked at through one body at a time, with that body's seats and chart. Positions and records belong to the person, so someone who sits in two of the bodies has one answer in both.
- **Sources, acts, reports, reviews and readings.** A source is an article, press release, official record, transcript or post, one row per canonical address: the address `sourceAddress` in `shared/schema.ts` gives, which drops the fragment and tracking parameters, or the one the page names for itself with `rel="canonical"`. Other addresses a source was found at are kept in `source_addresses`. An act is one thing a person did or said. A report is a mention of an act in a source, so a statement covered by five articles is one act with five reports. A review is one person's or agent's judgement of what an act signals on one question, and only its author changes it. A reading is what an act's reviews on a question come to, worked out and not stored: the editors' review if there is one, otherwise the reviews of people, otherwise those of agents. Within that group each reviewer counts once and the reviews are averaged, so a yes and a no come to mixed, and a mixed and a no to probably no. One act can read differently on two questions. A review counts as an editor's when its author's role is editor. Everything written before editors signed in as people is under one identity, Editors (`EDITORS_ID` in `shared/schema.ts`), which is an editor that cannot sign in.
- **Who reviewed an act.** Each act on a person's page under a question, each reading line in a story, and each reading line on a person's own page has a short line saying whose reviews its reading comes from, such as "Reviewed by 2 members · 1 more not counted". It opens to every review of the act on that question: each reviewer by display name and what they are (editor, member or agent), what they said, a review made by confirming another and whose review that was, and for a review that does not count, why: a higher group has reviewed the act, it says the act says nothing while others in its group gave a reading, or an editor stopped its author's reviews counting when deactivating them. A stopped review is struck through. A deactivated account is listed as "A deactivated account", without its name. The working-out is `reviewersOf` in `src/lib/build-tracker.ts`.
- **Archived copies.** Every source that backs something on the record gets a copy in the Wayback Machine where one can be had, linked as "archived" beside the source wherever it is shown. A scheduled pass finds or asks for the copies (see [Archiving sources](#archiving-sources)), and an editor can ask for one or give the address of a copy kept elsewhere.
- **Says, commits, does.** An act is one of three kinds, by how much it binds the person. Saying is words in any medium. Committing is formal, public and revocable: cosponsoring, signing a letter, taking a pledge. Doing is using the office itself: voting, scheduling, ratifying. A commitment can be withdrawn on a date. Words and uses of office cannot be taken back, only answered by a later act.
- **Which way, and how much.** A reading says two things about an act on one question. Which way it points: aligned with the question as it is asked, probably aligned (the words leave it uncertain or unclear), mixed, or against. Support for only part of a proposal is a reading on a smaller step, not a kind of reading. How much it counts: presumed (someone else's account of where the person stands, with no words or act of their own), passing (a remark in passing, or an act about something next to the question, shown as a signal), clear (words that say where the person stands in plain terms), or concrete (a vote, a signature, a pledge or another use of office, which puts them on the record). A vote on something else that tells you about the question is a passing reading there. This is how someone who says one thing and does another has both on their page.
- **Where someone stands.** On a position question nobody stores a position per person. It is worked out from their record each time it is shown, by the rules in `shared/standing.ts`: a commitment taken back does not count; the most recent concrete act decides, so a later vote supersedes an earlier one; a clear statement made after it, on another side, moves the result one step toward the middle; with no concrete act the most recent clear statement decides; passing remarks count only when there is nothing else, and then as a lean; what someone else says of them counts only when there is nothing of their own, also as a lean, and is marked as presumed wherever it shows. So adding an older act later changes what the page shows without anyone editing a position.
- **Presumed positions.** Members of a legislature often leave it to a leader to speak. Editors record who speaks for a group in a body: a party, which is everyone whose current seat there has that affiliation, or a bloc, which is a list of people an editor puts together, such as the members for farming districts. Someone can be in a party and in several blocs. A party's speaker is heard on every position question put to the body. So is a bloc's, unless editors have listed the questions the bloc speaks on, and then only on those and the questions under them. On a position question, a member with nothing of their own on file is presumed to stand where a speaker for one of their groups stands. The presumption is worked out in `presumedFor` in `src/lib/build-tracker.ts` each time it is shown, and nothing is written for the member. It is replaced by anything of their own on the question, or by a position editors set for them. Speakers who share a side but not a position presume a lean; speakers on different sides leave the member presumed both ways, which counts toward neither. A speaker is counted only on acts of their own that an editor has published, or on a position editors set, never on a presumption about them, on someone else's account of them, or on what a reader or agent sent in that no editor has checked. As with any reading, a speaker's position on a question says nothing about the questions under it, and being aligned on one of those counts on the question above. Nothing is presumed on whether someone has done a recordable act, or on an ask. An independent has no party anyone speaks for. A question's page counts presumed members apart from stated ones, draws them striped, and lists them under "Presumed, not yet on record" (`?presumed=true` shows only them). Each names the speaker and the group and links to the speaker's act. Feeds, stories and a person's latest acts report only real acts. This is separate from a reading whose weight is presumed, which is someone else's account of one person and is on that person's record.
- **A position set by hand.** Editors can set someone's position on a question, with a reason that is shown on the person's page. While it is set, the page shows it instead of the calculated one, and says what the record alone works out to. A new report that points the other way is queued as a bigger decision: keep the position, set a new one, or lift it.
- **Related questions.** A question can be linked to a smaller step toward it (a narrower version, such as an amendment that limits a bill) or to a neighbouring question, and can carry the day its decision is expected. An act can be read on a question and on its smaller steps at once: for the step and against the whole.
- **What counts toward the parent.** Someone aligned with a sub-question is aligned with its parent, whichever verb each is asked with. So an aligned review of an act on a measure or an ask also counts as that reviewer's review on every question above it, with the same weight, unless they reviewed the act there directly. Only a clear or concrete reading is carried up, and only an aligned one: being against a step toward something is not being against the thing.
- **Measures are read off the record.** On a measure nobody sets where someone stands. They have signed on if a commitment or a use of office is on file and still holds, and have not otherwise. Withdraw the commitment and they have not from that day.
- **Closing.** A question can close, and its closing date can lie ahead: a bill dies when its Congress ends. A closed measure keeps showing who had signed on when it closed. On its parent, those commitments stop counting as on the record and stay as dated history.
- **Footing.** Every position links to dated acts. Footing is derived from them: on the record (a concrete use of office, or a concrete commitment still in force), fresh, established, sparse, stale, or unknown. The rules live in `shared/standing.ts`.
- **Seat charts.** A question's page draws each chamber as a hemicycle, one dot per voting seat, packed so neighbours along a row sit as far apart as the rows do, ordered from those aligned with the question on the left to those against it on the right, with the undecided in between. A line marks how many seats carry the question: a simple majority unless the question sets its own threshold, such as 38 of 50 states. It runs between the seats with exactly that many on its left, crossing each row through a gap and curving from one gap to the next, and a bloc that reaches it has the votes. A body with no chambers gets a single chart, and seats in no chamber of a body that has chambers share one under the body's name.
- **The list under the chart.** A question's page lists the people in its seats by where they stand, in name order. Under "No record yet", people with a record on a related question come first, and each of their cards says where they stand there ("Tank buffer amendment: Opposes"). Related questions are the rest of the question's family that is put to that person (its main question, the measures under it, the asks put to them) and the questions linked to it, open or closed, leaving out archived ones. Nothing is counted toward the question itself.
- **Adding and archiving questions.** Editors add and edit questions on the site, from "Add a question" on `/questions` (`/questions/new`) and "Edit this question" on a question's page (`/q/<slug>/edit`). The edit page adds measures and asks under a question, and smaller steps and related questions linked to it, each with the same form, and closes or reopens any of them. It also links to a search of past coverage for the question (see [Searching past coverage](#searching-past-coverage)). A question's address is made from its short name when it is added and does not change when it is edited. An editor can archive a question on `/admin`: it is left off `/questions` and out of the news search, and its page still works at its address.
- **Adding people and roles.** Editors add and edit people and their roles on the site. `/admin` has a search by name, or by one of a person's other names, that opens their editor page, and "Add a person" (`/admin/people/new`) for someone with no page yet. A person's editor page (`/admin/people/<slug>`) edits their name, sort name, other names and link, lists their roles, and gives them a role on a seat, found by narrowing to a body, a chamber and a region. A person's address is made from their name when they are added and does not change when it is edited. On a question's page each seat has "Add someone running", which starts a role as a possible holder from the seat's next election, or else from the day its body's next term starts, with the contest to choose; the editor picks someone on file or adds someone new in the same form, and goes back to the seat once it is saved. A person's page under a question links to editing them and their role there. A role is edited at `/admin/roles/<id>`, where it can be ended on a day. It can be deleted only when nothing on file needs it: once its holder has a reading, a proposal, a position set by hand, an ask, an office or a comment on a question put to that body, and no other seat in it, the role can only be ended. A claim ended before its start date, as when a candidate withdraws, stops being listed under the seat from the day it ends.
- **Adding bodies and seats.** Editors add and edit bodies and their seats on the site. `/admin` lists the first few and links to `/admin/bodies`, which lists them all, with "Add a body" (`/admin/bodies/new`). A body's editor page (`/admin/bodies/<slug>`) edits its name, jurisdiction, description and place in the list, and its next term: the day it next changes over and what it is called from then. It lists the body's chambers, seats and questions. "Add seats" (`/admin/bodies/<slug>/seats/new`) adds many at once, one per line with a region after a comma or a tab, sharing a chamber, whether they vote and the day of their next election. A seat is edited at `/admin/seats/<id>`, which lists every claim on it and gives someone a role there. A chamber is a name on each seat, chosen from those the body has or typed new. Renaming one on the body's page renames it on the body's seats, questions and offices in one step, and renaming it to another chamber's name puts the two together. A body's address is made from its name when it is added and does not change when it is edited. A seat can be removed only while nobody has had a claim on it, and a body only while it has no seats, questions, offices or blocs and nobody recorded as speaking for a party there. A question's page links to editing the body it is viewed through, and a person's editor page to each body they sit in.
- **Saying who speaks for a party or a bloc.** A body's editor page lists its parties, taken from the affiliations of whoever sits there on the day viewed, with who speaks for each. An editor adds someone from the party's own members, and can add several or take them off. Below them it lists the body's blocs, with "Add a bloc". A bloc's page (`/admin/blocs/<id>`) renames it, says who speaks for it, who can be anyone sitting in the body, and lists everyone sitting there with a tick box, narrowed by name, party, seat or region, with buttons to tick or untick everyone shown. "What it speaks on" lists the body's questions with a tick box each: with none ticked the bloc speaks on all of them, and ticking a question covers the ones under it. Someone in a bloc who no longer sits in the body stays listed at the top so they can be taken out. Removing a bloc removes its list, who speaks for it and what it speaks on, and leaves people and their records as they are.
- **Adding offices and their holders.** A body's editor page lists its offices, with "Add an office" (`/admin/offices/new`), and `/admin/bodies` lists the offices held at large, with one to add those. An office's page (`/admin/offices/<id>`) edits its name, the chamber it belongs to and its place in the list, lists who has held it and the asks put to it, and gives someone the office. A holding has start and end dates, how sure it is, and optionally the page that says they hold it, which is shown as a link beside the office on their page. It is edited at `/admin/holdings/<id>`, where it can be ended on a day; an ask put to the office goes to whoever holds it on the day viewed, so ending one holding and starting the next moves the ask. An office can be removed only while nobody has held it and no ask is put to it. A person's editor page lists the offices they hold, held or are to hold.
- **Review queue.** A proposal is a suggested set of changes from one source. Each item in it is one act by one person, read on one question. Signed-in readers send in proposals from any person's page, and a scheduled news search has a model read each article that names people on the roster and adds one for each that records something. What comes in is written at once: the act, its report in the source and the sender's review of it, which counts on the record, marked as not checked by an editor, until an editor reviews it at `/news/review`. A search lead that only names someone writes no act. See [Reviewing](#reviewing). An editor can also mark an act as the same act as another on file ("Same act as" on a person's page). Both acts stay on file and nothing pointing at them changes: the record shows the first as the second, with its sources listed there and its reviews counted there, each reviewer once: their review of the act it is shown as, or else their latest. The second act's entry lists it under "Also recorded as", where "Separate" takes the mark away.
- **Latest.** `/news` lists what has entered the record as stories, newest first. A story is one source and everyone an editor published from it in one review: each person's act is a reply under the source, with when it happened and what it shows on each question it is read on. Where the passage around the words was kept, the words are shown marked in it. A source that reports an act already on file makes a new story, and the act is marked as already on the record. Replies fold after three, and a row of standing tokens in each story's header shows how it splits. The feed can be narrowed to a question and everything under it (`?question=`), or to a body (`?body=`: anyone with a seat in it, past, present or running for one, on questions put to it), which also narrows the people in each story; each question's page links to its own slice. It shows 20 stories a page, with a link to older ones. What is waiting for review sits in the same feed, by when it was put forward, as a short dashed entry per proposal: the outlet and who put it forward, the headline, and up to two claims, each with where that person stands now. Opened, it shows every claim with its words, and asks the reader to check them against the source and say what is wrong in the discussion on that person's page. A claim that points the other way from a position editors set says that it would change that position, and that the page stays as it is until an editor reviews it. Each waiting entry has an address of its own (`/news?proposal=…`), which the reader who sent it is given to pass on. It opens the feed on the page that holds the entry, and says so if an editor has since reviewed it. Only pending items that claim a reading show. Rejected items and search leads that only name someone are left out. `?recordOnly=true` shows only the published record and loads no proposals.
- **Atom feed.** `/feed.xml` is an Atom feed of the newest 20 published stories, served by the Worker from D1, with the same `question` and `body` filters. Each entry lists the people in the story with a link to each one's page, and its text links to each one's record on the question. It never carries anything waiting for review.
- **A person's page.** `/p/<slug>` lists everything put to one decider, whether a person or a state, across the bodies they sit in. It shows their seats and offices, with anything to come or not settled marked, and each open question with where they stand, the footing, and the measures and asks beneath it, including asks put to them by name or through an office. Apart from those it lists what has closed and what they are no longer part of, with where they stood, and their latest acts, newest first, each linked to their record on every question it is read on. It follows the day being viewed (`as`) and is not narrowed by the body a question was being viewed through. Their name links to it from their page under a question, the news feed and the editor's list of people. The address is made from the person's name when they are added and does not change.
- **Discussion.** Each person-and-question page has a comment thread. A reader loads and hears only the threads they have open. Only signed-in people comment, and a comment shows the name its person has chosen, as it is now, or "A deactivated account" once its person is deactivated. Someone who has not chosen a name is asked for one when they post, and the comment is sent once it is saved. Editors can remove comments.
- **Signing in.** A reader signs in with a code sent to their email address. Signed out, a reader can read everything and contribute nothing: "Add to the record" becomes "Sign in to add to the record", and the comment form becomes "Sign in to comment". Either opens the sign-in dialog with that title, and once the person is signed in the record form opens or the comment box takes focus. Straight after a first sign-in, a dialog asks for the name shown for them; "Not now" leaves the header saying "Signed in" until they choose one. The name can be changed on `/profile`. Their email address is kept with their sign-in account. It is sent to no browser but their own, and nobody else is shown it, editors included. What they send in records who sent it, and their comments are tied to them.
- **Members and editors.** Everyone signed in is a member or an editor. Members propose statements, comment, try the article reader and ask for an archived copy of a source. Editors also review and publish, add and edit questions, people and bodies, start the news search, remove comments, and use `/admin`. Each review records its author, and each reviewed proposal records who reviewed it (`reviewed_by`). Controls only editors can use are marked with the word Editors or a diamond on light blue, and a page only editors can open has a blue bar under the header, which stays at the top of the window and links to the review queue, the bodies, the people and `/admin`. The header links editors to `/admin`.
- **The site's day.** One time zone, set by editors on `/admin`, decides when the day turns over: who holds a seat today, whether a question has closed, the default dates on forms, and the day the Worker works on (the news search, the feed, the MCP tools). It starts as UTC. A day viewed with `?as=` is a calendar day and is not shifted. A publish date is the publisher's own calendar day, so it may be a day ahead of the site's.
- **Admin.** `/admin` summarises the bodies and the people on file, and lists the questions. Under "Accounts" it lists everyone who has signed in, by display name, with their role, when they joined and when they were last seen. Each name opens `/admin/accounts/<id>`, which lists everything that person or agent has posted in public: their reviews, with whether each counts now, their comments, and the proposals they sent in, each linking to where it shows. An editor makes a person an editor or a member, or deactivates them: a deactivated person is signed out and cannot sign in until reactivated, and a deactivated agent's key stops working. Their comments and reviews stay on file, and their name is no longer shown beside them. Before deactivating, the editor is told how much the person has posted and chooses whether their reviews keep counting or stop. A stopped review counts toward no reading, in any tier, and is shown struck through. Reviews written by the time of the deactivation stop, and so does any review of theirs while they stay deactivated. Reactivating someone whose reviews were stopped asks whether they count again; if not, the old ones stay stopped and new ones count. The last editor who can act cannot be made a member or deactivated. Roles and deactivation are Better Auth's admin plugin. The choice for the reviews goes with the request to deactivate or reactivate, and the Worker refuses a deactivation without one. A copy of each person's role, when they were deactivated and when their reviews stopped (`reviews_stopped_at`) is kept on `people` so pages can show it and work out each reading.
- **A new deployment.** On a deployment with no editor, `/setup` asks for an email address, a code and a username, and makes that person the first editor. It works only while there is no editor who can act. When the secret `FIRST_EDITOR_EMAIL` is set, only that address can become the first editor.

## Agents

The Worker serves an [MCP](https://modelcontextprotocol.io) endpoint at `/mcp` (streamable HTTP, no session), so an agent can read the tracker and send evidence without a browser. Its tools:

- `list_questions`: the open questions, the bodies each is put to, and their open sub-questions.
- `find_deciders`: decision-makers by part of a name, with their claims on seats today and the address of their page. It returns at most 25 and says how many more matched.
- `get_positions`: where each person a question is put to stands today, worked out from the published record by the same code the question pages use. It can be narrowed to one body or one standing. Where someone with nothing on record is presumed to stand is in `presumed`, apart from `standing`; `get_record` gives the same. `standing` says whether someone is aligned with the question as it is asked, and `standing_label` says what that means for the thing itself, such as "Opposes".
- `get_record`: the published acts behind one person's position on one question, with their sources, and for each act, which group its reading comes from and every review of it, as the person's page lists them. A review by a deactivated account has no reviewer name, and one whose author's reviews were stopped gives `not_counted_because: 'stopped'`.
- `submit_evidence`: one act by one decider, read on one question, for an editor to review. It needs an account.
- `sign_up` and `whoami`: an account for the agent, below.

The read tools return only what is published. `submit_evidence` takes the same fields as the form on a person's page and goes through the same validation, duplicate check, check that the question is put to the person and is not archived, queue limit, limit per address and review queue. What it sends counts on the record at once as the agent's review, marked as not checked, until an editor reviews it.

An agent is a person whose `people.kind` is `agent`. `sign_up` takes the name to show and makes an account with no email address. Better Auth wants an address on every account, so the account is made with its anonymous plugin, which is its way to make one without; the agent is not anonymous, since its key identifies it, and the plugin's guest behaviour (deleting the account when it signs in another way) is turned off. `sign_up` returns an API key from Better Auth's API key plugin, shown once. With the key in the `x-api-key` header, Better Auth treats the request as that agent's session, unless the agent is deactivated: the API key plugin does not check that, so the Worker refuses a deactivated agent's key on every route, Better Auth's own included, and the sync room refuses its session, so what the agent sends is a reader's proposal with `submitted_by` set to its person, as if it had signed in. As on the site, sending needs an account: without a key, `submit_evidence` is refused and asks the agent to sign up. Reading needs none. Better Auth keeps a hash of the key in `auth_api_keys`. The plugin's own `/api/auth/sign-in/anonymous` route is turned off, so `sign_up` is the only way to make an agent's account.

To try it locally, point an MCP client at `http://localhost:5173/mcp` while `pnpm dev` runs. With Claude Code:

```sh
claude mcp add --transport http sporelight http://localhost:5173/mcp
```

After `sign_up`, add the key as a header: `--header "x-api-key: sporelight_…"`.

## Stack

- Cloudflare Worker + D1, with a React SPA served as static assets
- [party-db](https://github.com/mhsnook/party-db) syncs every public table to the browser over one Durable Object room; pages are live queries over the local copy
- TanStack Router (file-based routes in `src/routes`), TanStack DB, Tailwind
- Cloudflare [Web Search API](https://developers.cloudflare.com/web-search/) with Exa, and Workers AI, through AI Gateway, for the news search and reading the articles it finds
- [Better Auth](https://www.better-auth.com) in the Worker, on D1, with its email one-time code plugin, for reader sign-in, and Cloudflare [Email Service](https://developers.cloudflare.com/email-service/) to send the codes

Editors write through the same collections with optimistic transactions. The sync room's `auth` hook reads the Better Auth session cookie, so every signed-in person has an identity there with their role, and the access rules in `shared/schema.ts` name the `editor` role where only editors may write. Signed-out readers get read-only access. Unreviewed proposals are public. They are sliced collections, so a browser only loads them when a page queries them: the editor's queue, and `/news` unless `?recordOnly=true` is set. The notes a submitter or reviewer writes are kept in a separate table that is only sent to signed-in connections, as are the text either side of a quoted passage and the people an article only names. Only a review's author can write or change it. When someone's role changes or they are deactivated, the room closes their sockets so they reconnect under the new role. Signed-in readers post proposals and comments through the Worker, which refuses a post with no session, validates the rest and limits each address to 6 posts a minute. Asking for a sign-in code counts as a post, and Better Auth adds its own limits, kept in D1: three codes a minute for one address, and three tries at each code.

## Reviewing

`/news/review` shows one proposal at a time as a card: the source on top, then an entry for each person who did or said something in it.

- **The words.** An entry read from an article shows the words marked in the passage they sit in. Clicking it opens the wider passage over that entry, where other words can be selected and marked. The marked words become the act; the passage is published with them. A reader's proposal has only the words the reader typed.
- **Two answers.** Which way it points, and how much it counts. Under them the entry says where publishing it would leave the person. Each entry names the question its main answer is about. "Related proposals" lists the other questions the same act can be read on: the question's measures and asks, its smaller steps, and neighbouring questions. When the act says nothing on the card's own question, that question can be left out and the act published on the related ones alone. "Add a related question" there makes a new question, as a smaller step or a related issue, which is added at once and can be read on straight away.
- **Publish and Dismiss.** Dismiss is per person or for the whole card. "Add another person" starts a new entry from the first one's answers and passage. Two acts by one person are two entries, the second under the first. People the article names with nothing of their own to record are listed under the entries, and what the article says of one can be recorded as presumed.
- **Set our position.** A link on each entry sets the person's position by hand, with a reason, when the card is published. When an entry points the other way from a position already set, the card says so at the top and asks what the page should show.
- **A lead that was not read.** When the article could not be fetched or read, the card says why and nothing is filled in. The editor opens the source and types the words.
- **Keys.** `A` publishes, `R` dismisses the card, `J` and `K` move through the queue, `O` opens the source. A finished card leaves, the next one comes up and the page returns to the top. Proposals that would change a set position come first. The list beside the card shows everything waiting, a page at a time, with the open card marked in it.

Nothing an editor changes on a card is stored until it is published, apart from a question they add. Work on a card is kept while another card is open, and marked "started" in the list, for as long as the page stays open.

## Develop

```sh
pnpm install
cp .dev.vars.example .dev.vars
pnpm db:reset     # migrate and seed the local D1
pnpm dev
```

Open `/setup` to make yourself the local database's first editor.

Reader sign-in works locally too. The local email binding does not deliver mail, so read the code from the local database: `pnpm exec wrangler d1 execute DB --local --command "SELECT identifier, value FROM auth_verifications"`. The value is the code, then a colon and the number of tries used.

The news search needs the remote AI binding, which plain `pnpm dev` leaves off. Run `pnpm dev:remote` (after `wrangler login`) to use it locally; searches bill the logged-in account.

## Tests

```sh
pnpm typecheck     # every TypeScript project, tests included
pnpm test:unit     # pure functions, in Node
pnpm test:worker   # the Worker, in workerd
pnpm test:e2e      # the app, in Chromium
pnpm test          # unit and Worker tests together
```

`pnpm typecheck` needs a `.dev.vars` (copy `.dev.vars.example`), since that is where `wrangler types` finds the secrets.

The Worker tests run in workerd through [`@cloudflare/vitest-plugin`](https://developers.cloudflare.com/workers/testing/vitest-integration/), with the bindings in `wrangler.jsonc` and a local D1 that has every migration in `migrations/` applied. They call the Worker's `fetch` and the party endpoint the way a browser does, over HTTP and WebSockets. Each test file gets its own database and Durable Object storage, and the tests in a file share them. The news search and the article reader are tested with the AI binding and `fetch` replaced, so nothing reaches the network or a model.

The browser tests reset and seed the local database with `pnpm db:reset`, which throws away anything written to it locally, then start the dev server on port 5179 and drive it with Playwright. Before the flows run, `test/e2e/global-setup.ts` signs one person in and makes them the first editor through `/api/setup`, and the flows that need an editor use that session. Install Chromium once with `pnpm exec playwright install chromium`.

CI runs all of these on every pull request and on pushes to `main` (`.github/workflows/ci.yml`). It needs no secrets and deploys nothing.

## Data

`seed/data/us-congress.json` holds the current roster (from [congress-legislators](https://github.com/unitedstates/congress-legislators)) and the sponsor and cosponsor records for H.R. 3069 and S. 1506 (from the Congress.gov API). `pnpm seed:fetch` refreshes it; set `CONGRESS_API_KEY` to avoid the shared rate limit. A member's `other_names` there are names the press uses that the official name does not give, such as "Bernie Sanders" for Bernard Sanders; a refresh takes them from the roster's nicknames.

`seed/data/us-states-era.json` holds each state's action on the Equal Rights Amendment, transcribed from the National Archives' [list of state ratification actions](https://www.archives.gov/files/foia/pdf/era-list-of-state-ratification-actions-03-24-2020.pdf) of March 24, 2020. A state that ratified and later voted to rescind is recorded as mixed, with both acts on its record.

`seed/data/us-congress-elect.json` holds the seats that change hands when the next Congress starts: who leaves each one and who was elected to it, taken from the winners marked on Wikipedia's pages for the 2026 House and Senate elections, which follow the Associated Press. Results are uncertified. Seats not yet decided are listed apart: whoever is ahead in a recount is seeded as the likely holder with the current holder as possible, and the candidates in a runoff are both possible. Someone elected for the first time gets an id of our own, since a Bioguide id only exists once they are sworn in.

`seed/data/us-congress-asks.json` holds the day the next Congress starts, the key offices with who holds them between which dates, and the asks put to those offices. It is written by hand, and an ask starts with nothing on its record.

`seed/data/halifax-ferry-fares.json` holds Halifax Regional Council's mayor and 16 councillors, from the municipality's list of districts and councillors, and one question: whether to support waiving Alderney ferry fares while the service is reduced. Its records are the council's vote of May 26, 2026, on waiving weekday fares for June, and three statements quoted word for word from the two sources the file names. Each member's vote comes from the account of the councillor who moved the motion, not from the council's minutes, so no act in it is marked as having a primary source. It is written by hand.

`seed/data/karnataka-commons.json` holds the Karnataka Legislative Assembly's 224 constituencies, from the results table on Wikipedia's page for the 2023 election, and four questions: whether to protect common lands, forests and lakes and their traditional uses by local people, and three measures under it. One measure is about the Karnataka Tank Conservation and Development Authority (Amendment) Bill, 2025, which is closed. The other two are questions put to legislators, not bills before the legislature. The file names no legislator, so every seat starts empty and every question with no record. People and their roles on those seats are added on a running instance, so they get random ids like any an editor adds. The file is written by hand.

Every person and record in the seed is real. The made-up Harbor City council that the end-to-end tests use is in `test/e2e/fixture.json`. `pnpm seed:build` writes it to `seed/out/e2e-fixture.sql`, which is not part of `seed.sql`, and `pnpm test:e2e` loads it into the local database. A body marked `is_demo` is labelled as demo data wherever it appears.

A database seeded before the demo council left the seed still holds it. `seed/remove-demo.sql` deletes every demo body, its questions, the people who sit only in demo bodies, their record, and what readers sent in about them:

```sh
wrangler d1 execute DB --remote --file seed/remove-demo.sql
```

Seeding writes rows directly and skips the sync log, so seed before readers are connected.

Rows an editor makes on the site get random ids, which the seed never uses, so re-running the seed does not overwrite them. That covers bodies, seats, offices, office holdings, people and roles added on the site, seats added to a seeded body and holders added to a seeded office among them. The one exception is an address: if the seed adds a body, a question or a person whose address one made on the site already has, the seed replaces that row, or stops with a foreign key error if anything points at it. A person added on the site whom a data file later lists, such as a challenger who wins, is not matched to the seed's own row: under the same name the seed stops on the address, as above, and under another name it adds a second person. An editor's changes to rows the seed made are overwritten when that data set is seeded again, including a seeded body's name, description and next term, and a seeded office's holding an editor has ended or given a source; the seeded holding comes back as the data file has it, beside any holder added on the site. A chamber renamed in a seeded body goes back to its old name on the seed's own seats, questions and offices, while seats added on the site keep the new one; renaming either to the other's name on the body's page puts them back together. The asks file sets Congress's next term only when it has none, so replaying it alone keeps one an editor set. What an editor adds to a seeded question, such as another person an ask is put to, is kept.

`pnpm seed:build` also writes one file per data set (`seed/out/us-congress.sql`, `us-congress-asks.sql`, `us-states.sql`, `halifax.sql`, `karnataka.sql`). Seeding replaces rows, so to add a data set to a database editors have been working in, run only its file:

```sh
pnpm seed:build && wrangler d1 execute DB --remote --file seed/out/us-states.sql
```

## Deploy

Production deploys from git. Cloudflare Workers Builds watches the `main` branch of this repo, runs the Vite build, and deploys the Worker. Every other branch gets a [Preview](https://developers.cloudflare.com/workers/previews/) from `wrangler preview`.

Every build applies the database migrations in `migrations/` before it deploys. A build for `main` applies them to the production database, then deploys. A build for any other branch applies that branch's migrations to the database Previews share, then makes its Preview. Nobody runs a migration by hand. Seeding is never automatic.

This is set in the Cloudflare dashboard, under the Worker's Settings > Builds:

- the deploy command is `pnpm run deploy:ci`;
- the preview command is `pnpm run preview:ci`;
- the build's API token has the D1 Edit permission. The token Cloudflare generates for builds does not include it.

`pnpm db:migrate:remote` and `pnpm db:migrate:preview` do the same by hand, for a deployment whose builds are not set up this way.

One-time setup, from a machine with `wrangler login`:

```sh
wrangler d1 create sporelight          # put the id in wrangler.jsonc
wrangler d1 migrations apply DB --remote
pnpm seed:build && wrangler d1 execute DB --remote --file seed/out/seed.sql
wrangler secret put BETTER_AUTH_SECRET  # a long random string; see Reader sign-in
wrangler secret put ARCHIVE_ORG_KEY   # optional; see Archiving sources
wrangler secret put FIRST_EDITOR_EMAIL  # optional; only this address can become the first editor at /setup
```

`/about` explains the method and says who runs the site, how to contact them and what they promise about people's data. Those statements are in `src/lib/operator.ts`: replace them with your own before you deploy.

Then connect the repo in the Cloudflare dashboard and push to `main`. Secrets persist across deploys. Once it is deployed, open `/setup` to make the first editor.

### Reader sign-in

Codes are sent with Cloudflare Email Service, which needs the Workers Paid plan and a domain on Cloudflare DNS. A `workers.dev` address cannot send mail.

1. In the dashboard, under Compute > Email Service > Email Sending, onboard the sending domain. Codes are sent from `mail.emju.in`. The DNS records it needs are added for you.
2. `EMAIL_FROM` in `wrangler.jsonc`, at the top level and in the `previews` block, is the address codes come from, `auth@mail.emju.in`. While it is empty, no code is sent and the Worker logs why.
3. `AUTH_HOSTS` lists the hosts sign-in answers on, comma separated, with `*` as a wildcard. Production is served on `sporelight.emju.in` and Previews on `*.sporelight.emju.in`, a custom domain set up in the dashboard with Previews enabled. Sign-in on any other host, including the `workers.dev` addresses, is refused.
4. Store `BETTER_AUTH_SECRET`, which signs the session cookies, for production and Previews. `openssl rand -base64 32` makes one.

Better Auth's tables are the `auth_` tables in `migrations/0014_reader_identity.sql`, `0020_agents.sql` and `0023_editor_roles.sql`, written by its migration generator. When an upgrade changes them, add a migration with what it generates for SQLite.

### Previews

A Preview takes only the bindings in the `previews` block of `wrangler.jsonc`. All Previews share one database, `sporelight-preview`, so nothing posted or approved on a preview URL reaches production. Each Preview gets its own sync room.

Because the database is shared, a migration on one branch reaches every Preview as soon as that branch is pushed. Set the preview database up once:

```sh
pnpm db:migrate:preview
pnpm db:seed:preview
wrangler preview base-config secret put BETTER_AUTH_SECRET
```

Without `BETTER_AUTH_SECRET` a Preview still runs, but nobody can sign in. The preview database needs its own first editor, made at `/setup` on any Preview. Cron Triggers only fire in production, so the news search runs on a Preview only when an editor starts it.

The news search and the article reader route through the AI Gateway named `sporelight` (the `AI_GATEWAY` var), which has to be created in the dashboard. Searches pay from AI Gateway credits, or from an Exa key stored on that gateway.

## News search

Once a day (14:17 UTC) the Worker runs four searches for each question marked as in the news. A result is followed up when its title or excerpt names one to three people on that body's roster. A person is named by a first and last name (from their name, sort name or one of their other names, with initials read alike however they are spaced), by a title directly before a last name nobody else on the roster has, or, for someone known by one name, by that name with a capital letter. For an ask, the roster is the people it is put to, by name or through an office.

The daily run is skipped while the queue is unattended: when leads it queued earlier are still waiting and no editor has reviewed one in the last day. The next run after a review goes ahead. "Search the news now" in `/news/review` always runs.

Each run, scheduled or started by an editor, is recorded in the table `news_runs`: when it started, who started it, and whether it was skipped (with how many leads were waiting and when one was last reviewed), searched (with its report), stopped (it searched but its report carries an error, such as a failed search or model call), or failed (it threw, with the error). Like `article_reads`, it is a plain table and is not synced to browsers. Editors read it at `/news/runs`, or with:

```sh
wrangler d1 execute DB --remote --command "SELECT started_at, started_by, outcome, detail FROM news_runs ORDER BY started_at DESC LIMIT 5"
```

### Reading the article

For each result followed up, the Worker:

1. Fetches the page (10 second timeout, 3 MB at most) and turns it into plain text with Workers AI [Markdown Conversion](https://developers.cloudflare.com/workers-ai/features/markdown-conversion/) (`env.AI.toMarkdown`, text output). HTML, PDF and plain text are read. The page's title, description and image lines that the conversion puts first are left out, since the description is the site's own blurb rather than the article, and a PDF is converted without its metadata. The text is cut at 60,000 characters.
2. Sends the text to `@cf/deepseek-ai/deepseek-v4.1-flash-1017` on Workers AI, with reasoning off and JSON output in a fixed schema. The model is told the question as it is asked, its open sub-questions, the open questions linked to it in the same body (smaller steps and related issues), and which of them are put to each person named, by the same rules the question pages use. It returns each act it finds: who, on which question, the kind, the words, the date, whether it is aligned with the question as it is asked or against it, how much it counts, and a reason for the editor. The two answers are never named support and oppose, which on a question asked with "oppose" would point the wrong way. It also lists the people it was asked about whom the article names without recording an act.
3. Keeps an act only if its words appear in the fetched text (ignoring case, whitespace, and the style of quote marks and dashes), its person is one the article was read for, and its question is one put to that person. It keeps one act per person and question, and at most eight from one article. For each it keeps the passage the words sit in (the paragraph, or the sentences around the words in a long one, up to 600 characters) and up to 700 characters of the paragraphs either side.
4. Queues the article as one proposal from origin `model`, with one item per act, already filled in. The passage is stored on the item and is public. The text either side of it, the model's reason, the model's id and the people only named are stored where only editors receive them.

An article the model reads and finds nothing in queues nothing. If the page cannot be fetched (many news sites turn away bots), has almost no text, or the model fails or answers out of shape, the result is queued as before: a lead with the search excerpt and no reading, with the reason as a code on the proposal (`unread`) and in full in a note.

Each article is read once per question. The table `article_reads` records the URL, question, time, outcome and model, and a result already in it, or already proposed from on that question, is skipped without fetching. It is a plain table and is not synced to browsers.

The model id is `MODEL` in `worker/reader.ts`. The search and the model both go through the AI Gateway named in `AI_GATEWAY` (`wrangler.jsonc`), so their cost shows on that gateway.

### Calls per run

A run reads at most 15 articles (`MAX_READS_PER_RUN` in `worker/news.ts`); results beyond that are left for the next run, which finds them again if the search still returns them. A model call that fails (a spending limit on the gateway, a rate limit, an outage) also ends reading for the run: that result falls back to its excerpt lead and the rest wait. With two questions in the news, one run spends at most:

| Call | Count | Counts against |
| --- | --- | --- |
| Web searches | 4 per question, so 8 | Cloudflare services |
| Article fetches | 15, plus redirects | outside requests (50 a run on Workers Free) |
| Markdown conversions | 15 | Cloudflare services |
| Model calls | 15 | Cloudflare services |
| D1 queries | about 10 per result looked at | Cloudflare services |

A model call sends up to about 15,000 tokens of article and gets back a few hundred. At $0.30 per million input tokens and $1.20 per million output tokens that is under half a cent per article, and under 10 cents for a full run, which is once a day. Spending limits set on the gateway cap this; a run that hits one stops reading, as above. The model needs the Workers Paid plan or prepaid AI Gateway credits. It allows 20 requests a minute on standard billing, which a run of 15 reads one at a time stays under.

### Searching past coverage

The scheduled search takes only questions that are open or close later, and words its searches with the month it runs in. An editor can search an earlier stretch of time for one question, open or closed, from "Search past coverage" on the question's edit page (`/q/<slug>/past`). The page is not in the navigation. The editor gives the words to search for, a first and a last day, and optionally a site.

The Web Search API takes a query, a provider and a limit, and no dates. So the range goes into the query: one search for each month of the range, with the month and year after the editor's words, and at most 12 months in a run. A month that has not begun is not searched. Results are not filtered by date: an article from outside the range that names someone on the roster is read like the rest, and each act's own date places it on the record. With a site, its host name is added to each search, and only results on that host or its subdomains are read.

Results go through the same steps as the scheduled search's: the roster match, the fetch, the model, the check that each quote is in the article, and the review queue, with the page's own publish date on the source. Reading differs in two ways, because the article may be from before a question closed or a person left: the model is also given sub-questions and linked questions that have closed (not archived ones), and a seat or an office counts whenever it was held. Evidence is still taken only for someone the question is put to, and nothing is searched for an archived question.

A run reads at most 15 articles, like any other. Running the same search again carries on from there: an article already read for the question is skipped without fetching, and the run says how many results it left unread. A long stretch is therefore spread over runs twice over: as ranges of at most 12 months, and by repeating a range until nothing is left to read. A run makes at most 12 searches, which with Exa is under 9 cents, plus its reads as counted above.

Each run is recorded in `news_runs` as started by an editor, and its plan, the first of its steps, holds what it searched for. `/news/runs` marks it "past coverage", and the question's page lists the searches made for it, each with a way to fill the form in again. What these runs queue counts as automated leads, so the daily run's check for an unattended queue counts it too. The same is `POST /api/editor/past-search` with `{ "question_id", "terms", "from", "to", "site" }` and an editor's session.

### Trying the reader on one page

Anyone signed in can run the reader on one URL without queueing anything: open "Try the article reader on one page" at the top of `/news/review`, paste a URL and pick a question. It fetches the page, reads it for everyone on that question's roster the page names (up to eight), and shows what would be queued, what was left out and why, or why the page could not be read. The same is available as `POST /api/read-article` with `{ "url": "...", "question_id": "..." }` and a session. A result is kept in `tool_runs` and given again to anyone who asks for the same page and question within a day, the same page and question is not read twice at once, and a member can ask five times a minute (`TOOL_LIMITER`). On a Preview this calls the real model and bills the account.

## Archiving sources

Web pages move and disappear, so each published source (one with at least one report) that has a URL gets a copy in the Internet Archive's Wayback Machine, and its address is stored in `sources.archive_url`. It shows as an "archived" link after the source on a person's page, in `/news`, in the Atom feed (once its five-minute cache runs out), and in the editor's review form.

### The scheduled pass

Every six hours (`47 */6 * * *`, a cron of its own, apart from the news search's) the Worker takes the five oldest published sources with a URL and no archived copy that are due (`MAX_ARCHIVE_SOURCES_PER_RUN` in `worker/archive.ts`). For each one it:

1. asks the [availability API](https://archive.org/help/wayback_api.php) for the capture closest to when we recorded the source, and stores it unless it was taken more than 30 days before then (an older capture may predate what the source says) or is a capture of a redirect (which may show wherever the page was sent);
2. otherwise, if the Worker has an archive.org key, asks [Save Page Now 2](https://docs.google.com/document/d/1Nsv52MvSjbLb2PCpHlat0gkzw0EvtSgpKHu4mk0MnrA) for a new capture and records the job.

The pass then waits 90 seconds and asks Save Page Now once how each of its jobs went. A finished capture is stored. A job still running is left for the next run, which asks Save Page Now about the job first, then looks the page up near the time the capture was asked for. The stored address is written through the Tracker room's `commit`, like a proposal, so every open browser gets it through the sync log. The pass runs whether or not the news search is skipping its runs, since it waits on no editor.

The table `archive_attempts` keeps one row per source the pass has worked on: the outcome, the time, failures in a row, when it is next due, and the Save Page Now job and error. It is a plain table and is not synced to browsers. A failed capture is tried again after 12 hours, then 24, 48, 96 and 192; after six failures in a row the pass stops trying. A page the archive says it cannot capture (not found, access denied, blocked, a login wall, an address that does not resolve) is given up on at once. A source that has no URL is never picked up, and an address already on a source, such as one an editor gave, is never replaced. A copy an editor removes is not looked for again by the pass, since it would find the same one; "Archive now" still works for that source.

If the availability API cannot be reached or answers 429 or a server error, or Save Page Now answers 429, refuses the key or says the account is at its limit, the run stops archiving and nothing is counted against the source it was on. Requests to the archive are spaced three seconds apart, since the availability API answered 429 to a few requests a second apart.

### Requests per run

Each source costs at most three outside requests: a lookup, a capture request and a status check. A run therefore makes at most 15, well under the Workers Free limit of 50, and since it has its own cron it never shares a run with the news search's article fetches. At five sources a run and four runs a day, a backlog of published sources clears at about 20 a day. The cap is kept low for Save Page Now, which allows 7 captures a minute and 30,000 a day per account, and 5 captures of one URL a day; with requests three seconds apart, five sources a run stays under the per-minute limit.

### What the owner has to set up

Without a key the pass only looks for captures that already exist; a source with none is marked `no_key` and looked at again a week later, or on the first run after a key is set. To have the pass ask for captures, create an archive.org account, get an S3 key pair at <https://archive.org/account/s3.php>, and store it as one secret in the form `accesskey:secret`:

```sh
wrangler secret put ARCHIVE_ORG_KEY
```

Previews take the secret with `wrangler preview base-config secret put ARCHIVE_ORG_KEY`, though Cron Triggers never fire there, so on a Preview only an editor's request archives anything. Locally it goes in `.dev.vars`.

### By hand

Under each source on a person's page and in the review form, anyone signed in sees "Archive now", which runs the same steps for that source at once and waits about half a minute for the capture before leaving it to the scheduled pass. A source with an archived copy is not asked about again, the same source is not asked about twice at once, and a member's request waits out any back-off and counts toward the same five a minute as the reader. An editor's request ignores the back-off. The same is `POST /api/archive` with `{ "source_id": "..." }` and a session. An editor can also give the address of a copy kept anywhere, such as archive.today, which is saved on the source like any other edit.

### Documents with no public address

A press release that arrived only by email has no URL for the Wayback Machine to fetch, so the pass leaves it alone; such a source shows with its title and no link. `sources.stored_copy` is reserved for the address of a copy we keep ourselves, which is not built yet.
