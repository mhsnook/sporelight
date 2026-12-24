import { useSyncExternalStore } from 'react'

// State that lives outside the pages, so it is kept until the tab is closed or reloaded.
export function createTabState<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (next: T) => {
      value = next
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export type TabState<T> = ReturnType<typeof createTabState<T>>

export const useTabState = <T>(state: TabState<T>): T => useSyncExternalStore(state.subscribe, state.get)
