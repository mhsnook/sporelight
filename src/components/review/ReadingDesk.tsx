import { useState, type ReactNode } from 'react'
import type { Proposal, ProposalContext, ProposalItem, ProposalNote, Source } from '../../../shared/schema.ts'
import { groupBy } from '../../lib/build-tracker.ts'
import { claimOf } from '../../lib/claims.ts'
import { askedOf, draftFor, planReadings, readingsIn, type AnswerDraft, type Asked } from '../../lib/member-review.ts'
import { KIND_LABEL, actDate, plural, sourceLabel } from '../../lib/position.ts'
import type { ReadingWork } from '../../lib/review-sender.ts'
import { HeldTracker, useDates, useTracker } from '../../lib/tracker.tsx'
import { ActWords } from '../RecordItem.tsx'
import { ReviewedBy } from '../ReviewedBy.tsx'
import { AcrossNotice } from '../Story.tsx'
import { Token } from '../bits.tsx'
import { CARD_FOOTER, CARD_TAG, CardFrame, SourceHeader, type Leaving } from './CardFrame.tsx'
import type { Finish } from './CardStack.tsx'
import { Reveal } from './Reveal.tsx'
import { DirectionSlider, WeightSlider } from './StopSlider.tsx'

type Props = {
  proposal: Proposal
  source: Source
  items: ProposalItem[]
  notes: ProposalNote[]
  contexts: ProposalContext[]
  behind: number
  leaving: Leaving | null
  personId: string
  restored: ReadingWork | undefined
  // Called with every answer changed on the card whenever the member changes one.
  onWork: (work: ReadingWork) => void
  onFinish: (done: Finish) => void
}

// A member's open card: what they say each act on it shows. It writes their own reviews and nothing else,
// so the proposal stays waiting for the editors.
export function ReadingDesk(props: Props) {
  return (
    <HeldTracker held={props.leaving !== null}>
      <ReadingCard {...props} />
    </HeldTracker>
  )
}

function ReadingCard({ proposal, source, items, notes, contexts, behind, leaving, personId, restored, onWork, onFinish }: Props) {
  const { tracker } = useTracker()
  // Only what the member has changed. The rest is filled in from the record, and follows it.
  const [changed, setChanged] = useState<Readonly<Record<string, AnswerDraft>>>(restored?.answers ?? {})
  const asked = askedOf(tracker, items, personId)
  const draftOn = (a: Asked) => changed[a.key] ?? draftFor(tracker, a, personId)
  const change = (some: Asked[], patch: Partial<AnswerDraft>) => {
    const answers = { ...changed, ...Object.fromEntries(some.map((a) => [a.key, { ...draftOn(a), ...patch }])) }
    setChanged(answers)
    onWork({ answers })
  }
  const { readings, missing } = readingsIn(tracker, asked, changed, personId)
  const isNew = asked.some((a) => !a.given)
  const leftOut = asked.some((a) => !a.given && draftOn(a).leftOut)

  function record() {
    const title = `“${sourceLabel(source)}”`
    const next = leftOut ? ' What you left out still waits for you.' : ''
    onFinish({
      card: { proposalId: proposal.id, title, sentBy: personId, work: { answers: changed } },
      writes: planReadings(readings, personId, new Date().toISOString()),
      how: 'publishing',
      message: `Recorded your ${readings.length === 1 ? 'reading' : `${readings.length} readings`} of ${title}.${next}${behind ? ' Here is the next card.' : ''}`,
    })
  }

  let label = readings.length === 1 ? 'Record your reading' : `Record your ${readings.length} readings`
  if (missing) label = `Choose ${missing}`
  else if (readings.length === 0) label = isNew ? 'Nothing to record' : 'No change to record'

  return (
    <CardFrame source={source} behind={behind} leaving={leaving}>
      <SourceHeader proposal={proposal} source={source} notes={notes} />
      <div className="px-5">
        <p className={`${CARD_TAG} pt-3.5 pb-3`}>{plural(new Set(asked.map((a) => a.act.decider_id)).size, 'person', 'people')} in this source</p>
        {[...groupBy(asked, (a) => a.act.id)].map(([actId, onAct]) => (
          <ActToRead
            key={actId}
            asked={onAct}
            proposal={proposal}
            draftOn={draftOn}
            onChange={change}
            context={contexts.find((c) => onAct.some((a) => a.item.id === c.proposal_item_id))}
            notes={notes.filter((n) => n.kind === 'submitter' && onAct.some((a) => a.item.id === n.proposal_item_id)).map((n) => n.body)}
          />
        ))}
        <div className="-mx-5 border-t-2 border-ink bg-mint px-5 py-4 text-[15px]">
          <p>Your reading is public, under your name, and counts at once where no editor has decided. An editor still checks this card.</p>
          {notes.length > 0 && <p className="mt-1.5 text-muted">Anyone signed in can read the notes on this card.</p>}
        </div>
      </div>
      <div className={CARD_FOOTER}>
        <button type="button" onClick={record} disabled={missing !== null || readings.length === 0} className="btn btn-lg btn-go flex-1">
          {label}
        </button>
      </div>
    </CardFrame>
  )
}

