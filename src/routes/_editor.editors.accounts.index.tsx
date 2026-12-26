import { Link, createFileRoute } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import type { Dates } from '../../shared/dates.ts'
import { EDITORS_ID, dayIn, type AccountDates, type AccountRole, type Person } from '../../shared/schema.ts'
import { authClient, isLastEditor, usePeople, useSession } from '../lib/auth.ts'
import { errorText } from '../lib/errors.ts'
import { useDates, useTracker } from '../lib/tracker.tsx'
import { AccountControls, useAccountDates } from '../components/AccountControls.tsx'
import { EditorsHead } from '../components/EditorsArea.tsx'
import { headTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/editors/accounts/')({ component: Accounts, head: () => headTitle('Accounts') })

// A table's heading row and its rows share one column template, so they line up.
const accountCols = 'md:grid-cols-[minmax(0,1fr)_10rem_8rem_8rem_8.5rem]'

function seenText(at: string | null | undefined, timeZone: string, formatDate: Dates['formatDate']) {
  if (!at) return 'Not recorded'
  const day = dayIn(timeZone, new Date(at))
  return day === dayIn(timeZone) ? 'Today' : formatDate(day)
}

function Accounts() {
  const { byId } = usePeople()
  const me = useSession().id
  const dates = useAccountDates(byId.size)

  // The identity the retired editor token wrote as is kept for its reviews, and nobody can act as it.
  const accounts = useMemo(
    () =>
      [...byId.values()]
        .filter((p) => p.id !== EDITORS_ID)
        .sort((a, b) => Number(a.deactivated_at !== null) - Number(b.deactivated_at !== null) || Number(b.id === me) - Number(a.id === me) || (dates[a.id]?.joined ?? '').localeCompare(dates[b.id]?.joined ?? '')),
    [byId, me, dates],
  )

  return (
    <div className="space-y-6">
      <EditorsHead title="Accounts" count={accounts.length} about="Listed by display name. Email addresses are not shown." />
      <div className="card overflow-hidden">
        <div className={`list-head ${accountCols}`}>
          <span>Name</span>
          <span>Role</span>
          <span>Joined</span>
          <span>Last seen</span>
          <span />
        </div>
        <ul>
          {accounts.map((p) => (
            <AccountRow key={p.id} person={p} isMe={p.id === me} lastEditor={isLastEditor(accounts, p.id)} dates={dates[p.id]} />
          ))}
        </ul>
      </div>
    </div>
  )
}

function AccountRow({ person, isMe, lastEditor, dates }: { person: Person; isMe: boolean; lastEditor: boolean; dates: AccountDates | undefined }) {
  const { formatDate } = useDates()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = person.display_name ?? 'No name yet'
  const seen = seenText(dates?.last_seen, useTracker().timeZone, formatDate)
  const joined = dates ? formatDate(dates.joined) : 'Not recorded'
  const deactivated = person.deactivated_at !== null

  async function act(call: () => Promise<{ error: { message?: string } | null }>) {
    setBusy(true)
    setError(null)
    const { error } = await call().catch((err: unknown) => ({ error: { message: errorText(err) } }))
    setBusy(false)
    if (error) setError(error.message ?? 'Not saved.')
  }
  const setRole = (role: AccountRole) => act(() => authClient.admin.setRole({ userId: person.id, role }))

  return (
    <li className={`list-row ${accountCols} ${deactivated ? 'bg-paper text-muted' : ''}`}>
      <div className="min-w-0">
        <p className={`font-bold ${person.display_name ? 'text-ink' : 'font-normal text-faint italic'}`}>
          <Link to="/editors/accounts/$personId" params={{ personId: person.id }} className="link">
            {name}
          </Link>{' '}
          {isMe && <span className="font-normal text-muted">(you)</span>}
          {person.kind === 'agent' && <span className="tag ml-2 text-muted">Agent</span>}
        </p>
        {deactivated && <p className="text-sm">Deactivated {formatDate(person.deactivated_at!)}</p>}
        {person.reviews_stopped_at && <p className="text-sm">Reviews stopped counting {formatDate(person.reviews_stopped_at)}</p>}
        <p className="text-sm text-muted md:hidden">
          Joined {joined} · seen {seen.toLowerCase()}
        </p>
      </div>
      <div>
        {deactivated || person.kind === 'agent' ? (
          <span>{person.role === 'editor' ? 'Editor' : 'Member'}</span>
        ) : (
          <select
            aria-label={`Role of ${name}`}
            className="field min-h-11 py-1.5"
            value={person.role}
            disabled={busy || lastEditor}
            onChange={(e) => void setRole(e.target.value as AccountRole)}
          >
            <option value="member">Member</option>
            <option value="editor">Editor</option>
          </select>
        )}
      </div>
      <span className="hidden md:block">{joined}</span>
      <span className="hidden md:block">{seen}</span>
      <div className="md:text-right">{!isMe && <AccountControls person={person} disabled={busy || lastEditor} />}</div>
      {lastEditor && (
        <p className="border-l-4 border-ink bg-paper px-3 py-1.5 text-sm font-semibold md:col-span-5">
          {name} is the only editor, so this role cannot be changed and this account cannot be deactivated. Make someone else an editor first.
        </p>
      )}
      {error && (
        <p role="status" className="text-sm text-oppose md:col-span-5">
          {error}
        </p>
      )}
    </li>
  )
}
