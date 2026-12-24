import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { framedText, verbUnder, type FramedQuestion, type Verb } from '../../shared/framing.ts'
import { inEffect, type Question } from '../../shared/schema.ts'
import { DIRECTION_HINT, LIMITS, TITLE_HINT, bodyOf, inputOf, midSentence, nounOf, newQuestionRows, questionEdits, questionInserts, questionProblems, readQuestionForm, type Placement, type QuestionInput, type QuestionLinks } from '../lib/question-form.ts'
import { rosterOptions } from '../lib/person-search.ts'
import { DID_IT, countPhrases } from '../lib/position.ts'
import { chambersIn } from '../lib/role-form.ts'
import { today, useTracker } from '../lib/tracker.tsx'
import { DayInput } from './DayInput.tsx'
import { Choice, Field, Problems, SaveBar, Section, useSave } from './form.tsx'
import { PersonPicker } from './PersonPicker.tsx'

export type QuestionFormProps =
  | { place: Placement; editing?: undefined; onSaved: (saved: Question) => void }
  | { place?: undefined; editing: { question: FramedQuestion; links: QuestionLinks }; onSaved?: undefined }

// Fields keep stable `name`s: `readQuestionForm` reads them from the FormData on submit.
export function QuestionForm(props: QuestionFormProps) {
  const { tracker } = useTracker()
  const { place, editing } = props
  const question = editing?.question ?? null
  const parent = place && (place.kind === 'measure' || place.kind === 'ask') ? place.parent : question?.parent_id ? tracker.questionById.get(question.parent_id) : undefined
  const isAsk = place ? place.kind === 'ask' : tracker.isAsk(question!)
  const noun = nounOf({ parent_id: parent?.id ?? null }, isAsk)
  const start: QuestionInput = place
    ? {
        ...inputOf(null),
        kind: place.kind === 'measure' ? 'formal_act' : 'position',
        chamber: place.kind === 'step' ? place.to.chamber : null,
        also_body_ids: place.kind === 'question' ? [] : tracker.questionBodies.filter((l) => l.question_id === (place.kind === 'step' ? place.to.id : place.parent.id)).map((l) => l.body_id),
      }
    : inputOf(question, editing!.links)

  const [bodyId, setBodyId] = useState(place ? bodyOf(place) : question!.body_id)
  const [kind, setKind] = useState(start.kind)
  const [againstParent, setAgainstParent] = useState(start.against_parent)
  const [people, setPeople] = useState(() => start.deciders.map((d) => ({ key: crypto.randomUUID(), ...d })))
  const save = useSave()
  const verb = verbUnder(parent?.verb, againstParent)

  const body = tracker.bodyById.get(bodyId)
  const chambers = chambersIn(tracker.seats, bodyId)
  const otherBodies = tracker.bodiesInOrder.filter((b) => b.id !== bodyId)
  const root = parent ?? question ?? undefined
  // Someone already named on the ask stays a choice even without a seat here, or saving would drop them.
  const roster = useMemo(
    () => (root ? rosterOptions(tracker, root, (editing?.links.deciders ?? []).flatMap((d) => tracker.deciderById.get(d.decider_id) ?? [])) : []),
    [tracker, root, editing?.links],
  )
  const readingsHere = question ? tracker.readings.filter((r) => r.question_id === question.id).length : 0
  const setHere = question ? [...tracker.setPositionById.values()].filter((s) => s.question_id === question.id).length : 0
  const offices = tracker.offices
    .filter((o) => o.body_id === null || (root ? tracker.bodiesOf(root).some((b) => b.id === o.body_id) : o.body_id === bodyId))
    .sort((a, b) => Number(a.body_id === null) - Number(b.body_id === null) || a.sort - b.sort)
  const holdersOf = (officeId: string) =>
    tracker.officeHolders.filter((h) => h.office_id === officeId && inEffect(h, today())).flatMap((h) => tracker.deciderById.get(h.decider_id)?.name ?? [])

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const input = readQuestionForm(f)
    if (!save.check(questionProblems(input, isAsk))) return
    let writes
    let result: Question
    if (place) {
      const at: Placement = place.kind === 'question' ? { kind: 'question', body_id: bodyId } : place.kind === 'step' ? { ...place, relation: f.get('relation_kind') === 'related' ? 'related' : 'smaller_step' } : place
      const rows = newQuestionRows(input, at, tracker)
      writes = questionInserts(rows)
      result = rows.question
    } else {
      writes = questionEdits(editing.question, input, editing.links)
      result = editing.question
    }
    save.save(writes, () => props.onSaved?.(result))
  }

  return (
    <form onSubmit={onSubmit} onChange={save.edited} noValidate className="editor-form" aria-label={question ? 'Edit the question' : 'The new question'}>
      <Problems save={save} />

      <Section title="The question">
        {place?.kind === 'question' ? (
          <Field label="Body" id="q-body">
            <select id="q-body" name="body_id" className="field" value={bodyId} onChange={(e) => setBodyId(e.target.value)}>
              {tracker.bodiesInOrder.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.is_demo ? ' (demo)' : ''}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <p className="text-sm">
            <span className="font-bold">Body:</span> {body?.name}
            {parent && (
              <>
                {' · '}
                <span className="font-bold">{isAsk ? 'An ask under:' : 'A measure under:'}</span> {framedText(parent)}
              </>
            )}
            {place?.kind === 'step' && (
              <>
                {' · '}
                <span className="font-bold">Linked to:</span> {framedText(place.to)}
              </>
            )}
          </p>
        )}
        {place?.kind === 'step' && (
          <fieldset>
            <legend className="label">How it is linked</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
              <Choice name="relation_kind" value="smaller_step" defaultChecked>
                A smaller step toward {place.to.short_title}
              </Choice>
              <Choice name="relation_kind" value="related">
                A related issue
              </Choice>
            </div>
          </fieldset>
        )}
        <AskedAs parent={parent} title={start.title} verb={verb} againstParent={againstParent} onAgainstParent={setAgainstParent}>
          {question && againstParent !== question.against_parent && readingsHere + setHere > 0 && (
            <p role="note" className="text-sm font-semibold text-oppose">
              What is on file here ({countPhrases([[readingsHere, 'reading', 'readings'], [setHere, 'position set by hand', 'positions set by hand']]).join(', ')}) would now say the opposite: someone shown as supporting this would be shown as opposing it.
            </p>
          )}
        </AskedAs>
        <Field label="Short name" id="q-short" hint={question ? 'Shown on tabs and lists. The page address stays as it is.' : 'Shown on tabs and lists. The page address is made from it.'}>
          <input id="q-short" name="short_title" required maxLength={LIMITS.short_title} defaultValue={start.short_title} placeholder={parent ? undefined : "Medicare at 55"} className="field" />
        </Field>
        <Field label="Description" id="q-description" optional>
          <textarea id="q-description" name="description" rows={3} maxLength={LIMITS.description} defaultValue={start.description ?? ''} className="field" />
        </Field>
        <fieldset>
          <legend className="label">What it asks</legend>
          <div className="space-y-1.5 text-sm">
            <Choice name="kind" value="position" defaultChecked={start.kind === 'position'} onChange={() => setKind('position')}>
              Where someone stands
            </Choice>
            <Choice name="kind" value="formal_act" defaultChecked={start.kind === 'formal_act'} onChange={() => setKind('formal_act')}>
              Whether someone did a specific thing, such as cosponsoring a bill
            </Choice>
          </div>
          {question && kind !== question.kind && readingsHere > 0 && (
            <p role="note" className="mt-2 text-sm font-semibold text-oppose">
              {readingsHere === 1 ? 'One reading is' : `${readingsHere} readings are`} on the record here. Changing what it asks changes how they are counted, and positions set by hand are not shown on a question about doing something.
            </p>
          )}
        </fieldset>
        {kind === 'formal_act' && (
          <Field label="What having done it is called" id="q-act-label" optional hint={verb === 'support' ? `Shown in place of “${DID_IT.support}”, such as “Ratified” or “Cosponsored”.` : `Shown in place of “${DID_IT.oppose}”, such as “Voted against”.`}>
            <input id="q-act-label" name="act_label" maxLength={LIMITS.act_label} defaultValue={start.act_label ?? ''} className="field" />
          </Field>
        )}
        {kind === 'position' && (
          <fieldset>
            <legend className="label">
              Names for the two directions <span className="font-normal">(optional)</span>
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {(['support_label', 'oppose_label'] as const).map((name) => (
                <div key={name}>
                  <label className="mb-1 block text-xs font-bold" htmlFor={`q-${name}`}>
                    In place of “{name === 'support_label' ? 'Supports' : 'Opposes'}”
                  </label>
                  <input id={`q-${name}`} name={name} maxLength={LIMITS.direction_label} defaultValue={start[name] ?? ''} placeholder={name === 'support_label' ? 'Keep the buffer' : 'Shrink the buffer'} className="field" />
                </div>
              ))}
            </div>
            <p className="mt-1 text-[13px] text-faint">What someone wants who supports the thing above, and who opposes it. Start each with a verb: a less certain position reads “Probably keep the buffer”.</p>
          </fieldset>
        )}
      </Section>

      {isAsk && (
        <Section title="Put to" hint="An ask is put to people by name, or to whoever holds an office on the day viewed. It needs at least one.">
          {offices.length > 0 && (
            <fieldset>
              <legend className="label">Offices</legend>
              <div className="space-y-1.5 text-sm">
                {offices.map((o) => {
                  const holders = holdersOf(o.id)
                  return (
                    <label key={o.id} className="flex min-h-8 items-start gap-2">
                      <input type="checkbox" name="office_id" value={o.id} defaultChecked={start.office_ids.includes(o.id)} className="mt-0.5 size-4 shrink-0 accent-ink" />
                      <span>
                        {o.label}
                        {holders.length > 0 && <span className="text-faint"> · {holders.join(', ')}</span>}
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          )}
          <fieldset>
            <legend className="label">People</legend>
            <ul className="space-y-3">
              {people.map((p, i) => (
                <li key={p.key} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <div>
                    <label className="mb-1 block text-xs font-bold" htmlFor={`q-person-${p.key}`}>
                      Person {i + 1}
                    </label>
                    <PersonPicker
                      id={`q-person-${p.key}`}
                      name="decider_id"
                      people={roster}
                      value={p.decider_id || null}
                      onChange={(decider_id) => {
                        setPeople(people.map((x) => (x.key === p.key ? { ...x, decider_id } : x)))
                        save.edited()
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold" htmlFor={`q-role-${p.key}`}>
                      Their role here <span className="font-normal">(optional)</span>
                    </label>
                    <input id={`q-role-${p.key}`} name="role_label" maxLength={LIMITS.role_label} defaultValue={p.role_label ?? ''} placeholder="Committee chair" className="field" />
                  </div>
                  <button type="button" className="btn btn-sm justify-self-start sm:self-end" onClick={() => setPeople(people.filter((x) => x.key !== p.key))} aria-label={`Remove person ${i + 1}`}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="btn btn-sm mt-3" onClick={() => setPeople([...people, { key: crypto.randomUUID(), decider_id: '', role_label: null }])}>
              Add a person
            </button>
          </fieldset>
        </Section>
      )}

      <Section title="Details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Seats needed to carry it" id="q-threshold" optional hint="Leave empty for a simple majority.">
            <input id="q-threshold" name="threshold" type="number" min={1} step={1} inputMode="numeric" defaultValue={start.threshold ?? ''} className="field" />
          </Field>
          <Field label="Decision expected on" id="q-decides-on" optional>
            <DayInput id="q-decides-on" name="decides_on" defaultValue={start.decides_on ?? ''} />
          </Field>
        </div>
        {chambers.length > 0 && (
          <Field label="Chamber" id="q-chamber">
            <select id="q-chamber" name="chamber" defaultValue={start.chamber ?? ''} className="field">
              <option value="">The whole body</option>
              {chambers.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Reference link" id="q-reference" optional hint="The bill, motion or proposal itself.">
          <input id="q-reference" name="reference_url" type="url" defaultValue={start.reference_url ?? ''} placeholder="https://" className="field" />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="is_hot" defaultChecked={start.is_hot} className="mt-0.5 size-4 accent-ink" />
          <span>
            <span className="font-bold">In the news.</span> The daily news search looks for articles about it.
          </span>
        </label>
        {place?.kind === 'measure' && (
          <Field label="Closes on" id="q-closes-on" optional hint="A day it is known to close, as a bill dies when its term ends.">
            <DayInput id="q-closes-on" name="closes_on" />
          </Field>
        )}
      </Section>

      {otherBodies.length > 0 && (
        <Section title="Also put to">
          <fieldset>
            <legend className="sr-only">Other bodies it is put to</legend>
            <div className="space-y-1.5 text-sm">
              {otherBodies.map((b) => (
                <label key={b.id} className="flex min-h-8 items-center gap-2">
                  <input type="checkbox" name="also_body_id" value={b.id} defaultChecked={start.also_body_ids.includes(b.id)} className="size-4 accent-ink" />
                  {b.name}
                  {b.is_demo && <span className="text-faint">(demo)</span>}
                </label>
              ))}
            </div>
          </fieldset>
        </Section>
      )}

      <SaveBar save={save} label={question ? 'Save changes' : `Add the ${noun}`} isEdit={!!question} />
    </form>
  )
}

// The title, whether it goes against the parent, and the question they make. It
// holds the title so that typing does not render the rest of the form.
function AskedAs(props: { parent: FramedQuestion | undefined; title: string; verb: Verb; againstParent: boolean; onAgainstParent: (against: boolean) => void; children: ReactNode }) {
  const { parent, verb } = props
  const [title, setTitle] = useState(props.title)
  return (
    <>
      <Field label="What it is about" id="q-title" hint={parent ? TITLE_HINT : `${TITLE_HINT} ${DIRECTION_HINT}`}>
        <input id="q-title" name="title" required maxLength={LIMITS.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={parent ? undefined : 'lowering the Medicare age to 55'} className="field" />
      </Field>
      {parent && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="against_parent" checked={props.againstParent} onChange={(e) => props.onAgainstParent(e.target.checked)} className="mt-0.5 size-4 accent-ink" />
          <span>
            <span className="font-bold">It goes against “{parent.short_title}”.</span> Tick this for something that would work against what the main question is about, such as an amendment that weakens it. The page then asks whether to {verbUnder(parent.verb, true)} it.
          </span>
        </label>
      )}
      {props.children}
      <div className="rounded-xl border-2 border-dashed border-line px-3.5 py-2.5 text-sm">
        <p>
          <span className="font-bold">The page will ask:</span> {framedText({ title: midSentence(title.trim()) || '…', verb })}
        </p>
        <p className="mt-1 text-muted">
          Green is for people who {verb} it{parent ? `, and counts toward “${parent.short_title}” too` : ''}.
        </p>
      </div>
    </>
  )
}
