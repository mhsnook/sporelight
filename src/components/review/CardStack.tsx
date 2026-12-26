import { Link, useLocation, useNavigate, useSearch } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from '@tanstack/react-db'
import { isUnreadLead, type Proposal, type ProposalContext, type ProposalMention, type ProposalNote, type Source } from '../../../shared/schema.ts'
import { useSession } from '../../lib/auth.ts'
import type { Claim } from '../../lib/claims.ts'
import { db } from '../../lib/db.ts'
import { errorText } from '../../lib/errors.ts'
import { sourceLabel } from '../../lib/position.ts'
import type { Queue } from '../../lib/queue.ts'
import { decisionOf, draftEntries, outlook, reportingAct, verdictOf, type EntryDraft } from '../../lib/review-form.ts'
import { planReview, type Write } from '../../lib/review-plan.ts'
import type { DeskWork, SentCard, Work } from '../../lib/review-sender.ts'
import { reviewSender } from '../../lib/review.ts'
import { forgetStartedWork, keepStartedWork, useStartedWork } from '../../lib/started-work.ts'
import { HeldTracker, useTracker } from '../../lib/tracker.tsx'
import { Published } from '../Story.tsx'
import { ProgressBar, Syncing, Token } from '../bits.tsx'
import type { Leaving } from './CardFrame.tsx'
import { ReadingDesk } from './ReadingDesk.tsx'
import { Reveal } from './Reveal.tsx'
import { ReviewCard, isShortcut, people } from './ReviewCard.tsx'
import { UnsavedCards } from './UnsavedCards.tsx'

// How many proposals one page of the list beside the open card holds.
const UP_NEXT = 12
// How long the open card takes to leave before the next one arrives.
const LEAVE_MS = 470
const TOAST_MS = 4200

export type Finish = { card: SentCard; writes: Write[]; how: Leaving; message: string }

type Props = {
  queue: Queue
  // What this page holds of the queue.
  pending: Proposal[]
  reviewed: Proposal[]
  heading: ReactNode
  tools?: ReactNode
  // Shown in place of a card when nothing here is waiting.
  whenDone: ReactNode
}

