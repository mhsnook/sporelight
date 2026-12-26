import { describe, expect, it } from 'vitest'
import routeTree from '../routeTree.gen.ts?raw'
import { editorsFormOf } from './editors-forms.ts'
import { EDITORS_GROUPS, editorsPageOf } from './editors-pages.ts'

const idsOfRoutes = /export interface FileRoutesById \{([^}]*)\}/.exec(routeTree)![1]
const editorsRoutes = [...idsOfRoutes.matchAll(/'\/_editor(\/[^']+)'/g)].map((m) => m[1])

describe('the list of editors’ pages', () => {
  it('has a page for every route under the editors’ layout that is not a form opened from a public page', () => {
    expect(editorsRoutes).toContain('/editors/')
    expect(editorsRoutes.filter((route) => route !== '/editors/' && !editorsPageOf(route) && !editorsFormOf(route))).toEqual([])
    expect(editorsRoutes.filter((route) => editorsPageOf(route) && editorsFormOf(route))).toEqual([])
  })

  it('knows no page for the list itself or for a route outside the area', () => {
    expect(editorsPageOf('/editors/')).toBeUndefined()
    expect(editorsPageOf('/editors/accountsheet')).toBeUndefined()
    expect(editorsPageOf('/q/$slug/')).toBeUndefined()
    expect(editorsFormOf('/q/$slug/')).toBeUndefined()
  })

  it('finds the page a record’s own page belongs to', () => {
    expect(editorsPageOf('/editors/accounts/$personId')?.name).toBe('Accounts')
  })

  it('lists each page once', () => {
    const addresses = EDITORS_GROUPS.flatMap((g) => g.pages).map((p) => p.to)
    expect(new Set(addresses).size).toBe(addresses.length)
  })
})
