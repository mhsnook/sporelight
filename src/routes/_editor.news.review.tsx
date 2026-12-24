import { Link, createFileRoute, useLocation } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { useLiveQuery } from '@tanstack/react-db'
import type { FramedQuestion } from '../../shared/framing.ts'
import { isUnreadLead, type Direction, type Proposal, type ProposalContext, type ProposalItem, type ProposalMention, type ProposalNote, type Source } from '../../shared/schema.ts'
import { postAsReader, useSession } from '../lib/auth.ts'
import { db } from '../lib/db.ts'
import { errorText } from '../lib/errors.ts'
import { reviewSender } from '../lib/review.ts'
import { planReview, type Write } from '../lib/review-plan.ts'
import { groupBy } from '../lib/build-tracker.ts'
import { claimOf, type Claim } from '../lib/claims.ts'
import type { SentCard, Unsaved, Work } from '../lib/review-sender.ts'
import { decisionOf, draftEntries, outlook, proposalIsAcross, reportingAct, verdictOf, type EntryDraft } from '../lib/review-form.ts'
import { narrowQueue, tallyQueue, type QuestionTally } from '../lib/queue-filter.ts'
import { HeldTracker, useDates, useTracker } from '../lib/tracker.tsx'
import { KIND_LABEL, sourceLabel, stanceLabel, WEIGHT_LABEL } from '../lib/position.ts'
import { Published } from '../components/Story.tsx'
import { trialView, type TrialResponse, type TrialView } from '../lib/reader-trial.ts'
import { Marked, splitPassage } from '../components/RecordItem.tsx'
import { NotFound, ProgressBar, Syncing, Token } from '../components/bits.tsx'
import { NewsSearch } from '../components/NewsSearch.tsx'
import { Reveal } from '../components/review/Reveal.tsx'
import { ReviewCard, isShortcut, people } from '../components/review/ReviewCard.tsx'
import { headTitle } from '../components/PageTitle.tsx'

// `proposal` is the one a link was about, whose card is opened first.
type QueueSearch = { question?: string; proposal?: string }

export const Route = createFileRoute('/_editor/news/review')({
  component: Queue,
  head: () => headTitle('Review queue'),
  validateSearch: (s: Record<string, unknown>): QueueSearch => ({
    question: typeof s.question === 'string' && s.question ? s.question : undefined,
    proposal: typeof s.proposal === 'string' && s.proposal ? s.proposal : undefined,
  }),
})

// How many questions the row above the waiting list shows before "more".
const BUSIEST = 6

// How many proposals one page of the list beside the open card holds.
const UP_NEXT = 12
// How long the open card takes to leave before the next one arrives.
const LEAVE_MS = 470
const TOAST_MS = 4200

type Finish = { card: SentCard; writes: Write[]; how: 'publishing' | 'dismissing'; message: string }

