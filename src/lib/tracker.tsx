import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react'
import { useSearch } from '@tanstack/react-router'
import { datesIn } from '../../shared/dates.ts'
import { DEFAULT_TIME_ZONE, dateStyleOf, dayIn, type Body, type DateStyle, type Question } from '../../shared/schema.ts'
import { useLiveQuery } from '@tanstack/react-db'
import { db } from './db.ts'
import { buildTracker, type Tracker } from './build-tracker.ts'
import type { ReviewerPerson } from './reviewers.ts'

export { isHeld, type Contender, type Listing, type PutTo, type NearbyQuestion, type NearbyStanding, type PresumedFrom, type Presumption, type RelatedQuestion, type HeldSeat, type KeyPerson, type RecordEntry, type SeatRow, type Tenure, type Tracker } from './build-tracker.ts'

// TrackerProvider sets this as it renders, so `today` is right in an event handler and in a component that reads
// useTracker. A component that reads neither renders once before the zone arrives and not again: give it `timeZone`
// from useTracker and call dayIn.
let siteTimeZone = DEFAULT_TIME_ZONE

// Today on the site's calendar.
export const today = () => dayIn(siteTimeZone)

const TrackerContext = createContext<{ tracker: Tracker; isReady: boolean; people: ReadonlyMap<string, ReviewerPerson>; timeZone: string; dateStyle: DateStyle } | null>(null)

// Every public collection is synced whole and joined here in memory, so every
// page reads from the same local copy and updates the moment a row changes.
// `asOf` is a day to view every body on; left out, it is today.
export function TrackerProvider({ asOf, children }: { asOf?: string; children: ReactNode }) {
  const bodies = useLiveQuery((q) => q.from({ row: db.bodies }))
  const deciders = useLiveQuery((q) => q.from({ row: db.deciders }))
  const seats = useLiveQuery((q) => q.from({ row: db.seats }))
  const roles = useLiveQuery((q) => q.from({ row: db.roles }))
  const questions = useLiveQuery((q) => q.from({ row: db.questions }))
  const questionBodies = useLiveQuery((q) => q.from({ row: db.question_bodies }))
  const questionDeciders = useLiveQuery((q) => q.from({ row: db.question_deciders }))
  const offices = useLiveQuery((q) => q.from({ row: db.offices }))
  const officeHolders = useLiveQuery((q) => q.from({ row: db.office_holders }))
  const questionOffices = useLiveQuery((q) => q.from({ row: db.question_offices }))
  const questionRelations = useLiveQuery((q) => q.from({ row: db.question_relations }))
  const setPositions = useLiveQuery((q) => q.from({ row: db.set_positions }))
  const sources = useLiveQuery((q) => q.from({ row: db.sources }))
  const acts = useLiveQuery((q) => q.from({ row: db.acts }))
  const reports = useLiveQuery((q) => q.from({ row: db.reports }))
  const reviews = useLiveQuery((q) => q.from({ row: db.reviews }))
  const decisions = useLiveQuery((q) => q.from({ row: db.decisions }))
  const sameActs = useLiveQuery((q) => q.from({ row: db.same_acts }))
  const blocs = useLiveQuery((q) => q.from({ row: db.blocs }))
  const blocMembers = useLiveQuery((q) => q.from({ row: db.bloc_members }))
  const blocQuestions = useLiveQuery((q) => q.from({ row: db.bloc_questions }))
  const groupSpeakers = useLiveQuery((q) => q.from({ row: db.group_speakers }))
  const partyColors = useLiveQuery((q) => q.from({ row: db.party_colors }))
  const people = useLiveQuery((q) =>
    q.from({ row: db.people }).select(({ row }) => ({ id: row.id, kind: row.kind, display_name: row.display_name, deactivated_at: row.deactivated_at, reviews_stopped_at: row.reviews_stopped_at })),
  )
  const site = useLiveQuery((q) => q.from({ row: db.site }))
  siteTimeZone = site.data[0]?.time_zone ?? DEFAULT_TIME_ZONE
  // Keyed on what decides how each person's reviews count, so a new display name or role does not rebuild the tracker.
  const countingKey = people.data.map((p) => `${p.id}:${p.kind}:${p.deactivated_at}:${p.reviews_stopped_at}`).sort().join(' ')
  const reviewers = useMemo(
    () => people.data.map(({ id, kind, deactivated_at, reviews_stopped_at }) => ({ id, kind, deactivated_at, reviews_stopped_at })),
    [countingKey],
  )
  // Names are kept beside the tracker, for the list of who reviewed an act.
  const peopleById = useMemo(() => new Map(people.data.map((p) => [p.id, p])), [people.data])

  const day = asOf ?? today()
  const tracker = useMemo(
    () =>
      buildTracker({
        bodies: bodies.data,
        deciders: deciders.data,
        seats: seats.data,
        roles: roles.data,
        questions: questions.data,
        questionBodies: questionBodies.data,
        questionDeciders: questionDeciders.data,
        offices: offices.data,
        officeHolders: officeHolders.data,
        questionOffices: questionOffices.data,
        questionRelations: questionRelations.data,
        setPositions: setPositions.data,
        sources: sources.data,
        acts: acts.data,
        reports: reports.data,
        reviews: reviews.data,
        decisions: decisions.data,
        sameActs: sameActs.data,
        blocs: blocs.data,
        blocMembers: blocMembers.data,
        blocQuestions: blocQuestions.data,
        groupSpeakers: groupSpeakers.data,
        partyColors: partyColors.data,
        people: reviewers,
      }, day),
    [bodies.data, deciders.data, seats.data, roles.data, questions.data, questionBodies.data, questionDeciders.data, offices.data, officeHolders.data, questionOffices.data, questionRelations.data, setPositions.data, sources.data, acts.data, reports.data, reviews.data, decisions.data, sameActs.data, blocs.data, blocMembers.data, blocQuestions.data, groupSpeakers.data, partyColors.data, reviewers, day],
  )
  const isReady = [bodies, deciders, seats, roles, questions, questionBodies, questionDeciders, offices, officeHolders, questionOffices, questionRelations, setPositions, sources, acts, reports, reviews, decisions, sameActs, blocs, blocMembers, blocQuestions, groupSpeakers, partyColors, people, site].every((q) => q.isReady)

  return <TrackerContext value={{ tracker, isReady, people: peopleById, timeZone: siteTimeZone, dateStyle: dateStyleOf(site.data[0]?.date_style) }}>{children}</TrackerContext>
}

