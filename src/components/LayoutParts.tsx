import { Link, retainSearchParams, useSearch } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useSetupCheck } from '../lib/setup.ts'
import { openSignIn } from './SignIn.tsx'

// Set by the links on /start, to the slug of the question chosen there or to nothing when there is none.
// It is kept from one of an editor's pages to the next, so it outlasts saving a form.
type StartSearch = { start?: string }
export const startSearch = {
  validateSearch: (s: Record<string, unknown>): StartSearch => ({ start: typeof s.start === 'string' ? s.start : undefined }),
  search: { middlewares: [retainSearchParams<StartSearch>(['start'])] },
}

// The way back for an editor who came from /start.
export function BackToStart() {
  const { start } = useSearch({ strict: false })
  if (start === undefined) return null
  return (
    <p className="mb-6">
      <Link to="/start" search={{ question: start || undefined }} className="link text-sm font-semibold">
        Back to getting started
      </Link>
    </p>
  )
}

// Shown in place of a page to someone who may not open it. `children` say who may.
export function ClosedPage({ title, offerSignIn, children }: { title: string; offerSignIn: boolean; children: ReactNode }) {
  return (
    <div className="card mx-auto mt-8 max-w-md space-y-4 p-6">
      <h1 className="text-[28px] font-black">{title}</h1>
      <p>{children}</p>
      {offerSignIn && (
        <button type="button" className="btn btn-primary" onClick={() => openSignIn()}>
          Sign in
        </button>
      )}
      <FirstEditorLink />
    </div>
  )
}

function FirstEditorLink() {
  const { check } = useSetupCheck()
  if (check !== 'needed') return null
  return (
    <p className="text-sm text-faint">
      This site has no editor yet. <Link to="/setup" className="link">Make the first editor</Link>.
    </p>
  )
}
