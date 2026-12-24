import { useLocation } from '@tanstack/react-router'

// The text in a search box that writes `?q=` as it is typed. `useSearch` is a
// render behind the typing, so React puts the old text back first and the
// cursor jumps to the end. The location changes within the key press.
export const useSearchText = (): string => useLocation({ select: (l) => l.search.q ?? '' })
