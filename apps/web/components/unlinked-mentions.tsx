'use client'

/**
 * Unlinked mentions of the current page (f451#99): pages of the space that name
 * it without linking to it. Searched on demand only. "Link" puts the link into
 * the source page as a draft and opens its review.
 *
 * Fetches go relative over the Next rewrites with the session cookie, as in
 * `components/reviews-list.tsx`; a 401 sends the user to the login page.
 *
 * Focus: the show/retry button stays mounted (`aria-disabled`, not `disabled`)
 * until the list arrives, then the status line takes the focus; a "Link" button
 * hands it to the review link that replaces it.
 */
import Link from 'next/link'
import { useRef, useState } from 'react'
import { useT } from '../lib/i18n/provider'
import { isLinkResult, linkErrorKey, parseMentions, type LinkErrorKey, type MentionsResponse } from '../lib/mentions'
import { apiPageMentionsLinkPath, apiPageMentionsPath, wikiPageHref, wikiPageReviewHref } from '../lib/urls'

type ListState = { state: 'idle' | 'loading' | 'error' } | ({ state: 'loaded' } & MentionsResponse)

type RowState = { state: 'linking' } | { state: 'linked' } | { state: 'failed'; error: LinkErrorKey }

/** Same-origin request; 401 redirects to the login page. Network errors throw. */
async function request(path: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
  const res = await fetch(path, { ...init, credentials: 'same-origin' })
  if (res.status === 401) {
    const target = `${window.location.pathname}${window.location.search}`
    window.location.href = `/?next=${encodeURIComponent(target)}`
  }
  const body: unknown = await res.json().catch(() => undefined)
  return { status: res.status, body }
}

export function UnlinkedMentions({ pageId, space }: { pageId: string; space: string }) {
  const { t } = useT()
  const [list, setList] = useState<ListState>({ state: 'idle' })
  const [rows, setRows] = useState<Record<string, RowState>>({})
  const statusRef = useRef<HTMLParagraphElement>(null)
  const showRef = useRef<HTMLButtonElement>(null)
  /** Source id whose review link takes the focus as soon as it is rendered. */
  const focusLink = useRef<string | null>(null)

  async function load() {
    if (list.state === 'loading') return
    setList({ state: 'loading' })
    let data: MentionsResponse | null = null
    try {
      const r = await request(apiPageMentionsPath(pageId))
      if (r.status === 200) data = parseMentions(r.body)
    } catch {
      data = null
    }
    if (!data) {
      setList({ state: 'error' })
      return
    }
    // Only if the user has not moved on while the search ran.
    if (document.activeElement === showRef.current) statusRef.current?.focus()
    setList({ state: 'loaded', ...data })
  }

  async function link(source: string, button: HTMLButtonElement) {
    if (rows[source]?.state === 'linking') return
    setRows((prev) => ({ ...prev, [source]: { state: 'linking' } }))
    let next: RowState
    try {
      const r = await request(apiPageMentionsLinkPath(pageId), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source }),
      })
      next =
        r.status >= 200 && r.status < 300 && isLinkResult(r.body)
          ? { state: 'linked' }
          : { state: 'failed', error: linkErrorKey(r.status, r.body) }
    } catch {
      next = { state: 'failed', error: 'read.mentions.errors.linkFailed' }
    }
    if (next.state === 'linked' && document.activeElement === button) focusLink.current = source
    setRows((prev) => ({ ...prev, [source]: next }))
  }

  const status =
    list.state === 'loading'
      ? t('read.mentions.loading')
      : list.state === 'error'
        ? t('read.mentions.loadError')
        : list.state === 'loaded'
          ? list.mentions.length === 0
            ? t('read.mentions.empty')
            : t('read.mentions.count', { count: list.mentions.length })
          : ''

  return (
    <section className="rp rp-mentions">
      <h4>{t('read.mentions.title')}</h4>
      {/* Always in the DOM, so that changes are announced. */}
      <p className="mentions-status" aria-live="polite" tabIndex={-1} ref={statusRef}>
        {status}
      </p>
      {list.state !== 'loaded' ? (
        <button
          type="button"
          className="btn small"
          ref={showRef}
          aria-disabled={list.state === 'loading'}
          onClick={load}
        >
          {list.state === 'error' ? t('read.retry') : t('read.mentions.show')}
        </button>
      ) : list.mentions.length > 0 ? (
        <ul className="mentions">
          {list.mentions.map((mention) => {
            const row = rows[mention.id]
            return (
              <li key={mention.id}>
                <Link href={wikiPageHref(space, mention.id)}>{mention.title}</Link>
                <p className="bl-excerpt">{mention.excerpt}</p>
                {list.canLink ? (
                  <div className="mentions-action" aria-live="polite">
                    {row?.state === 'linked' ? (
                      <Link
                        href={wikiPageReviewHref(space, mention.id)}
                        ref={(el) => {
                          if (el && focusLink.current === mention.id) {
                            focusLink.current = null
                            el.focus()
                          }
                        }}
                      >
                        {t('read.mentions.viewReview')}
                      </Link>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn small"
                          aria-disabled={row?.state === 'linking'}
                          aria-label={t('read.mentions.linkLabel', { title: mention.title })}
                          onClick={(e) => link(mention.id, e.currentTarget)}
                        >
                          {row?.state === 'linking' ? t('read.mentions.linking') : t('read.mentions.link')}
                        </button>
                        {row?.state === 'failed' ? <p className="mentions-error">{t(row.error)}</p> : null}
                      </>
                    )}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}