export function useTracker() {
  const ctx = useContext(TrackerContext)
  if (!ctx) throw new Error('useTracker must be used inside TrackerProvider')
  return ctx
}

// Writes and reads dates in the site's date style: `const { formatDate } = useDates()`.
export const useDates = () => datesIn(useTracker().dateStyle)

// While `held`, what is inside goes on reading the tracker as it was before.
export function HeldTracker({ held, children }: { held: boolean; children: ReactNode }) {
  const live = useTracker()
  const shown = useRef(live)
  if (!held) shown.current = live
  return <TrackerContext value={shown.current}>{children}</TrackerContext>
}

// The body a question is being looked at through: the one named in the URL if
// the question is put to it, else the one it is listed under. On a person's
// page only the bodies they have a seat in count.
export function useViewedBody(question: Question | undefined, deciderId?: string): { body: Body | undefined; choices: Body[] } {
  const { tracker } = useTracker()
  const search = useSearch({ strict: false }) as { body?: string }
  if (!question) return { body: undefined, choices: [] }
  const all = tracker.bodiesOf(question)
  const seated = deciderId ? all.filter((b) => tracker.seatById.get(tracker.roleIn(question, deciderId, b.id)?.seat_id ?? '')?.body_id === b.id) : all
  const choices = seated.length > 0 ? seated : all
  return { body: choices.find((b) => b.slug === search.body) ?? choices[0], choices }
}
