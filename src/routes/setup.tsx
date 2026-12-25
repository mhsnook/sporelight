import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { CodeSignIn } from '../components/SignIn.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { postAsReader, rereadSession, setDisplayName, signOut, useSession, useSignedIn } from '../lib/auth.ts'
import { hemicycleLayout } from '../lib/hemicycle.ts'
import { SPECTRUM } from '../lib/position.ts'
import { useSetupCheck } from '../lib/setup.ts'
import { Logo, SeatToken } from '../components/bits.tsx'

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
  const [begun, setBegun] = useState(false)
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
      if (res.ok) {
        setGranted(true)
        // The room asks for this too, but only of a socket already open under this person.
        return rereadSession()
      }
      if (res.status >= 500) return fail()
      setRefusal(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Something went wrong.')
    }, fail)
  }, [signedIn, confirmed, check, granted, refusal])

  // Someone who already has a name has nothing left to do here.
  const done = arrivedSignedIn && role === 'editor' && granted && !!person?.display_name
  useEffect(() => {
    if (done) void navigate({ to: '/start', state: { setUpBy: id } })
  }, [done, navigate, id])

  // An editor with no name was made one here and left before choosing it, so they go back to that step. It is kept
  // once seen: the saved name can arrive before the page has moved on.
  const [backToName, setBackToName] = useState(false)
  const unnamedEditor = signedIn && !granted && check === 'not needed' && (backToName || (role === 'editor' && peopleReady && !person?.display_name))
  useEffect(() => {
    if (unnamedEditor) setBackToName(true)
  }, [unnamedEditor])

  const findingName = !granted && role === 'editor' && !peopleReady
  const taken = !granted && !unnamedEditor && !findingName && (refusal !== null || check === 'not needed')
  const checkFailed = !granted && check === 'failed'
  const waiting = check === 'checking' || isPending || done || findingName || (arrivedSignedIn && !peopleReady) || (signedIn && confirmed && !taken && role !== 'editor')

  if (check === 'needed' && !begun && !waiting && !granted) return <TitleScreen onBegin={() => setBegun(true)} />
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
      ) : !signedIn ? null : !confirmed && !unnamedEditor ? (
        <UseThisAccount onConfirm={() => setConfirmed(true)} />
      ) : (
        <PickName step={arrivedSignedIn ? undefined : 3} setUpBy={unnamedEditor ? undefined : id} />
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

const TITLE_SEATS = 180
const TITLE_LAYOUT = hemicycleLayout(TITLE_SEATS)
const TITLE_COLOURS = SPECTRUM.filter((standing) => standing !== 'unknown')

// The first thing shown on a site with no editor.
function TitleScreen({ onBegin }: { onBegin: () => void }) {
  const r = TITLE_LAYOUT.dotRadius * 100
  const edge = 100 + r * 1.2
  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center gap-6 pt-2 text-center sm:pt-6">
      <div className="relative w-full">
        <svg viewBox={`${-edge} ${-edge} ${edge * 2} ${edge + r * 1.5}`} aria-hidden className="block w-full">
          {TITLE_LAYOUT.dots.map((dot, i) => (
            <SeatToken key={i} cx={dot.x * 100} cy={dot.y * 100} r={r} standing={TITLE_COLOURS[Math.floor((i * TITLE_COLOURS.length) / TITLE_SEATS)]} />
          ))}
        </svg>
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 sm:gap-3">
          <span className="sm:scale-150">
            <Logo />
          </span>
          <h1 className="text-xl leading-none font-black sm:text-[44px]">Sporelight</h1>
        </div>
      </div>
      <p className="font-display text-2xl leading-tight font-extrabold sm:text-[32px]">Follow civic decisions as they happen.</p>
      <button type="button" className="btn btn-lg btn-primary" onClick={onBegin}>
        Set up this site
      </button>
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

// `setUpBy` is the person who has just been made the first editor, for the page they go on to.
function PickName({ step, setUpBy }: { step?: number; setUpBy?: string }) {
  const navigate = useNavigate()
  const { person } = useSignedIn()
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaving(true)
    const failed = await setDisplayName(String(new FormData(e.currentTarget).get('display_name')))
    setSaving(false)
    if (failed) return setError(failed)
    void navigate({ to: '/start', state: { setUpBy } })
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
