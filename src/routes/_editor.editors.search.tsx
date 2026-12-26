import { createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'
import { bodyOptions, everyoneOptions, questionOptions } from '../lib/person-search.ts'
import { useTracker } from '../lib/tracker.tsx'
import { EditorsHead } from '../components/EditorsArea.tsx'
import { headTitle } from '../components/PageTitle.tsx'
import { BodyFinder, PersonFinder, QuestionFinder } from '../components/PersonPicker.tsx'
import { Syncing } from '../components/bits.tsx'
import { Field } from '../components/form.tsx'

export const Route = createFileRoute('/_editor/editors/search')({ component: AdvancedSearch, head: () => headTitle('Advanced search') })

// A box for each kind of content. What is chosen opens on its public page, where editors have the controls for it.
function AdvancedSearch() {
  const { tracker, isReady } = useTracker()
  const questions = useMemo(() => questionOptions(tracker), [tracker])
  const bodies = useMemo(() => bodyOptions(tracker), [tracker])
  const people = useMemo(() => everyoneOptions(tracker), [tracker])
  return (
    <div className="max-w-3xl space-y-6">
      <EditorsHead title="Advanced search" />
      {isReady ? (
        <>
          <Field label="Questions" id="find-question">
            <QuestionFinder id="find-question" questions={questions} />
          </Field>
          <Field label="Rosters" id="find-body">
            <BodyFinder id="find-body" bodies={bodies} />
          </Field>
          <Field label="People" id="find-person">
            <PersonFinder id="find-person" people={people} />
          </Field>
        </>
      ) : (
        <Syncing />
      )}
    </div>
  )
}
