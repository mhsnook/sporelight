import { useMemo, useState, type ReactElement } from 'react'
import { Link } from '@tanstack/react-router'
import { Combobox } from '@base-ui/react/combobox'
import { personSearch, type PersonOption } from '../lib/person-search.ts'
import { plural } from '../lib/position.ts'
import { UpDownIcon } from './bits.tsx'

type BoxProps = {
  id: string
  people: PersonOption[]
  value: string | null
  onChange?: (personId: string) => void
  // Submits the chosen person's id under this name, or nothing chosen as an empty string.
  name?: string
  // Shows only the first few found, under a line saying how many there are.
  limit?: number
  // Makes each row a link.
  linkFor?: (person: PersonOption) => ReactElement
}

function PersonBox({ id, people, value, onChange, name, limit, linkFor }: BoxProps) {
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(false)
  const items = useMemo(() => Combobox.createItems(people, { getValue: (p) => p.id, getLabel: (p) => p.name }), [people])
  const search = useMemo(() => personSearch(people), [people])
  const { found, otherNames } = useMemo(() => search(typed), [search, typed])
  const shown = useMemo(() => (limit === undefined ? found : found.slice(0, limit)), [found, limit])

  return (
    <Combobox.Root
      items={items}
      filteredItems={shown}
      autoHighlight
      name={name}
      open={open}
      onOpenChange={setOpen}
      value={value}
      onValueChange={(personId, details) => {
        // An emptied box starts a new search. The choice stands until another is made, and closing the list puts its name back.
        if (personId === null) {
          details.cancel()
          if (details.reason !== 'escape-key') setOpen(true)
        } else onChange?.(personId)
      }}
      onInputValueChange={(text, details) => {
        // Escape with the list closed would empty the box while the choice stood.
        if (details.reason === 'escape-key') details.cancel()
        else setTyped(text)
      }}
    >
      <div className="relative">
        {/* In a form, Enter would also submit it when nobody matches. */}
        <Combobox.Input id={id} placeholder="Type a name, seat or party" className="field pr-10" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
        <UpDownIcon className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2" />
      </div>
      <Combobox.Portal>
        {/* Above the box, the list opens higher than the label, so the label still shows. */}
        <Combobox.Positioner sideOffset={({ side }) => (side === 'top' ? 36 : 8)} className="z-30">
          <Combobox.Popup className="w-(--anchor-width) max-w-(--available-width) overflow-hidden rounded-[10px] border-2 border-ink bg-surface shadow-hard-md">
            {limit === undefined ? (
              <Combobox.Empty className="text-muted">
                <p className="px-3 py-2.5">No one here matches that.</p>
              </Combobox.Empty>
            ) : (
              <Combobox.Status className="px-3 py-1.5 text-sm text-muted tabular-nums">
                {found.length > limit ? `The first ${limit} of ${found.length}` : plural(found.length, 'person', 'people')}
              </Combobox.Status>
            )}
            <Combobox.List className="max-h-[min(22rem,var(--available-height))] scroll-py-1 overflow-y-auto overscroll-contain">
              {(p: PersonOption) => (
                <Combobox.Item
                  key={p.id}
                  value={p.id}
                  render={linkFor?.(p)}
                  className="block min-h-11 cursor-pointer px-3 py-1.5 leading-tight data-highlighted:bg-ink data-highlighted:text-paper data-selected:font-bold"
                >
                  {p.name}
                  <span className="block text-[13px] font-normal opacity-75">{[otherNames.get(p.id), p.detail].filter(Boolean).join(' · ')}</span>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}

// A box to choose one person by typing part of a name, seat or party. Like a
// `<select>`, it takes its label from a `<label>` that names its `id`.
export const PersonPicker = (props: { id: string; people: PersonOption[]; value: string | null; onChange: (personId: string) => void; name?: string }) => <PersonBox {...props} />

const FOUND_SHOWN = 8

// The same box as a way to a person's page for editors: each row is a link there.
export const PersonFinder = ({ id, people }: { id: string; people: PersonOption[] }) => (
  <PersonBox id={id} people={people} value={null} limit={FOUND_SHOWN} linkFor={(p) => <Link to="/editors/people/$slug" params={{ slug: p.slug }} tabIndex={-1} />} />
)
