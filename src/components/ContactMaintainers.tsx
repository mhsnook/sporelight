import { useId, useState, type FormEvent } from 'react'
import { CONTACT_MESSAGE_MAX, type ContactTopic } from '../../shared/instance.ts'
import { sendMessage } from '../lib/instance.ts'
import { Field } from './form.tsx'
import { Modal } from './Modal.tsx'

type State = { at: 'writing'; error?: string } | { at: 'sending' } | { at: 'sent'; replyTo: string }

// A button that opens a form to write to the people who run the site.
export function ContactMaintainers({ topic, label, title, description, className = 'btn' }: { topic: ContactTopic; label: string; title: string; description: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<State>({ at: 'writing' })
  const id = useId()

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const text = (name: string) => (f.get(name) as string).trim()
    const replyTo = text('reply_to')
    if (!text('message')) return setState({ at: 'writing', error: 'Write a message first.' })
    setState({ at: 'sending' })
    const error = await sendMessage({ topic, message: text('message'), ...(replyTo && { reply_to: replyTo }), website: text('website') })
    setState(error ? { at: 'writing', error } : { at: 'sent', replyTo })
  }

  // Clears a confirmation once it has been seen. A message still sending when the form is closed shows its answer the next time it opens.
  function close() {
    setState((was) => (was.at === 'sent' ? { at: 'writing' } : was))
    setOpen(false)
  }

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      <Modal open={open} onClose={close} title={state.at === 'sent' ? 'Message sent' : title} description={state.at === 'sent' ? undefined : description} keepMounted>
        {state.at === 'sent' ? (
          <div className="space-y-4" role="status">
            <p>Thank you. {state.replyTo ? `If the maintainers write back, it will be to ${state.replyTo}.` : 'You left no address, so the maintainers have no way to write back.'}</p>
            <button type="button" className="btn btn-primary" onClick={close}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
            <Field label="Message" id={`${id}-message`}>
              <textarea id={`${id}-message`} name="message" required readOnly={state.at === 'sending'} maxLength={CONTACT_MESSAGE_MAX} rows={6} className="field" />
            </Field>
            <Field label="Where can we reply?" id={`${id}-reply`} optional hint="An email address. It is used only to answer you.">
              <input id={`${id}-reply`} name="reply_to" type="email" readOnly={state.at === 'sending'} maxLength={254} autoComplete="email" className="field" />
            </Field>
            <div className="hidden" aria-hidden="true">
              <label>
                Website
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            {state.at === 'writing' && state.error && (
              <p role="alert" className="text-sm text-oppose">
                {state.error}
              </p>
            )}
            <div className="flex gap-2">
              <button type="submit" className="btn btn-primary" disabled={state.at === 'sending'}>
                {state.at === 'sending' ? 'Sending…' : 'Send'}
              </button>
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  )
}
