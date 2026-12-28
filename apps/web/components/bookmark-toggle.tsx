'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useT } from '../lib/i18n/provider.js'
import { apiMeBookmarkPath } from '../lib/urls'

export interface BookmarkToggleProps {
  pageId: string
  /** State when the page was rendered. */
  bookmarked: boolean
}

/**
 * Bookmark switch in the action row of the page view (#106). It switches at
 * once and goes back if the request fails; after a success `router.refresh()`
 * brings the sidebar group up to date. The label stays the same in both states:
 * `aria-pressed` carries the state, visibly the filled star does.
 */
export function BookmarkToggle({ pageId, bookmarked }: BookmarkToggleProps) {
  const { t } = useT()
  const router = useRouter()
  const [pressed, setPressed] = useState(bookmarked)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function onClick() {
    // Not `disabled` while busy: the button would lose the keyboard focus.
    if (busy) return
    const next = !pressed
    setPressed(next)
    setBusy(true)
    setFailed(false)
    try {
      const res = await fetch(apiMeBookmarkPath(pageId), {
        method: next ? 'PUT' : 'DELETE',
        credentials: 'same-origin',
      })
      if (!res.ok) throw new Error(`API responded with ${res.status}`)
      router.refresh()
    } catch {
      setPressed(!next)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {failed ? (
        <span className="chip error" role="alert">
          {t('bookmarks.error')}
        </span>
      ) : null}
      {/* `aria-label`: on the phone only the star is visible (61-lese.css). */}
      <button
        type="button"
        className="btn bookmark-toggle"
        aria-label={t('bookmarks.toggle')}
        aria-pressed={pressed}
        onClick={onClick}
      >
        <svg
          viewBox="0 0 24 24"
          fill={pressed ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" strokeLinejoin="round" />
        </svg>
        <span>{t('bookmarks.toggle')}</span>
      </button>
    </>
  )
}
