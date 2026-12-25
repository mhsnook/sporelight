import type { ReactNode } from 'react'
import { useIsEditor } from '../lib/auth.ts'

// Marks a part of a page members can open as an editor's, and leaves it out for everyone else.
// It only decides what is shown: the Worker or the room refuses what is behind it.
export function EditorOnly({ children, className = '' }: { children: ReactNode; className?: string }) {
  if (!useIsEditor()) return null
  return (
    <div className={`editor-inline ${className}`}>
      <span className="editor-inline-label">Editors</span>
      {children}
    </div>
  )
}
