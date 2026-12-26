import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from '@tanstack/react-db'
import { datesIn } from '../../shared/dates.ts'
import { CONTACT_SETTING, SERVICE_SETTINGS, type DeploySetting, type Instance } from '../../shared/instance.ts'
import { DATE_STYLES, DEFAULT_TIME_ZONE, SITE_ID, dateStyleOf, dayIn, type DateStyle } from '../../shared/schema.ts'
import { db } from '../lib/db.ts'
import { errorText } from '../lib/errors.ts'
import { readInstance } from '../lib/instance.ts'
import { useDates, useTracker } from '../lib/tracker.tsx'
import { EditorsHead } from '../components/EditorsArea.tsx'
import { Field } from '../components/form.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/editors/site')({ component: Site, head: () => headTitle('General settings') })

function Site() {
  const { isReady } = useTracker()
  return (
    <div className="max-w-3xl space-y-8">
      <EditorsHead
        title="General"
        about={
          <>
            What the site needs before it can follow a question is listed under{' '}
            <Link to="/start" className="link font-semibold">
              Getting started
            </Link>
            .
          </>
        }
      />
      {isReady && <SiteTimeZone />}
      <SiteDateStyle />
      <Deployment />
    </div>
  )
}

// Every zone this browser knows. UTC is not in that list on every browser.
const TIME_ZONES = [...new Set([DEFAULT_TIME_ZONE, ...Intl.supportedValuesOf('timeZone')])]

// Rendered once synced: before the site's row has arrived the zone is only the default, and an update throws.
function SiteTimeZone() {
  const { formatDate } = useDates()
  const { timeZone } = useTracker()
  const [error, setError] = useState<string | null>(null)
  function save(zone: string) {
    setError(null)
    db.site.update(SITE_ID, (s) => void (s.time_zone = zone)).isPersisted.promise.catch((err: unknown) => setError(`Not saved: ${errorText(err)}`))
  }
  return (
    <section>
      <h2 className="mb-3 text-2xl font-extrabold">Time zone</h2>
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">
          The site's day turns over at midnight in this time zone. That day decides who holds a seat, whether a question has closed, and the dates forms start with. It is {formatDate(dayIn(timeZone))} there now.
        </p>
        <Field label="Time zone" id="site-time-zone">
          <select id="site-time-zone" className="field" value={timeZone} onChange={(e) => save(e.target.value)}>
            {(TIME_ZONES.includes(timeZone) ? TIME_ZONES : [timeZone, ...TIME_ZONES]).map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
        </Field>
        {error && (
          <p role="status" className="text-sm text-oppose">
            {error}
          </p>
        )}
      </div>
    </section>
  )
}

// The choice is off until the site's row has arrived: an update to a row that is not there throws.
function SiteDateStyle() {
  const { timeZone } = useTracker()
  const { data } = useLiveQuery((q) => q.from({ row: db.site }))
  const siteRow = data[0]
  const [error, setError] = useState<string | null>(null)
  const today = dayIn(timeZone)
  const failed = (err: unknown) => setError(`Not saved: ${errorText(err)}`)
  function save(style: DateStyle) {
    setError(null)
    try {
      db.site.update(SITE_ID, (s) => void (s.date_style = style)).isPersisted.promise.catch(failed)
    } catch (err) {
      failed(err)
    }
  }
  return (
    <section>
      <h2 className="mb-3 text-2xl font-extrabold">Dates</h2>
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">How dates are written on every page and in the news feed, and how a date is typed into a form. Dates already on file do not change.</p>
        <Field label="Date style" id="site-date-style">
          <select id="site-date-style" className="field" disabled={!siteRow} value={dateStyleOf(siteRow?.date_style)} onChange={(e) => save(dateStyleOf(e.target.value))}>
            {DATE_STYLES.map((style) => {
              const { label, formatDigits, formatDate } = datesIn(style)
              return (
                <option key={style} value={style}>
                  {label}: {formatDigits(today)}, {formatDate(today)}
                </option>
              )
            })}
          </select>
        </Field>
        {error && (
          <p role="status" className="text-sm text-oppose">
            {error}
          </p>
        )}
      </div>
    </section>
  )
}

// What is set where the site is deployed, for reading only.
function Deployment() {
  const [instance, setInstance] = useState<Instance | null | 'asking'>('asking')
  useEffect(() => void readInstance().then(setInstance), [])
  return (
    <section aria-labelledby="connections">
      <h2 id="connections" className="mb-3 text-2xl font-extrabold">
        Contact and connections
      </h2>
      <div className="card px-4 py-2">
        <p className="py-2 text-sm text-muted">These are set where the site is deployed, and cannot be changed here. Variables and bindings are in wrangler.jsonc, and secrets are set with wrangler secret put.</p>
        {instance === 'asking' ? (
          <p className="py-2 text-muted">Reading…</p>
        ) : !instance ? (
          <p className="py-2 font-bold">What this site is connected to could not be read. Reload the page to try again.</p>
        ) : (
          <dl className="divide-y divide-line border-t border-line">
            <Connection name="Contact form" settings={[CONTACT_SETTING]}>
              {instance.contact ? 'It has a mailbox, where messages to the maintainers go.' : 'Not offered: it has no mailbox, or the site is not set up to send email.'}
            </Connection>
            {instance.services.map((service) => (
              <Connection key={service.id} name={service.name} settings={SERVICE_SETTINGS[service.id] ?? []}>
                {service.purpose} {service.note}
              </Connection>
            ))}
          </dl>
        )}
      </div>
    </section>
  )
}

function Connection({ name, settings, children }: { name: string; settings: DeploySetting[]; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1 py-3 @xl:grid-cols-[13rem_minmax(0,1fr)]">
      <dt className="font-bold">{name}</dt>
      <dd className="space-y-1">
        <p>{children}</p>
        {settings.length > 0 && (
          <p className="text-sm text-muted">
            Changed with{' '}
            {settings.map((s, i) => (
              <span key={s.name}>
                {i > 0 && ' and '}
                <code className="wrap-anywhere">{s.name}</code> ({s.kind})
              </span>
            ))}
          </p>
        )}
      </dd>
    </div>
  )
}
