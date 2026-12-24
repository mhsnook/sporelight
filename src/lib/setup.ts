import { useEffect, useState } from 'react'

// Whether this site still needs its first editor, as the Worker answers it.
type SetupCheck = 'checking' | 'needed' | 'not needed' | 'failed'

// Only the Worker's plain yes counts as one: an error or a refusal can be JSON too.
async function askWorker(): Promise<SetupCheck> {
  try {
    const res = await fetch('/api/setup')
    const { needed } = (await res.json()) as { needed?: unknown }
    if (res.ok && typeof needed === 'boolean') return needed ? 'needed' : 'not needed'
  } catch {
    // No answer, or one that is not JSON.
  }
  return 'failed'
}

// `fail` is for a page whose own request found the Worker out of reach.
// Asks again when the page comes back into view, since a tab can stay open long after the site has an editor.
export function useSetupCheck() {
  const [check, setCheck] = useState<SetupCheck>('checking')
  const [timesAsked, setTimesAsked] = useState(0)

  useEffect(() => {
    let superseded = false
    void askWorker().then((answer) => {
      if (!superseded) setCheck(answer)
    })
    return () => {
      superseded = true
    }
  }, [timesAsked])

  useEffect(() => {
    if (check === 'not needed') return
    const askIfVisible = () => {
      if (document.visibilityState === 'visible') setTimesAsked((n) => n + 1)
    }
    document.addEventListener('visibilitychange', askIfVisible)
    return () => document.removeEventListener('visibilitychange', askIfVisible)
  }, [check])

  return {
    check,
    fail: () => setCheck('failed'),
    retry() {
      setCheck('checking')
      setTimesAsked((n) => n + 1)
    },
  }
}
