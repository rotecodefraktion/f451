import { F451ApiError, type F451Api, type TreeNode } from './api.js'
import {
  buildPageContent,
  importUnchanged,
  mergeIntoExisting,
  originOf,
  readSource,
  replaceBody,
  sameBody,
} from './frontmatter.js'
import { rewriteLinks } from './links.js'
import type {
  ExistingScan,
  ImportEvent,
  ImportMedia,
  ImportNode,
  ImportOptions,
  ImportTarget,
  ImportTree,
  SourceRef,
} from './model.js'
import { flattenTree, type FlatEntry } from './order.js'
import { emptyReport, type ImportReport } from './report.js'
import { diagramXml } from './svg-diagram.js'

/** Upload limit per file, matching the `F451_MAX_UPLOAD_MB` default of the API. */
export const MAX_UPLOAD = 10 * 1024 * 1024

/** The part of the f451 API client the writer uses. */
export type WriterApi = Pick<
  F451Api,
  | 'tree' | 'raw' | 'createPage' | 'getDraft' | 'openDraft' | 'putDraft' | 'uploadMedia' | 'requestReview' | 'release' | 'reorder'
  | 'media' | 'discardDraft'
>

/** On a 409 from `createPage`, the id of the conflicting page if its draft
 *  carries the same origin as `node`; otherwise null. */
async function sameOriginDraft(api: WriterApi, e: unknown, node: ImportNode): Promise<string | null> {
  const pageId = conflictingPage(e)
  if (!pageId) return null
  try {
    const draft = await api.getDraft(pageId)
    const source = draft ? readSource(draft.content) : null
    return source && source.type === node.sourceRef.type && source.id === node.sourceRef.id ? pageId : null
  } catch {
    return null
  }
}

/** The API sanitises an uploaded SVG, so a stored diagram never equals the
 *  rendered bytes; two diagrams are the same when their embedded draw.io XML
 *  is. Everything else compares byte for byte. */
function sameMedia(m: ImportMedia, existing: Uint8Array): boolean {
  if (m.kind !== 'drawio') return Buffer.from(m.bytes).equals(Buffer.from(existing))
  const a = diagramXml(m.bytes)
  return a !== null && a === diagramXml(existing)
}

/** Statuses with which the API refuses a single upload by its rules (size,
 *  file type, SVG sanitising). The file is skipped, the page is still written. */
const REFUSED_UPLOAD = new Set([413, 415, 422])

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** `_media/` file names referenced in `content` that may hold `name`: the
 *  name itself or the name with the API's collision suffix `-N` before the
 *  extension (`.drawio.svg`/`.excalidraw.svg` count as one). Exact name first. */
function storedCandidates(content: string, name: string): string[] {
  const compound = /\.(drawio|excalidraw)\.svg$/.exec(name)
  const dot = compound ? compound.index : name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  const suffixed = new RegExp(`^${escapeRegExp(stem)}-\\d+${escapeRegExp(ext)}$`)
  const found = new Set<string>()
  for (const match of content.matchAll(/_media\/([A-Za-z0-9._-]+)/g)) {
    const file = match[1]!
    if (file === name || suffixed.test(file)) found.add(file)
  }
  return [...found].sort((a, b) => (a === name ? -1 : b === name ? 1 : 0))
}

/** The file name under `_media/` the existing page already stores `m` as,
 *  or null when no referenced candidate has the same content. */
async function findStored(api: WriterApi, pageId: string, content: string, m: ImportMedia): Promise<string | null> {
  for (const file of storedCandidates(content, m.name)) {
    const bytes = await api.media(pageId, file, 'draft')
    if (bytes && sameMedia(m, bytes)) return file
  }
  return null
}

/** Replaces every reference in one pass, so a new path that equals another
 *  medium's original ref (`foo.png` → `foo-1.png`) is not rewritten again. */
