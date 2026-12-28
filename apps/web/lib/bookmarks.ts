import { cache } from 'react'
import { apiFetch } from './api'
import { apiMeBookmarksPath } from './urls'

/** An entry of `GET /api/me/bookmarks` and `GET /api/me/recent` (#106). */
export interface PageRef {
  id: string
  title: string
  /** Space id. */
  space: string
}

/**
 * The user's bookmarks, `null` when they cannot be loaded — reading a page
 * never fails because of them. Cached per request: the sidebar (layout) and the
 * toggle (page) share one call.
 */
export const getBookmarks = cache(
  (cookie: string | undefined): Promise<PageRef[] | null> =>
    apiFetch<PageRef[]>(apiMeBookmarksPath(), { cookie }).catch(() => null),
)
