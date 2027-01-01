import { missingPageTitle } from '@f451/markdown'
import type { T } from './i18n/types.js'

/** Response rows of `GET /api/spaces/:space/broken-links`
 *  (contract: `apps/api/src/routes/broken-links.ts`, documented in apps/api/README.md). */
export interface BrokenEntry {
  rawTarget: string
  type: 'link' | 'relation'
  label: string
}

export interface BrokenLinksReportRow {
  pageId: string
  title: string
  path: string
  entries: BrokenEntry[]
}

/** A page that does not exist yet, with the pages that link to it. */
export interface MissingPage {
  title: string
  pages: { pageId: string; title: string }[]
}

/** What kind of reference a report entry is: links in the text are a "link",
 *  frontmatter relations carry their relation type. */
export function describeBrokenEntry(entry: BrokenEntry, t: T): string {
  return entry.type === 'relation'
    ? t('settings.report.relation', { label: entry.label })
    : t('settings.report.link')
}

/**
 * Splits the report into pages that do not exist yet and really broken links.
 * `missing` has one entry per title (ignoring case, in the spelling found
 * first), most linked first, then by title; a page counts once per title.
 * `broken` keeps the rows and their order, without rows that have nothing left.
 */
export function groupReport(rows: readonly BrokenLinksReportRow[]): {
  missing: MissingPage[]
  broken: BrokenLinksReportRow[]
} {
  const missing = new Map<string, MissingPage>()
  const broken: BrokenLinksReportRow[] = []

  for (const row of rows) {
    const entries: BrokenEntry[] = []
    for (const entry of row.entries) {
      const title = missingPageTitle(entry.rawTarget)
      if (title === null) {
        entries.push(entry)
        continue
      }
      const key = title.toLowerCase()
      let page = missing.get(key)
      if (!page) {
        page = { title, pages: [] }
        missing.set(key, page)
      }
      if (!page.pages.some((p) => p.pageId === row.pageId)) {
        page.pages.push({ pageId: row.pageId, title: row.title })
      }
    }
    if (entries.length > 0) broken.push({ ...row, entries })
  }

  return {
    missing: [...missing.values()].sort(
      (a, b) => b.pages.length - a.pages.length || a.title.localeCompare(b.title),
    ),
    broken,
  }
}
