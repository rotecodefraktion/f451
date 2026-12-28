'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import type { PageRef } from '../lib/bookmarks'
import {
  buildCommands,
  matchCommands,
  OPEN_NEW_PAGE_EVENT,
  parsePaletteQuery,
  type Command,
  type CommandContext,
} from '../lib/commands'
import { useT } from '../lib/i18n/provider.js'
import { parseSnippet } from '../lib/snippet'
import { toggleTheme } from '../lib/theme-toggle'
import { apiMeRecentPath, wikiPageHref } from '../lib/urls'

/** A hit of `GET /api/search?q=&space=` (see apps/api/src/routes/search.ts). */
interface SearchResult {
  id: string
  title: string
  space: string
  /** `ts_headline` markup (`<b>…</b>`) — NEVER render it directly, see lib/snippet.ts. */
  snippet: string
  /** Effective class (#39); only in spaces with classes. */
  classification?: string
  rank: number
}

/** The last finished search. It carries its term, so an answer to an older
 *  input is never shown for the current one. `results: null` means it failed. */
interface SearchOutcome {
  term: string
  results: SearchResult[] | null
}

/** One selectable row; `key` is stable while the lists around it change. */
type PaletteItem = { key: string } & ({ command: Command } | { page: PageRef })

const DEBOUNCE_MS = 250

const optionId = (index: number) => `search-option-${index}`

/** Event on `document` that opens the search dialog from anywhere (tool list,
 *  tree head, edge magnifier) — the dialog lives in another subtree. */
export const OPEN_SEARCH_EVENT = 'f451:open-search'

export function openSearch() {
  document.dispatchEvent(new CustomEvent(OPEN_SEARCH_EVENT))
}

export interface SearchTriggerProps {
  /** `bar`: the top bar field; `field`: full-width field in the tree head. */
  variant?: 'bar' | 'field'
  /** Defaults to firing `OPEN_SEARCH_EVENT`. */
  onClick?: () => void
}

/** The search field look-alike that opens the dialog. */
export function SearchTrigger({ variant = 'bar', onClick }: SearchTriggerProps) {
  const { t } = useT()
  return (
    <button
      type="button"
      className={variant === 'field' ? 'search search-field' : 'search'}
      onClick={onClick ?? openSearch}
      aria-haspopup="dialog"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.2-3.2" strokeLinecap="round" />
      </svg>
      <span className="ph">{t('shell.search.placeholder')}</span>
      <span className="short">{t('shell.search.short')}</span>
      <span className="kbd">⌘K</span>
    </button>
  )
}

export interface SearchDialogProps {
  /** `false` renders the dialog only; triggers elsewhere open it through `openSearch()`. */
  trigger?: boolean
  /** What the shell knows about the page; decides which commands are offered. */
  commandContext: CommandContext
}

/**
 * Search field of the top bar plus the ⌘K dialog as ONE client island (the
 * shell stays a server component): trigger and dialog share the `open` state.
 *
 * The dialog lists commands and pages (#105). Which commands exist and match is
 * decided in `lib/commands.ts`, synchronously — they never wait for the search
 * request and stay usable when it fails. A leading `>` skips the page search.
 * While the input is empty the recently opened pages (#106) stand above the
 * commands, without the page that is open.
 *
 * It opens by a click on the trigger, by `OPEN_SEARCH_EVENT` or by ⌘K/Ctrl+K
 * (`preventDefault` against e.g. Firefox's address bar search). It is a native
 * `<dialog>` (`showModal()`), so the browser provides the focus trap, closing
 * with ESC and the `::backdrop`; a click on the backdrop closes it as well.
 *
 * The API delivers snippets as a string with `ts_headline` markup. They are
 * rendered ONLY through `lib/snippet.ts#parseSnippet` and React text nodes, no
 * `dangerouslySetInnerHTML`: any other tag ends up as visible text.
 */
