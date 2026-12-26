import { describe, expect, it } from 'vitest'
import type { Body } from '../../shared/schema.ts'
import { editorsFormOf, type FormAddress } from './editors-forms.ts'
import { bloc, decider, holder, office, question, role, seat, track } from './fixtures.ts'

const body: Body = { id: 'body', slug: 'council', name: 'Council', jurisdiction: null, description: null, is_demo: false, sort: 0, next_term_on: null, next_term_label: null }
const tracker = track({
  bodies: [body],
  seats: [seat('ward')],
  deciders: [decider('ann')],
  roles: [role('ward', 'ann')],
  offices: [office('chair'), office('union', { body_id: null })],
  officeHolders: [holder('chair', 'ann'), holder('union', 'ann')],
  blocs: [bloc('orchards')],
  questions: [question('ferry')],
})
const publicPage = (route: string, address: FormAddress = {}) => {
  const page = editorsFormOf(route)!.from(tracker, address)
  return page && ('slug' in page ? page.to.replace('$slug', page.slug) : page.to)
}

describe('the public page of an editors’ form', () => {
  it.each<[string, FormAddress, string]>([
    ['/questions/new', {}, '/questions'],
    ['/questions/new', { in: 'council' }, '/b/council'],
    ['/questions/new', { parent: 'ferry' }, '/q/ferry'],
    ['/q/$slug/edit', { slug: 'ferry' }, '/q/ferry'],
    ['/editors/bodies/new', {}, '/questions'],
    ['/editors/bodies/$slug/', { slug: 'council' }, '/b/council'],
    ['/editors/bodies/$slug/seats/new', { slug: 'council' }, '/b/council'],
    ['/editors/seats/$seatId', { seatId: 'ward' }, '/b/council'],
    ['/editors/offices/new', { in: 'council' }, '/b/council'],
    ['/editors/offices/$officeId/', { officeId: 'chair' }, '/b/council'],
    ['/editors/offices/$officeId/holders/new', { officeId: 'union' }, '/people'],
    ['/editors/holdings/$holdingId', { holdingId: 'chair:ann' }, '/b/council'],
    ['/editors/blocs/$blocId', { blocId: 'orchards' }, '/b/council'],
    ['/editors/people/$slug', { slug: 'ann' }, '/p/ann'],
    ['/editors/roles/new', { seat: 'ward', question: 'ferry' }, '/q/ferry'],
    ['/editors/roles/new', { seat: 'ward' }, '/b/council'],
    ['/editors/roles/$roleId', { roleId: 'ward:ann' }, '/p/ann'],
  ])('of %s with %j is %s', (route, address, page) => {
    expect(publicPage(route, address)).toBe(page)
  })

  it('is none for a record that is not on file', () => {
    expect(publicPage('/editors/seats/$seatId', { seatId: 'gone' })).toBeUndefined()
    expect(publicPage('/editors/offices/$officeId/', { officeId: 'gone' })).toBeUndefined()
  })
})
