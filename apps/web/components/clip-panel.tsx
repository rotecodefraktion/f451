'use client'

/**
 * Clip page (f451#107) — the client island of `app/clip/page.tsx`. Receives
 * clips from the web clipper extension by `postMessage`, shows them as plain
 * text and, on the user's click only, imports one as a draft page through the
 * HTML file import.
 *
 * Every clip is an entry of its own with its own form, job and result, so a
 * second clip in the same tab cannot mix with the first. Nothing is stored:
 * a new visit starts empty (a job already started goes on in the API). A 401
 * never leaves the page, because the clip only exists here.
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { apiCall, serverMessage, type CallResult } from '../lib/api-call'
import {
  CLIP_RECEIVED,
  buildClipZip,
  clipOutcome,
  plainTextStart,
  readClipMessage,
  sameClip,
  type Clip,
  type ClipPreset,
} from '../lib/clip'
import { useT } from '../lib/i18n/provider'
import {
  exceedsUploadLimit,
  fileImportForm,
  nextState,
  parseImportOffer,
  startErrorKey,
  type PanelState,
} from '../lib/import-job'
import { flattenTree } from '../lib/page-picker'
import { apiImportInstancesPath, apiSpaceFileImportPath, apiSpaceTreePath } from '../lib/urls'
import { FormSection, OptionSelect } from './form-parts'
import { JobProgress, JobReport } from './job-view'
import { PagePicker } from './page-picker'
import type { TreeNodeData } from './tree'
import { useJobPoll } from './use-job-poll'

interface ReceivedClip {
  id: number
  clip: Clip
  preset: ClipPreset | null
  text: string
  receivedAt: Date
}

interface WritableSpace {
  id: string
  name: string
}

/** Where clips can go; depends on the session. */
type Target =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'failed' }
  | { kind: 'ready'; spaces: WritableSpace[]; maxUploadMb: number }

function readTarget(spaces: CallResult, offer: CallResult): Target {
  if (spaces.status === 401 || offer.status === 401) return { kind: 'signed-out' }
  const { maxUploadMb } = parseImportOffer(offer.body)
  const list: unknown = spaces.body
  if (spaces.status !== 200 || offer.status !== 200 || !Array.isArray(list) || maxUploadMb === null) {
    return { kind: 'failed' }
  }
  const writable = (list as (WritableSpace & { canWrite?: boolean })[]).filter((s) => s.canWrite === true)
  return { kind: 'ready', spaces: writable, maxUploadMb }
}

export function ClipPanel() {
  const { t } = useT()
  const [clips, setClips] = useState<ReceivedClip[]>([])
  const [refused, setRefused] = useState<'shape' | 'size' | null>(null)
  const [target, setTarget] = useState<Target>({ kind: 'loading' })
  const lastId = useRef(0)
  const loadRun = useRef(0)

  const loadTarget = useCallback(async () => {
    const run = ++loadRun.current
    setTarget({ kind: 'loading' })
    let next: Target
    try {
      const [spaces, offer] = await Promise.all([
        apiCall('/api/spaces?canWrite=true'),
        apiCall(apiImportInstancesPath()),
      ])
      next = readTarget(spaces, offer)
    } catch {
      next = { kind: 'failed' }
    }
    if (run === loadRun.current) setTarget(next)
  }, [])

  const onSignedOut = useCallback(() => setTarget({ kind: 'signed-out' }), [])

  useEffect(() => {
    void loadTarget()
  }, [loadTarget])

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      // The extension's script runs in this tab: own window, own origin.
      if (event.source !== window || event.origin !== window.location.origin) return
      const message = readClipMessage(event.data)
      if (!message) return
      // A refused clip is answered, too: repeating it would not help.
      window.postMessage(CLIP_RECEIVED, window.location.origin)
      if (!message.ok) {
        setRefused(message.reason)
        return
      }
      const { clip, preset } = message
      setRefused(null)
      const received = { id: ++lastId.current, clip, preset, text: plainTextStart(clip.html), receivedAt: new Date() }
      setClips((prev) => (prev[0] && sameClip(prev[0].clip, clip) ? prev : [received, ...prev]))
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  return (
    <>
      {refused && (
        <div className="callout error import-notice" role="alert">
          {t(`clip.refused.${refused}`)}
        </div>
      )}
      {target.kind === 'signed-out' && (
        <div className="callout warn import-notice" role="alert">
          <p>{t('clip.signedOut')}</p>
          <div className="btn-row">
            <a className="btn primary" href="/" target="_blank" rel="noopener">
              {t('clip.signIn')}
            </a>
            <button type="button" className="btn" onClick={() => void loadTarget()}>
              {t('clip.retry')}
            </button>
          </div>
        </div>
      )}
      {target.kind === 'failed' && (
        <div className="callout error import-notice" role="alert">
          <p>{t('clip.loadFailed')}</p>
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => void loadTarget()}>
              {t('clip.retry')}
            </button>
          </div>
        </div>
      )}
      {clips.length === 0 && !refused && (
        <div className="callout info import-notice" role="status">
          <p>{t('clip.waiting')}</p>
          <p>{t('clip.needsExtension')}</p>
        </div>
      )}
      {clips.map((received) => (
        <ClipItem key={received.id} received={received} target={target} onSignedOut={onSignedOut} />
      ))}
    </>
  )
}

