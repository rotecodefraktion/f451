import Link from 'next/link'
import { getT } from '../lib/i18n/server.js'
import { opensFully, type Outline } from '../lib/outline'
import { wikiPageHref } from '../lib/urls'

export interface DocumentOutlineProps {
  outline: Outline
  space: string
  /** Id of the page being read. */
  pageId: string
}

/** The document around the current page (f451#174): its top page and the
 *  subpages, each with its top-level headings. Renders nothing for an empty
 *  outline. `rp-toc` puts the section into the phone's "Outline" sheet
 *  (`app/phone-bar.tsx`), also on a page without headings of its own. No
 *  prefetch: the list can hold hundreds of links. In a long outline only the
 *  current page's headings are open (`opensFully`). */
export async function DocumentOutline({ outline, space, pageId }: DocumentOutlineProps) {
  if (outline.pages.length === 0) return null
  const { t } = await getT()
  const allOpen = opensFully(outline)
  return (
    <section className="rp rp-toc rp-document">
      <h4>{t('read.rail.document')}</h4>
      <ul className="doc-outline">
        {outline.pages.map((page) => {
          const current = page.id === pageId
          const href = wikiPageHref(space, page.id)
          const title = (
            <Link href={href} prefetch={false} aria-current={current ? 'page' : undefined}>
              {page.title}
            </Link>
          )
          return (
            <li key={page.id} data-sub={page.depth > 0 ? '' : undefined}>
              {page.headings.length > 0 ? (
                <details open={allOpen || current}>
                  <summary>{title}</summary>
                  <ul>
                    {page.headings.map((h) => (
                      <li key={h.slug}>
                        {current ? (
                          <a href={`#${h.slug}`}>{h.text}</a>
                        ) : (
                          <Link href={`${href}#${h.slug}`} prefetch={false}>
                            {h.text}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                title
              )}
            </li>
          )
        })}
      </ul>
      {outline.truncated ? (
        <p className="doc-outline-more">{t('read.rail.documentTruncated', { count: outline.pages.length })}</p>
      ) : null}
    </section>
  )
}
