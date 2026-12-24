import type { ContactInput, ContactTopic } from '../shared/instance.ts'

export const hasMailbox = (env: Env): boolean => Boolean(env.EMAIL && env.EMAIL_FROM && env.CONTACT_TO?.trim())

const SUBJECTS: Record<ContactTopic, string> = {
  general: 'Sporelight: message to the maintainers',
  removal: 'Sporelight: request to remove something',
}

// The sender's words go in the text, after everything the Worker says, so they
// cannot pass for it. Of what they typed, only the checked reply address reaches a header.
export async function sendToMaintainers(env: Env, input: ContactInput, site: string, personId: string | null): Promise<boolean> {
  const { topic, message, reply_to, page } = input
  const text = [
    `Topic: ${topic}`,
    `Sent from: ${site}${page ?? ''}`,
    personId ? `Sender: signed in, person id ${personId}` : 'Sender: not signed in',
    reply_to ? 'Replying to this email writes to the address the sender typed, which has not been checked.' : 'The sender left no address to reply to.',
    '',
    'Their message:',
    '',
    message,
  ].join('\n')
  try {
    await env.EMAIL.send({
      from: { email: env.EMAIL_FROM, name: 'Sporelight' },
      to: env.CONTACT_TO.trim(),
      ...(reply_to && { replyTo: reply_to }),
      subject: SUBJECTS[topic],
      text,
    })
    return true
  } catch (e) {
    // The code alone: the error's message can quote an email address.
    console.error('message to the maintainers not sent', (e as { code?: string }).code ?? 'no error code')
    return false
  }
}