export function SearchDialog({ trigger = true, commandContext }: SearchDialogProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null)
  const [recent, setRecent] = useState<PageRef[]>([])
  const [clearFailed, setClearFailed] = useState(false)
  // The row the user moved to. `null` means "the first one". Kept as a key, not
  // as a position, so rows that arrive late cannot shift the selection.
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const pathname = usePathname()
  const { t } = useT()

  const inputEmpty = query.trim() === ''
  const paletteQuery = parsePaletteQuery(query)
  const { term, commandsOnly } = paletteQuery
  /** Term of the page search; empty means no search. */
  const searchTerm = commandsOnly ? '' : term

  const allCommands = useMemo(() => buildCommands(commandContext, t), [commandContext, t])
  const commands = matchCommands(allCommands, paletteQuery)
  const currentOutcome = searchTerm !== '' && outcome?.term === searchTerm ? outcome : null
  const results = currentOutcome?.results ?? []

  // `usePathname()` is encoded like `wikiPageHref` (see `active-link.tsx`).
  const recentItems = (inputEmpty ? recent : [])
    .filter((page) => wikiPageHref(page.space, page.id) !== pathname)
    .map((page) => ({ key: `recent:${page.space}/${page.id}`, page }))
  const commandItems = commands.map((command) => ({ key: `command:${command.id}`, command }))
  const resultItems = results.map((page) => ({ key: `page:${page.space}/${page.id}`, page }))
  // One list for the keyboard, in the order of the groups below.
  const items: PaletteItem[] = [...recentItems, ...commandItems, ...resultItems]
  const firstCommand = recentItems.length
  const firstResult = firstCommand + commandItems.length
  const selectedIndex = items.findIndex((item) => item.key === selectedKey)
  // Nothing is preselected on an empty input: ⌘K and Enter must not run a command.
  const activeIndex = selectedIndex === -1 && items.length > 0 && !inputEmpty ? 0 : selectedIndex

  // ⌘K / Ctrl+K opens the dialog — globally, wherever the focus is.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(true)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  // Second way in: triggers in other subtrees fire `OPEN_SEARCH_EVENT`.
  useEffect(() => {
    function onOpenRequest() {
      setOpen(true)
    }
    document.addEventListener(OPEN_SEARCH_EVENT, onOpenRequest)
    return () => document.removeEventListener(OPEN_SEARCH_EVENT, onOpenRequest)
  }, [])

  // Keep the React `open` state and the native dialog element in step.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      // showModal() focuses the first focusable element itself, but that is only
      // reliable after the current render (e.g. when reopening).
      requestAnimationFrame(() => inputRef.current?.focus())
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  // 'close' fires however the dialog is closed (ESC, backdrop, navigation,
  // command) — the one place that resets the remaining state.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    function onClose() {
      setOpen(false)
      setQuery('')
      setOutcome(null)
      setRecent([])
      setClearFailed(false)
      setSelectedKey(null)
    }
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [])

  // Recently opened pages, fresh on every opening. Without them (error, no
  // session) the dialog simply starts with the commands.
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    fetch(apiMeRecentPath(), { credentials: 'same-origin', signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<PageRef[]>) : []))
      .then((pages) => {
        if (!controller.signal.aborted) setRecent(pages)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [open])

  // Debounced search against /api/search — a relative fetch through the Next
  // rewrites, `credentials: 'same-origin'` passes the session cookie. One
  // AbortController per input keeps a slow older answer from winning.
  useEffect(() => {
    if (!open || searchTerm === '') return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(searchTerm)}&prefix=true`, {
        credentials: 'same-origin',
        signal: controller.signal,
      })
        .then((res) => {
          if (!res.ok) throw new Error(`API responded with ${res.status}`)
          return res.json() as Promise<SearchResult[]>
        })
        .then((data) => setOutcome({ term: searchTerm, results: data }))
        .catch(() => {
          if (controller.signal.aborted) return
          setOutcome({ term: searchTerm, results: null })
        })
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [searchTerm, open])

  function runCommand({ action }: Command) {
    // Close right away instead of through the `open` state: this dialog has to
    // hand back the focus before the next one takes it.
    dialogRef.current?.close()
    switch (action.kind) {
      case 'navigate':
        router.push(action.href)
        break
      case 'switch-space':
        window.location.assign(action.href)
        break
      case 'new-page':
        document.dispatchEvent(new CustomEvent(OPEN_NEW_PAGE_EVENT))
        break
      case 'toggle-theme':
        toggleTheme()
        break
      case 'shortcuts':
        // Received by `components/shortcuts-dialog.tsx`.
        document.dispatchEvent(new CustomEvent('f451:open-shortcuts'))
        break
    }
  }

  function activate(item: PaletteItem) {
    if ('command' in item) {
      runCommand(item.command)
    } else {
      setOpen(false)
      router.push(wikiPageHref(item.page.space, item.page.id))
    }
  }

  async function clearRecent() {
    setClearFailed(false)
    try {
      const res = await fetch(apiMeRecentPath(), { method: 'DELETE', credentials: 'same-origin' })
      if (!res.ok) throw new Error(`API responded with ${res.status}`)
      setRecent([])
      // The button disappears with the group: keep the focus in the dialog.
      inputRef.current?.focus()
    } catch {
      setClearFailed(true)
    }
  }

  function moveTo(index: number) {
    const item = items[index]
    if (!item) return
    setSelectedKey(item.key)
    document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' })
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (items.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveTo(Math.min(activeIndex + 1, items.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveTo(Math.max(activeIndex - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const item = items[activeIndex]
      if (item) activate(item)
    }
  }

  // The content fills the dialog box completely (CSS, padding: 0), so
  // `event.target === dialog` is only true for a click on the backdrop.
  function onBackdropClick(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) {
      dialogRef.current?.close()
    }
  }

  /** Shared props of a row. `onMouseMove` instead of `onMouseEnter`: rows that
   *  move under a resting pointer (late results, scrolling) must not select. */
  function optionProps(item: PaletteItem, index: number) {
    return {
      id: optionId(index),
      role: 'option',
      'aria-selected': index === activeIndex,
      onMouseMove: () => setSelectedKey(item.key),
      onClick: () => activate(item),
    }
  }

  let status: string | null = null
  if (commandsOnly) {
    if (commands.length === 0) status = t('search.noCommands', { query: term })
  } else if (searchTerm !== '') {
    if (!currentOutcome) status = t('search.loading')
    else if (!currentOutcome.results) status = t('search.error')
    else if (results.length === 0) status = t('search.noResults', { query: term })
  } else if (clearFailed) {
    status = t('search.clearRecentError')
  }
  const failed = inputEmpty ? clearFailed : currentOutcome !== null && currentOutcome.results === null

  return (
    <>
      {trigger ? <SearchTrigger onClick={() => setOpen(true)} /> : null}

      <dialog ref={dialogRef} className="search-dialog" aria-label={t('search.dialogAriaLabel')} onClick={onBackdropClick}>
        <div className="search-dialog-input-row">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.2-3.2" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelectedKey(null)
            }}
            onKeyDown={onInputKeyDown}
            placeholder={t('shell.search.placeholder')}
            aria-label={t('search.inputAriaLabel')}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls={items.length > 0 ? 'search-dialog-results' : undefined}
            aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <span className="kbd">ESC</span>
        </div>

        <div className="search-dialog-body">
          {inputEmpty ? <p className="search-dialog-hint">{t('search.idle')}</p> : null}

          {/* Outside the listbox, which may only contain options and groups; the
              group below refers to the heading by id. */}
          {recentItems.length > 0 ? (
            <div className="search-recent-head">
              <span className="grp" id="search-group-recent">
                {t('search.groups.recent')}
              </span>
              <button type="button" className="btn quiet small" onClick={clearRecent}>
                {t('search.clearRecent')}
              </button>
            </div>
          ) : null}

          {items.length > 0 ? (
            <div className="search-results" id="search-dialog-results" role="listbox" aria-label={t('search.resultsAriaLabel')}>
              {recentItems.length > 0 ? (
                <div role="group" aria-labelledby="search-group-recent">
                  {recentItems.map((item, index) => (
                    <div
                      key={item.key}
                      className={`search-result-item${index === activeIndex ? ' active' : ''}`}
                      {...optionProps(item, index)}
                    >
                      <span className="row">
                        <span className="title">{item.page.title}</span>
                        <span className="tag">{item.page.space}</span>
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              {commandItems.length > 0 ? (
                <div role="group" aria-labelledby="search-group-commands">
                  <div className="grp" id="search-group-commands" role="presentation">
                    {t('search.groups.commands')}
                  </div>
                  {commandItems.map((item, index) => (
                    <div
                      key={item.key}
                      className={`search-result-item${firstCommand + index === activeIndex ? ' active' : ''}`}
                      {...optionProps(item, firstCommand + index)}
                    >
                      <span className="row">
                        <span className="title">{item.command.label}</span>
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              {resultItems.length > 0 ? (
                <div role="group" aria-labelledby="search-group-pages">
                  <div className="grp" id="search-group-pages" role="presentation">
                    {t('search.groups.pages')}
                  </div>
                  {resultItems.map((item, index) => (
                    <div
                      key={item.key}
                      className={`search-result-item${firstResult + index === activeIndex ? ' active' : ''}`}
                      {...optionProps(item, firstResult + index)}
                    >
                      <span className="row">
                        <span className="title">{item.page.title}</span>
                        {item.page.classification === 'confidential' ? (
                          <span className="chip warn">{t('read.classification.confidential')}</span>
                        ) : null}
                        <span className="tag">{item.page.space}</span>
                      </span>
                      <span className="snippet">
                        {parseSnippet(item.page.snippet).map((segment, i) =>
                          segment.highlighted ? (
                            <mark className="hl" key={i}>
                              {segment.text}
                            </mark>
                          ) : (
                            <span key={i}>{segment.text}</span>
                          ),
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Below the commands, where the page results will appear: nothing
              above moves when they arrive. Only this line is announced. */}
          <div aria-live="polite">
            {status !== null ? (
              <p className={failed ? 'search-dialog-status error' : 'search-dialog-status'}>{status}</p>
            ) : null}
          </div>
        </div>
      </dialog>
    </>
  )
}