function replaceRefs(markdown: string, refs: Map<string, string>): string {
  const keys = [...refs.keys()].filter((k) => refs.get(k) !== k).sort((a, b) => b.length - a.length)
  if (keys.length === 0) return markdown
  return markdown.replace(new RegExp(keys.map(escapeRegExp).join('|'), 'g'), (k) => refs.get(k)!)
}

/** The page that is in the way when `createPage` answers 409. */
function conflictingPage(e: unknown): string | undefined {
  if (!(e instanceof F451ApiError) || e.status !== 409) return undefined
  const pageId = (e.body as { pageId?: unknown } | null)?.pageId
  return typeof pageId === 'string' ? pageId : undefined
}

function describe(e: unknown): string {
  if (e instanceof F451ApiError) {
    const body = (e.body && typeof e.body === 'object' ? e.body : {}) as Record<string, unknown>
    const detail = body.error ?? body.reason ?? ''
    let out = `${e.status}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`
    if (e.status === 409 && typeof body.pageId === 'string') out += `, existing page ${body.pageId}`
    return out
  }
  return e instanceof Error ? e.message : String(e)
}

/** The frontmatter source of a page. A page with no published version yet (an
 *  earlier import still in review: `raw` answers 404) is read from its draft.
 *  Any other failure counts as "no source". */
async function readPageSource(api: Pick<WriterApi, 'raw' | 'getDraft'>, id: string): Promise<SourceRef | null> {
  try {
    return readSource(await api.raw(id))
  } catch (e) {
    if (!(e instanceof F451ApiError) || e.status !== 404) return null
  }
  try {
    const draft = await api.getDraft(id)
    return draft ? readSource(draft.content) : null
  } catch {
    return null
  }
}

/** Of the pages in the target subtree with one source type + id, those an
 *  entry of `origin` may update: the pages with the same origin, else a page
 *  without origin (imported before origins existed) if it is the only page
 *  with that type + id there. A page with another origin never qualifies. */
export function updatableInSubtree<T extends { origin?: string }>(pages: T[], origin: string | undefined): T[] {
  const same = origin ? pages.filter((p) => p.origin === origin) : []
  if (same.length > 0) return same
  return pages.length === 1 && !pages[0]!.origin ? pages : []
}

/** Every published page of the space in tree order, without reading any. */
async function listPages(api: Pick<WriterApi, 'tree'>, space: string, parentId?: string): Promise<ExistingScan> {
  const pages: ExistingScan['pages'] = []
  const walk = (nodes: TreeNode[], inSubtree: boolean) => {
    for (const n of nodes) {
      pages.push({ id: n.id, title: n.title, inSubtree })
      walk(n.children ?? [], inSubtree || n.id === parentId)
    }
  }
  walk(await api.tree(space), !parentId)
  return { pages, sources: new Map() }
}

/** Whether the page has a draft; a page that only exists as one is not in the
 *  tree. Any failure counts as "no draft". */
async function hasDraft(api: Pick<WriterApi, 'getDraft'>, id: string): Promise<boolean> {
  try {
    return (await api.getDraft(id)) !== null
  } catch {
    return false
  }
}

/** Reads the target space once: the whole tree, and the frontmatter source of
 *  every page in the target subtree (below `parentId`, or the whole space
 *  without one). Shared by the writer and the ID counter of a Word import, so
 *  no page is read twice. */
export async function scanExisting(
  api: Pick<WriterApi, 'tree' | 'raw' | 'getDraft'>,
  space: string,
  parentId?: string,
): Promise<ExistingScan> {
  const { pages, sources } = await listPages(api, space, parentId)
  for (const p of pages) if (p.inSubtree) sources.set(p.id, await readPageSource(api, p.id))
  return { pages, sources }
}

