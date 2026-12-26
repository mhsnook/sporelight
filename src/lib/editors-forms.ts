import { framedText, type FramedQuestion } from '../../shared/framing.ts'
import type { Body, Decider } from '../../shared/schema.ts'
import type { Tracker } from './build-tracker.ts'
import { isAtOrUnder, type Address } from './editors-pages.ts'

// The page everyone can read for what a form changes.
export type PublicPage = { name: string } & ({ to: '/questions' | '/people' } | { to: '/b/$slug' | '/p/$slug' | '/q/$slug'; slug: string })

// The values in a form's address: those in its path and those in its search.
export type FormAddress = Partial<Record<'slug' | 'seatId' | 'officeId' | 'holdingId' | 'blocId' | 'roleId' | 'in' | 'parent' | 'linkTo' | 'seat' | 'person' | 'question', string>>

const QUESTIONS: PublicPage = { name: 'Questions', to: '/questions' }
const PEOPLE: PublicPage = { name: 'People', to: '/people' }
const pageOfBody = (body: Body | undefined): PublicPage | undefined => body && { name: body.name, to: '/b/$slug', slug: body.slug }
const pageOfPerson = (person: Decider | undefined): PublicPage | undefined => person && { name: person.name, to: '/p/$slug', slug: person.slug }
const pageOfQuestion = (question: FramedQuestion | undefined): PublicPage | undefined => question && { name: framedText(question), to: '/q/$slug', slug: question.slug }

const bodyOfSeat = (tracker: Tracker, seatId: string | undefined) => tracker.bodyById.get(tracker.seatById.get(seatId ?? '')?.body_id ?? '')
// An office held at large is in no body, and is listed with the people.
const pageOfOffice = (tracker: Tracker, officeId: string | undefined) => {
  const office = tracker.offices.find((o) => o.id === officeId)
  return office && (office.body_id === null ? PEOPLE : pageOfBody(tracker.bodyById.get(office.body_id)))
}

// The forms editors open from a public page, each with everything under it, and that page. They are under the layout route
// `_editor` as the editors' pages are, and are not in its sidebar.
const EDITORS_FORMS: { at: Address; from: (tracker: Tracker, address: FormAddress) => PublicPage | undefined }[] = [
  {
    at: '/questions/new',
    from: (t, a) => pageOfQuestion(t.questionBySlug.get(a.parent ?? a.linkTo ?? '')) ?? pageOfBody(t.bodyBySlug.get(a.in ?? '')) ?? QUESTIONS,
  },
  { at: '/q/$slug/edit', from: (t, a) => pageOfQuestion(t.questionBySlug.get(a.slug ?? '')) },
  { at: '/q/$slug/past', from: (t, a) => pageOfQuestion(t.questionBySlug.get(a.slug ?? '')) },
  { at: '/editors/bodies/new', from: () => QUESTIONS },
  { at: '/editors/bodies/$slug', from: (t, a) => pageOfBody(t.bodyBySlug.get(a.slug ?? '')) },
  { at: '/editors/seats/$seatId', from: (t, a) => pageOfBody(bodyOfSeat(t, a.seatId)) },
  { at: '/editors/offices/new', from: (t, a) => (a.in ? pageOfBody(t.bodyBySlug.get(a.in)) : PEOPLE) },
  { at: '/editors/offices/$officeId', from: (t, a) => pageOfOffice(t, a.officeId) },
  { at: '/editors/holdings/$holdingId', from: (t, a) => pageOfOffice(t, t.officeHolders.find((h) => h.id === a.holdingId)?.office_id) },
  { at: '/editors/blocs/$blocId', from: (t, a) => pageOfBody(t.bodyById.get(t.blocs.find((b) => b.id === a.blocId)?.body_id ?? '')) },
  { at: '/editors/people/new', from: () => PEOPLE },
  { at: '/editors/people/$slug', from: (t, a) => pageOfPerson(t.deciderBySlug.get(a.slug ?? '')) },
  {
    at: '/editors/roles/new',
    from: (t, a) => pageOfQuestion(t.questionBySlug.get(a.question ?? '')) ?? pageOfPerson(t.deciderBySlug.get(a.person ?? '')) ?? pageOfBody(bodyOfSeat(t, a.seat)) ?? PEOPLE,
  },
  { at: '/editors/roles/$roleId', from: (t, a) => pageOfPerson(t.deciderById.get(t.roles.find((r) => r.id === a.roleId)?.decider_id ?? '')) },
]

// The form a route is, by the route's full path as the router writes it.
export const editorsFormOf = (routePath: string) => EDITORS_FORMS.find((form) => isAtOrUnder(routePath, form.at))
