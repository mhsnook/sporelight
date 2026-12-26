import { useSyncExternalStore } from 'react'

// `nav` is how the editors' pages are listed, and `content` where questions and rosters are.
export type Mock = { nav: 'bar' | 'sidebar'; content: 'editors' | 'public' }

const KEY = 'mock-editors'
const listeners = new Set<() => void>()
const asked = new URLSearchParams(window.location.search)
const stored = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Partial<Mock>
let mock: Mock = {
  nav: (asked.get('nav') ?? stored.nav) === 'bar' ? 'bar' : 'sidebar',
  content: (asked.get('content') ?? stored.content) === 'public' ? 'public' : 'editors',
}
export function setMock(change: Partial<Mock>) {
  mock = { ...mock, ...change }
  sessionStorage.setItem(KEY, JSON.stringify(mock))
  for (const l of listeners) l()
}
setMock({})
export const useMock = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => mock)