/** Finds the page an entry was imported to earlier. Source ids repeat across
 *  sources (page 12 of two BookStack instances, README.md of two vaults), so in
 *  order: a page in the target subtree with the same origin; a page in the
 *  subtree without origin (imported before origins existed) that is the only
 *  one there with this type + id (`updatableInSubtree`; the update then adds
 *  the origin); a page with the same title anywhere, whatever its origin,
 *  which also covers a page moved out of the subtree. Besides the subtree,
 *  only pages whose title equals an entry title are read. */
async function findExisting(
  api: WriterApi,
  scan: ExistingScan,
  entries: FlatEntry[],
  originFor: (ref: SourceRef) => string | undefined,
): Promise<{ match: (node: ImportNode) => string | undefined; pageIds: Set<string>; titles: Map<string, string> }> {
  const sources = new Map(scan.sources)
  const entryTitles = new Set(entries.map((e) => e.node.title))
  for (const p of scan.pages) {
    if (!sources.has(p.id) && entryTitles.has(p.title)) sources.set(p.id, await readPageSource(api, p.id))
  }
  const key = (type: string, id: string) => `${type}\u0000${id}`
  const bySource = new Map<string, Array<{ id: string; title: string; inSubtree: boolean; origin?: string }>>()
  for (const p of scan.pages) {
    const source = sources.get(p.id)
    if (!source) continue
    const k = key(source.type, source.id)
    const origin = originOf(source)
    const list = bySource.get(k) ?? []
    list.push({ ...p, ...(origin ? { origin } : {}) })
    bySource.set(k, list)
  }
  const match = (node: ImportNode): string | undefined => {
    const list = bySource.get(key(node.sourceRef.type, node.sourceRef.id)) ?? []
    const inSubtree = updatableInSubtree(list.filter((p) => p.inSubtree), originFor(node.sourceRef))[0]
    return (inSubtree ?? list.find((p) => p.title === node.title))?.id
  }
  return {
    match,
    pageIds: new Set(scan.pages.map((p) => p.id)),
    titles: new Map(scan.pages.map((p) => [p.id, p.title])),
  }
}

/** One `reorder` per parent with at least two children whose f451 ids are
 *  known. Pages that failed during this run are left out. */
async function applyOrder(
  tree: ImportTree,
  ids: Map<string, string>,
  failed: Set<string>,
  target: ImportTarget,
  api: WriterApi,
  report: ImportReport,
): Promise<void> {
  const groups: Array<{ parentId: string | null; title: string; children: ImportNode[] }> = []
  const walk = (nodes: ImportNode[], parentId: string | null, title: string) => {
    groups.push({ parentId, title, children: nodes })
    for (const n of nodes) {
      if (n.children.length === 0) continue
      const id = ids.get(n.sourceRef.id)
      if (id) walk(n.children, id, n.title)
    }
  }
  walk(tree.root, target.parentId ?? null, '(root)')

  for (const g of groups) {
    const ordered = [...g.children]
      .sort((x, y) => x.order - y.order)
      .filter((n) => !failed.has(n.sourceRef.id))
      .map((n) => ids.get(n.sourceRef.id))
      .filter((id): id is string => !!id)
    if (ordered.length < 2) continue
    try {
      await api.reorder(target.space, g.parentId, ordered)
    } catch (e) {
      report.failed.push({ sourceId: `order:${g.parentId ?? 'root'}`, title: g.title, reason: describe(e) })
    }
  }
}