// The proposals waiting on one question, one card at a time, with the rest listed beside it.
export function CardStack({ queue, pending, reviewed, heading, tools, whenDone }: Props) {
  const { tracker, personId, isEditor, acrossIds, itemsOf, claimsOf, allUnsaved } = queue
  const allNotes = useLiveQuery((q) => q.from({ row: db.proposal_notes }))
  const allContexts = useLiveQuery((q) => q.from({ row: db.proposal_contexts }))
  const allMentions = useLiveQuery((q) => q.from({ row: db.proposal_mentions }))
  const [tab, setTab] = useState<'pending' | 'reviewed'>('pending')
  const navigate = useNavigate()
  const { proposal: linkedId } = useSearch({ strict: false })
  const openCard = useLocation({ select: (l) => l.state.openCard }) ?? linkedId
  const [selectedId, setSelectedId] = useState<string | null>(openCard ?? null)
  const [listPage, setListPage] = useState(0)
  // The proposal as it was when it was sent: its own row says it is reviewed from then on.
  const [sent, setSent] = useState<{ proposal: Proposal; how: Finish['how'] } | null>(null)
  const [toast, setToast] = useState<{ text: string; shown: boolean; proposalId?: string }>({ text: '', shown: false })
  const allStarted = useStartedWork(personId)
  // On a card another editor has since reviewed, what was published is shown and not what this editor had begun.
  const startedWork = (p: Proposal) => (!isEditor || p.status === 'pending' ? allStarted(p.id) : undefined)
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(
    () => () => {
      clearTimeout(leaveTimer.current)
      clearTimeout(toastTimer.current)
    },
    [],
  )

  const list = tab === 'pending' ? pending : reviewed
  const isHere = (proposalId: string) => pending.some((p) => p.id === proposalId)
  // A member can change a reading they gave, so a card that was not saved can be on either list.
  const isOnEither = (proposalId: string) => isHere(proposalId) || reviewed.some((p) => p.id === proposalId)
  const unsaved = queue.unsaved.filter((c) => isOnEither(c.proposalId))
  const unsavedWork = (proposalId: string) => unsaved.find((c) => c.proposalId === proposalId)?.work
  const lastFailure = unsaved.at(-1)?.failure ?? 0
  // Arriving at one card opens that card, even when another one failed. The browser keeps
  // `openCard` with the history entry, so by the time it is read again that card may have been reviewed.
  const openedFailure = useRef(openCard && isHere(openCard) ? lastFailure : 0)
  const leaving = sent && !unsavedWork(sent.proposal.id) ? sent : null
  const leavingHere = tab === 'pending' ? leaving : null
  const selected = leavingHere?.proposal ?? list.find((p) => p.id === selectedId) ?? list[0]
  const behind = list.filter((p) => p.id !== selected?.id).length
  const selectedAt = list.findIndex((p) => p.id === selected?.id)
  const selectedSource = selected && tracker.sourceById.get(selected.source_id)
  // The list shrinks as cards are finished, so the page asked for may be past its end.
  const shownPage = Math.min(listPage, Math.max(0, Math.ceil(list.length / UP_NEXT) - 1))
  const listFrom = shownPage * UP_NEXT

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!isShortcut(e)) return
      const i = selectedAt
      if (e.key === 'j' && list[i + 1]) setSelectedId(list[i + 1].id)
      else if (e.key === 'k' && list[i - 1]) setSelectedId(list[i - 1].id)
      else if (e.key === 'o' && selectedSource?.url) window.open(selectedSource.url, '_blank', 'noreferrer')
      // A key held down repeats, and would publish the next card as it arrives.
      else if (e.key === 'a' && !e.repeat && tab === 'pending') document.getElementById('approve')?.click()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // The list turns to the page the open card is on, so J and K can be followed down it.
  useEffect(() => {
    if (selectedAt !== -1) setListPage(Math.floor(selectedAt / UP_NEXT))
  }, [selected?.id, tab])

  // A card whose write failed is opened again, under the message at the top of the page.
  useEffect(() => {
    // An earlier failure becomes the last one when a later card is saved. It was opened already.
    if (lastFailure <= openedFailure.current) return
    openedFailure.current = lastFailure
    const failedId = unsaved.at(-1)!.proposalId
    setTab(isHere(failedId) ? 'pending' : 'reviewed')
    setSelectedId(failedId)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [lastFailure])

  if (!allNotes.isReady || !allContexts.isReady || !allMentions.isReady) return <Syncing />

  const hideToastOf = (proposalId: string) => setToast((t) => (t.proposalId === proposalId ? { ...t, shown: false } : t))

  // The writes are sent at once. The card then takes its time to leave, and the next one comes up from the stack.
  function finish(proposal: Proposal, { card, writes, how, message }: Finish) {
    if (leaving) return
    void reviewSender.send(card, writes)
    forgetStartedWork(personId, proposal.id)
    setSent({ proposal, how })
    // The link has done its work, so a reload or Back does not look for this card.
    if (proposal.id === linkedId) void navigate({ to: '.', search: (prev) => ({ ...prev, proposal: undefined }), replace: true, resetScroll: false })
    setSelectedId(null)
    // If this card was sent before and failed, what was said of it then is over.
    hideToastOf(proposal.id)
    clearTimeout(leaveTimer.current)
    leaveTimer.current = setTimeout(() => {
      setSent(null)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      if (reviewSender.unsaved().some((c) => c.proposalId === proposal.id)) return
      setToast({ text: message, shown: true, proposalId: proposal.id })
      clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setToast((t) => ({ ...t, shown: false })), TOAST_MS)
    }, LEAVE_MS)
  }

  const restored = selected && (startedWork(selected) ?? unsavedWork(selected.id))
  const cardProps = selected &&
    selectedSource && {
      onWork: (work: Work) => {
        keepStartedWork(personId, selected.id, work)
        reviewSender.keepWork(selected.id, work)
      },
      proposal: selected,
      source: selectedSource,
      notes: allNotes.data.filter((n) => n.proposal_id === selected.id),
      contexts: allContexts.data.filter((c) => c.proposal_id === selected.id),
      behind,
      leaving: leavingHere?.how ?? null,
      onFinish: (done: Finish) => finish(selected, done),
    }
  const linkIsOver = linkedId !== undefined && linkedId !== sent?.proposal.id && !isHere(linkedId)
  const total = pending.length + reviewed.length
  const tabClass = (t: typeof tab) => (tab === t ? 'font-black' : 'link cursor-pointer font-semibold')

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Link to="/news/review" className="link text-sm font-semibold">
          All questions
        </Link>
        <span aria-hidden className="-mx-1 text-faint">
          /
        </span>
        {heading}
        <ProgressBar label="Reviewed" done={reviewed.length} total={total} className="h-3.5 min-w-[200px] flex-1 sm:h-[18px]" />
        <p className="tabular-nums">
          <button type="button" aria-pressed={tab === 'reviewed'} className={tabClass('reviewed')} onClick={() => (setTab('reviewed'), setListPage(0))}>
            {reviewed.length} reviewed
          </button>
          {' · '}
          <button type="button" aria-pressed={tab === 'pending'} className={tabClass('pending')} onClick={() => (setTab('pending'), setListPage(0))}>
            {pending.length} to go
          </button>
        </p>
        {tools}
      </div>

      {linkIsOver && (
        <p role="status" className="mt-5 rounded-xl border-2 border-ink bg-surface px-3.5 py-2.5 font-bold">
          The proposal this link is for is not waiting here.{selected && ' The card below is a different one.'}
        </p>
      )}
      <Reveal open={toast.shown && !allUnsaved.some((c) => c.proposalId === toast.proposalId)}>
        <p role="status" className="mt-5 rounded-xl border-2 border-ink bg-mint px-3.5 py-2.5 font-bold">
          {toast.text}
        </p>
      </Reveal>
      <UnsavedCards queue={queue} isHere={isOnEither} onClose={hideToastOf} />

      {!selected && tab === 'pending' ? (
        whenDone
      ) : !selected || !cardProps ? (
        <div className="card card-lg mt-10 bg-mint px-5 py-7 text-center sm:mt-12 sm:p-12">
          <h2 className="text-2xl font-black sm:text-[32px]">{selected ? 'This proposal points at a source that no longer exists.' : 'Nothing reviewed yet.'}</h2>
        </div>
      ) : (
        <div className="mt-7 grid grid-cols-[minmax(0,1fr)] items-start gap-9 lg:grid-cols-[minmax(0,1fr)_340px]">
          {isEditor ? (
            <Desk
              key={`${tab}:${selected.id}`}
              {...cardProps}
              restored={restored && 'drafts' in restored ? restored : undefined}
              claims={claimsOf(selected)}
              mentions={allMentions.data.filter((m) => m.proposal_id === selected.id)}
            />
          ) : (
            <ReadingDesk key={`${tab}:${selected.id}`} {...cardProps} restored={restored && 'answers' in restored ? restored : undefined} items={itemsOf(selected.id)} personId={personId} />
          )}
          <aside className="flex flex-col gap-2.5 lg:sticky lg:top-18">
            {behind > 0 && (
              <>
                <h2 className="text-base font-black sm:text-lg">{tab === 'pending' ? 'Waiting' : 'Reviewed'}</h2>
                <ul className="flex flex-col gap-2 sm:gap-2.5">
                  {list.slice(listFrom, listFrom + UP_NEXT).map((p) => {
                    const claims = claimsOf(p)
                    const names = [...new Set(claims.map(({ item }) => tracker.deciderById.get(item.decider_id)?.name ?? item.decider_id))]
                    const accepted = claims.filter((c) => c.verdict === 'published').length
                    const across = acrossIds.has(p.id)
                    const source = tracker.sourceById.get(p.source_id)
                    const unread = isUnreadLead(p)
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(p.id)}
                          aria-current={p.id === selected.id ? 'true' : undefined}
                          className={`flex w-full cursor-pointer items-start gap-3 rounded-[14px] border-ink px-3.5 py-3 text-left hover:shadow-hard-md ${p.id === selected.id ? 'bg-mint shadow-hard-md' : 'bg-surface'} ${across ? 'border-[3px]' : 'border-2'}`}
                        >
                          <Token standing={claims.find((c) => c.reading)?.reading ?? 'unknown'} className="mt-0.5 size-[22px]" />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2 font-bold">
                              <span className="line-clamp-2 leading-snug">{source ? sourceLabel(source) : 'A source that no longer exists'}</span>
                              {p.id === selected.id ? <span className="tag shrink-0">open</span> : (startedWork(p) ?? unsavedWork(p.id)) && <span className="tag shrink-0 text-accent">started</span>}
                              {p.status !== 'pending' && (
                                <span className="tag shrink-0">{accepted === 0 ? 'dismissed' : accepted === claims.length ? 'published' : `${accepted} of ${claims.length} published`}</span>
                              )}
                            </span>
                            <span className="mt-0.5 line-clamp-1 text-sm leading-snug text-muted sm:line-clamp-2">
                              {across ? 'Contradicts our recorded position · ' : unread ? 'Not read · ' : ''}
                              {names.join(', ')}
                            </span>
                            {source && <Published source={source} className="mt-0.5 block text-xs leading-snug" />}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
                {list.length > UP_NEXT && (
                  <nav aria-label={tab === 'pending' ? 'Pages of what is waiting' : 'Pages of what was reviewed'} className="flex items-center justify-between gap-2 text-sm font-semibold">
                    <button type="button" className="btn btn-sm min-h-9 px-3" disabled={shownPage === 0} onClick={() => setListPage(shownPage - 1)}>
                      Previous
                    </button>
                    <span className="text-muted tabular-nums">
                      {listFrom + 1}–{Math.min(listFrom + UP_NEXT, list.length)} of {list.length}
                    </span>
                    <button type="button" className="btn btn-sm min-h-9 px-3" disabled={listFrom + UP_NEXT >= list.length} onClick={() => setListPage(shownPage + 1)}>
                      Next
                    </button>
                  </nav>
                )}
              </>
            )}
            <p className="tag mt-1.5 hidden text-[13px] leading-[1.8] font-medium text-faint lg:block">
              J / K move · O open source
              {isEditor && (
                <>
                  <br />A publish · R dismiss (asks first)
                </>
              )}
            </p>
          </aside>
        </div>
      )}
    </div>
  )
}

