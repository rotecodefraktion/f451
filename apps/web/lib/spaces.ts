import { cache } from 'react'
import { apiFetch } from './api'

/** An entry of `GET /api/spaces?canWrite=true`. */
export interface SpaceSummary {
  id: string
  name: string
  defaultLang: string
  canWrite?: boolean
}

/** The readable spaces with the user's write permission. Cached per request: the
 *  sidebar (layout) and the reading view (page) share one call. */
export const getSpaces = cache(
  (cookie: string | undefined): Promise<SpaceSummary[]> =>
    apiFetch<SpaceSummary[]>('/api/spaces?canWrite=true', { cookie }),
)