interface ClipItemProps {
  received: ReceivedClip
  target: Target
  onSignedOut: () => void
}

/** One clip: form, running import, result. */
function ClipItem({ received, target, onSignedOut }: ClipItemProps) {
  const { t, locale } = useT()
  const uid = useId()
  const id = (name: string) => `${uid}-${name}`
  const { clip, preset, text, receivedAt } = received

  const [panel, setPanel] = useState<PanelState>({ kind: 'form' })
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [title, setTitle] = useState(clip.title)
  const [chosenSpace, setChosenSpace] = useState(preset?.space ?? '')
  // Tree and parent carry their space: a late answer or an earlier choice
  // never applies to another space.
  const [tree, setTree] = useState<{ space: string; nodes: TreeNodeData[] | null } | null>(null)
  const [parent, setParent] = useState({ space: preset?.space ?? '', id: preset?.parentId ?? '' })

  const spaces = target.kind === 'ready' ? target.spaces : []
  const space = spaces.some((s) => s.id === chosenSpace) ? chosenSpace : (spaces[0]?.id ?? '')
  const treeLoading = tree?.space !== space
  const nodes = treeLoading ? [] : tree.nodes
  const chosenParent = parent.space === space ? parent.id : ''
  // The extension may name a page that is gone by now.
  const parentGone =
    chosenParent !== '' && !treeLoading && !flattenTree(nodes ?? []).some((page) => page.id === chosenParent)
  const parentId = parentGone ? '' : chosenParent
  const presetGone = (parentGone && nodes !== null) || (spaces.length > 0 && chosenSpace !== '' && space !== chosenSpace)

  useEffect(() => {
    if (!space) return
    let stopped = false
    const load = async () => {
      let loaded: TreeNodeData[] | null = null
      try {
        const r = await apiCall(apiSpaceTreePath(space))
        const body: unknown = r.body
        if (r.status === 200 && Array.isArray(body)) loaded = body as TreeNodeData[]
        else if (r.status === 401 && !stopped) onSignedOut()
      } catch {
        // Shown as "pages could not be loaded".
      }
      if (!stopped) setTree({ space, nodes: loaded })
    }
    void load()
    return () => {
      stopped = true
    }
  }, [space, onSignedOut])

  const callJob = async (path: string): Promise<CallResult> => {
    const r = await apiCall(path)
    // Polling goes on, so the result still arrives after signing in again.
    if (r.status === 401) onSignedOut()
    return r
  }
  useJobPoll(panel.kind === 'running' ? panel.jobId : null, callJob, (jobId, poll) => {
    if (poll.status === 404) setError(t('clip.errors.jobGone'))
    setPanel((prev) => (prev.kind === 'running' && prev.jobId === jobId ? nextState(prev, poll) : prev))
  })

  function onCreate(event: FormEvent) {
    event.preventDefault()
    if (space) void send(space)
  }

  /** Uploads the clip to `into`; with `replacePageId` as a new version of that page. */
  async function send(into: string, replacePageId?: string) {
    if (target.kind !== 'ready' || starting) return
    const pageTitle = title.trim()
    if (!pageTitle) {
      setError(t('clip.errors.missingTitle'))
      return
    }
    setError(null)
    setStarting(true)
    try {
      const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(receivedAt)
      const zip = buildClipZip(
        clip,
        { title: pageTitle, sourceLabel: t('clip.source'), clippedOn: t('clip.clippedOn', { date }) },
        receivedAt,
      )
      if (exceedsUploadLimit(zip.blob.size, target.maxUploadMb)) {
        setError(t('import.errors.tooLarge', { max: target.maxUploadMb }))
        return
      }
      const form = fileImportForm(zip.blob, zip.name, {
        format: 'html',
        // A replaced page keeps its place.
        parentId: replacePageId ? '' : parentId,
        update: false,
        release: false,
        dryRun: false,
        ...(replacePageId ? { replacePageId } : {}),
      })
      const r = await apiCall(apiSpaceFileImportPath(into), { method: 'POST', body: form })
      const errorKey = startErrorKey(r.status)
      if (r.status === 202 && typeof r.body.jobId === 'string') {
        setPanel({ kind: 'running', jobId: r.body.jobId, view: null })
      } else if (r.status === 401) {
        onSignedOut()
      } else if (r.status === 409) {
        // The job in the answer is another import of the user, not this clip.
        setError(t('clip.errors.busy'))
      } else if (errorKey) {
        setError(t(errorKey))
      } else {
        setError(serverMessage(r.body) ?? t('import.errors.startFailed'))
      }
    } catch {
      setError(t('import.errors.startFailed'))
    } finally {
      setStarting(false)
    }
  }

  if (panel.kind === 'running') {
    return (
      <section className="import-panel">
        <h2 className="import-heading">{title}</h2>
        <JobProgress view={panel.view} />
      </section>
    )
  }

  if (panel.kind === 'finished') {
    const outcome = clipOutcome(panel.view)
    return (
      <section className="import-panel">
        <h2 className="import-heading">{title}</h2>
        {outcome.kind === 'done' ? (
          <div className="callout ok import-notice" role="status">
            <p>{t('clip.done')}</p>
            <div className="btn-row">
              <a className="btn primary" href={outcome.href}>
                {t('clip.openDraft')}
              </a>
            </div>
          </div>
        ) : outcome.kind === 'exists' ? (
          <div className="callout warn import-notice" role="alert">
            <p>{t('clip.exists')}</p>
            {error && <p>{error}</p>}
            <div className="btn-row">
              <button
                type="button"
                className="btn"
                disabled={starting || target.kind !== 'ready'}
                onClick={() => void send(panel.view.space, outcome.pageId)}
              >
                {starting ? t('clip.creating') : t('clip.replace')}
              </button>
              <button type="button" className="btn primary" onClick={() => setPanel({ kind: 'form' })}>
                {t('clip.back')}
              </button>
              {/* In a new tab: the clip only exists in this one. */}
              <a className="btn" href={outcome.href} target="_blank" rel="noopener">
                {t('clip.openExisting')}
              </a>
            </div>
          </div>
        ) : outcome.kind === 'draft-open' || outcome.kind === 'unchanged' ? (
          <div className="callout warn import-notice" role="alert">
            <p>{t(outcome.kind === 'unchanged' ? 'clip.unchanged' : 'clip.draftOpen')}</p>
            <div className="btn-row">
              <button type="button" className="btn primary" onClick={() => setPanel({ kind: 'form' })}>
                {t('clip.back')}
              </button>
              <a className="btn" href={outcome.href} target="_blank" rel="noopener">
                {t('clip.openExisting')}
              </a>
            </div>
          </div>
        ) : (
          <div className="callout error import-notice" role="alert">
            <p>{t('clip.failed')}</p>
            {outcome.reason && <p>{outcome.reason}</p>}
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => setPanel({ kind: 'form' })}>
                {t('clip.back')}
              </button>
            </div>
          </div>
        )}
        {outcome.kind !== 'exists' && <JobReport view={panel.view} />}
      </section>
    )
  }

  return (
    <form className="import-panel" onSubmit={onCreate} noValidate>
      <div className="card import-card">
        <FormSection headingId={id('section-page')} title={t('clip.sections.page')}>
          <div className="field">
            <label className="label" htmlFor={id('title')}>
              {t('clip.title')}
            </label>
            <input
              id={id('title')}
              className="input"
              autoComplete="off"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <span className="label">{t('clip.source')}</span>
            <span className="hint" style={{ overflowWrap: 'anywhere' }}>
              {clip.url}
            </span>
          </div>
          <div className="field">
            <span className="label">{t('clip.textStart')}</span>
            <span className="hint">{text || t('clip.noText')}</span>
          </div>
          <div className="field">
            <span className="label">{t('clip.imagesLabel')}</span>
            <span className="hint">{t('clip.images', { count: clip.images.length })}</span>
          </div>
          {clip.omitted.length > 0 && (
            <div className="field">
              <span id={id('omitted')} className="label">
                {t('clip.omitted')}
              </span>
              <ul className="import-events" style={{ overflowWrap: 'anywhere' }} aria-labelledby={id('omitted')}>
                {clip.omitted.map((image, i) => (
                  <li key={i}>
                    {image.url}
                    <span className="import-event-reason"> — {t(`clip.omitReasons.${image.reason}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </FormSection>

        <FormSection headingId={id('section-target')} title={t('clip.sections.target')}>
          {space ? (
            <>
              <OptionSelect
                inputId={id('space')}
                label={t('clip.space')}
                value={space}
                options={spaces.map((s) => [s.id, s.name] as const)}
                onChange={setChosenSpace}
              />
              <div className="field">
                <label className="label" htmlFor={id('parent')}>
                  {t('clip.parent')}
                </label>
                <PagePicker
                  id={id('parent')}
                  tree={nodes ?? []}
                  value={parentId}
                  onChange={(pageId) => setParent({ space, id: pageId })}
                  emptyLabel={t('import.parentIdEmpty')}
                />
                {nodes === null && <span className="hint">{t('clip.treeFailed')}</span>}
                {presetGone && <span className="hint">{t('clip.presetGone')}</span>}
              </div>
            </>
          ) : (
            <p className="import-hint">
              {target.kind === 'ready'
                ? t('clip.noSpaces')
                : target.kind === 'loading'
                  ? t('clip.loadingSpaces')
                  : t('clip.spacesUnavailable')}
            </p>
          )}
        </FormSection>

        {error && (
          <div className="callout error import-notice" role="alert">
            {error}
          </div>
        )}
        <div className="import-actions">
          <button type="submit" className="btn primary" disabled={starting || !space || (chosenParent !== '' && treeLoading)}>
            {starting ? t('clip.creating') : t('clip.create')}
          </button>
        </div>
      </div>
    </form>
  )
}
