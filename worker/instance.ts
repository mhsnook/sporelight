import { SIGN_IN_DETAILS_DAYS, SOURCE_URL, type Instance, type OutsideService } from '../shared/instance.ts'
import { providerName } from '../shared/news-run.ts'
import { hasMailbox } from './contact.ts'
import { PROVIDER } from './news.ts'
import { MODEL } from './reader.ts'

// Whether the gateway stores what passes through it is a dashboard setting the
// Worker cannot read, so the maintainers state it. Anything but yes or no is no statement.
function gatewayKeepsCopies(env: Env): boolean | null {
  const stated = (env.AI_GATEWAY_KEEPS_COPIES ?? '').trim().toLowerCase()
  return stated === 'yes' ? true : stated === 'no' ? false : null
}

function modelServices(env: Env): OutsideService[] {
  if (!env.AI) return []
  const keepsCopies = env.AI_GATEWAY ? gatewayKeepsCopies(env) : null
  const model: OutsideService = {
    id: 'workers_ai',
    name: 'Cloudflare Workers AI',
    purpose: `Turns web pages into text and runs the model that reads news articles, ${MODEL}.`,
    // Said only beside what the gateway keeps: alone, it would read as if no copy were kept anywhere.
    ...(keepsCopies !== null && {
      note: 'Zero data retention: Cloudflare states that it does not keep what this model is sent or what it answers, and does not train models on it.',
    }),
  }
  if (!env.AI_GATEWAY) return [model]
  return [
    model,
    {
      id: 'ai_gateway',
      name: 'Cloudflare AI Gateway',
      purpose: 'Carries the requests to the model and the news searches, and limits what they can cost.',
      ...(keepsCopies !== null && {
        note: keepsCopies
          ? 'Keeps a log of what the model is sent and what it answers.'
          : 'The maintainers have set it to keep no copy of what the model is sent or what it answers.',
      }),
    },
    { id: PROVIDER, name: providerName(PROVIDER), purpose: 'Searches the web for news about the open questions.' },
  ]
}

export function describeInstance(env: Env): Instance {
  const contact = hasMailbox(env)
  const services: OutsideService[] = [{ id: 'cloudflare', name: 'Cloudflare', purpose: 'Hosts the site and its database.' }, ...modelServices(env)]
  services.push({
    id: 'wayback_machine',
    name: 'Internet Archive Wayback Machine',
    purpose: env.ARCHIVE_ORG_KEY ? 'Holds archived copies of the sources, and is asked to make one where there is none.' : 'Holds archived copies of the sources, where one already exists.',
  })
  if (env.EMAIL && env.EMAIL_FROM) {
    services.push({ id: 'email', name: 'Cloudflare Email Service', purpose: contact ? 'Sends sign-in codes, and messages to the maintainers.' : 'Sends sign-in codes.' })
  }
  return { contact, source_url: SOURCE_URL, retention: { sign_in_details_days: SIGN_IN_DETAILS_DAYS }, services }
}
