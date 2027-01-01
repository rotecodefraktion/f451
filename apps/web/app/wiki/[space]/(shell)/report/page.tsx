import { Fragment } from 'react'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ApiError, apiFetch } from '../../../../../lib/api'
import { describeBrokenEntry, groupReport, type BrokenLinksReportRow } from '../../../../../lib/broken-links'
import { getT } from '../../../../../lib/i18n/server'
import { apiSpaceBrokenLinksPath, decodeRouteParam, wikiPageHref } from '../../../../../lib/urls'

interface ReportPageProps {
  params: Promise<{ space: string }>
}

/** At most this many linking pages are named per missing page. */
const MAX_LINKING_PAGES = 5

/**
 * Link report of a space (phase 3a): first the pages that links ask for but
 * nobody has created yet, then the really broken links and relations per page
 * (spec §5: "a feature, not an error"). Server Component — the data comes from
 * `GET /api/spaces/:space/broken-links`; an unknown or inaccessible space is a
 * 404 (the API answers both the same way, no existence oracle).
 */
export default async function ReportPage({ params }: ReportPageProps) {
  const { space: rawSpaceId } = await params
  const spaceId = decodeRouteParam(rawSpaceId)
  const cookieHeader = (await cookies()).toString() || undefined
  const { t } = await getT()

  let report: BrokenLinksReportRow[]
  try {
    report = await apiFetch<BrokenLinksReportRow[]>(apiSpaceBrokenLinksPath(spaceId), {
      cookie: cookieHeader,
    })
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      notFound()
    }
    throw err
  }
  const { missing, broken } = groupReport(report)

  return (
    <main className="main full doc-pad">
      <h1 style={{ marginTop: 0 }}>{t('settings.report.heading')}</h1>
      <p style={{ color: 'var(--color-text-muted)' }}>{t('settings.report.intro')}</p>
      {report.length === 0 ? (
        // Empty state block (43-flaeche.css): an empty report is the normal case
        // and should look like one instead of a sentence lost in the text.
        <div className="empty" role="status">
          <p>{t('settings.report.allResolvable')}</p>
        </div>
      ) : null}
      {missing.length > 0 ? (
        <section>
          <h2>{t('settings.report.missingHeading')}</h2>
          <ul className="notice-list">
            {missing.map(({ title, pages }) => (
              <li key={title}>
                <b>{title}</b> — {t('settings.report.linkedFrom', { count: pages.length })}:{' '}
                {pages.slice(0, MAX_LINKING_PAGES).map((page, i) => (
                  <Fragment key={page.pageId}>
                    {i > 0 ? ', ' : null}
                    <Link href={wikiPageHref(spaceId, page.pageId)}>{page.title}</Link>
                  </Fragment>
                ))}
                {pages.length > MAX_LINKING_PAGES
                  ? ` ${t('settings.report.more', { count: pages.length - MAX_LINKING_PAGES })}`
                  : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {broken.length > 0 ? (
        <section>
          <h2>{t('settings.report.brokenHeading')}</h2>
          {broken.map((row) => (
            <section key={row.pageId} style={{ marginBottom: 'var(--space-5)' }}>
              <h3 style={{ fontSize: 'var(--text-lg)', marginBottom: 'var(--space-2)' }}>
                <Link href={wikiPageHref(spaceId, row.pageId)}>{row.title}</Link>{' '}
                <code style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                  {row.path}
                </code>
              </h3>
              <ul className="notice-list" style={{ margin: 0 }}>
                {row.entries.map((entry, i) => (
                  <li key={i}>
                    <code>{entry.rawTarget}</code> — {describeBrokenEntry(entry, t)}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
      ) : null}
    </main>
  )
}
