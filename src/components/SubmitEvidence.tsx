import { useState, type FormEvent } from 'react'
import type { FramedQuestion } from '../../shared/framing.ts'
import { ACT_KINDS, DIRECTIONS, type Decider, type Direction } from '../../shared/schema.ts'
import { KIND_CHOICE, formatDate, stanceLabel, standingSentence } from '../lib/position.ts'
import { useTracker } from '../lib/tracker.tsx'
import { postAsReader } from '../lib/auth.ts'
import { SignedInOnly } from './SignIn.tsx'
import { AcrossNotice } from './Story.tsx'

type State = { status: 'idle' | 'sending' } | { status: 'sent'; duplicate: boolean; published: boolean; proposalId: string | null; reading: Direction } | { status: 'error'; message: string }

export function SubmitEvidence({ question, decider, onDone }: { question: FramedQuestion; decider: Decider; onDone: () => void }) {
  const [state, setState] = useState<State>({ status: 'idle' })
  const [copied, setCopied] = useState<'no' | 'yes' | 'refused'>('no')
  const { tracker } = useTracker()

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const text = (name: string) => (f.get(name) as string).trim()
    setState({ status: 'sending' })
    try {
      const res = await postAsReader('/api/proposals', {
        question_id: question.id,
        decider_id: decider.id,
        kind: f.get('kind'),
        reading: f.get('reading'),
        quote: text('quote'),
        source_url: text('source_url'),
        source_title: text('source_title') || null,
        occurred_on: text('occurred_on') || null,
        submitter_note: text('submitter_note') || null,
        website: text('website'),
      })
      const body = (await res.json()) as { error?: string; duplicate?: boolean; published?: boolean; proposal_id?: string | null }
      if (!res.ok) return setState({ status: 'error', message: body.error ?? 'Something went wrong.' })
      const reading = f.get('reading') as Direction
      form.reset()
      setState({ status: 'sent', duplicate: !!body.duplicate, published: !!body.published, proposalId: body.proposal_id ?? null, reading })
    } catch {
      setState({ status: 'error', message: 'Could not reach the server. Try again in a moment.' })
    }
  }

  if (state.status === 'sent') {
    const { duplicate, published } = state
    const across = tracker.acrossFor(question, decider.id, state.reading)
    // Nobody is asked to check what an editor has published.
    const link = state.proposalId && !published ? `${window.location.origin}/news?proposal=${state.proposalId}` : null
    return (
      <div className={`flex flex-col gap-3.5 rounded-2xl border-2 border-ink bg-paper p-4 text-sm ${published ? '' : 'border-dashed'}`}>
        <div>
          <p className="tag text-muted">{duplicate ? 'Already sent' : published ? 'On the record · checked' : 'Sent · not checked yet'}</p>
          <p className="mt-1 font-display text-[22px] leading-[1.15] font-black">
            {duplicate
              ? 'We already have that source for this person and question. If no editor has checked it yet, it is in the review queue.'
              : published
                ? 'It is on the record, checked by you.'
                : 'Thank you. It is on the record as your reading, and an editor will check it.'}
          </p>
        </div>
        {!duplicate &&
          across &&
          (published ? (
            <p className="text-[15px] leading-normal">
              {decider.name}’s page still shows “{standingSentence(across.alignment, question)}”, the position editors set on {formatDate(across.set_at)}. Adding this does not change it.
            </p>
          ) : (
            <AcrossNotice decider={decider} question={question} set={across} yours />
          ))}
        {link && (
          <div className="flex flex-col gap-2.5">
            <p className="text-[15px] leading-normal">Others can check it too. Send them the link: they can compare the words with the source and say what is wrong in the discussion on {decider.name}’s page.</p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  // No clipboard on a page not served securely, and a browser may refuse it.
                  Promise.resolve()
                    .then(() => navigator.clipboard.writeText(link))
                    .then(
                      () => setCopied('yes'),
                      () => setCopied('refused'),
                    )
                }}
              >
                {copied === 'yes' ? 'Link copied' : 'Copy link'}
              </button>
              <span className="font-mono text-[13px] break-all text-muted select-all">{link.replace(/^https?:\/\//, '')}</span>
              {copied === 'refused' && <span className="w-full text-[13px] font-semibold">The browser did not allow the copy. Select the address above to copy it.</span>}
            </div>
          </div>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setState({ status: 'idle' })
              onDone()
            }}
          >
            Done
          </button>
          <button type="button" className="btn" onClick={() => setState({ status: 'idle' })}>
            Send another
          </button>
        </div>
      </div>
    )
  }

  return (
    <SignedInOnly lead="Sign in to add to the record." detail="Your email address is never shown to anyone." action="Sign in to add to the record">
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="label" htmlFor="quote">
            What did {decider.name} say or do?
          </label>
          <textarea id="quote" name="quote" required minLength={10} maxLength={2000} rows={3} className="field" placeholder="Their exact words, or a plain description of the act" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="source_url">
              Link to the source
            </label>
            <input id="source_url" name="source_url" type="url" required className="field" placeholder="https://" />
          </div>
          <div>
            <label className="label" htmlFor="source_title">
              Source name <span className="font-normal normal-case">(optional)</span>
            </label>
            <input id="source_title" name="source_title" maxLength={300} className="field" placeholder="Outlet and headline" />
          </div>
          <div>
            <label className="label" htmlFor="occurred_on">
              Date it happened
            </label>
            <input id="occurred_on" name="occurred_on" type="date" className="field" />
          </div>
          <div>
            <label className="label" htmlFor="kind">
              Kind
            </label>
            <select id="kind" name="kind" className="field">
              {ACT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_CHOICE[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="reading">
              What it shows
            </label>
            <select id="reading" name="reading" className="field">
              {DIRECTIONS.map((d) => (
                <option key={d} value={d}>
                  {stanceLabel(d, question)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="submitter_note">
            Anything the editor should know? <span className="font-normal normal-case">(optional)</span>
          </label>
          <input id="submitter_note" name="submitter_note" maxLength={1000} className="field" />
        </div>
        <div className="hidden" aria-hidden="true">
          <label>
            Website
            <input name="website" tabIndex={-1} autoComplete="off" />
          </label>
        </div>
        {state.status === 'error' && <p className="text-sm text-oppose">{state.message}</p>}
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primary" disabled={state.status === 'sending'}>
            {state.status === 'sending' ? 'Sending…' : 'Send for review'}
          </button>
          <button type="button" className="btn" onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </SignedInOnly>
  )
}
