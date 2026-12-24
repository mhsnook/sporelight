// What a running instance says about itself.
export type Instance = {
  // Whether the maintainers have a mailbox that messages can be sent to.
  contact: boolean
  source_url: string
  retention: { sign_in_details_days: number }
  services: { id: string; name: string; purpose: string; note?: string }[]
}

export type ContactTopic = 'general' | 'removal'
export type ContactMessage = { topic: ContactTopic; message: string; reply_to?: string; website: string }

const WAIT_MS = 4000

// Null when the instance does not say, so a page can leave out what depends on it.
export async function readInstance(): Promise<Instance | null> {
  try {
    const res = await fetch('/api/instance', { signal: AbortSignal.timeout(WAIT_MS) })
    return res.ok ? ((await res.json()) as Instance) : null
  } catch {
    return null
  }
}

const REFUSED: Record<number, string> = {
  400: 'That could not be sent. Check the message, and the email address if you gave one.',
  429: 'That is a lot of messages in a short time. Give it a minute, then send it again.',
  503: 'The mailbox could not take the message. What you wrote is still here, so you can try again later.',
}

// Returns why the message was not sent, or null when it was.
export async function sendMessage(message: ContactMessage): Promise<string | null> {
  try {
    const res = await fetch('/api/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(message) })
    return res.status === 204 ? null : (REFUSED[res.status] ?? 'Something went wrong, and the message was not sent. Try again in a moment.')
  } catch {
    return 'Could not reach the server. Try again in a moment.'
  }
}
