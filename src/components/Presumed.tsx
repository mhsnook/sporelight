import { Link } from '@tanstack/react-router'
import type { FramedQuestion } from '../../shared/framing.ts'
import type { Presumption, PresumedFrom } from '../lib/tracker.tsx'
import { presumedLabel } from '../lib/presumed.ts'
import { ActDateAndKind, ActWords, NOT_COUNTED } from './RecordItem.tsx'

// Who someone is presumed to agree with, each linked to that speaker's act.
// Presumed both ways, each source says which way it points.
export function PresumedSources({ presumed, question }: { presumed: Presumption; question: FramedQuestion }) {
  return presumed.from.map((from) => (
    <span key={`${from.group.key} ${from.speaker.id}`} className="block">
      {presumed.alignment ? 'Presumed' : `${presumedLabel(from.alignment, question)},`} from <SpeakerLink from={from} question={question} />, {from.group.name}
    </span>
  ))
}

function SpeakerLink({ from, question }: { from: PresumedFrom; question: FramedQuestion }) {
  return (
    <Link to="/q/$slug/$decider" params={{ slug: question.slug, decider: from.speaker.slug }} hash={from.entry && `act-${from.entry.act.id}`} className="link text-ink">
      {from.speaker.name}
    </Link>
  )
}

export const notSaidBy = (name: string) => `${name} has not said so themselves: nothing of theirs is on file on this question.`

// The same, with what each speaker did or said, for the person's own page on the question.
export function PresumedNote({ presumed, question, name }: { presumed: Presumption; question: FramedQuestion; name: string }) {
  return (
    <section aria-label="Presumed position" className="mt-4 space-y-3 rounded-xl border-2 border-dashed border-line p-4">
      <p className="text-sm">
        {notSaidBy(name)}
        {!presumed.alignment && ' The people who speak for them disagree.'}
      </p>
      {presumed.from.map((from) => (
        <div key={`${from.group.key} ${from.speaker.id}`} className="space-y-2">
          <p className="text-sm font-medium">
            <PresumedSources presumed={{ ...presumed, from: [from] }} question={question} />
          </p>
          {from.entry ? (
            <>
              <ActWords kind={from.entry.act.kind} words={from.entry.act.body} />
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                <ActDateAndKind act={from.entry.act} undated={NOT_COUNTED} />
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">Editors set {from.speaker.name}’s position by hand.</p>
          )}
        </div>
      ))}
    </section>
  )
}
