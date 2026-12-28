import { ActiveLink } from './active-link'
import type { PageRef } from '../lib/bookmarks'
import { getT } from '../lib/i18n/server.js'
import { wikiPageHref } from '../lib/urls'

const CARET_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
    <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const STAR_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
    <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" strokeLinejoin="round" />
  </svg>
)

export interface BookmarksGroupProps {
  /** `null`: could not be loaded. */
  bookmarks: PageRef[] | null
  currentSpaceId: string
  spaces: ReadonlyArray<{ id: string; name: string }>
}

/**
 * Bookmarks of the user across all spaces, above the page tree (#106). Not
 * rendered when there are none or when they could not be loaded. Built from the
 * rows of the tree (`.nav`); an entry of another space is a two-line `.tool` row
 * that names its space.
 */
export async function BookmarksGroup({ bookmarks, currentSpaceId, spaces }: BookmarksGroupProps) {
  if (!bookmarks || bookmarks.length === 0) return null
  const { t } = await getT()
  return (
    <div className="nav">
      <details open>
        <summary>
          <span className="caret">{CARET_ICON}</span>
          <span className="grp">{t('bookmarks.group')}</span>
        </summary>
        {bookmarks.map(({ id, title, space }) => {
          const foreign = space !== currentSpaceId
          return (
            <ActiveLink key={id} href={wikiPageHref(space, id)} className={foreign ? 'tool' : undefined}>
              {STAR_ICON}
              <span className="lbl">{title}</span>
              {foreign ? <span className="sub">{spaces.find((s) => s.id === space)?.name ?? space}</span> : null}
            </ActiveLink>
          )
        })}
      </details>
    </div>
  )
}
