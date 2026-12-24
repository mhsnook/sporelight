import { useMemo, useState } from 'react'
import { Combobox } from '@base-ui/react/combobox'
import { personSearch, type PersonOption } from '../lib/person-search.ts'

// A box to choose one person by typing part of a name, seat or party. Like a
// `<select>`, it takes its label from a `<label>` that names its `id`.
export function PersonPicker({ id, people, value, onChange }: { id: string; people: PersonOption[]; value: string | null; onChange: (personId: string) => void }) {
  const [typed, setTyped] = useState('')
  const items = useMemo(() => Combobox.createItems(people, { getValue: (p) => p.id, getLabel: (p) => p.name }), [people])
  const search = useMemo(() => personSearch(people), [people])
  const matches = useMemo(() => search(typed), [search, typed])

  return (
    <Combobox.Root
      items={items}
      filteredItems={matches}
      autoHighlight
      value={value}
      onValueChange={(personId, details) => {
        // An emptied box starts a new search. The choice stands until another is made.
        if (personId === null) details.cancel()
        else onChange(personId)
      }}
      onInputValueChange={(text, details) => {
        // Escape with the list closed would empty the box while the choice stood.
        if (details.reason === 'escape-key') details.cancel()
        else setTyped(text)
      }}
    >
      <Combobox.Input id={id} placeholder="Type a name, seat or party" className="field" />
      <Combobox.Portal>
        {/* Above the box, the list opens higher than the label, so the label still shows. */}
        <Combobox.Positioner sideOffset={({ side }) => (side === 'top' ? 36 : 8)} className="z-30">
          <Combobox.Popup className="w-(--anchor-width) max-w-(--available-width) overflow-hidden rounded-[10px] border-2 border-ink bg-surface shadow-hard-md">
            <Combobox.Empty className="text-muted">
              <p className="px-3 py-2.5">No one here matches that.</p>
            </Combobox.Empty>
            <Combobox.List className="max-h-[min(22rem,var(--available-height))] scroll-py-1 overflow-y-auto overscroll-contain">
              {(p: PersonOption) => (
                <Combobox.Item key={p.id} value={p.id} className="min-h-11 cursor-pointer px-3 py-1.5 leading-tight data-highlighted:bg-ink data-highlighted:text-paper data-selected:font-bold">
                  {p.name}
                  {p.detail && <span className="block text-[13px] font-normal opacity-75">{p.detail}</span>}
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}