// An editor's open card. It holds what they have changed on it, none of which
// is written anywhere until the card is published.
function Desk({
  proposal,
  source,
  claims,
  notes,
  contexts,
  mentions,
  behind,
  leaving,
  restored,
  onWork,
  onFinish,
}: {
  proposal: Proposal
  source: Source
  claims: Claim[]
  notes: ProposalNote[]
  contexts: ProposalContext[]
  mentions: ProposalMention[]
  behind: number
  leaving: Leaving | null
  restored: DeskWork | undefined
  // Called with everything on the card whenever the editor changes something.
  onWork: (work: DeskWork) => void
  onFinish: (done: Finish) => void
}) {
  const reviewerId = useSession().id!
  const { tracker } = useTracker()
  const readOnly = proposal.status !== 'pending'
  const [drafts, setDrafts] = useState(() => {
    const begun =
      restored?.drafts ??
      draftEntries(claims, contexts).map((d) => ({ ...d, note: notes.find((n) => n.kind === 'review' && d.items.some((i) => i.id === n.proposal_item_id))?.body ?? '' }))
    // An entry naming an act since marked as the same as another opens as a report of that one. If the mark was there
    // when the editor worked on the card, they chose the act as it came in, and that stays.
    return begun.map((d) => {
      const shown = tracker.actById.has(d.act_id) ? tracker.actById.get(tracker.shownAs(d.act_id)) : undefined
      return shown && shown.id !== (restored?.shownAs?.[d.act_id] ?? d.act_id) ? reportingAct(d, shown) : d
    })
  })
  const [openedWith] = useState(tracker)
  const [reviewNote, setReviewNote] = useState(restored?.reviewNote ?? notes.find((n) => n.kind === 'review' && !n.proposal_item_id)?.body ?? '')
  const [publishedOn, setPublishedOn] = useState(restored?.publishedOn)
  const [error, setError] = useState<string | null>(null)
  const touched = useRef(false)
  const work: DeskWork = { drafts, reviewNote, publishedOn, shownAs: Object.fromEntries(drafts.map((d) => [d.act_id, openedWith.shownAs(d.act_id)])) }
  useEffect(() => {
    if (touched.current) onWork(work)
  }, [drafts, reviewNote, publishedOn])
  const changeDrafts = (update: (drafts: EntryDraft[]) => EntryDraft[]) => {
    touched.current = true
    setDrafts(update)
  }
  const changeReviewNote = (note: string) => {
    touched.current = true
    setReviewNote(note)
  }
  const changePublishedOn = (day: string | null) => {
    touched.current = true
    setPublishedOn(day)
  }

  function finish(dismissAll: boolean) {
    const decide = (d: EntryDraft) => {
      const question = tracker.questionById.get(d.question_id)
      return question && outlook(tracker, d, question, d.reading).across ? decisionOf(d) : null
    }
    try {
      const verdict = { ...verdictOf(drafts, reviewNote, decide, dismissAll), published_on: publishedOn }
      const writes = planReview(tracker, proposal, source, verdict, reviewerId, new Date().toISOString())
      const published = new Set(verdict.entries.filter((e) => e.publish).map((e) => e.decider_id)).size
      const title = `“${sourceLabel(source)}”`
      setError(null)
      onFinish({
        card: { proposalId: proposal.id, title, sentBy: reviewerId, work },
        writes,
        how: published ? 'publishing' : 'dismissing',
        message: `${published ? `Published ${people(published)} from ${title}.` : `Dismissed ${title}.`}${behind ? ' Here is the next card.' : ''}`,
      })
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <HeldTracker held={leaving !== null}>
      <ReviewCard
        proposal={proposal}
        source={source}
        notes={notes}
        mentions={mentions}
        drafts={drafts}
        setDrafts={changeDrafts}
        reviewNote={reviewNote}
        setReviewNote={changeReviewNote}
        publishedOn={publishedOn}
        setPublishedOn={changePublishedOn}
        behind={behind}
        readOnly={readOnly}
        leaving={leaving}
        error={error}
        onPublish={() => finish(false)}
        onDismissAll={() => finish(true)}
      />
    </HeldTracker>
  )
}
