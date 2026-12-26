import { Link, createFileRoute } from '@tanstack/react-router'
import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import { useMemo, useState, type FormEvent } from 'react'
import type { Body } from '../../shared/schema.ts'
import { db } from '../lib/db.ts'
import { bodyDependents } from '../lib/body-form.ts'
import { plural } from '../lib/position.ts'
import { nounOf } from '../lib/question-form.ts'
import { byLabel, holderNames } from '../lib/role-form.ts'
import { SEAT_LIMITS, chamberUse, renameChamber, renameProblems, type ChamberUse } from '../lib/seat-form.ts'
import { textField } from '../lib/form-input.ts'
import { useTracker } from '../lib/tracker.tsx'
import { NotFound, Syncing } from '../components/bits.tsx'
import { BodyForm } from '../components/BodyForm.tsx'
import { Blocs, Parties } from '../components/GroupForm.tsx'
import { OfficeList } from '../components/OfficeForm.tsx'
import { PartyColors } from '../components/PartyColors.tsx'
import { SubQuestionGroup } from '../components/SubQuestionGroup.tsx'
import { Columns, Field, Problems, Section, notSaved, useSave } from '../components/form.tsx'
import { PageTitle } from '../components/PageTitle.tsx'
import { SearchInput } from '../components/SearchInput.tsx'

// Enough to find a seat by its label; the search narrows the rest.
const SHOWN = 50

export const Route = createFileRoute('/_editor/editors/bodies/$slug/')({
  component: EditBody,
  validateSearch: (s: Record<string, unknown>): { q?: string } => ({ q: typeof s.q === 'string' && s.q ? s.q : undefined }),
})

function EditBody() {
  const { slug } = Route.useParams()
  const { tracker, isReady } = useTracker()
  if (!isReady) return <Syncing />
  const body = tracker.bodyBySlug.get(slug)
  if (!body) return <NotFound what="body" />

  return (
    <div className="space-y-6">
      <PageTitle>{body.name}</PageTitle>
      <div className="space-y-2">
        <Link to="/editors/bodies" className="link text-sm">
          ← Rosters
        </Link>
        <h1 className="h-page">{body.name}</h1>
        {body.is_demo && <p className="text-muted">Demo data, not real.</p>}
      </div>
      <Columns
        side={
          <>
            <Seats body={body} />
            <Offices body={body} />
            <Parties body={body} />
            <PartyColors body={body} />
            <Blocs body={body} />
            <Questions body={body} />
          </>
        }
      >
        <BodyForm key={body.id} editing={body} />
        <Chambers body={body} />
      </Columns>
      <DeleteBody body={body} />
    </div>
  )
}

