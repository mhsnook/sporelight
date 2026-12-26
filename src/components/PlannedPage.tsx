import { PlannedTag } from './AdminShell.tsx'

export function PlannedPage({ title, sections }: { title: string; sections: { id: string; name: string; about: string }[] }) {
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="h-page flex items-center gap-4">
        {title} <PlannedTag />
      </h1>
      {sections.map((s) => (
        <section key={s.id} id={s.id} className="card space-y-1 p-5">
          <h2 className="text-xl font-extrabold">{s.name}</h2>
          <p className="text-muted">{s.about}</p>
        </section>
      ))}
    </div>
  )
}
