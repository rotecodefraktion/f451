'use client'

/** The views of an import/export job: progress, counts, per-page events and
 *  report. Shared by the import panel and the clip page. */
import { eventHref, progressPercent, type JobView } from '../lib/import-job'
import { useT } from '../lib/i18n/provider'

/** Label of a job or page status; one this UI does not know is shown verbatim. */
function useStatusLabel(): (status: string) => string {
  const { messages } = useT()
  return (status) => (messages.import.status as Record<string, string>)[status] ?? status
}

/** Progress bar, phase or page count, and the events so far. `view` is null
 *  until the first answer. */
export function JobProgress({ view }: { view: JobView | null }) {
  const { t, messages } = useT()
  // No text for `writing` (page counts tell the progress there) and for a
  // phase this UI does not know.
  const phase = view?.phase ?? null
  const phaseText =
    phase === null || phase === 'writing' ? null : ((messages.import.phase as Record<string, string>)[phase] ?? null)
  return (
    <>
      <progress className="import-progress" max={100} value={view ? progressPercent(view) : 0} />
      <p className="import-progress-text" aria-live="polite">
        {phaseText !== null
          ? phaseText
          : view && view.total > 0
            ? t('import.progress', { done: view.done, total: view.total })
            : t('import.progressUnknown')}
      </p>
      {view && <JobEvents view={view} />}
    </>
  )
}

/** How many pages ended in which status. */
export function JobCounts({ view }: { view: JobView }) {
  const { t } = useT()
  const statusLabel = useStatusLabel()
  const entries = Object.entries(view.counts)
  if (entries.length === 0) return null
  return (
    <ul className="import-counts" aria-label={t('import.countsLabel')}>
      {entries.map(([key, n]) => (
        <li key={key}>
          <b>{n}</b> {statusLabel(key)}
        </li>
      ))}
    </ul>
  )
}

/** Per-page events of a job (the API keeps the last 200). Pages link to
 *  where they can be seen now (see {@link eventHref}). */
export function JobEvents({ view }: { view: JobView }) {
  const { t } = useT()
  const statusLabel = useStatusLabel()
  if (view.events.length === 0) return null
  return (
    <ol className="import-events" aria-label={t('import.eventsLabel')}>
      {view.events.map((e, i) => {
        const href = eventHref(view.space, e)
        return (
          <li key={i}>
            <span className="chip neutral">{statusLabel(e.status)}</span>{' '}
            {href ? <a href={href}>{e.title}</a> : <span>{e.title}</span>}
            {e.reason && <span className="import-event-reason"> — {e.reason}</span>}
          </li>
        )
      })}
    </ol>
  )
}

/** The Markdown report of a finished job, as text. */
export function JobReport({ view }: { view: JobView }) {
  const { t } = useT()
  if (view.report === null) return null
  return (
    <>
      <h3 className="import-subheading">{t('import.reportLabel')}</h3>
      <pre className="import-report" tabIndex={0}>
        {view.report}
      </pre>
    </>
  )
}