function ActToRead({
  asked,
  proposal,
  draftOn,
  onChange,
  context,
  notes,
}: {
  // The questions this act is read on.
  asked: Asked[]
  proposal: Proposal
  draftOn: (a: Asked) => AnswerDraft
  onChange: (some: Asked[], patch: Partial<AnswerDraft>) => void
  context: ProposalContext | undefined
  notes: string[]
}) {
  const { formatDate } = useDates()
  const { tracker } = useTracker()
  const { act, question, item } = asked[0]
  // The words are this source's, also where the act is shown as another one.
  const { kind, occurred_on, quote, passage } = claimOf(tracker, proposal, item)
  const decider = tracker.deciderById.get(act.decider_id)
  const name = decider?.name ?? 'Someone'
  const role = tracker.roleIn(question, act.decider_id)
  const about = [role && tracker.seatById.get(role.seat_id)?.label, role?.affiliation].filter(Boolean).join(' · ')
  const first = draftOn(asked[0])
  const isLeftOut = asked.every((a) => draftOn(a).leftOut)
  const unanswered = asked.filter((a) => !a.given)
  const isRestOut = unanswered.every((a) => draftOn(a).leftOut)
  const what = unanswered.length < asked.length ? ' the rest' : ''
  return (
    <section aria-label={name} className="-mx-5 border-t border-line px-5 py-6">
      <div className="flex flex-wrap items-start gap-3">
        <Token standing={isLeftOut || first.saysNothing ? 'unknown' : (first.alignment ?? 'unknown')} className="size-10" />
        <div className="flex-1">
          <h3 className="text-[22px] leading-[1.1] font-black">{name}</h3>
          {about && <p className="mt-1 text-sm text-muted">{about}</p>}
        </div>
        {unanswered.length > 0 && (
          <button type="button" aria-pressed={isRestOut} onClick={() => onChange(unanswered, { leftOut: !isRestOut })} className="ml-auto inline-flex min-h-10 shrink-0 cursor-pointer items-center rounded-full border-2 border-ink bg-surface px-3.5 py-1 text-sm font-semibold">
            {isRestOut ? 'Put back' : 'Leave out'}
            {what}
          </button>
        )}
      </div>
      <Reveal open={!isLeftOut}>
        <div className="space-y-4 pt-4.5">
          <div className="space-y-2">
            <p className={CARD_TAG}>
              {KIND_LABEL[kind]} · {actDate(occurred_on, formatDate)}
            </p>
            <ActWords kind={kind} words={quote} passage={passage} />
            {context && (context.before || context.after) && (
              <details className="text-[15px]">
                <summary className="link cursor-pointer text-[13px] font-bold">Read the wider passage</summary>
                <div className="mt-2 space-y-2.5 leading-[1.6] whitespace-pre-line text-muted">
                  {[context.before, passage, context.after].filter(Boolean).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              </details>
            )}
          </div>
          {notes.map((n, i) => (
            <p key={i} className="text-sm text-muted">
              {n}
            </p>
          ))}
          {(isLeftOut ? asked : asked.filter((a) => !draftOn(a).leftOut)).map((a) => (
            <QuestionToAnswer key={a.key} asked={a} draft={draftOn(a)} titled={asked.length > 1} onChange={(patch) => onChange([a], patch)} />
          ))}
        </div>
      </Reveal>
    </section>
  )
}

function QuestionToAnswer({ asked: { act, question }, draft, titled, onChange }: { asked: Asked; draft: AnswerDraft; titled: boolean; onChange: (patch: Partial<AnswerDraft>) => void }) {
  const { tracker } = useTracker()
  const decider = tracker.deciderById.get(act.decider_id)
  const set = decider && draft.alignment && !draft.saysNothing ? tracker.acrossFor(question, decider.id, draft.alignment) : undefined
  return (
    <fieldset className={titled ? 'border-t-2 border-line pt-3 sm:rounded-[14px] sm:border-2 sm:p-4' : ''}>
      <legend className={titled ? 'pr-1.5 font-extrabold sm:pl-1.5' : 'sr-only'}>{question.short_title}</legend>
      <Reveal open={!draft.saysNothing}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,250px),1fr))] gap-5 pb-3">
          <DirectionSlider question={question} direction={draft.alignment} onPick={(alignment) => onChange({ alignment })} />
          <WeightSlider weight={draft.weight} onPick={(weight) => onChange({ weight })} />
        </div>
      </Reveal>
      <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[15px] font-semibold">
        <input type="checkbox" className="size-5 accent-ink" checked={draft.saysNothing} onChange={(e) => onChange({ saysNothing: e.target.checked })} />
        It says nothing on {question.short_title}
      </label>
      <ReviewedBy actId={act.id} questionId={question.id} className="mt-1.5" />
      {set && (
        <div className="mt-3">
          <AcrossNotice decider={decider!} question={question} set={set} />
        </div>
      )}
    </fieldset>
  )
}
