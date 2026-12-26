import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import type { Bloc, Body } from '../../shared/schema.ts'
import { blocRemoval, blocRowsOf } from '../lib/group-form.ts'
import { plural } from '../lib/position.ts'
import { commit } from '../lib/review.ts'
import { useTracker } from '../lib/tracker.tsx'
import { NotFound, Syncing } from '../components/bits.tsx'
import { Columns, Section, notSaved } from '../components/form.tsx'
import { BlocMembers, BlocName, BlocQuestions, BlocSpeakers } from '../components/GroupForm.tsx'
import { PageTitle } from '../components/PageTitle.tsx'

export const Route = createFileRoute('/_editor/editors/blocs/$blocId')({ component: EditBloc })

function EditBloc() {
  const { blocId } = Route.useParams()
  const { tracker, isReady } = useTracker()
  if (!isReady) return <Syncing />
  const bloc = tracker.blocs.find((b) => b.id === blocId)
  const body = bloc && tracker.bodyById.get(bloc.body_id)
  if (!body) return <NotFound what="bloc" />

  return (
    <div className="space-y-6">
      <PageTitle>{bloc.name}</PageTitle>
      <div className="space-y-2">
        <Link to="/editors/bodies/$slug" params={{ slug: body.slug }} hash="blocs" className="link text-sm">
          ← {body.name}
        </Link>
        <h1 className="h-page">{bloc.name}</h1>
        <p className="text-muted">A bloc in {body.name}</p>
      </div>
      <Columns
        key={bloc.id}
        side={
          <>
            <BlocName bloc={bloc} />
            <BlocSpeakers bloc={bloc} />
            <BlocQuestions bloc={bloc} body={body} />
            <DeleteBloc bloc={bloc} body={body} />
          </>
        }
      >
        <BlocMembers bloc={bloc} />
      </Columns>
    </div>
  )
}

function DeleteBloc({ bloc, body }: { bloc: Bloc; body: Body }) {
  const { tracker } = useTracker()
  const navigate = Route.useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const rows = blocRowsOf(bloc, tracker)
  const memberCount = rows.members.length

  function remove() {
    if (!window.confirm(`Remove the bloc ${bloc.name}${memberCount > 0 ? ` and its list of ${plural(memberCount, 'member', 'members')}` : ''}?`)) return
    setError(null)
    setRemoving(true)
    // Not optimistic: the bloc stays on this page until the server has deleted it.
    commit(blocRemoval(bloc, rows), { optimistic: false }).then(
      () => navigate({ to: '/editors/bodies/$slug', params: { slug: body.slug }, hash: 'blocs' }),
      (err: unknown) => {
        setError(notSaved(err))
        setRemoving(false)
      },
    )
  }

  return (
    <Section id="delete-bloc" title="Removing">
      <p className="text-sm text-muted">This removes the list, who speaks for it and what it speaks on. The people in it and their records stay as they are.</p>
      <button type="button" className="btn" disabled={removing} onClick={remove}>
        Remove this bloc
      </button>
      {error && <p className="text-sm text-oppose">{error}</p>}
    </Section>
  )
}
