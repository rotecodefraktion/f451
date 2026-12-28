'use client'

import { useEffect } from 'react'
import { apiMeRecentPagePath } from '../lib/urls'

/**
 * Records the page as recently opened (#106), once per mounted page. In the
 * browser and never on the server: Next prefetches pages nobody opened. Errors
 * are ignored — the history is a convenience. `keepalive` lets the request
 * finish when the reader moves on right away.
 */
export function RecordRecent({ pageId }: { pageId: string }) {
  useEffect(() => {
    fetch(apiMeRecentPagePath(pageId), { method: 'PUT', credentials: 'same-origin', keepalive: true }).catch(() => {})
  }, [pageId])
  return null
}
