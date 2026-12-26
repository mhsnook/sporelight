import { Link, useNavigate } from '@tanstack/react-router'
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { framedText } from '../../shared/framing.ts'
import type { Bloc, Body, GroupSpeaker } from '../../shared/schema.ts'
import { isUnderListed } from '../lib/build-tracker.ts'
import { textField } from '../lib/form-input.ts'
import { BLOC_LIMITS, blocEdits, blocProblems, blocQuestionChoices, blocRowsOf, findSitting, memberWrites, newBloc, newSpeaker, partiesIn, questionWrites, seatsText, sittingIn, speakerProblems, type Sitting, type SpokenGroup, type Ticks } from '../lib/group-form.ts'
import { plural } from '../lib/position.ts'
import type { Write } from '../lib/review-plan.ts'
import { commit } from '../lib/review.ts'
import { personChoices } from '../lib/role-form.ts'
import { useTracker } from '../lib/tracker.tsx'
import { Field, Problems, SaveBar, Section, notSaved, useSave } from './form.tsx'
import { PersonNameField } from './PersonForm.tsx'

function useSitting(bodyId: string): Sitting[] {
  const { tracker } = useTracker()
  return useMemo(() => sittingIn(bodyId, tracker), [tracker, bodyId])
}

function Speakers({ speakers, groupName }: { speakers: readonly GroupSpeaker[]; groupName: string }) {
  const { tracker } = useTracker()
  const [error, setError] = useState<string | null>(null)
  const nameOf = (s: GroupSpeaker) => tracker.deciderById.get(s.decider_id)?.name ?? 'Someone no longer on file'

  function remove(speaker: GroupSpeaker) {
    setError(null)
    commit([{ on: 'group_speakers', type: 'delete', id: speaker.id }]).catch((err: unknown) => setError(notSaved(err)))
  }

  return (
    <>
      {speakers.length === 0 ? (
        <p className="text-xs text-muted">Nobody speaks for them yet.</p>
      ) : (
        <ul>
          {speakers.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-3">
              <span>{nameOf(s)} speaks for them</span>
              <button type="button" className="link shrink-0" onClick={() => remove(s)}>
                Remove{' '}
                <span className="sr-only">
                  {nameOf(s)} as speaking for {groupName}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-oppose">{error}</p>}
    </>
  )
}

function AddSpeaker({ id, name, group, sitting, speakers, children }: { id: string; name: string; group: SpokenGroup; sitting: readonly Sitting[]; speakers: readonly GroupSpeaker[]; children?: ReactNode }) {
  const save = useSave()
  const choices = personChoices(sitting.map((s) => s.person))

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const nameField = e.currentTarget.elements.namedItem('speaker') as HTMLInputElement
    const typed = nameField.value.trim()
    const picked = choices.find((c) => c.text === typed)?.decider
    if (!save.check(speakerProblems(typed, picked, speakers)) || !picked) return
    // Only the name is cleared: resetting the form would show the first party while another is still chosen.
    save.save([{ on: 'group_speakers', type: 'insert', row: newSpeaker(group, picked.id) }], () => {
      nameField.value = ''
    })
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={`Say who speaks for ${name}`} className="space-y-3">
      <Problems save={save} />
      <div className={children ? 'grid gap-4 @md:grid-cols-2' : undefined}>
        {children}
        <PersonNameField id={id} name="speaker" label="Who speaks for them" choices={choices} />
      </div>
      <button className="btn" disabled={save.saving}>
        Add who speaks for {name}
      </button>
    </form>
  )
}

export function Parties({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const sitting = useSitting(body.id)
  const parties = partiesIn(body.id, sitting, tracker.groupSpeakers)
  const [chosen, setChosen] = useState('')
  const withMembers = parties.filter((p) => p.members.length > 0)
  const party = withMembers.find((p) => p.affiliation === chosen) ?? withMembers[0]

  return (
    <Section
      id="parties"
      title="Parties"
      hint="A party is everyone whose seat here has that affiliation. Where a member has nothing on file on a question, they are shown as presumed to stand where whoever speaks for their party stands."
    >
      {parties.length === 0 ? (
        <p className="text-sm">Nobody sitting here has a party.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {parties.map((p) => (
            <li key={p.affiliation} className="py-2 text-sm">
              <span className="font-medium">{p.affiliation}</span>
              <span className="text-muted"> · {plural(p.members.length, 'member', 'members')}</span>
              <Speakers speakers={p.speakers} groupName={p.affiliation} />
            </li>
          ))}
        </ul>
      )}
      {party && (
        <AddSpeaker id="g-party-speaker" name="the party" group={{ body, affiliation: party.affiliation }} sitting={party.members} speakers={party.speakers}>
          <Field label="Party" id="g-party">
            <select id="g-party" className="field" value={party.affiliation} onChange={(e) => setChosen(e.target.value)}>
              {withMembers.map((p) => (
                <option key={p.affiliation} value={p.affiliation}>
                  {p.affiliation}
                </option>
              ))}
            </select>
          </Field>
        </AddSpeaker>
      )}
    </Section>
  )
}

export function Blocs({ body }: { body: Body }) {
  const { tracker } = useTracker()
  const navigate = useNavigate()
  const save = useSave()
  const blocs = tracker.blocs.filter((b) => b.body_id === body.id).sort((a, b) => a.name.localeCompare(b.name))

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = textField(new FormData(e.currentTarget), 'name')
    if (!save.check(blocProblems(name, blocs))) return
    const made = newBloc(name, body.id)
    save.save([{ on: 'blocs', type: 'insert', row: made }], () => navigate({ to: '/editors/blocs/$blocId', params: { blocId: made.id } }))
  }

  const listed = blocs.map((bloc) => {
    const { members, speakers, questions } = blocRowsOf(bloc, tracker)
    return { bloc, memberCount: members.length, questionCount: questions.length, speakerNames: speakers.flatMap((s) => tracker.deciderById.get(s.decider_id)?.name ?? []).join(', ') }
  })

  return (
    <Section id="blocs" title="Blocs" hint="A bloc is a list of people you put together, such as the members for farming districts. Someone can be in several, and in a party too.">
      {blocs.length === 0 ? (
        <p className="text-sm">None yet.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {listed.map(({ bloc, memberCount, questionCount, speakerNames }) => (
            <li key={bloc.id} className="flex items-start justify-between gap-3 py-2 text-sm">
              <span>
                <span className="font-medium">{bloc.name}</span>
                <span className="text-muted">
                  {' '}
                  · {plural(memberCount, 'member', 'members')}
                  {questionCount > 0 && `, on ${plural(questionCount, 'question', 'questions')}`}
                </span>
                <span className="block text-xs text-muted">{speakerNames ? `Spoken for by ${speakerNames}` : 'Nobody speaks for them yet.'}</span>
              </span>
              <Link to="/editors/blocs/$blocId" params={{ blocId: bloc.id }} className="link shrink-0">
                Edit <span className="sr-only">{bloc.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onSubmit} noValidate aria-label="Add a bloc" className="space-y-3">
        <Problems save={save} />
        <Field label="Name of the new bloc" id="g-bloc">
          <input id="g-bloc" name="name" maxLength={BLOC_LIMITS.name} autoComplete="off" className="field" />
        </Field>
        <button className="btn" disabled={save.saving}>
          Add the bloc
        </button>
      </form>
    </Section>
  )
}

export function BlocName({ bloc }: { bloc: Bloc }) {
  const { tracker } = useTracker()
  const save = useSave()

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = textField(new FormData(e.currentTarget), 'name')
    const others = tracker.blocs.filter((b) => b.body_id === bloc.body_id && b.id !== bloc.id)
    if (!save.check(blocProblems(name, others))) return
    save.save(blocEdits(bloc, { name }))
  }

  return (
    <Section id="bloc-name" title="The bloc">
      <form onSubmit={onSubmit} onChange={save.edited} noValidate aria-label="Rename the bloc" className="space-y-3">
        <Problems save={save} />
        <Field label="Name" id="b-name" hint="As it is shown beside the person who speaks for it.">
          <input id="b-name" name="name" maxLength={BLOC_LIMITS.name} defaultValue={bloc.name} autoComplete="off" className="field" />
        </Field>
        <SaveBar save={save} label="Save the name" isEdit />
      </form>
    </Section>
  )
}

export function BlocSpeakers({ bloc }: { bloc: Bloc }) {
  const { tracker } = useTracker()
  const sitting = useSitting(bloc.body_id)
  const { speakers } = blocRowsOf(bloc, tracker)

  return (
    <Section id="bloc-speakers" title="Who speaks for it" hint="Where a member of the bloc has nothing on file on a question, they are shown as presumed to stand where this person stands. They need not be on the list themselves.">
      <div className="text-sm">
        <Speakers speakers={speakers} groupName={bloc.name} />
      </div>
      <AddSpeaker id="b-speaker" name="the bloc" group={{ bloc }} sitting={sitting} speakers={speakers} />
    </Section>
  )
}

function TickBox({ label, note, checked, disabled, onTick }: { label: string; note?: string; checked: boolean; disabled?: boolean; onTick: (wanted: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 py-2 text-sm has-disabled:cursor-default">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onTick(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-ink" />
      <span>
        <span className="font-medium">{label}</span>
        {note && <span className="block text-xs text-muted">{note}</span>}
      </span>
    </label>
  )
}

// A list of tick boxes that is saved in one go. `savedIds` are the ones ticked in the database.
function useTicks(savedIds: ReadonlySet<string>) {
  const save = useSave()
  const [ticks, setTicks] = useState<Ticks>(new Map())
  return {
    save,
    ticks,
    isTicked: (id: string) => ticks.get(id) ?? savedIds.has(id),
    tick(ids: readonly string[], wanted: boolean) {
      save.edited()
      setTicks((was) => new Map([...was, ...ids.map((id) => [id, wanted] as const)]))
    },
    saveTicks(writes: Write[]) {
      if (save.check([])) save.save(writes, () => setTicks(new Map()))
    },
  }
}

export function BlocQuestions({ bloc, body }: { bloc: Bloc; body: Body }) {
  const { tracker } = useTracker()
  const { questions: saved } = blocRowsOf(bloc, tracker)
  const savedIds = new Set(saved.map((l) => l.question_id))
  const { save, ticks, isTicked, tick, saveTicks } = useTicks(savedIds)

  const choices = blocQuestionChoices(body.id, tracker)
  const choiceIds = new Set(choices.map((q) => q.id))
  const noLongerListed = [...savedIds].flatMap((id) => (choiceIds.has(id) ? [] : (tracker.questionById.get(id) ?? [])))
  const shown = [...noLongerListed, ...choices]
  // One covered by the question above it keeps its tick, in case that one is unticked again, but is not saved as well.
  const coveredIds = new Set(choices.filter((q) => isUnderListed(q, isTicked)).map((q) => q.id))
  const tickedCount = shown.filter((q) => isTicked(q.id) && !coveredIds.has(q.id)).length
  const writes = questionWrites(bloc, saved, new Map([...ticks, ...[...coveredIds].map((id) => [id, false] as const)]))

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    saveTicks(writes)
  }

  return (
    <Section id="bloc-questions" title="What it speaks on" hint="Tick questions to limit the bloc to them. On any other question, nothing is presumed from who speaks for it.">
      <form onSubmit={onSubmit} noValidate aria-label="What the bloc speaks on" className="space-y-3">
        <Problems save={save} />
        <fieldset disabled={save.saving} className="space-y-3">
          <legend className="sr-only">Questions {bloc.name} speaks on</legend>
          <p className="text-sm text-muted">{tickedCount === 0 ? `None ticked, so it speaks on every question put to ${body.name}.` : `Limited to ${plural(tickedCount, 'question', 'questions')}.`}</p>
          {shown.length > 0 && (
            <ul className="max-h-112 divide-y divide-line overflow-y-auto border-y border-line">
              {shown.map((q) => {
                const isChoice = choiceIds.has(q.id)
                const isCovered = coveredIds.has(q.id)
                const note = isCovered ? 'Covered by the question above.' : isChoice ? undefined : `No longer listed for ${body.name}.`
                return (
                  <li key={q.id} className={isChoice && q.parent_id ? 'pl-6' : undefined}>
                    <TickBox label={framedText(q)} note={note} checked={isCovered || isTicked(q.id)} disabled={isCovered} onTick={(wanted) => tick([q.id], wanted)} />
                  </li>
                )
              })}
            </ul>
          )}
        </fieldset>
        {writes.length > 0 && !save.saving && <p className="text-sm text-muted">{plural(writes.length, 'change', 'changes')} not saved yet.</p>}
        <SaveBar save={save} label="Save what it speaks on" isEdit />
      </form>
    </Section>
  )
}

export function BlocMembers({ bloc }: { bloc: Bloc }) {
  const { tracker } = useTracker()
  const sitting = useSitting(bloc.body_id)
  const [typed, setTyped] = useState('')

  const { members } = blocRowsOf(bloc, tracker)
  const inBloc = new Set(members.map((m) => m.decider_id))
  const { save, ticks, isTicked, tick, saveTicks } = useTicks(inBloc)
  const sittingIds = new Set(sitting.map((s) => s.person.id))
  const noLongerSitting = [...inBloc].flatMap((id): Sitting[] => {
    const person = sittingIds.has(id) ? undefined : tracker.deciderById.get(id)
    return person ? [{ person, seats: [], affiliations: [] }] : []
  })
  const everyone = [...noLongerSitting, ...sitting]
  const shown = findSitting(everyone, typed)
  const writes = memberWrites(bloc, members, ticks)
  const tickAllShown = (wanted: boolean) => tick(shown.map((s) => s.person.id), wanted)

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    saveTicks(writes)
  }

  return (
    <Section id="bloc-members" title="Who is in it" hint="Everyone sitting in the body on the day viewed. Tick the members and save.">
      <Field label="Find people" id="b-find" hint="By name, party, seat or region.">
        <input id="b-find" type="search" className="field" value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
      </Field>
      <form onSubmit={onSubmit} noValidate aria-label="Who is in the bloc" className="space-y-3">
        <Problems save={save} />
        <fieldset disabled={save.saving} className="space-y-3">
          <legend className="sr-only">Members of {bloc.name}</legend>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <p className="text-muted tabular-nums">
              {everyone.filter((s) => isTicked(s.person.id)).length} ticked, {shown.length} of {everyone.length} shown
            </p>
            <button type="button" className="btn btn-sm" onClick={() => tickAllShown(true)}>
              Tick all shown
            </button>
            <button type="button" className="btn btn-sm" onClick={() => tickAllShown(false)}>
              Untick all shown
            </button>
          </div>
          {shown.length === 0 ? (
            <p className="text-sm">Nobody sitting here matches.</p>
          ) : (
            <ul className="max-h-112 divide-y divide-line overflow-y-auto border-y border-line">
              {shown.map((s) => (
                <li key={s.person.id}>
                  <TickBox
                    label={s.person.name}
                    note={seatsText(s) || 'Holds no seat here now, so nothing is presumed of them.'}
                    checked={isTicked(s.person.id)}
                    onTick={(wanted) => tick([s.person.id], wanted)}
                  />
                </li>
              ))}
            </ul>
          )}
        </fieldset>
        {writes.length > 0 && !save.saving && <p className="text-sm text-muted">{plural(writes.length, 'change', 'changes')} not saved yet.</p>}
        <SaveBar save={save} label="Save who is in it" isEdit />
      </form>
    </Section>
  )
}
