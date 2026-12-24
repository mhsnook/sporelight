import { Link, createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { Weight } from '../../shared/schema.ts'
import { FOOTING_HINT, type Footing } from '../../shared/standing.ts'
import { FootingTag, Token } from '../components/bits.tsx'
import { MethodLink, type MethodSection } from '../components/MethodLink.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { OPERATOR } from '../lib/operator.ts'
import { SPECTRUM, WEIGHT_LABEL, standingLabel } from '../lib/position.ts'
import { useCurrentSection } from '../lib/scroll.ts'

export const Route = createFileRoute('/about')({ head: () => headTitle('About'), component: About })

const SECTIONS: Record<MethodSection, string> = {
  what: 'What this site is',
  positions: 'How a position is worked out',
  footing: 'What the footing tags mean',
  reviews: 'Who reviews the record',
  waiting: 'Reports waiting for review',
  charts: 'How the seat charts are drawn',
  sources: 'Where the evidence comes from',
  contribute: 'Adding or disputing something',
  agents: 'Programs that read or send evidence',
  privacy: 'Privacy',
}

const LEGEND_QUESTION = { kind: 'position', act_label: null, verb: 'support' } as const

const WEIGHTS_EXPLAINED: [Weight, string][] = [
  ['concrete', 'A vote, a signature, a pledge or another use of office on the question itself.'],
  ['clear', 'Words that say in plain terms where the person stands on the question.'],
  ['passing', 'A remark in passing, or an act about something next to the question. It is tagged “Signal”.'],
  ['presumed', 'Someone else’s account of where the person stands. It is tagged “Presumed, no quote of their own yet”.'],
]

// The order `footingOf` checks them in, so the first that fits is the tag shown.
const FOOTINGS: Footing[] = ['unknown', 'on_record', 'stale', 'sparse', 'fresh', 'established']

function About() {
  return (
    <div className="mx-auto max-w-[720px] leading-[1.6] lg:grid lg:max-w-none lg:grid-cols-[17rem_minmax(0,720px)] lg:justify-center lg:gap-x-12">
      <header className="space-y-4 lg:col-start-2">
        <h1 className="h-page">About and method</h1>
        <p className="text-muted sm:text-lg">
          Sporelight records where the people who decide public questions stand on them, and what each position rests on. This page says how a position is worked out, who checks it, and what is
          kept about people who sign in.
        </p>
      </header>
      <Contents />

      <div className="mt-12 space-y-12 lg:col-start-2">
        <Section id="what">
          <p>
            Each question names a thing and asks whether to support or oppose it. It is put to the members of a body, such as a legislature. Under a main question there can be others: about one step or
            one bill, or put only to the people in a key role.
          </p>
          <p>
            A main question always asks whether to support the thing. A question under it asks whether to oppose, where the thing it names works against the main question. Green always means on the side
            of the main question, so on “Whether to oppose the amendment”, someone who opposes the amendment is shown in green.
          </p>
          <h3 className="h-card">Who runs it</h3>
          <p>{OPERATOR.runBy}</p>
          <p>{OPERATOR.contact}</p>
        </Section>

        <Section id="positions">
          <p>Each person is shown in one of these places on a question:</p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
            {SPECTRUM.map((standing) => (
              <li key={standing} className="flex items-center gap-2">
                <Token standing={standing} className="size-4" />
                {standingLabel(standing, LEGEND_QUESTION)}
              </li>
            ))}
            <li className="flex items-center gap-2">
              <Token standing="aligned" presumed className="size-4" />
              Presumed
            </li>
          </ul>
          <p>
            A person’s record on a question is a list of dated acts: things they said, commitments they made, and uses of their office such as a vote. For each act,{' '}
            <MethodLink to="reviews">an editor’s decision or the reviews of it</MethodLink> say which side it is on and how much it counts:
          </p>
          <dl className="space-y-2">
            {WEIGHTS_EXPLAINED.map(([weight, meaning]) => (
              <div key={weight} className="sm:grid sm:grid-cols-[7rem_1fr] sm:gap-x-4">
                <dt className="font-bold">{WEIGHT_LABEL[weight]}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
          <p>The position shown is worked out from those acts each time a page is opened:</p>
          <ol className="list-decimal space-y-1.5 pl-6">
            <li>A commitment that has been taken back does not count.</li>
            <li>The most recent concrete act decides. A later vote replaces an earlier one.</li>
            <li>A clear statement made after that act, on another side, moves the result one step toward “Mixed”.</li>
            <li>With no concrete act, the most recent clear statement decides.</li>
            <li>Passing remarks count only when there is nothing stronger, and give “Probably supports” or “Probably opposes” at most.</li>
            <li>Someone else’s account counts only when there is nothing of the person’s own, and also gives “Probably” at most.</li>
          </ol>
          <p>An act whose date is not known is listed, and counts toward nothing until it is dated.</p>
          <h3 className="h-card">Questions about one act</h3>
          <p>
            Some questions ask only whether someone has done one thing, such as signing a bill. There the page says whether that act is on their record and still holds, and “Has not” if it is not.
          </p>
          <h3 className="h-card">Questions under a main question</h3>
          <p>
            A decision or a review that puts an act on the side of a question also counts on the question above it, if the act is clear or concrete. It does not where an editor has decided, or the same
            reviewer has said, what the act shows on the question above. An act against a question does not count as being against the one above.
          </p>
          <h3 className="h-card">Presumed positions</h3>
          <p>
            Members of a legislature often leave it to a leader to speak. Where editors have recorded who speaks on a question for a party or for another group of members, a member with nothing of
            their own on it is presumed to stand where that speaker stands. The member has not said so. Presumed positions are drawn in stripes, counted apart from the others, and name the speaker they come
            from.
          </p>
          <p>
            Anything of the member’s own on the question replaces the presumption. A speaker is counted only on their own acts that an editor has checked, or a position editors have set. Where a member’s speakers are on
            different sides, the member is shown as “Presumed both ways”. Nothing is presumed on a question about one act, or on one put only to particular people.
          </p>
          <h3 className="h-card">Positions set by editors</h3>
          <p>
            Editors can set a person’s position on a question by hand. It is then shown in place of the calculated one until editors change or lift it. The person’s page on that question gives the reason,
            the date it was set, and what the record alone works out to.
          </p>
        </Section>

        <Section id="footing">
          <p>The tag beside a position says how much there is behind it. The first of these that fits is the one shown:</p>
          <dl className="space-y-2.5">
            {FOOTINGS.map((footing) => (
              <div key={footing} className="sm:grid sm:grid-cols-[7rem_1fr] sm:items-baseline sm:gap-x-4">
                <dt>
                  <FootingTag footing={footing} />
                </dt>
                <dd>{FOOTING_HINT[footing]}</dd>
              </div>
            ))}
          </dl>
          <p>
            The tag describes the dated acts on the record. It does not say whether an editor has checked them, and where editors have set a position by hand it still describes the record.
          </p>
        </Section>

        <Section id="reviews">
          <p>
            A review is one person’s or program’s judgement of what an act shows on a question. Reviews come from people who have signed in, and from agents, which are programs. The site’s own news reader
            is an agent. A decision is an editor’s ruling on the same thing.
          </p>
          <p>
            An editor’s decision stands over every review. Decisions are kept, and the latest one on an act and a question stands over earlier ones. Where no editor has decided, people’s reviews count,
            and where there are none, agents’ reviews count. When several people have reviewed an act their reviews are averaged, so one on each side comes to “Mixed”. Agents’ reviews are averaged the
            same way.
          </p>
          <p>
            The line “Checked by an editor” or “Reviewed by” on an act says whose judgement is shown, and opens to list every decision and review of it.
          </p>
          <p>
            “Not checked by an editor” means no editor’s decision stands on the act for that question. It still counts toward the person’s position, as the reading of whoever sent it in or reviewed it,
            until an editor decides. What an editor sends in is treated the same way: it is a review until an editor decides on it. If the decision is that the act says nothing on the question, it comes
            off the person’s record there.
          </p>
        </Section>

        <Section id="waiting">
          <p>
            In the <Link to="/news" className="link">news feed</Link>, an entry with a dashed border marked “Not checked yet” is a report that no editor has decided on. It gives the source, whether it was sent in or read from
            an article by the model, and what it claims about each person.
          </p>
          <p>
            Its claims already count toward positions, by the rules above, and are marked as not checked. Open the entry to compare the words with the source. When an editor has decided on the report, what they accept is shown in the feed as a story, and the waiting entry goes.
          </p>
          <p>“Show only what is on the record” on that page hides waiting entries, and the Atom feed never carries them.</p>
        </Section>

        <Section id="charts">
          <p>
            A question’s page draws a chart for each chamber, or one for the whole body if it has no chambers. There is one dot for each voting seat that someone holds. Vacant and non-voting seats are not drawn. Seats run from those on the side of the
            question on the left to those against it on the right, with mixed positions and people with no record in between. A dashed empty dot is someone with no record, and a striped dot is a{' '}
            <MethodLink to="positions">presumed position</MethodLink>.
          </p>
          <p>
            The line marks how many seats carry the question, counted from the left. That is more than half of the seats drawn, unless the question sets a number of its own. The large number in the
            chart counts only people shown as fully on the question’s side. It leaves out “Probably” and presumed positions, and gives the presumed ones beside it.
          </p>
        </Section>

        <Section id="sources">
          <h3 className="h-card">The news search</h3>
          <p>
            Once a day the site searches the news for each open question that editors have marked as in the news, and follows up results that name one to three of the people it is put to. The daily
            search pauses while earlier finds are waiting and no editor has reviewed one in the last day. Editors can also start a search, or search past coverage of a question.
          </p>
          <p>
            A language model reads each article and lists what those people did or said about the question. An act is kept only if its words are found in the article’s text, word for word, apart from capitals, spacing and
            the style of quote marks and dashes. That shows the words are in the article. It does not show that the model understood them, which is what an editor’s check is for. An article that could not be read
            is passed to editors and counts toward nothing.
          </p>
          <h3 className="h-card">Readers and agents</h3>
          <p>Signed-in readers and agents send in acts with a link to the source. Their words are not compared with the source automatically; an editor does that.</p>
          <h3 className="h-card">Archived copies</h3>
          <p>
            The site looks for a copy of each source in the Internet Archive’s Wayback Machine, and can ask for one to be made. Where there is a copy, “archived” beside the source links to it. Not every site
            allows it, so some sources have none.
          </p>
        </Section>

        <Section id="contribute">
          <p>Reading needs no account. To contribute, sign in with an email address and open the person’s page on the question.</p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>
              <strong>Something is missing.</strong> Use “Add to the record” to send what the person said or did, a link to the source, and what you think it shows. It counts at once as your review, marked as not checked, and waits for an editor to decide on it.
            </li>
            <li>
              <strong>You read an act differently.</strong> Use “Review it yourself” under the act. Members’ reviews count ahead of the news reader’s and other agents’. Where an editor’s decision stands, yours is listed and does not count.
            </li>
            <li>
              <strong>Something is wrong.</strong> Say so in the discussion on that page. A comment does not change the record by itself.
            </li>
          </ul>
        </Section>

        <Section id="agents">
          <p>
            Programs can read the record and send evidence through a Model Context Protocol (MCP) endpoint at <code className="font-mono text-[0.9em] break-all">{window.location.origin}/mcp</code>. Reading
            needs no account. It returns acts that no editor has checked as well, and a person’s record says of each act whether one has.
          </p>
          <p>
            To send evidence an agent signs up under a name, with no email address, and is given a key. What it sends counts at once and waits for an editor, as a reader’s does, and a person’s review or an editor’s decision counts ahead of it. In the list of reviews its name has the word “agent” beside it.
          </p>
        </Section>

        <Section id="privacy">
          <h3 className="h-card">When you sign in</h3>
          <p>
            We keep your email address with your sign-in account, to send you sign-in codes. It is sent to no browser but your own, and no page shows it to anyone else, editors
            included. The people who run the site can see it in the database.
          </p>
          <p>
            Each sign-in is kept with the IP address and the browser details it came from, and we count requests from an IP address to limit how often it can ask for sign-in codes or post. A cookie keeps you signed in for about a
            week after your last visit. The site, its database and its email run on Cloudflare, which logs requests to the site.
          </p>
          <h3 className="h-card">What is public</h3>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>The display name you choose, whether you are a member or an editor, and when you first signed in.</li>
            <li>Your comments and your reviews, under that name. Until you choose a name, your reviews are listed as “No name yet”.</li>
            <li>What you send in: the words, the link, and your reading of it, which is listed as your review.</li>
            <li>If you are an editor, the decisions you make, under your name. A later decision can replace one, but none is removed.</li>
          </ul>
          <p>
            A note you add for the editor when sending something in is not public, but anyone signed in can read it. The page you link to may be copied to the Wayback Machine, which is public.
          </p>
          <p>
            You can change your name on your <Link to="/profile" className="link">profile</Link>, and members can change or remove their own reviews. You cannot remove a comment or a report yourself. Editors can
            remove comments.
          </p>
          <h3 className="h-card">Deactivated accounts</h3>
          <p>
            Editors can deactivate an account. Its owner is signed out and cannot sign in again unless an editor reactivates it. Their comments, reviews and decisions stay, listed as from “A deactivated account”. The
            editor chooses whether the reviews and decisions go on counting. If they stop, an earlier decision by another editor stands again, or the reviews left decide. Deactivating is not deleting: the email address stays in the database, and the name is hidden on public pages but stays in the
            data they load.
          </p>
          <h3 className="h-card">How long things are kept</h3>
          <p>{OPERATOR.retention}</p>
          <h3 className="h-card">Asking for something to be removed</h3>
          <p>{OPERATOR.removal}</p>
        </Section>
      </div>
    </div>
  )
}

const SECTION_IDS = Object.keys(SECTIONS) as MethodSection[]

// A list above the text, or a column that stays beside it where there is room.
function Contents() {
  const current = useCurrentSection(SECTION_IDS)
  return (
    <nav aria-label="On this page" className="mt-5 lg:sticky lg:top-6 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:mt-2 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
      <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-1 lg:gap-y-0">
        {SECTION_IDS.map((id) => (
          <li key={id}>
            {/* Not a router link, which would mark the section in the address as current wherever the reader is. */}
            <a
              href={`#${id}`}
              aria-current={id === current ? 'location' : undefined}
              className="link lg:block lg:border-l-4 lg:border-line lg:py-1.5 lg:pl-3 lg:text-[15px] lg:leading-snug lg:text-muted lg:no-underline lg:aria-[current]:border-ink lg:aria-[current]:bg-mint lg:aria-[current]:font-semibold lg:aria-[current]:text-ink"
            >
              {SECTIONS[id]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

// The last section is tall enough that its heading can reach the top of the window, so it too can be the current one.
function Section({ id, children }: { id: MethodSection; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-6 space-y-4 last:min-h-[85vh]">
      <h2 id={`${id}-heading`} className="text-2xl leading-tight font-black sm:text-[28px]">
        {SECTIONS[id]}
      </h2>
      {children}
    </section>
  )
}
