import { useMemo, useState, type ReactElement } from 'react'
import { Link } from '@tanstack/react-router'
import { Combobox } from '@base-ui/react/combobox'
import { personSearch, type FinderOption, type PersonOption } from '../lib/person-search.ts'
import { plural } from '../lib/position.ts'
import { UpDownIcon } from './bits.tsx'

type BoxProps = {
  id: string
  options: FinderOption[]
  placeholder: string
  value: string | null
  onChange?: (id: string) => void
  // Submits the chosen one's id under this name, or nothing chosen as an empty string.
  name?: string
  // Shows only the first few found, under a line saying how many there are.
  limit?: number
  // What the count of them is of, as one and as several.
  counted?: [string, string]
  // Makes each row a link.
  linkFor?: (option: FinderOption) => ReactElement
}

function FinderBox({ id, options, placeholder, value, onChange, name, limit, counted = ['person', 'people'], linkFor }: BoxProps) {
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(false)
  const items = useMemo(() => Combobox.createItems(options, { getValue: (o) => o.id, getLabel: (o) => o.name }), [options])
  const search = useMemo(() => personSearch(options), [options])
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
      onValueChange={(chosenId, details) => {
        // An emptied box starts a new search. The choice stands until another is made, and closing the list puts its name back.
        if (chosenId === null) {
          details.cancel()
          if (details.reason !== 'escape-key') setOpen(true)
        } else onChange?.(chosenId)
      }}
      onInputValueChange={(text, details) => {
        // Escape with the list closed would empty the box while the choice stood.
        if (details.reason === 'escape-key') details.cancel()
        else setTyped(text)
      }}
    >
      <div className="relative">
        {/* In a form, Enter would also submit it when nothing matches. */}
        <Combobox.Input id={id} placeholder={placeholder} className="field pr-10" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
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
                {found.length > limit ? `The first ${limit} of ${found.length}` : plural(found.length, ...counted)}
              </Combobox.Status>
            )}
            <Combobox.List className="max-h-[min(22rem,var(--available-height))] scroll-py-1 overflow-y-auto overscroll-contain">
              {(o: FinderOption) => (
                <Combobox.Item
                  key={o.id}
                  value={o.id}
                  render={linkFor?.(o)}
                  className="block min-h-11 cursor-pointer px-3 py-1.5 leading-tight data-highlighted:bg-ink data-highlighted:text-paper data-selected:font-bold"
                >
                  {o.name}
                  <span className="block text-[13px] font-normal opacity-75">{[otherNames.get(o.id), o.detail, o.note].filter(Boolean).join(' · ')}</span>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}

const BY_PERSON = 'Type a name, seat or party'

// A box to choose one person by typing part of a name, seat or party. Like a
// `<select>`, it takes its label from a `<label>` that names its `id`.
export const PersonPicker = ({ people, ...props }: { id: string; people: PersonOption[]; value: string | null; onChange: (personId: string) => void; name?: string }) => (
  <FinderBox options={people} placeholder={BY_PERSON} {...props} />
)

const FOUND_SHOWN = 8

// The same box as a way to a person's page: each row is a link there.
export const PersonFinder = ({ id, people }: { id: string; people: PersonOption[] }) => (
  <FinderBox id={id} options={people} placeholder={BY_PERSON} value={null} limit={FOUND_SHOWN} linkFor={(p) => <Link to="/p/$slug" params={{ slug: p.slug }} tabIndex={-1} />} />
)

export const QuestionFinder = ({ id, questions }: { id: string; questions: FinderOption[] }) => (
  <FinderBox
    id={id}
    options={questions}
    placeholder="Type part of a question or a body’s name"
    value={null}
    limit={FOUND_SHOWN}
    counted={['question', 'questions']}
    linkFor={(q) => <Link to="/q/$slug" params={{ slug: q.slug }} tabIndex={-1} />}
  />
)

export const BodyFinder = ({ id, bodies }: { id: string; bodies: FinderOption[] }) => (
  <FinderBox
    id={id}
    options={bodies}
    placeholder="Type a body’s name or place"
    value={null}
    limit={FOUND_SHOWN}
    counted={['body', 'bodies']}
    linkFor={(b) => <Link to="/b/$slug" params={{ slug: b.slug }} tabIndex={-1} />}
  />
)