function Queue() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { tracker, isReady } = useTracker()
  const question = search.question ? tracker.questionBySlug.get(search.question) : undefined
  const proposals = useLiveQuery((q) => q.from({ row: db.proposals }))
  const allItems = useLiveQuery((q) => q.from({ row: db.proposal_items }))
  const { id: personId } = useSession()
  const setUpBy = useLocation({ select: (l) => l.state.setUpBy })
  const allNotes = useLiveQuery((q) => q.from({ row: db.proposal_notes }))
  const allContexts = useLiveQuery((q) => q.from({ row: db.proposal_contexts }))
  const allMentions = useLiveQuery((q) => q.from({ row: db.proposal_mentions }))
  const [tab, setTab] = useState<'pending' | 'reviewed'>('pending')
  const [selectedId, setSelectedId] = useState<string | null>(search.proposal ?? null)
  const [listPage, setListPage] = useState(0)
  // The proposal as it was when it was sent: its own row says it is reviewed from then on.
  const [sent, setSent] = useState<{ proposal: Proposal; how: Finish['how'] } | null>(null)
  const [toast, setToast] = useState<{ text: string; shown: boolean; proposalId?: string }>({ text: '', shown: false })
  // What the editor had on each card they turned away from.
  const [started, setStarted] = useState<Record<string, Work>>({})
  const allUnsaved = useSyncExternalStore(reviewSender.subscribe, reviewSender.unsaved)
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(
    () => () => {
      clearTimeout(leaveTimer.current)
      clearTimeout(toastTimer.current)
    },
    [],
  )

  const itemsByProposal = useMemo(() => {
    const grouped = groupBy(allItems.data, (i) => i.proposal_id)
    for (const items of grouped.values()) items.sort((a, b) => a.sort - b.sort)
    return grouped
  }, [allItems.data])
  const itemsOf = (proposalId: string) => itemsByProposal.get(proposalId) ?? []
  const claimsOf = (proposal: Proposal) => itemsOf(proposal.id).map((item) => claimOf(tracker, proposal, item))
  // Proposals with a claim across from a position editors set. Those are checked first.
  const { pending, reviewed, acrossIds } = useMemo(() => {
    const waiting = proposals.data.filter((p) => p.status === 'pending')
    const acrossIds = new Set(waiting.filter((p) => proposalIsAcross(tracker, (itemsByProposal.get(p.id) ?? []).map((item) => claimOf(tracker, p, item)))).map((p) => p.id))
    return {
      acrossIds,
      pending: waiting.sort((a, b) => Number(acrossIds.has(b.id)) - Number(acrossIds.has(a.id)) || a.created_at.localeCompare(b.created_at)),
      reviewed: proposals.data.filter((p) => p.status !== 'pending').sort((a, b) => (b.reviewed_at ?? '').localeCompare(a.reviewed_at ?? '')),
    }
  }, [proposals.data, itemsByProposal, tracker])
  const tallies = useMemo(() => tallyQueue(tracker, pending, itemsOf, new Date()), [tracker, pending, itemsByProposal])
  // The question filter narrows only what is waiting.
  const narrowed = useMemo(() => (question ? narrowQueue(tracker, pending, itemsOf, question.id) : pending), [tracker, pending, itemsByProposal, question])
  const list = tab === 'pending' ? narrowed : reviewed
  const chooseQuestion = (slug: string | undefined) => navigate({ search: { question: slug }, replace: true, resetScroll: false })
  // A failed write is rolled back, which returns its proposal to the queue, unless another editor has reviewed it.
  const { unsaved, reviewedFirst } = useMemo(() => {
    const mine = allUnsaved.filter((c) => c.sentBy === personId)
    const isIn = (rows: Proposal[]) => (c: Unsaved) => rows.some((p) => p.id === c.proposalId)
    return { unsaved: mine.filter(isIn(pending)), reviewedFirst: mine.filter(isIn(reviewed.filter((p) => p.reviewed_by !== personId))) }
  }, [allUnsaved, personId, pending, reviewed])
  const unsavedWork = (proposalId: string) => unsaved.find((c) => c.proposalId === proposalId)?.work
  const lastFailure = unsaved.at(-1)?.failure ?? 0
  // The card a link was about stays open over one that failed before the page was opened. That one is still named above it.
  const openedFailure = useRef(search.proposal ? (reviewSender.unsaved().at(-1)?.failure ?? 0) : 0)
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
  }, [selected?.id, tab, question?.id])

  // A card whose write failed is opened again, under the message at the top of the page.
  useEffect(() => {
    // An earlier failure becomes the last one when a later card is saved. It was opened already.
    if (lastFailure <= openedFailure.current) return
    openedFailure.current = lastFailure
    setSelectedId(unsaved.at(-1)!.proposalId)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [lastFailure])

  if (!isReady || !proposals.isReady || !allItems.isReady || !allNotes.isReady || !allContexts.isReady || !allMentions.isReady) return <Syncing />
  if (search.question && !question) {
    return (
      <div className="pb-16 text-center">
        <NotFound what="question" />
        <Link to="/news/review" search={{}} className="link">
          See the whole queue
        </Link>
      </div>
    )
  }

  const hideToastOf = (proposalId: string) => setToast((t) => (t.proposalId === proposalId ? { ...t, shown: false } : t))

  // The writes are sent at once. The card then takes its time to leave, and the next one comes up from the stack.
  function finish(proposal: Proposal, { card, writes, how, message }: Finish) {
    if (leaving) return
    void reviewSender.send(card, writes)
    setSent({ proposal, how })
    // The link has done its work, so a reload or Back does not look for this card.
    if (proposal.id === search.proposal) void navigate({ search: { question: search.question }, replace: true, resetScroll: false })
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

  const linkIsOver = search.proposal !== undefined && search.proposal !== sent?.proposal.id && !pending.some((p) => p.id === search.proposal)
  const total = pending.length + reviewed.length
  const tabClass = (t: typeof tab) => (tab === t ? 'font-black' : 'link cursor-pointer font-semibold')

  return (
    <div>
      {setUpBy === personId && <p className="mb-6 rounded-xl border-2 border-ink bg-mint px-4 py-2.5 font-semibold">The site is set up. You are its first editor.</p>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <h1 className="h-page">Review queue</h1>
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
        <NewsSearch />
      </div>

      <ReadArticleTrial />

      {linkIsOver && (
        <p role="status" className="mt-5 rounded-xl border-2 border-ink bg-surface px-3.5 py-2.5 font-bold">
          The proposal this link is for is no longer waiting for review.{selected && ' The card below is a different one.'}
        </p>
      )}
      <Reveal open={toast.shown && !allUnsaved.some((c) => c.proposalId === toast.proposalId)}>
        <p role="status" className="mt-5 rounded-xl border-2 border-ink bg-mint px-3.5 py-2.5 font-bold">
          {toast.text}
        </p>
      </Reveal>
      {[...unsaved, ...reviewedFirst].map((c) => (
        <p key={c.proposalId} role="alert" className="mt-5 rounded-xl border-2 border-ink bg-oppose/15 px-3.5 py-2.5 font-bold">
          Not saved: {c.title}
          {unsaved.includes(c) ? (
            ` (${c.reason})`
          ) : (
            <>
              . Another editor reviewed it first.{' '}
              <button type="button" className="link cursor-pointer" onClick={() => (hideToastOf(c.proposalId), reviewSender.forget(c.proposalId))}>
                Close
              </button>
            </>
          )}
        </p>
      ))}

      {tab === 'pending' && <QuestionFilter tallies={tallies} chosen={question} onChoose={chooseQuestion} />}

      {!selected || !selectedSource ? (
        <div className="card card-lg mt-10 bg-mint px-5 py-7 text-center sm:mt-12 sm:p-12">
          <h2 className="text-2xl font-black sm:text-[32px]">
            {selected ? 'This proposal points at a source that no longer exists.' : tab === 'reviewed' ? 'Nothing reviewed yet.' : question ? `Nothing is waiting on ${question.short_title}.` : 'The queue is empty.'}
          </h2>
          {!selected && tab === 'pending' && !question && <p className="mt-2 text-[15px] sm:text-[17px]">Every lead has been reviewed. The news search runs once a day.</p>}
          {question && (
            <button type="button" className="link mt-3 cursor-pointer font-semibold" onClick={() => chooseQuestion(undefined)}>
              Show every question
            </button>
          )}
        </div>
      ) : (
        <Desk
          key={`${tab}:${selected.id}`}
          restored={started[selected.id] ?? unsavedWork(selected.id)}
          onLeave={(work) => {
            setStarted(({ [selected.id]: _, ...rest }) => (work ? { ...rest, [selected.id]: work } : rest))
            if (work) reviewSender.keepWork(selected.id, work)
          }}
          proposal={selected}
          source={selectedSource}
          claims={claimsOf(selected)}
          notes={allNotes.data.filter((n) => n.proposal_id === selected.id)}
          contexts={allContexts.data.filter((c) => c.proposal_id === selected.id)}
          mentions={allMentions.data.filter((m) => m.proposal_id === selected.id)}
          behind={behind}
          leaving={leavingHere?.how ?? null}
          onFinish={(done) => finish(selected, done)}
        >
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
                        className={`flex w-full cursor-pointer items-start gap-3 rounded-[14px] border-ink px-3.5 py-3 text-left hover:shadow-hard-md ${p.id === selected.id ? 'bg-mint shadow-hard-md' : 'bg-surface'} ${across ? 'border-[3px]' : unread ? 'border-2 border-dashed' : 'border-2'}`}
                      >
                        <Token standing={claims.find((c) => c.reading)?.reading ?? 'unknown'} className="mt-0.5 size-[22px]" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2 font-bold">
                            <span className="line-clamp-2 leading-snug">{source ? sourceLabel(source) : 'A source that no longer exists'}</span>
                            {p.id === selected.id ? <span className="tag shrink-0">open</span> : (started[p.id] ?? unsavedWork(p.id)) && <span className="tag shrink-0 text-accent">started</span>}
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
            <br />A publish · R dismiss (asks first)
          </p>
        </Desk>
      )}
    </div>
  )
}

// The questions with proposals waiting, busiest first. Choosing one narrows the queue to it and what is under it.
function QuestionFilter({
  tallies,
  chosen,
  onChoose,
}: {
  tallies: QuestionTally[]
  chosen: FramedQuestion | undefined
  onChoose: (slug: string | undefined) => void
}) {
  const [showAll, setShowAll] = useState(false)
  if (!tallies.length) return null
  const shown = showAll ? tallies : tallies.filter((t, i) => i < BUSIEST || t.question.id === chosen?.id)
  return (
    <div role="group" aria-label="Questions with proposals waiting" className="mt-6 flex flex-col gap-2">
      <h2 className="text-base font-black sm:text-lg">By question</h2>
      <div className="flex flex-wrap gap-1.5">
        {shown.map(({ question, waiting, lastDay }) => {
          const on = question.id === chosen?.id
          return (
            <button
              key={question.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChoose(on ? undefined : question.slug)}
              className={`cursor-pointer rounded-[10px] border-2 border-ink px-2.5 py-1 text-left text-sm leading-tight hover:shadow-hard-md ${on ? 'bg-mint shadow-hard-md' : 'bg-surface'}`}
            >
              <span className="block font-bold">{question.short_title}</span>
              <span className="block text-xs text-muted tabular-nums">
                {waiting ? `${waiting} waiting` : 'nothing waiting'}
                {lastDay ? `, ${lastDay} in the last day` : ''}
              </span>
            </button>
          )
        })}
        {tallies.length > shown.length && (
          <button type="button" className="link cursor-pointer text-sm font-semibold" onClick={() => setShowAll(true)}>
            {tallies.length - shown.length} more
          </button>
        )}
      </div>
      {chosen && (
        <p className="text-sm">
          Showing <b>{chosen.short_title}</b> only.{' '}
          <button type="button" className="link cursor-pointer font-semibold" onClick={() => onChoose(undefined)}>
            Show every question
          </button>
        </p>
      )}
    </div>
  )
}

// The open card and what sits beside it. It holds what the editor has changed
// on the card, none of which is written anywhere until the card is published.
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
  onLeave,
  onFinish,
  children,
}: {
  proposal: Proposal
  source: Source
  claims: Claim[]
  notes: ProposalNote[]
  contexts: ProposalContext[]
  mentions: ProposalMention[]
  behind: number
  leaving: Finish['how'] | null
  restored: Work | undefined
  // Called when the editor turns to another card: with their work if they changed anything, or nothing.
  onLeave: (work: Work | undefined) => void
  onFinish: (done: Finish) => void
  children: ReactNode
}) {
  // The editor layout renders this only for a signed-in editor.
  const reviewerId = useSession().id!
  const { tracker } = useTracker()
  const readOnly = proposal.status !== 'pending'
  const [drafts, setDrafts] = useState(
    () =>
      restored?.drafts ??
      draftEntries(claims, contexts).map((d) => {
        const note = notes.find((n) => n.kind === 'review' && d.items.some((i) => i.id === n.proposal_item_id))?.body ?? ''
        // An item naming an act since marked as the same as another starts as a report of that one.
        const shown = tracker.actById.has(d.act_id) ? tracker.actById.get(tracker.shownAs(d.act_id)) : undefined
        return { ...(shown && shown.id !== d.act_id ? reportingAct(d, shown) : d), note }
      }),
  )
  const [reviewNote, setReviewNote] = useState(restored?.reviewNote ?? notes.find((n) => n.kind === 'review' && !n.proposal_item_id)?.body ?? '')
  const [publishedOn, setPublishedOn] = useState(restored?.publishedOn)
  const [error, setError] = useState<string | null>(null)
  // What to hand back on leaving. A card that was sent hands back nothing: its work is kept only if the write fails.
  const leaveWith = useRef<Work | undefined>(restored)
  const touched = useRef(restored !== undefined)
  leaveWith.current = touched.current && !leaving ? { drafts, reviewNote, publishedOn } : undefined
  useEffect(() => () => onLeave(leaveWith.current), [])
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
        card: { proposalId: proposal.id, title, sentBy: reviewerId, work: { drafts, reviewNote, publishedOn } },
        writes,
        how: published ? 'publishing' : 'dismissing',
        message: `${published ? `Published ${people(published)} from ${title}.` : `Dismissed ${title}.`}${behind ? ' Here is the next card.' : ''}`,
      })
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <div className="mt-7 grid grid-cols-[minmax(0,1fr)] items-start gap-9 lg:grid-cols-[minmax(0,1fr)_340px]">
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
      <aside className="flex flex-col gap-2.5 lg:sticky lg:top-18">{children}</aside>
    </div>
  )
}