function Chambers({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const save = useSave()
  const putHere = tracker.questions.filter((q) => tracker.appliesIn(q, body.id))
  const chambers = chamberUse(body.id, tracker, putHere)
  if (chambers.length === 0) return null

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const from = textField(f, 'from')
    const to = textField(f, 'to')
    if (!save.check(renameProblems(from, to, chambers.map((c) => c.name)))) return
    if (chambers.some((c) => c.name === to) && !window.confirm(`${body.name} already has a chamber called ${to}. Put the seats of ${from} in it? The two cannot be told apart afterwards.`)) return
    save.save(renameChamber(body.id, from, to, tracker), () => form.reset())
  }

  const uses = (c: ChamberUse) =>
    [plural(c.seats, 'seat', 'seats'), c.questions > 0 && plural(c.questions, 'question', 'questions'), c.offices > 0 && plural(c.offices, 'office', 'offices')].filter(Boolean).join(', ')

  return (
    <Section id="chambers" title="Chambers" hint="A chamber is a name on each seat. Questions and offices can be narrowed to one by the same name.">
      <ul className="divide-y divide-line border-y border-line">
        {chambers.map((c) => (
          <li key={c.name} className="py-2 text-sm">
            <span className="font-medium">{c.name}</span>
            <span className="text-muted"> · {uses(c)}</span>
            {c.fromElsewhere > 0 && (
              <span className="block text-xs text-muted">
                {c.fromElsewhere === 1
                  ? `A question put to this body from another names a chamber ${c.name} too. Renaming leaves it as it is.`
                  : `${c.fromElsewhere} questions put to this body from others name a chamber ${c.name} too. Renaming leaves them as they are.`}
              </span>
            )}
            {c.sharedOut > 0 && (
              <span className="block text-xs text-muted">
                {c.sharedOut === 1
                  ? 'A question listed here that names it is also put to other bodies. Renaming changes the chamber it is narrowed to there too.'
                  : `${c.sharedOut} questions listed here that name it are also put to other bodies. Renaming changes the chamber they are narrowed to there too.`}
              </span>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={onSubmit} noValidate aria-label="Rename a chamber" className="space-y-3">
        <Problems save={save} />
        <div className="grid gap-4 @md:grid-cols-2">
          <Field label="Chamber to rename" id="c-from">
            <select id="c-from" name="from" className="field" defaultValue={chambers[0].name}>
              {chambers.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="New name" id="c-to">
            <input id="c-to" name="to" maxLength={SEAT_LIMITS.chamber} autoComplete="off" className="field" />
          </Field>
        </div>
        <button className="btn" disabled={save.saving}>
          Rename the chamber
        </button>
      </form>
    </Section>
  )
}

function Seats({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const { q } = Route.useSearch()
  const navigate = Route.useNavigate()
  const seats = useMemo(
    () => [...(tracker.seatsByBody.get(body.id) ?? [])].sort((a, b) => (a.chamber ?? '').localeCompare(b.chamber ?? '') || byLabel(a.label, b.label)),
    [tracker, body.id],
  )
  const needle = q?.toLowerCase()
  const matching = needle ? seats.filter((s) => [s.label, s.region, s.chamber, holderNames(s, tracker)].join(' ').toLowerCase().includes(needle)) : seats

  return (
    <Section id="seats" title="Seats" hint="Who holds each seat is set on the seat's own page, or from the person's.">
      {seats.length === 0 ? (
        <p className="text-sm">No seats yet. A body with no seats has nobody to put a question to.</p>
      ) : (
        <>
          {(seats.length > SHOWN || q) && (
            <div>
              <label className="label" htmlFor="seat-search">
                Find a seat
              </label>
              <SearchInput
                id="seat-search"
                className="field"
                autoComplete="off"
                onText={(text) => navigate({ search: (prev) => ({ ...prev, q: text }), replace: true, resetScroll: false })}
              />
            </div>
          )}
          <p className="text-sm text-muted tabular-nums">
            {matching.length > SHOWN ? `The first ${SHOWN} of ${matching.length}` : plural(matching.length, 'seat', 'seats')}
          </p>
          <ul className="divide-y divide-line border-y border-line">
            {matching.slice(0, SHOWN).map((s) => {
              const held = holderNames(s, tracker)
              return (
                <li key={s.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <span>
                    <span className="font-medium">{s.label}</span>
                    {s.chamber && <span className="text-muted"> · {s.chamber}</span>}
                    {s.region && <span className="text-muted"> · {s.region}</span>}
                    {!s.is_voting && <span className="text-muted"> · non-voting</span>}
                    <span className="block text-xs text-muted">{held ? `Held by ${held}` : 'Vacant'}</span>
                  </span>
                  <Link to="/editors/seats/$seatId" params={{ seatId: s.id }} className="link shrink-0">
                    Edit <span className="sr-only">{s.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <Link to="/editors/bodies/$slug/seats/new" params={{ slug: body.slug }} className="btn btn-sm">
        Add seats
      </Link>
    </Section>
  )
}

function Offices({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const offices = tracker.offices.filter((o) => o.body_id === body.id).sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label))
  return (
    <Section id="offices" title="Offices" hint="Key roles in the body, such as a committee chair. An ask put to an office goes to whoever holds it on the day viewed.">
      <OfficeList offices={offices} />
      <Link to="/editors/offices/new" search={{ in: body.slug }} className="btn btn-sm">
        Add an office
      </Link>
    </Section>
  )
}

function Questions({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const questions = tracker.questionsIn(body.id)
  return (
    <Section id="questions" title="Questions" hint="The questions listed under this body or put to it. A question is put to a body when it is added or edited.">
      {questions.length === 0 ? (
        <p className="text-sm">None yet.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {questions.map((q) => (
            <QuestionItem key={q.id} question={q} body={body} />
          ))}
        </ul>
      )}
      <Link to="/questions/new" search={{ in: body.slug }} className="btn btn-sm">
        Add a question
      </Link>
    </Section>
  )
}

function QuestionItem({ question, body }: { question: FramedQuestion; body: Body }) {
  const { tracker } = useTracker()
  const under = tracker.subQuestionsOf(question.id).filter((q) => q.archived_at === null && tracker.appliesIn(q, body.id))
  return (
    <li className="py-2 text-sm">
      <div className="flex items-start justify-between gap-3">
        <span>
          {question.parent_id && <span className="tag mr-2">{nounOf(question, tracker.isAsk(question))}</span>}
          <Link to="/q/$slug" params={{ slug: question.slug }} search={{ body: body.slug }} className="link">
            {framedText(question)}
          </Link>
        </span>
        <Link to="/q/$slug/edit" params={{ slug: question.slug }} className="link shrink-0">
          Edit <span className="sr-only">{question.short_title}</span>
        </Link>
      </div>
      <SubQuestionGroup question={question} under={under} summaryClass="py-2">
        <ul className="divide-y divide-line border-t border-line pl-4">
          {under.map((q) => (
            <QuestionItem key={q.id} question={q} body={body} />
          ))}
        </ul>
      </SubQuestionGroup>
    </li>
  )
}

// A body can be removed only when nothing hangs from it, as for one entered by mistake.
function DeleteBody({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const navigate = Route.useNavigate()
  const [error, setError] = useState<string | null>(null)
  const dependents = bodyDependents(body, tracker)

  function remove() {
    if (!window.confirm(`Remove ${body.name}? It is gone from every page.`)) return
    setError(null)
    // Not optimistic: the body stays on this page until the server has deleted it.
    db.bodies.delete(body.id, { optimistic: false }).isPersisted.promise.then(
      () => navigate({ to: '/editors/bodies' }),
      (err: unknown) => setError(notSaved(err)),
    )
  }

  return (
    <Section id="delete-body" title="Removing">
      {dependents.length > 0 ? (
        <p className="text-sm">This body cannot be removed while it has {dependents.join(', ')}.</p>
      ) : (
        <>
          <p className="text-sm text-muted">Nothing hangs from this body, so it can be removed.</p>
          <button type="button" className="btn" onClick={remove}>
            Remove this body
          </button>
        </>
      )}
      {error && <p className="text-sm text-oppose">{error}</p>}
    </Section>
  )
}
