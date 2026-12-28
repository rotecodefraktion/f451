import Fastify from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ForgejoProvider, type RepoRef } from '@f451/git-provider'
import { startForgejo, type ForgejoTestInstance } from '@f451/git-provider/testing'
import { buildApp } from '../src/app.js'
import { createDb, type Db } from '../src/db/client.js'
import { indexSpace } from '../src/indexer/index-space.js'
import { registerTagRoutes } from '../src/routes/tags.js'
import type { SpaceConfig } from '../src/spaces/config.js'
import { clearMetadataSchemaCache } from '../src/spaces/metadata-schema.js'
import { startPg, type PgTestInstance } from './helpers/pg-container.js'
import { write } from './helpers/seed-space.js'

interface TagPagesResponse {
  tag: string
  pages: Array<{ id: string; title: string; path: string; updatedAt: string }>
}

describe.sequential('tags API (#102)', () => {
  let pg: PgTestInstance
  let forgejo: ForgejoTestInstance
  let handle: Awaited<ReturnType<typeof createDb>>
  let db: Db
  let provider: ForgejoProvider
  let repo: RepoRef
  let space: SpaceConfig
  let app: ReturnType<typeof buildApp>

  const page = (id: string, title: string, tags: string, extra = '') =>
    `---\nid: ${id}\ntitle: ${title}\nlang: en\ntags: [${tags}]\n${extra}---\n# ${title}\n`

  beforeAll(async () => {
    ;[pg, forgejo] = await Promise.all([startPg(), startForgejo()])
    handle = createDb(pg.connectionString)
    db = handle.db
    await handle.migrate()
    clearMetadataSchemaCache()

    provider = new ForgejoProvider({ baseUrl: forgejo.baseUrl, token: forgejo.token })
    repo = await forgejo.createRepo('tags-api')
    await write(provider, repo, '_meta/schema.yaml', 'classification:\n  default: internal\n')
    await write(provider, repo, 'one/index.md', page('one', 'Zulu', 'ops, ops/deploy'))
    await write(provider, repo, 'two/index.md', page('two', 'Alpha', 'ops/deploy/k8s'))
    await write(provider, repo, 'three/index.md', page('three', 'Other', 'opsx'))
    await write(provider, repo, 'old/index.md', page('old', 'Old', 'ops, only-archived', 'archived: true\n'))
    await write(
      provider,
      repo,
      'strict/index.md',
      page('strict', 'Strict', 'ops, only-strict', 'classification: strictly-confidential\n'),
    )

    space = { id: 'tagged', name: 'Tagged', provider: 'forgejo', owner: repo.owner, repo: repo.repo, defaultLang: 'en', repoRef: repo }
    await indexSpace({ db, provider }, space)
    app = buildApp({ databaseUrl: pg.connectionString, spaces: [space], providerRegistry: () => provider })
  }, 240_000)

  afterAll(async () => {
    await app?.close()
    await handle?.close()
    await Promise.all([pg?.stop(), forgejo?.stop()])
  })

  const pagesOf = async (tag: string) =>
    (await app.inject({ method: 'GET', url: `/api/spaces/tagged/tags/pages?tag=${encodeURIComponent(tag)}` })).json() as TagPagesResponse

  it('lists tags with exact and total counts, without archived or hidden pages', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/spaces/tagged/tags' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({
      tags: [
        { tag: 'ops', count: 1, total: 2 },
        { tag: 'ops/deploy', count: 1, total: 2 },
        { tag: 'ops/deploy/k8s', count: 1, total: 1 },
        { tag: 'opsx', count: 1, total: 1 },
      ],
    })
  })

  it('lists the pages at or below a tag once each, sorted by title', async () => {
    const data = await pagesOf('ops')
    expect(data.tag).toBe('ops')
    expect(data.pages.map((p) => p.id)).toEqual(['two', 'one'])
    expect((await pagesOf('ops/deploy/k8s')).pages.map((p) => p.id)).toEqual(['two'])
  })

  it('returns no pages for archived-only, hidden-only and wildcard tags', async () => {
    for (const tag of ['only-archived', 'only-strict', 'o%', 'op_']) {
      expect((await pagesOf(tag)).pages).toEqual([])
    }
  })

  it('answers 400 for a missing, blank or repeated tag', async () => {
    for (const query of ['', '?tag=', '?tag=%20', '?tag=ops&tag=opsx']) {
      const res = await app.inject({ method: 'GET', url: `/api/spaces/tagged/tags/pages${query}` })
      expect(res.statusCode).toBe(400)
      expect(res.json().status).toBe('bad_request')
    }
  })

  it('answers 404 for an unknown space', async () => {
    for (const url of ['/api/spaces/nope/tags', '/api/spaces/nope/tags/pages?tag=ops']) {
      const res = await app.inject({ method: 'GET', url })
      expect(res.statusCode).toBe(404)
      expect(res.json().status).toBe('not_found')
    }
  })

  it('answers the same 404 for an unreadable space', async () => {
    const closed = Fastify()
    closed.decorateRequest('user', null)
    closed.addHook('onRequest', async (req) => {
      req.user = { id: 'reader' } as never
    })
    registerTagRoutes(closed, {
      db,
      spaces: [space],
      providerRegistry: () => provider,
      access: { canRead: async () => false },
    })
    for (const url of ['/api/spaces/tagged/tags', '/api/spaces/tagged/tags/pages?tag=ops']) {
      const res = await closed.inject({ method: 'GET', url })
      expect(res.statusCode).toBe(404)
      expect(res.json()).toEqual({ status: 'not_found', reason: 'Space "tagged" ist nicht konfiguriert.' })
    }
    await closed.close()
  })
})