// Runs the article reader on one page without queueing anything, to see what
// the model makes of it.
function ReadArticleTrial() {
  const { tracker } = useTracker()
  const [view, setView] = useState<TrialView | null>(null)
  const [running, setRunning] = useState(false)
  const groups = tracker.bodiesInOrder
    .map((body) => ({ body, questions: [...tracker.questionById.values()].filter((q) => !q.parent_id && q.body_id === body.id).sort((a, b) => Number(b.is_hot) - Number(a.is_hot) || a.short_title.localeCompare(b.short_title)) }))
    .filter((g) => g.questions.length > 0)
  const firstHot = groups.flatMap((g) => g.questions).find((q) => q.is_hot)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const questionId = String(f.get('trial_question'))
    setView(null)
    setRunning(true)
    try {
      const res = await postAsReader('/api/read-article', { url: f.get('trial_url'), question_id: questionId })
      const names = {
        person: (id: string) => tracker.deciderById.get(id)?.name ?? id,
        question: (id: string) => tracker.questionById.get(id)?.short_title ?? id,
        shows: (alignment: Direction, id: string) => {
          const about = tracker.questionById.get(id)
          return about ? stanceLabel(alignment, about) : alignment
        },
      }
      setView(trialView((await res.json()) as TrialResponse, names, names.question(questionId)))
    } catch (err) {
      setView({ kind: 'message', headline: 'The reader could not try this page.', detail: String(err) })
    } finally {
      setRunning(false)
    }
  }

  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-sm font-bold">Try the article reader on one page</summary>
      <form onSubmit={onSubmit} onInput={() => setView(null)} className="mt-3 flex flex-col gap-3">
        <p className="text-sm text-muted">Fetches the page and has the model read it for everyone on the question’s roster it names. Shows what would be queued; queues nothing.</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_20rem_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="trial_url">
              Article URL
            </label>
            <input id="trial_url" name="trial_url" type="url" required className="field" />
          </div>
          <div>
            <label className="label" htmlFor="trial_question">
              Question
            </label>
            <select id="trial_question" name="trial_question" className="field" defaultValue={firstHot?.id}>
              {groups.map(({ body, questions }) => (
                <optgroup key={body.id} label={body.name}>
                  {questions.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.short_title}
                      {q.is_hot ? ' (in the news)' : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <button className="btn btn-sm" disabled={running}>
            {running ? 'Reading…' : 'Read it'}
          </button>
        </div>
        {running && <p className="text-sm text-muted">Fetching the page and waiting for the model. This takes up to half a minute.</p>}
        {view && <TrialResult view={view} />}
      </form>
    </details>
  )
}

function TrialResult({ view }: { view: TrialView }) {
  const { formatDate } = useDates()
  const pageText = view.article && (
    <details className="text-sm">
      <summary className="cursor-pointer font-semibold">
        What the reader got from the page ({view.article.chars.toLocaleString()} characters{view.article.truncated ? ', cut short' : ''})
      </summary>
      <p className="mt-2 whitespace-pre-wrap text-muted">{view.article.opening}…</p>
    </details>
  )
  const readFor = view.readFor && view.readFor.length > 0 && (
    <p className="text-sm">
      <span className="font-semibold">Read for:</span> {view.readFor.join(', ')}. <span className="text-muted">Anyone else on the roster was not named in a way the reader recognises.</span>
    </p>
  )
  if (view.kind === 'message') {
    return (
      <div className="flex flex-col gap-2 rounded-[14px] border-2 border-dashed border-line bg-paper p-4" role="status">
        <p className="font-bold">{view.headline}</p>
        <p className="text-sm text-muted">{view.detail}</p>
        {readFor}
        {pageText}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3 rounded-[14px] border-2 border-line bg-paper p-4" role="status">
      <p className="font-bold">{view.acts.length === 0 ? 'Nothing would be queued: the model found no act in this page.' : `Would queue ${view.acts.length} ${view.acts.length === 1 ? 'entry' : 'entries'}.`}</p>
      {readFor}
      {view.acts.map((a, i) => {
        const split = splitPassage(a.passage, a.quote)
        return (
          <article key={i} className="flex flex-col gap-1.5 rounded-[12px] border-2 border-ink bg-surface p-3">
            <p className="text-sm">
              <span className="font-bold">{a.person}</span> · {a.question} · {KIND_LABEL[a.kind]} · {a.shows} · {WEIGHT_LABEL[a.weight]}
              {a.occurredOn ? ` · ${formatDate(a.occurredOn)}` : ''}
            </p>
            <p className="leading-relaxed text-muted">{split ? <Marked {...split} /> : <Marked before="" mark={a.quote} after="" />}</p>
            <p className="text-xs text-muted">Model’s reason: {a.reason}</p>
          </article>
        )
      })}
      {view.dropped.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold">Left out</p>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-muted">
            {view.dropped.map((d, i) => (
              <li key={i}>
                {d.person} on {d.question}: “{d.quote}” {d.why}.
              </li>
            ))}
          </ul>
        </div>
      )}
      {view.named.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold">Named, with nothing to record</p>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-muted">
            {view.named.map((n, i) => (
              <li key={i}>
                {n.person}: “{n.words}”
              </li>
            ))}
          </ul>
        </div>
      )}
      {pageText}
    </div>
  )
}
