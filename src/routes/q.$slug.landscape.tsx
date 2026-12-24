import { Link, Navigate, createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'
import { framedText } from '../../shared/framing.ts'
import { NotFound, Syncing, FootingTag, StandingDot } from '../components/bits.tsx'
import { KeyMark, LandscapeChart, Reasons } from '../components/LandscapeChart.tsx'
import { PageTitle } from '../components/PageTitle.tsx'
import { BodySwitch, TermToggle } from '../components/QuestionHeader.tsx'
import { MOST_TIED, PLACE_LABEL, STEP_LABEL, keyPeopleOf, landscapeOf, tallyText, type FedBy, type LandscapeMember } from '../lib/landscape.ts'
import { SPECTRUM, plural, type Standing } from '../lib/position.ts'
import { useTracker, useViewedBody } from '../lib/tracker.tsx'

export const Route = createFileRoute('/q/$slug/landscape')({ component: LandscapePage })

function LandscapePage() {
  const { slug } = Route.useParams()
  const { tracker, isReady } = useTracker()
  const question = tracker.questionBySlug.get(slug)
  const main = question && tracker.rootOf(question)
  const { body, choices } = useViewedBody(main)
  const landscape = useMemo(() => (main && body ? landscapeOf(tracker, main, body.id) : undefined), [tracker, main, body])

  if (!isReady) return <Syncing />
  if (!main || !body || !landscape) return <NotFound what="question" />
  if (main !== question) return <Navigate to="/q/$slug/landscape" params={{ slug: main.slug }} replace />

  const { members, fedBy, moreMoved, unfilled } = landscape
  const keyPeople = keyPeopleOf(landscape)
  const steps = fedBy.filter((f) => f.isCounted).length - 1

  return (
    <div className="space-y-6">
      <PageTitle>{`Landscape: ${main.short_title}`}</PageTitle>
      <header className="space-y-3">
        <p className="tag">
          {body.name}
          {body.is_demo && ' · demo data, not real'}
        </p>
        <h1 className="h-section max-w-3xl">The landscape on {main.short_title}</h1>
        <p className="max-w-2xl text-muted">
          {steps > 0
            ? `Where each member comes out when “${framedText(main)}” and the ${plural(steps, 'question', 'questions')} under it are read together.`
            : `Nothing is listed under “${framedText(main)}” yet, so this shows that question alone.`}
        </p>
        <p className="text-sm">
          <Link to="/q/$slug" params={{ slug: main.slug }} className="link">
            ← {framedText(main)}
          </Link>
        </p>
        {choices.length > 1 && <BodySwitch body={body} choices={choices} home={main.body_id} />}
        <TermToggle body={body} />
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_1fr]">
        <figure className="card p-4 sm:p-5">
          <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 className="text-lg font-semibold">Every question and step together</h2>
            <p className="text-xs text-muted">
              {plural(members.length, 'member', 'members')}
              {unfilled > 0 && ` · ${unfilled} vacant or undecided, not drawn`}
            </p>
          </figcaption>
          {members.length === 0 ? (
            <p className="py-8 text-center text-muted">Nobody holds a seat here on this day.</p>
          ) : (
            <>
              <LandscapeChart title={`${body.name}, every question and step together`} members={members} />
              <div className="mt-1 flex justify-between text-sm font-semibold" aria-hidden="true">
                <span>← For</span>
                <span>Against →</span>
              </div>
            </>
          )}
          <ChartKey members={members} />
          <div className="mt-4 space-y-2 border-t-2 border-ink pt-3 text-sm">
            <p>
              <span className="font-semibold">How a place is worked out:</span> each question below that a member has a position on counts once, from for to against, and they are placed by the average.
            </p>
            <p className="text-muted">
              Being for a question means being on the side of “{framedText(main)}”. An act on a step that also counts toward the main question is counted on the step only. Not having signed or voted counts for nothing
              either way, and nobody is placed by what their party or bloc says. This is a tally and not a position anyone has stated.
            </p>
          </div>
        </figure>

        <section className="card p-4 sm:p-5 lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-labelledby="key-people">
          <h2 id="key-people" className="flex items-center gap-2 text-lg font-semibold">
            <KeyMark place="unknown" isKey />
            Key people
          </h2>
          {keyPeople.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Nobody stands out in the record yet.</p>
          ) : (
            <ul className="mt-2 divide-y-2 divide-dashed divide-line">
              {keyPeople.map((m) => (
                <KeyPersonItem key={m.row.incumbent.decider.id} member={m} />
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted">
            {moreMoved > 0 && `${plural(moreMoved, 'more person has', 'more people have')} moved or ${moreMoved === 1 ? 'is' : 'are'} on both sides. `}
            Picked by counting the record on these questions. A “most” or a “first” shared by more than {MOST_TIED} people is left out.
          </p>
        </section>

        <section className="card p-4 sm:p-5" aria-labelledby="fed-by">
          <h2 id="fed-by" className="text-lg font-semibold">
            What fed this
          </h2>
          <ul className="mt-2 divide-y-2 divide-dashed divide-line">
            {fedBy.filter((f) => f.isCounted).map((f) => (
              <FedByItem key={f.question.id} fed={f} />
            ))}
          </ul>
          {fedBy.some((f) => !f.isCounted) && (
            <>
              <h3 className="mt-4 font-semibold">Related, not counted</h3>
              <p className="text-xs text-muted">These are linked to the question, but which side of it they are on is not recorded.</p>
              <ul className="mt-1 divide-y-2 divide-dashed divide-line">
                {fedBy.filter((f) => !f.isCounted).map((f) => (
                  <FedByItem key={f.question.id} fed={f} />
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      {members.length > 0 && (
        <section aria-labelledby="everyone">
          <h2 id="everyone" className="mb-3 text-lg font-semibold">
            Everyone, by place
          </h2>
          <div className="space-y-2">
            {SPECTRUM.map((place) => (
              <PlaceList key={place} place={place} members={members.filter((m) => m.tally.place === place)} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function ChartKey({ members }: { members: LandscapeMember[] }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
      {SPECTRUM.map((place) => (
        <li key={place} className="flex items-center gap-1.5">
          <KeyMark place={place} />
          {PLACE_LABEL[place]} <span className="font-semibold tabular-nums">{members.filter((m) => m.tally.place === place).length}</span>
        </li>
      ))}
      {members.some((m) => m.isThin) && (
        <li className="flex items-center gap-1.5">
          <KeyMark place="aligned" isThin />
          Soft edge: rests on one item, or nothing recent
        </li>
      )}
      {members.some((m) => m.reasons.length > 0) && (
        <li className="flex items-center gap-1.5">
          <KeyMark place="unknown" isKey />
          Ringed: a key person
        </li>
      )}
    </ul>
  )
}

function KeyPersonItem({ member }: { member: LandscapeMember }) {
  const { decider } = member.row.incumbent
  return (
    <li className="py-2.5 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <Link to="/p/$slug" params={{ slug: decider.slug }} className="link inline-flex min-h-9 items-center font-semibold">
          {decider.name}
        </Link>
        <span className="flex items-center gap-1.5 text-xs font-semibold">
          <StandingDot standing={member.tally.place} />
          {PLACE_LABEL[member.tally.place]}
        </span>
      </div>
      <div className="text-sm">
        <Reasons member={member} />
      </div>
    </li>
  )
}

function FedByItem({ fed }: { fed: FedBy }) {
  return (
    <li className="py-2 text-sm">
      <span className="tag block text-[11px] text-muted">{STEP_LABEL[fed.kind]}</span>
      <Link to="/q/$slug" params={{ slug: fed.question.slug }} className="link font-medium">
        {framedText(fed.question)}
      </Link>
      <span className="block text-muted">
        {(fed.members > 0 || fed.carried === 0) && `${plural(fed.members, 'member has', 'members have')} a record on it.`}{' '}
        {fed.carried > 0 && `${plural(fed.carried, 'member is', 'members are')} here through a step only, and counted there.`}
      </span>
    </li>
  )
}

function PlaceList({ place, members }: { place: Standing; members: LandscapeMember[] }) {
  if (members.length === 0) return null
  const byName = [...members].sort((a, b) => a.row.incumbent.decider.sort_name.localeCompare(b.row.incumbent.decider.sort_name))
  return (
    <details className="rounded-xl border-2 border-ink bg-surface">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2 font-semibold">
        <StandingDot standing={place} />
        {PLACE_LABEL[place]}
        <span className="font-normal text-muted tabular-nums">{members.length}</span>
      </summary>
      <ul className="grid gap-x-6 border-t-2 border-ink px-4 py-2 sm:grid-cols-2 lg:grid-cols-3">
        {byName.map((m) => (
          <li key={m.row.seat.id} className="py-1.5 text-sm">
            <span className="flex flex-wrap items-center gap-x-2">
              <Link to="/p/$slug" params={{ slug: m.row.incumbent.decider.slug }} className="link font-medium">
                {m.row.incumbent.decider.name}
              </Link>
              {m.tally.known > 0 && <FootingTag footing={m.footing} />}
            </span>
            <span className="block text-xs text-muted">
              {m.row.seat.label}
              {m.tally.known > 0 && ` · ${tallyText(m.tally)}`}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
