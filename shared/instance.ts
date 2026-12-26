import { z } from 'zod'

// What a running instance says about itself at /api/instance. The page about
// the site is built from it, so nothing about who runs one is written in the code.

export const SOURCE_URL = 'https://github.com/mhsnook/sporelight'

// How long the IP address and browser kept with each sign-in stay.
export const SIGN_IN_DETAILS_DAYS = 14

export type OutsideService = { id: string; name: string; purpose: string; note?: string }

export type Instance = {
  // Whether a message sent to /api/contact has a mailbox to go to.
  contact: boolean
  source_url: string
  retention: { sign_in_details_days: number }
  services: OutsideService[]
}

// What a deployment sets to change what `describeInstance` reports, by the id of the service.
export type DeploySetting = { name: string; kind: 'variable' | 'secret' | 'binding' }
export const CONTACT_SETTING: DeploySetting = { name: 'CONTACT_TO', kind: 'secret' }
export const SERVICE_SETTINGS: Record<string, DeploySetting[]> = {
  cloudflare: [],
  workers_ai: [{ name: 'AI', kind: 'binding' }],
  ai_gateway: [
    { name: 'AI_GATEWAY', kind: 'variable' },
    { name: 'AI_GATEWAY_KEEPS_COPIES', kind: 'variable' },
  ],
  exa: [{ name: 'AI_GATEWAY', kind: 'variable' }],
  wayback_machine: [{ name: 'ARCHIVE_ORG_KEY', kind: 'secret' }],
  email: [
    { name: 'EMAIL', kind: 'binding' },
    { name: 'EMAIL_FROM', kind: 'variable' },
  ],
}

export const CONTACT_TOPICS = ['general', 'removal'] as const
export type ContactTopic = (typeof CONTACT_TOPICS)[number]
export const CONTACT_MESSAGE_MAX = 5000

const blankIsAbsent = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value)

export const contactInputSchema = z.object({
  topic: z.enum(CONTACT_TOPICS),
  message: z.string().trim().min(1).max(CONTACT_MESSAGE_MAX),
  reply_to: z.preprocess(blankIsAbsent, z.string().trim().max(254).pipe(z.email()).optional()),
  // The path the form was opened on. One that does not look like a path is left out; the message still goes.
  page: z
    .string()
    .max(300)
    .regex(/^\/\S*$/)
    .optional()
    .catch(undefined),
})
export type ContactInput = z.infer<typeof contactInputSchema>
