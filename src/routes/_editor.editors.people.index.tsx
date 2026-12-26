import { Link, createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'
import { everyoneOptions } from '../lib/person-search.ts'
import { useTracker } from '../lib/tracker.tsx'
import { Syncing } from '../components/bits.tsx'
import { EditorsHead } from '../components/EditorsArea.tsx'
import { Field } from '../components/form.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { PersonFinder } from '../components/PersonPicker.tsx'

export const Route = createFileRoute('/_editor/editors/people/')({ component: People, head: () => headTitle('People on file') })

function People() {
  const { tracker, isReady } = useTracker()
  const everyone = useMemo(() => everyoneOptions(tracker), [tracker])
  if (!isReady) return <Syncing />

  return (
    <div className="space-y-6">
      <EditorsHead title="People on file" count={everyone.length} about="Everyone who holds, held or is running for a seat. Someone new is added here, or from a seat on a question’s page.">
        <Link to="/editors/people/new" className="btn btn-sm">
          Add a person
        </Link>
      </EditorsHead>
      <div className="card max-w-3xl p-4">
        <Field label="Find someone" id="people-search">
          <PersonFinder id="people-search" people={everyone} />
        </Field>
      </div>
    </div>
  )
}
