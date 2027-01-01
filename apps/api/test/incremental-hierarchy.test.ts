import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { and, eq, sql } from 'drizzle-orm'
import { ForgejoProvider, type RepoRef } from '@f451/git-provider'
import { startForgejo, type ForgejoTestInstance } from '@f451/git-provider/testing'
import { createDb, type Db } from '../src/db/client.js'
import { edges, pages } from '../src/db/schema.js'
import { indexDraftPage } from '../src/drafts/save.js'
import { indexSpace } from '../src/indexer/index-space.js'
import { indexChangedFiles } from '../src/indexer/incremental.js'
import type { SpaceConfig } from '../src/spaces/config.js'
import { startPg, type PgTestInstance } from './helpers/pg-container.js'

/**
 * f451#133: a page indexed before its parent folder page exists gets the
 * nearest existing ancestor (here the space root) as parent. When the parent
 * arrives later — or goes away again — the child's hierarchy edge must follow.
 * The same goes for links: when their target appears or goes away, the stored HTML of
 * the linking page must follow.
 */
describe.sequential('indexChangedFiles: pages that were not changed (hierarchy #133, links)', () => {
  let pg: PgTestInstance
  let forgejo: ForgejoTestInstance
  let handle: Awaited<ReturnType<typeof createDb>>
  let db: Db
  let provider: ForgejoProvider
  let repo: RepoRef
  let space: SpaceConfig

  const page = (id: string, title: string, opts: { aliases?: string; body?: string } = {}) =>
    `---\nid: ${id}\ntitle: ${title}\nlang: en\n${opts.aliases ? `aliases: ${opts.aliases}\n` : ''}---\n`
    + `# ${title}\n\n${opts.body ?? ''}\n`

  beforeAll(async () => {
    ;[pg, forgejo] = await Promise.all([startPg(), startForgejo()])
    handle = createDb(pg.connectionString)
    db = handle.db
    await handle.migrate()
    provider = new ForgejoProvider({ baseUrl: forgejo.baseUrl, token: forgejo.token })
    repo = await forgejo.createRepo('incremental-hierarchy')
    space = {
      id: 'ih-space', name: 'Incremental Hierarchy', provider: 'forgejo',
      owner: repo.owner, repo: repo.repo, defaultLang: 'en', repoRef: repo,
    }
  }, 240_000)

  afterAll(async () => {
    await handle?.close()
    await Promise.all([pg?.stop(), forgejo?.stop()])
  })

  async function parentOf(pageId: string): Promise<string | null | undefined> {
    const rows = await db
      .select({ to: edges.toPageId })
      .from(edges)
      .where(and(eq(edges.fromPageId, pageId), eq(edges.type, 'hierarchy')))
    return rows.length === 0 ? undefined : rows[0]!.to
  }

  it('a child indexed before its parent hangs below the root', async () => {
    await provider.writeFile(repo, 'index.md', page('root', 'Root'), { branch: 'main', message: 'root' })
    await provider.writeFile(repo, 'ops/intro/index.md', page('intro', 'Intro'), { branch: 'main', message: 'intro' })
    await indexSpace({ db, provider }, space)
    expect(await parentOf('intro')).toBe('root')
  })

  it('moves the child below the parent once the parent is indexed', async () => {
    await provider.writeFile(repo, 'ops/index.md', page('ops', 'Ops'), { branch: 'main', message: 'ops' })
    await indexChangedFiles({ db, provider }, space, ['ops/index.md'], [])
    expect(await parentOf('ops')).toBe('root')
    expect(await parentOf('intro')).toBe('ops')
  })

  it('moves the child back to the root when the parent goes away', async () => {
    const current = await provider.readFile(repo, 'ops/index.md', 'main')
    await provider.deleteFile(repo, 'ops/index.md', { branch: 'main', message: 'drop ops', sha: current.sha })
    await indexChangedFiles({ db, provider }, space, [], ['ops/index.md'])
    expect(await parentOf('intro')).toBe('root')
  })

  // --- Links: `notes` names the page `kube` once by alias and once by title ---

  const notes = page('notes', 'Notes', { body: 'See [[K8s]] and [[Kubernetes guide]].' })
  const kube = page('kube', 'Kubernetes guide', { aliases: '[K8s]' })
  const kubeHref = 'href="/wiki/ih-space/kube"'

  async function put(path: string, content: string): Promise<void> {
    const sha = await provider.readFile(repo, path, 'main').then((f) => f.sha, () => undefined)
    await provider.writeFile(repo, path, content, { branch: 'main', message: `put ${path}`, ...(sha ? { sha } : {}) })
  }

  async function drop(path: string): Promise<void> {
    const { sha } = await provider.readFile(repo, path, 'main')
    await provider.deleteFile(repo, path, { branch: 'main', message: `drop ${path}`, sha })
  }

  async function mainRow(pageId: string) {
    return (await db.select().from(pages).where(and(eq(pages.id, pageId), eq(pages.ref, 'main'))))[0]!
  }

  /** How many links to `kube` and how many links without a target the stored HTML of a page holds. */
  async function linksOf(pageId: string): Promise<{ kube: number; broken: number }> {
    const html = (await mainRow(pageId)).htmlRendered
    return { kube: html.split(kubeHref).length - 1, broken: html.split('class="missing-page"').length - 1 }
  }

  async function edgeTarget(rawTarget: string): Promise<string | null | undefined> {
    const rows = await db
      .select({ to: edges.toPageId })
      .from(edges)
      .where(and(eq(edges.fromPageId, 'notes'), eq(edges.rawTarget, rawTarget), eq(edges.type, 'link')))
    return rows[0]?.to
  }

  /** A provider that records the paths it reads and fails for `failPath`. */
  function watchedProvider(failPath?: string): { provider: ForgejoProvider; reads: string[] } {
    const watched = new ForgejoProvider({ baseUrl: forgejo.baseUrl, token: forgejo.token })
    const reads: string[] = []
    watched.readFile = async (r, path, ref) => {
      reads.push(path)
      if (path === failPath) throw new Error('simulated transient IO error')
      return provider.readFile(r, path, ref)
    }
    return { provider: watched, reads }
  }

  it('a new page turns the links to its alias and title in another page into real links', async () => {
    await put('notes/index.md', notes)
    await indexChangedFiles({ db, provider }, space, ['notes/index.md'], [])
    expect(await linksOf('notes')).toEqual({ kube: 0, broken: 2 })
    // Recognizable values: the page is rendered again, but nobody edited it.
    const updatedAt = new Date('2026-01-02T03:04:05.000Z')
    await db
      .update(pages)
      .set({ lastAuthor: 'Ada', updatedAt })
      .where(and(eq(pages.id, 'notes'), eq(pages.ref, 'main')))

    await put('kube/index.md', kube)
    const report = await indexChangedFiles({ db, provider }, space, ['kube/index.md'], [])

    expect(report).toEqual({ pagesUpdated: 1, pagesRemoved: 0, brokenLinksHealed: 2, filesSkippedIo: 0 })
    expect(await linksOf('notes')).toEqual({ kube: 2, broken: 0 })
    expect(await edgeTarget('K8s')).toBe('kube')
    const row = await mainRow('notes')
    expect(row.lastAuthor).toBe('Ada')
    expect(row.updatedAt).toEqual(updatedAt)
  })

  it('a new link resolves by the alias of a page that is already indexed', async () => {
    await put('later/index.md', page('later', 'Later', { body: 'See [[k8s]].' }))
    await indexChangedFiles({ db, provider }, space, ['later/index.md'], [])
    expect(await linksOf('later')).toEqual({ kube: 1, broken: 0 })
  })

  it('the search finds the page by its alias, with the weight of a title', async () => {
    const hits = await db.execute<{ id: string }>(
      sql`select id from pages where search_vector @@ to_tsquery('english', 'k8s:A')`,
    )
    expect(hits.rows.map((r) => r.id)).toEqual(['kube'])
  })

  it('moving the target does not read the linking pages again, their links stay the same', async () => {
    await drop('kube/index.md')
    await put('platform/index.md', kube)
    const watched = watchedProvider()
    await indexChangedFiles({ db, provider: watched.provider }, space, ['platform/index.md'], ['kube/index.md'])
    expect(watched.reads).toEqual(['platform/index.md'])
    expect(await linksOf('notes')).toEqual({ kube: 2, broken: 0 })
    expect(await edgeTarget('K8s')).toBe('kube')
  })

  it('removing the alias breaks the link by alias and keeps the one by title', async () => {
    await put('platform/index.md', page('kube', 'Kubernetes guide'))
    const report = await indexChangedFiles({ db, provider }, space, ['platform/index.md'], [])
    expect(report.pagesUpdated).toBe(1)
    expect(await linksOf('notes')).toEqual({ kube: 1, broken: 1 })
    expect(await edgeTarget('K8s')).toBeNull()
    expect(await edgeTarget('Kubernetes guide')).toBe('kube')
  })

  it('removing the page breaks the remaining link', async () => {
    await drop('platform/index.md')
    const report = await indexChangedFiles({ db, provider }, space, [], ['platform/index.md'])
    expect(report).toEqual({ pagesUpdated: 0, pagesRemoved: 1, brokenLinksHealed: 0, filesSkippedIo: 0 })
    expect(await linksOf('notes')).toEqual({ kube: 0, broken: 2 })
  })

  it('a linking page that cannot be read does not fail the run; an open draft does not count twice', async () => {
    await indexDraftPage(db, space, 'notes', 'notes/index.md', notes)
    await put('kube/index.md', kube)
    const watched = watchedProvider('notes/index.md')
    const report = await indexChangedFiles({ db, provider: watched.provider }, space, ['kube/index.md'], [])
    // Two links in `notes`, one in `later`.
    expect(report).toEqual({ pagesUpdated: 1, pagesRemoved: 0, brokenLinksHealed: 3, filesSkippedIo: 0 })
    expect(watched.reads).toContain('notes/index.md')
    expect(await edgeTarget('K8s')).toBe('kube')
    // `notes` keeps its old HTML, `later` is rendered all the same.
    expect(await linksOf('notes')).toEqual({ kube: 0, broken: 2 })
    expect(await linksOf('later')).toEqual({ kube: 1, broken: 0 })
  })
})
