import { Link, createFileRoute } from '@tanstack/react-router'
import { useMemo, type ReactNode } from 'react'
import { SOURCE_URL } from '../../shared/instance.ts'
import { ContactMaintainers } from '../components/ContactMaintainers.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { readInstance } from '../lib/instance.ts'
import { useCurrentSection } from '../lib/scroll.ts'

// Read before the page shows, so a link to a section lands on it and nothing above it appears later.
export const Route = createFileRoute('/about')({ component: About, head: () => headTitle('About'), loader: readInstance, preloadStaleTime: 0 })

const SECTIONS = {
  what: 'What is this site?',
  sources: 'Where the evidence comes from',
  positions: 'How to calculate a position',
  contribute: 'Adding or disputing something',
  services: 'Other services used',
  privacy: 'Privacy',
}
type SectionId = keyof typeof SECTIONS

function About() {
  const instance = Route.useLoaderData()
  const services = instance?.services ?? []
  const hasServices = services.length > 0
  const shown = useMemo(() => (Object.keys(SECTIONS) as SectionId[]).filter((id) => id !== 'services' || hasServices), [hasServices])
  const { host, origin } = window.location

  return (
    <div className="mx-auto max-w-[720px] leading-[1.6] lg:grid lg:max-w-none lg:grid-cols-[17rem_minmax(0,720px)] lg:justify-center lg:gap-x-12">
      <header className="space-y-4 lg:col-start-2">
        <h1 className="h-page">About and method</h1>
        <p className="text-muted sm:text-lg">
          Sporelight is a tool for following civic decision-making as it happens, either on your own, with an AI assistant, or with volunteers and trusted partner organisations. Set it up with the
          questions, bodies, and seats that matter to you, and then follow the news – review public statements and log what they mean – does this person support or oppose the measure? Are they sending
          mixed signals, or keeping quiet? Trust is shared with your team, and spread across the network you choose. Sporelight is open source and nearly free to run, built for civic education and
          research, for anyone who wants to understand civic governance in real-time.
        </p>
      </header>
      <Contents ids={shown} />

      <div className="mt-12 space-y-12 lg:col-start-2">
        <Section id="what">
          <p>
            <strong className="rounded-lg bg-mixed box-decoration-clone px-1.5 py-0.5 break-words">{host}</strong> is an instance of a tool called{' '}
            <a href={instance?.source_url ?? SOURCE_URL} target="_blank" rel="noreferrer" className="link">
              Sporelight
            </a>
            . Sporelight is open source software, with each instance being run independently by its own maintainers.{' '}
            {instance && (instance.contact ? 'If the maintainers have set up an incoming mailbox, you can find it here:' : 'The maintainers of this one have not set up an incoming mailbox.')}
          </p>
          {instance?.contact && (
            <ContactMaintainers
              topic="general"
              label="Contact the maintainers"
              title="Contact the maintainers"
              description="This goes by email to the people who run this site. If you are signed in, it says which account sent it."
              className="btn btn-lg btn-primary"
            />
          )}
        </Section>

        <Section id="sources">
          <p>
            A lot of it comes from the news. The site searches regularly for the questions that are marked as in the news, and a language model reads the articles it finds, looking for anything the people
            involved have said or done. The model has to quote the article, and the quote is checked against the article’s text. If the words aren’t there, it isn’t kept. The model can still get the
            meaning wrong, so editors compare what it found with the source.
          </p>
          <p>The rest is sent in by people who use the site, and by their AI assistants. Editors compare that with the source too.</p>
          <p>We also look for a copy of each source in the Internet Archive’s Wayback Machine, in case the original page disappears.</p>
        </Section>

        <Section id="positions">
          <p>We look at everything a person has said and done about a question, and some of it counts for more:</p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>Votes, signatures and formal pledges count most, and the latest one decides the position.</li>
            <li>If they have clearly come down on a different side since then, the position moves one step toward mixed.</li>
            <li>If they haven’t done anything like that, we go by the latest clear statement.</li>
            <li>Passing remarks, and other people’s accounts of what someone thinks, only count when there is nothing better. They get someone as far as “probably”.</li>
            <li>A pledge that has been taken back doesn’t count, and neither does anything we can’t put a date on.</li>
          </ul>
          <p>
            Backing a smaller step, like one bill, usually counts toward the bigger question behind it. Being against the step doesn’t count against the bigger question, since people can want the same
            thing and disagree about how to get there.
          </p>
          <p>Some members leave the talking to their party or group. If we know who speaks for it, we presume the member agrees, until there is something of their own to go on.</p>
          <p>
            People don’t always read a statement the same way. Whose reading counts is decided according to the trust settings of the server. Editors can also set a position themselves, and then their
            reason is shown on the person’s page.
          </p>
        </Section>

        <Section id="contribute">
          <p>
            You can read everything without an account. To add something, sign in with your email address, find the person’s page on the question, and choose “Add to the record”. You will need a link to
            where you saw it. It goes on the record straight away, and an editor checks it afterwards.
          </p>
          <p>If you think something has been read wrong, you can review it yourself on that same page, or bring it up in the discussion there. What has come in and is not checked yet is in the <Link to="/news/review" className="link">review queue</Link>, where anyone signed in can say what it shows. Comments don’t change anyone’s position by themselves.</p>
          <p>
            An AI assistant can help. Connect it to <code className="font-mono text-[0.9em] break-all">{origin}/mcp</code>, and it can read the record, or sign up for a key and send in what it finds. How
            much its word counts is up to the trust settings of the server.
          </p>
        </Section>

        {hasServices && (
          <Section id="services">
            <dl className="space-y-3">
              {services.map((service) => (
                <div key={service.id}>
                  <dt className="font-bold">{service.name}</dt>
                  <dd>
                    {service.purpose} {service.note}
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        )}

        <Section id="privacy">
          <h3 className="h-card">When you sign in</h3>
          <p>
            We keep your email address so we can send you sign-in codes. It is only visible to the staff who run the server’s database, not to the other users of the site, including editors.
          </p>
          <p>
            We also keep the IP address and browser details of each sign-in{instance ? `, and delete them after ${instance.retention.sign_in_details_days} days` : ''}. A cookie keeps you signed in.
          </p>
          <h3 className="h-card">What other people can see</h3>
          <p>
            Your display name, whether you are a member or an editor, your comments and reviews, and anything you send in. If you leave a note for the editor when you send something in, other people who
            are signed in can read it too.
          </p>
          <p>If an account is deactivated, what it posted stays on the site, shown as from “A deactivated account”. The name is no longer shown, but it isn’t erased.</p>
          <h3 className="h-card">Asking for something to be removed</h3>
          <p>
            You can change your name on your{' '}
            <Link to="/profile" className="link">
              profile
            </Link>
            , and members can change or remove their own reviews.{instance?.contact && ' For anything else, write to the maintainers and say what it is and where you saw it.'}
          </p>
          {instance?.contact && (
            <ContactMaintainers
              topic="removal"
              label="Ask for something to be removed"
              title="Ask for something to be removed"
              description="Say what it is and where you saw it. A link helps. This goes by email to the people who run this site. If you are signed in, it says which account sent it."
            />
          )}
        </Section>
      </div>
    </div>
  )
}

// A list above the text, or a column that stays beside it where there is room.
function Contents({ ids }: { ids: SectionId[] }) {
  const current = useCurrentSection(ids)
  return (
    <nav aria-label="On this page" className="mt-5 lg:sticky lg:top-6 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:mt-2 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
      <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-1 lg:gap-y-0">
        {ids.map((id) => (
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
function Section({ id, children }: { id: SectionId; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-6 space-y-4 last:min-h-[85vh]">
      <h2 id={`${id}-heading`} className="text-2xl leading-tight font-black sm:text-[28px]">
        {SECTIONS[id]}
      </h2>
      {children}
    </section>
  )
}
