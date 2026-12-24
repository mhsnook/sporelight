import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { CodeSignIn } from '../components/SignIn.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { postAsReader, setDisplayName, signOut, useSession, useSignedIn } from '../lib/auth.ts'
import { useSetupCheck } from '../lib/setup.ts'

// A new deployment has no editor. The first person to sign in here becomes one.
export const Route = createFileRoute('/setup')({ component: Setup, head: () => headTitle('Set up this site') })

function Step({ n, title, children }: { n?: number; title: string; children?: ReactNode }) {
  return (
    <div className="space-y-1">
      {n && <p className="tag text-faint">Step {n} of 3</p>}
      <h1 className="h-card">{title}</h1>
      {children && <p>{children}</p>}
    </div>
  )
}

function Setup() {
  const navigate = useNavigate()
  const { id, signedIn, role, person, isPending, peopleReady } = useSignedIn()
  const { check, fail, retry } = useSetupCheck()
  // Signing in on this page says yes to being the editor. Someone who arrives
  // already signed in is asked first.
  const [confirmed, setConfirmed] = useState(false)
  const [arrivedSignedIn, setArrivedSignedIn] = useState(false)
  const [granted, setGranted] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)

  useEffect(() => {
    if (isPending) return
    if (signedIn) {
      if (!confirmed) setArrivedSignedIn(true)
    } else {
      setConfirmed(true)
      setArrivedSignedIn(false)
    }
  }, [isPending, signedIn, confirmed])

  // Once signed in and confirmed, ask to be made the first editor.
  useEffect(() => {
    if (!signedIn || !confirmed || check !== 'needed' || granted || refusal) return
    void postAsReader('/api/setup', {}).then(async (res) => {
      if (res.ok) return setGranted(true)
      if (res.status >= 500) return fail()
      setRefusal(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Something went wrong.')
    }, fail)
  }, [signedIn, confirmed, check, granted, refusal])

  // Someone who already has a name has nothing left to do here.
  const done = arrivedSignedIn && role === 'editor' && granted && !!person?.display_name
  useEffect(() => {
    if (done) void navigate({ to: '/news/review', state: { setUpBy: id } })
  }, [done, navigate, id])

  const taken = !granted && (refusal !== null || check === 'not needed')
  const checkFailed = !granted && check === 'failed'
  const waiting = check === 'checking' || isPending || done || (arrivedSignedIn && !peopleReady) || (signedIn && confirmed && !taken && role !== 'editor')

  return (
    <div className="card mx-auto mt-4 max-w-md space-y-4 p-6 sm:mt-12">
      {taken ? (
        <>
          <h1 className="h-card">Set up this site</h1>
          <p>{refusal ?? 'This site already has an editor.'}</p>
          <Link to="/" className="link">
            Go to the home page
          </Link>
        </>
      ) : checkFailed ? (
        <>
          <h1 className="h-card">Set up this site</h1>
          <p>Whether this site already has an editor could not be checked.</p>
          <button type="button" className="btn" onClick={retry}>
            Try again
          </button>
        </>
      ) : waiting ? (
        <p>Checking this site…</p>
      ) : !signedIn ? null : !confirmed ? (
        <UseThisAccount onConfirm={() => setConfirmed(true)} />
      ) : (
        <PickName step={arrivedSignedIn ? undefined : 3} />
      )}
      {/* Hidden, not removed, while a check is out or failed: coming back with the emailed code starts one, and the form holds the step. */}
      {!signedIn && !taken && (
        <div className="space-y-4" hidden={checkFailed || waiting}>
          <CodeSignIn
            signInLabel="Continue"
            heading={(step) =>
              step === 'email' ? <Step n={1} title="Set up this site">This site is being set up. Enter your email and you will be its first editor.</Step> : <Step n={2} title="Enter the code" />
            }
          />
          <p className="text-sm text-faint">This page is shown only while the site has no editor.</p>
        </div>
      )}
    </div>
  )
}

function UseThisAccount({ onConfirm }: { onConfirm: () => void }) {
  const { email } = useSession()
  const { person } = useSignedIn()
  return (
    <>
      <Step title="Set up this site">This site has no editor yet. You are already signed in, and this account can be its first editor.</Step>
      <div className="rounded-xl border-2 border-line p-4">
        {person?.display_name && <p className="font-extrabold">{person.display_name}</p>}
        <p className="text-muted">{email}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={onConfirm}>
          Make this account the editor
        </button>
        <button type="button" className="btn" onClick={() => void signOut()}>
          Use a different account
        </button>
      </div>
    </>
  )
}

function PickName({ step }: { step?: number }) {
  const navigate = useNavigate()
  const { id, person } = useSignedIn()
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaving(true)
    const failed = await setDisplayName(String(new FormData(e.currentTarget).get('display_name')))
    setSaving(false)
    if (failed) return setError(failed)
    void navigate({ to: '/news/review', state: { setUpBy: id } })
  }
  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
      <Step n={step} title="Pick a username">
        It shows next to your reviews and comments. Your email address is never shown.
      </Step>
      <div>
        <label className="label" htmlFor="setup-name">
          Username
        </label>
        <input id="setup-name" name="display_name" required maxLength={60} autoComplete="nickname" defaultValue={person?.display_name ?? ''} className="field" />
      </div>
      <p className="flex items-center gap-2 text-sm">
        You will be an <span className="editor-tag">Editor</span>
      </p>
      {error && <p className="text-sm text-oppose">{error}</p>}
      <button type="submit" className="btn btn-primary" disabled={saving}>
        {saving ? 'Saving…' : 'Finish setting up'}
      </button>
    </form>
  )
}
