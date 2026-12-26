import { describe, expect, it } from 'vitest'
import routeTree from '../routeTree.gen.ts?raw'
import { EDITORS_GROUPS, editorsPageOf } from './editors-pages.ts'

const idsOfRoutes = /export interface FileRoutesById \{([^}]*)\}/.exec(routeTree)![1]
const editorsRoutes = [...idsOfRoutes.matchAll(/'\/_editor(\/[^']+)'/g)].map((m) => m[1])

describe('the list of editors’ pages', () => {
  it('has a page for every route under the editors’ layout', () => {
    expect(editorsRoutes).toContain('/editors/')
    expect(editorsRoutes.filter((route) => route !== '/editors/' && !editorsPageOf(route))).toEqual([])
  })

  it('knows no page for the list itself or for a route outside the area', () => {
    expect(editorsPageOf('/editors/')).toBeUndefined()
    expect(editorsPageOf('/editors/peoples')).toBeUndefined()
    expect(editorsPageOf('/q/$slug/')).toBeUndefined()
  })

  it('finds the page a record’s own page belongs to', () => {
    expect(editorsPageOf('/editors/seats/$seatId')?.name).toBe('Rosters')
    expect(editorsPageOf('/editors/roles/new')?.name).toBe('People on file')
    expect(editorsPageOf('/editors/bodies/$slug/seats/new')?.name).toBe('Rosters')
    expect(editorsPageOf('/q/$slug/edit')?.name).toBe('Questions')
  })

  it('lists each page once', () => {
    const addresses = EDITORS_GROUPS.flatMap((g) => g.pages).map((p) => p.to)
    expect(new Set(addresses).size).toBe(addresses.length)
  })
})
