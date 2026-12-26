import type { ReactElement } from 'react'
import { Link } from '@tanstack/react-router'
import { Menu } from '@base-ui/react/menu'
import { signOut, useSignedIn } from '../lib/auth.ts'
import { DownIcon } from './bits.tsx'
import { openSignIn } from './SignIn.tsx'

// The highlight shows where the keyboard is, in place of the site's focus ring.
const ITEM = 'flex min-h-11 w-full cursor-pointer items-center px-4 text-left font-semibold outline-none! data-highlighted:bg-ink data-highlighted:text-paper'
const GROUP_LABEL = 'px-4 pt-3 pb-1 font-mono text-xs font-semibold text-muted uppercase'

const LinkTo = ({ to, children }: { to: ReactElement; children: string }) => (
  <Menu.LinkItem closeOnClick render={to} className={ITEM}>
    {children}
  </Menu.LinkItem>
)

// The header's sign-in button, or a menu of what is the signed-in person's.
export function AccountMenu() {
  const { signedIn, role, person, isPending } = useSignedIn()
  if (isPending) return null
  if (!signedIn) {
    return (
      <button type="button" className="btn btn-sm shrink-0 shadow-none" onClick={() => openSignIn()}>
        Sign in
      </button>
    )
  }
  return (
    // Not modal: locking the page's scroll would take its scrollbar away and move everything.
    <Menu.Root modal={false}>
      <Menu.Trigger className="btn btn-sm max-w-64 min-w-0 pr-3 shadow-none data-popup-open:bg-ink data-popup-open:text-paper">
        <span className="sr-only">Account: </span>
        <span className="truncate">{person?.display_name ?? 'Signed in'}</span>
        <DownIcon className="size-4 shrink-0" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} className="z-30">
          <Menu.Popup className="w-60 max-w-(--available-width) overflow-hidden rounded-[14px] border-2 border-ink bg-surface text-ink shadow-hard-md outline-none!">
            <Menu.Group>
              <Menu.GroupLabel className={GROUP_LABEL}>Your account</Menu.GroupLabel>
              <LinkTo to={<Link to="/profile" />}>Your profile</LinkTo>
              <LinkTo to={<Link to="/news/review" />}>Review queue</LinkTo>
            </Menu.Group>
            {role === 'editor' && (
              <Menu.Group className="border-y-2 border-ink bg-editor">
                <Menu.GroupLabel className={GROUP_LABEL}>For editors</Menu.GroupLabel>
                <LinkTo to={<Link to="/start" />}>Getting started</LinkTo>
                <LinkTo to={<Link to="/editors" />}>Editors</LinkTo>
              </Menu.Group>
            )}
            <Menu.Item className={ITEM} onClick={() => void signOut()}>
              Sign out
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