export async function importTree(
  tree: ImportTree,
  target: ImportTarget,
  api: WriterApi,
  opts: ImportOptions,
  onEvent: (e: ImportEvent) => void,
): Promise<ImportReport> {
  const report = emptyReport()
  report.droppedHtml = tree.droppedHtml
  report.drawingsAsPng = tree.drawingsAsPng
  report.failed.push(...tree.failed.map((f) => ({ sourceId: f.sourceId, title: f.title, reason: f.reason })))
  report.mediaSkipped.push(...tree.mediaSkipped)
  if (tree.droppedFrontmatter) report.droppedFrontmatter = tree.droppedFrontmatter
  if (tree.unreferenced) report.unreferenced = tree.unreferenced
  if (tree.unresolved) report.unresolved = tree.unresolved
  if (tree.ambiguous) report.ambiguous = tree.ambiguous
  if (tree.truncated) report.truncated = tree.truncated
  if (tree.warnings?.length) report.warnings = tree.warnings

  const entries = flattenTree(tree)
  onEvent({ kind: 'start', pages: entries.length })

  const failedIds = new Set<string>()
  const openReview = new Set<string>()
  const fail = (node: ImportNode, reason: string, pageId?: string, existingId?: string) => {
    const sourceId = node.sourceRef.id
    failedIds.add(sourceId)
    report.failed.push({ sourceId, title: node.title, reason, ...(pageId ? { pageId } : {}) })
    onEvent({ kind: 'page', sourceId, title: node.title, status: 'failed', reason, ...(pageId ? { pageId } : {}), ...(existingId ? { existingId } : {}) })
  }
  const skip = (node: ImportNode, pageId: string, reason: string) => {
    const sourceId = node.sourceRef.id
    report.skipped.push({ sourceId, title: node.title, pageId, reason })
    onEvent({ kind: 'page', sourceId, title: node.title, status: 'skipped', pageId, reason })
  }
  // Checked between pages only: a page in progress is always finished.
  const aborted = () => opts.signal?.aborted === true

  // 0. existing pages by source id (GET raw reads main, the draft when a page
  //    has no published version yet). The lookup belongs to
  //    the creating phase: it emits no page events either.
  onEvent({ kind: 'phase', phase: 'creating' })
  // Cancelled before anything happened: no reads against f451 either.
  if (aborted()) {
    for (const { node } of entries) {
      if (failedIds.has(node.sourceRef.id)) continue
      report.cancelled.push({ sourceId: node.sourceRef.id, title: node.title, reason: 'cancelled' })
      onEvent({ kind: 'page', sourceId: node.sourceRef.id, title: node.title, status: 'cancelled', reason: 'cancelled' })
    }
    onEvent({ kind: 'done' })
    return report
  }
  // A source without an origin of its own (file imports) gets the run's.
  const stamped = (ref: SourceRef): SourceRef =>
    originOf(ref) || !opts.origin ? ref : { ...ref, origin: opts.origin }
  // A replacement names its page, so no page has to be read to find it.
  const scan =
    opts.existing ??
    (opts.replace ? await listPages(api, target.space) : await scanExisting(api, target.space, target.parentId))
  const existing = await findExisting(api, scan, entries, (ref) => originOf(stamped(ref)))
  /** `previousTitle` for the report when an update renames the page. */
  const renamed = (pageId: string, title: string) => {
    const before = existing.titles.get(pageId)
    return before !== undefined && before !== title ? { previousTitle: before } : {}
  }

  // 1. pass one: create pages, parents before children
  const ids = new Map<string, string>() // sourceId → f451 id
  const created = new Map<string, { baseSha: string }>()
  const onePageNeeded = 'replacing a page needs an upload with exactly one page'
  if (opts.replace && entries.length === 0) {
    report.failed.push({ sourceId: 'replace', title: '', reason: onePageNeeded })
    onEvent({ kind: 'page', sourceId: 'replace', title: '', status: 'failed', reason: onePageNeeded })
  }
  for (const { node, parent } of entries) {
    if (aborted()) break
    const sid = node.sourceRef.id
    if (opts.replace) {
      const pageId = node.knownF451Id
      if (entries.length !== 1) fail(node, onePageNeeded)
      else if (pageId && existing.pageIds.has(pageId)) ids.set(sid, pageId)
      else if (pageId && (await hasDraft(api, pageId))) skip(node, pageId, 'draft already open')
      else fail(node, 'the page to replace does not exist in this space')
      continue
    }
    const tagged = node.knownF451Id && existing.pageIds.has(node.knownF451Id) ? node.knownF451Id : undefined
    const known = tagged ?? existing.match(node)
    if (known) {
      ids.set(sid, known)
      continue
    }
    const parentId = parent ? ids.get(parent.sourceRef.id) : target.parentId
    if (parent && !parentId) {
      fail(node, 'parent was not created')
      continue
    }
    if (opts.dryRun) {
      ids.set(sid, `dry-${sid}`)
      continue
    }
    try {
      const r = await api.createPage({ space: target.space, title: node.title, ...(parentId ? { parentId } : {}) })
      ids.set(sid, r.id)
      created.set(sid, { baseSha: r.baseSha })
    } catch (e) {
      // The tree and `raw` only see the published version. A page imported
      // earlier whose review is still open shows up here as a path conflict;
      // if its draft carries the same origin it is the same page.
      const existingId = await sameOriginDraft(api, e, node)
      if (existingId) {
        ids.set(sid, existingId)
        openReview.add(sid)
      } else fail(node, describe(e), undefined, conflictingPage(e))
    }
  }

  /** Reports every remaining page as cancelled. A page created in pass one
   *  but never filled would leave an empty draft behind; its draft is
   *  discarded so a later run starts clean. */
  const cancelRest = async (rest: FlatEntry[]): Promise<void> => {
    for (const { node } of rest) {
      const sid = node.sourceRef.id
      if (failedIds.has(sid)) continue
      const pageId = ids.get(sid)
      let reason = 'cancelled'
      if (pageId && created.has(sid)) {
        try {
          await api.discardDraft(pageId)
          reason = 'cancelled before content, draft discarded'
        } catch (e) {
          reason = `cancelled before content, discarding the draft failed: ${describe(e)}`
        }
      }
      const ref = pageId && !pageId.startsWith('dry-') ? { pageId } : {}
      report.cancelled.push({ sourceId: sid, title: node.title, ...ref, reason })
      onEvent({ kind: 'page', sourceId: sid, title: node.title, status: 'cancelled', ...ref, reason })
    }
  }

  // 2. pass two: content, media, review
  onEvent({ kind: 'phase', phase: 'writing' })
  for (const [index, entry] of entries.entries()) {
    if (aborted()) {
      await cancelRest(entries.slice(index))
      break
    }
    const sid = entry.node.sourceRef.id
    // A replaced page keeps its title, so the run reports it under that one.
    const kept = opts.replace ? existing.titles.get(ids.get(sid) ?? '') : undefined
    const node = kept === undefined ? entry.node : { ...entry.node, title: kept }
    const pageId = ids.get(sid)
    if (!pageId || failedIds.has(sid)) continue
    const isNew = created.has(sid) || (opts.dryRun && pageId === `dry-${sid}`)
    if (openReview.has(sid)) {
      skip(node, pageId, 'already imported, review still open')
      continue
    }
    if (!isNew && !opts.update) {
      skip(node, pageId, 'already imported')
      continue
    }
    if (opts.dryRun) {
      if (isNew) report.created.push({ sourceId: sid, title: node.title, pageId })
      else report.updated.push({ sourceId: sid, title: node.title, pageId, ...renamed(pageId, node.title) })
      onEvent({ kind: 'page', sourceId: sid, title: node.title, status: isNew ? 'created' : 'updated', pageId })
      continue
    }
    // True while this run holds a draft (created in pass one or opened here)
    // that has no content written yet; a failure then discards it, so a
    // later run starts clean.
    let discardOnFail = false
    try {
      let baseSha: string
      let existingContent = ''
      if (isNew) {
        baseSha = created.get(sid)!.baseSha
        discardOnFail = true
      } else {
        if (await api.getDraft(pageId)) {
          skip(node, pageId, 'draft already open')
          continue
        }
        const d = await api.openDraft(pageId)
        discardOnFail = true
        baseSha = d.baseSha
        existingContent = d.content
      }
      const refs = new Map<string, string>() // media ref → new destination
      let uploaded = 0
      for (const m of node.media) {
        if (m.bytes.byteLength > MAX_UPLOAD) {
          report.mediaSkipped.push({ sourceId: sid, name: m.name, reason: 'too large' })
          onEvent({ kind: 'media', sourceId: sid, name: m.name, status: 'skipped', reason: 'too large' })
          if (m.sourceUrl) refs.set(m.ref, m.sourceUrl)
          continue
        }
        // On an update the draft starts from the published page; an
        // unchanged file is reused under the name it is stored as (possibly
        // with a collision suffix) instead of uploaded again.
        if (!isNew) {
          const stored = await findStored(api, pageId, existingContent, m)
          if (stored) {
            refs.set(m.ref, `_media/${stored}`)
            continue
          }
        }
        try {
          const u = await api.uploadMedia(pageId, m.name, m.bytes, m.mime)
          uploaded++
          refs.set(m.ref, u.path)
          onEvent({ kind: 'media', sourceId: sid, name: m.name, status: 'uploaded' })
        } catch (e) {
          if (!(e instanceof F451ApiError) || !REFUSED_UPLOAD.has(e.status)) throw e
          const reason = describe(e)
          report.mediaSkipped.push({ sourceId: sid, name: m.name, reason })
          onEvent({ kind: 'media', sourceId: sid, name: m.name, status: 'skipped', reason })
          if (m.sourceUrl) refs.set(m.ref, m.sourceUrl)
        }
      }
      const markdown = rewriteLinks(replaceRefs(node.markdown, refs), ids)
      const source = stamped(node.sourceRef)
      const content = isNew
        ? buildPageContent({ id: pageId, title: node.title, tags: node.tags, aliases: node.aliases, source, body: markdown })
        : opts.replace
          ? replaceBody(existingContent, markdown)
          : mergeIntoExisting(existingContent, {
              title: node.title,
              tags: node.tags,
              aliases: node.aliases,
              body: markdown,
              ...(source.origin ? { origin: source.origin } : {}),
            })
      if (
        !isNew &&
        uploaded === 0 &&
        (opts.replace
          ? sameBody(existingContent, markdown)
          : importUnchanged(existingContent, {
              title: node.title,
              tags: node.tags,
              aliases: node.aliases,
              body: markdown,
              ...(source.origin ? { origin: source.origin } : {}),
            }))
      ) {
        discardOnFail = false
        await api.discardDraft(pageId)
        skip(node, pageId, 'unchanged')
        continue
      }
      // Media uploads commit to the draft branch, but the page file itself is
      // unchanged, so the blob sha from createPage/openDraft is still valid.
      await api.putDraft(pageId, content, baseSha, `Import from ${node.sourceRef.type}`)
      discardOnFail = false
      await api.requestReview(pageId)
      if (opts.release) await api.release(pageId, { bump: 'major', note: `Imported from ${node.sourceRef.type}` })
      if (isNew) report.created.push({ sourceId: sid, title: node.title, pageId })
      else report.updated.push({ sourceId: sid, title: node.title, pageId, ...renamed(pageId, node.title) })
      onEvent({ kind: 'page', sourceId: sid, title: node.title, status: isNew ? 'created' : 'updated', pageId })
    } catch (e) {
      let reason = describe(e)
      if (discardOnFail) {
        try {
          await api.discardDraft(pageId)
          reason += ', draft discarded'
        } catch (d) {
          reason += `, discarding the draft failed: ${describe(d)}`
        }
      }
      fail(node, reason, pageId)
    }
  }

  // 3. order (the API commits it to main, so only after release)
  // After a cancel the order of a partial tree would be wrong; leave it.
  // Pages whose review is still open are not on main, so the API refuses
  // them as children; leave them out like failed ones.
  if (opts.release && !opts.dryRun && !aborted()) {
    await applyOrder(tree, ids, new Set([...failedIds, ...openReview]), target, api, report)
  }
  onEvent({ kind: 'done' })
  return report
}
