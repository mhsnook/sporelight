import type { ComponentProps } from 'react'
import { useLocation } from '@tanstack/react-router'

// A search box whose text is `?q=`, which `onText` writes. `useSearch` is a
// render behind the typing, so React puts the old text back first and the
// cursor jumps to the end. The location changes within the key press. That
// render cannot be put off, so it is kept to this box and away from the page.
export function SearchInput({ onText, ...input }: { onText: (q: string | undefined) => void } & Omit<ComponentProps<'input'>, 'type' | 'value' | 'onChange'>) {
  const text = useLocation({ select: (l) => l.search.q ?? '' })
  return <input {...input} type="search" value={text} onChange={(e) => onText(e.target.value || undefined)} />
}
