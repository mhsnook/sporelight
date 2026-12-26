import { DayInput } from '../DayInput.tsx'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { isUnreadLead, latestDayAnywhere, type Proposal, type ProposalMention, type ProposalNote, type Source } from '../../../shared/schema.ts'
import { useTracker } from '../../lib/tracker.tsx'
import { addedEntry, decisionStandings, missingFrom, outlook, presumedEntry, type EntryDraft } from '../../lib/review-form.ts'
import { rosterOptions } from '../../lib/person-search.ts'
import { KIND_NOUN, UNREAD_TEXT, standingLabel } from '../../lib/position.ts'
import { Token } from '../bits.tsx'
import { ArchiveControls } from '../ArchiveControls.tsx'
import { CARD_FOOTER, CARD_TAG, CardFrame, SourceHeader } from './CardFrame.tsx'
import { ReviewEntry } from './ReviewEntry.tsx'

// Whether a key press is one of the page's shortcuts, and not typing or a browser shortcut.
export const isShortcut = (e: KeyboardEvent) => !(e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input:not([type=range]), textarea, select'))

export const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

export function ReviewCard({
  proposal,
  source,
  notes,
  mentions,
  drafts,
  setDrafts,
  reviewNote,
  setReviewNote,
  publishedOn,
  setPublishedOn,
  behind,
  readOnly,
  leaving,
  error,
  onPublish,
  onDismissAll,
}: {
  proposal: Proposal
  source: Source
  notes: ProposalNote[]
  mentions: ProposalMention[]
  drafts: EntryDraft[]
  setDrafts: (update: (drafts: EntryDraft[]) => EntryDraft[]) => void
  reviewNote: string
  setReviewNote: (note: string) => void
  // The source's publish date as the editor set it on this card; undefined until they do.
  publishedOn: string | null | undefined
  setPublishedOn: (day: string | null) => void
  // How many proposals wait behind this one.
  behind: number
  readOnly: boolean
  leaving: 'publishing' | 'dismissing' | null
  error: string | null
  onPublish: () => void
  onDismissAll: () => void
}) {
  const { tracker } = useTracker()
  // Whether the card is asking the editor to confirm dismissing all of it.
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!isShortcut(e) || e.key !== 'r' || readOnly || leaving) return
      setAsking(true)
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [readOnly, leaving])

  const dismissAll = () => {
    setAsking(false)
    onDismissAll()
  }
  const shown: Source = publishedOn === undefined ? source : { ...source, published_on: publishedOn, published_on_from: 'editor' }

  const patch = (key: string, changes: Partial<EntryDraft>) => setDrafts((all) => all.map((d) => (d.key === key ? { ...d, ...changes } : d)))
  const first = drafts[0]
  const firstQuestion = first && tracker.questionById.get(first.question_id)
  const root = firstQuestion && tracker.rootOf(firstQuestion)
  const sameRoot = drafts.every((d) => {
    const q = tracker.questionById.get(d.question_id)
    return q && tracker.rootOf(q).id === root?.id
  })
  const roster = useMemo(() => (root ? rosterOptions(tracker, root) : []), [tracker, root?.id])

  const open = drafts.filter((d) => !d.dismissed)
  // A person's entries sit together, where their first one is.
  const firstAt = (d: EntryDraft) => drafts.findIndex((x) => x.decider_id !== null && x.decider_id === d.decider_id)
  const inOrder = drafts.map((d, i) => ({ d, at: firstAt(d) === -1 ? i : firstAt(d), i })).sort((a, b) => a.at - b.at || a.i - b.i).map(({ d }) => d)
  const dismissed = drafts.length - open.length
  const missing = open.map(missingFrom).find((m) => m !== null) ?? null
  // The first entry that sits across from a position editors set. One makes this a bigger decision than a routine review.
  const across = open
    .map((d) => {
      const question = tracker.questionById.get(d.question_id)
      return question && { draft: d, question, view: outlook(tracker, d, question, d.reading) }
    })
    .find((e) => e?.view.across)
  const acrossName = across && (tracker.deciderById.get(across.draft.decider_id ?? '')?.name ?? 'this person')
  const isLead = isUnreadLead(proposal)
  const excerpt = isLead ? (drafts[0]?.items[0]?.excerpt ?? undefined) : undefined
  const itemNotes = (d: EntryDraft) => notes.filter((n) => n.kind === 'submitter' && n.proposal_item_id && d.items.some((i) => i.id === n.proposal_item_id)).map((n) => n.body)

  // Two acts by one person are two entries and one person.
  const count = (entries: EntryDraft[]) => new Set(entries.map((d) => d.decider_id ?? d.key)).size
  let publishLabel: ReactNode = open.length ? `Publish ${people(count(open))}` : 'Nothing left to publish'
  if (missing) publishLabel = `Publish needs ${missing}`
  else if (across && open.length === 1) {
    const { draft, question, view } = across
    const action = draft.decision.action
    publishLabel = `Publish, ${{ keep: 'keep', lift: 'show', set: 'set' }[action]} “${standingLabel(decisionStandings(draft, view)[action], question)}”`
  }

  return (
    <CardFrame source={source} behind={behind} leaving={leaving} heavy={!!across}>
      {across && (
        <div className="flex flex-col gap-2 rounded-t-[19px] bg-terminal p-5 text-paper">
          <span className="tag self-start rounded-full border-2 border-paper px-2.5 py-[3px]">Contradicts our recorded position</span>
          <h2 className="text-[26px] leading-[1.1] font-black">
            A new {KIND_NOUN[across.draft.kind]} {across.draft.kind === 'says' ? 'from' : 'by'} {acrossName} contradicts our recorded position
          </h2>
          <p className="text-[15px] leading-[1.45]">
            Check the source closely. Then decide below: keep our position, set a new one, or lift it and show the calculated result, {standingLabel(across.view.then?.calculated ?? 'unknown', across.question)}.
          </p>
        </div>
      )}
      <SourceHeader
        proposal={proposal}
        source={shown}
        notes={notes}
        isTop={!across}
        dateControl={!readOnly && <PublishedOnControl value={shown.published_on} edited={publishedOn !== undefined} onChange={setPublishedOn} />}
      >
        {!readOnly && <ArchiveControls source={source} />}
      </SourceHeader>

      <div className="px-5">
        {isLead && (
          <>
            <div className="my-[18px] flex flex-col gap-2.5 rounded-[14px] border-2 border-line bg-paper p-4">
              <p className="text-[19px] font-extrabold">We could not read this article.</p>
              <p className="leading-normal">
                {proposal.unread ? `${UNREAD_TEXT[proposal.unread]}, so` : 'The article was not read, so'} nothing on this card is filled in. Open the source, then say what each person said or did.
              </p>
              {source.url && (
                <a href={source.url} target="_blank" rel="noreferrer" className="btn btn-primary self-start">
                  Open the source ↗ <span className="hidden sm:inline">[O]</span>
                </a>
              )}
            </div>
            {excerpt && (
              <div className="pb-4">
                <p className={`${CARD_TAG} mb-1.5`}>Search excerpt, not checked</p>
                <p className="leading-[1.55] text-muted">{excerpt}</p>
              </div>
            )}
          </>
        )}

        <p className={`${CARD_TAG} flex justify-between gap-2 pt-3.5 pb-3`}>
          <span>{people(count(drafts))} {isLead ? 'named in the excerpt' : 'in this source'}</span>
          {sameRoot && root && <span>{root.short_title}</span>}
        </p>
        <fieldset disabled={readOnly} className="min-w-0">
          {inOrder.map((d, i) => (
            <ReviewEntry
              key={d.key}
              entry={d}
              onChange={(changes) => patch(d.key, changes)}
              onDismiss={(dismissed) => (d.items.length || !dismissed ? patch(d.key, { dismissed }) : setDrafts((all) => all.filter((x) => x.key !== d.key)))}
              proposal={proposal}
              source={shown}
              notes={itemNotes(d)}
              roster={roster}
              continued={i > 0 && d.decider_id !== null && inOrder[i - 1].decider_id === d.decider_id && !inOrder[i - 1].dismissed}
              readOnly={readOnly}
            />
          ))}
        </fieldset>

        {mentions.length > 0 && (
          <div className="border-t border-line pt-3 pb-3.5 text-sm text-muted">
            <p className="mb-1.5 font-bold text-ink">Named here, with nothing of their own to record</p>
            {mentions.map((m) => (
              <p key={m.id} className="my-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <Token standing="unknown" className="size-3" />
                <b className="text-ink">{tracker.deciderById.get(m.decider_id)?.name ?? m.decider_id}</b>
                <span>“{m.words}”</span>
                {!readOnly && first && !drafts.some((d) => d.decider_id === m.decider_id) && (
                  <button type="button" className="link cursor-pointer text-[13px] font-semibold" onClick={() => setDrafts((all) => [...all, presumedEntry(all[0], m.decider_id, m.words)])}>
                    Record what it says of them, as presumed
                  </button>
                )}
              </p>
            ))}
          </div>
        )}

        <div className="-mx-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-y-2 border-ink bg-mint px-5 py-4">
          <p>
            <b>End of the people {isLead ? 'named' : 'in this source'}.</b>{' '}
            <span className="text-muted">
              {open.length} to publish{dismissed ? ` · ${dismissed} dismissed` : ''}
            </span>
          </p>
          {!readOnly && first && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setDrafts((all) => [...all, addedEntry(all.find((d) => d.items.length) ?? all[0], tracker.deciderById.get(first.decider_id ?? '')?.name ?? 'the first person')])}
            >
              Add another person
            </button>
          )}
        </div>

        <div className="py-[18px]">
          <label className="label" htmlFor="review_note">
            Article review note <span className="font-normal text-faint">(anyone signed in can read this)</span>
          </label>
          <input id="review_note" value={reviewNote} disabled={readOnly} onChange={(e) => setReviewNote(e.target.value)} placeholder="Add a note on the whole article review…" className="field" />
          {error && <p className="mt-2 text-sm font-semibold text-oppose">Not saved: {error}</p>}
        </div>
      </div>

      {!readOnly && asking && (
        <div
          role="group"
          aria-label="Dismiss this card"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setAsking(false)
            // Enter held down on the button that asked would answer too.
            if (e.repeat) e.preventDefault()
          }}
          className={`${CARD_FOOTER} flex-wrap items-center justify-between`}
        >
          <p>
            <b>{drafts.length > 1 ? `Dismiss all ${drafts.length} entries?` : 'Dismiss this card?'}</b> <span className="text-muted">Nothing on it is published, and it leaves the queue.</span>
          </p>
          <span className="flex gap-2.5">
            <button type="button" onClick={() => setAsking(false)} className="btn btn-lg">
              Cancel
            </button>
            <button type="button" autoFocus onClick={dismissAll} className="btn btn-lg btn-primary">
              {drafts.length > 1 ? 'Dismiss all' : 'Dismiss'}
            </button>
          </span>
        </div>
      )}
      {!readOnly && !asking && (
        <div className={CARD_FOOTER}>
          <button type="button" onClick={() => (drafts.length > 1 ? setAsking(true) : dismissAll())} className="btn btn-lg flex-1">
            {drafts.length > 1 ? 'Dismiss all' : 'Dismiss'} <span className="hidden font-semibold text-faint sm:inline">[R]</span>
          </button>
          <button id="approve" type="button" onClick={onPublish} disabled={!!missing} className={`btn btn-lg flex-[2] ${across ? 'btn-primary' : 'btn-go'}`}>
            {publishLabel} {!missing && <span className="hidden font-semibold sm:inline">[A]</span>}
          </button>
        </div>
      )}
    </CardFrame>
  )
}

// Sets the source's publish date, or says it is not known. Kept on the card and
// written with it, like the rest of the editor's changes.
function PublishedOnControl({ value, edited, onChange }: { value: string | null; edited: boolean; onChange: (day: string | null) => void }) {
  const id = useId()
  // Counted to drop any text left in the box that was not a day.
  const [cleared, setCleared] = useState(0)
  return (
    <details className="text-[13px] text-muted">
      <summary className="cursor-pointer underline underline-offset-2">{value ? 'Change the date' : 'Set the date'}</summary>
      <span className="mt-1 flex flex-wrap items-center gap-2">
        <label htmlFor={id}>Publish date</label>
        <DayInput
          key={cleared}
          id={id}
          value={value ?? ''}
          max={latestDayAnywhere()}
          // Only "Not known" says the date is not known, so an emptied box shows the date it had.
          onChange={(day) => day && onChange(day)}
          compact
        />
        <button type="button" className="underline underline-offset-2" onClick={() => (onChange(null), setCleared(cleared + 1))}>
          Not known
        </button>
        <span>{edited ? 'Saved when this card is published or dismissed.' : ''}</span>
      </span>
    </details>
  )
}
