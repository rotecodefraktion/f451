import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ForgejoProvider } from '@f451/git-provider'
import { startForgejo, type ForgejoTestInstance } from '@f451/git-provider/testing'
import { buildApp } from '../src/app.js'
import { upsertProviderAccount } from '../src/auth/connect.js'
import { SESSION_COOKIE_NAME, createSession } from '../src/auth/sessions.js'
import { createDb } from '../src/db/client.js'
import { users } from '../src/db/schema.js'
import { gitBlobSha1 } from '../src/drafts/blob-sha.js'
import { indexSpace } from '../src/indexer/index-space.js'
import type { SpaceConfig } from '../src/spaces/config.js'
import { clearMetadataSchemaCache } from '../src/spaces/metadata-schema.js'
import { startPg, type PgTestInstance } from './helpers/pg-container.js'
import { write } from './helpers/seed-space.js'

const TOKEN_KEY = Buffer.alloc(32, 9).toString('base64')

const page = (id: string, extra = ''): string => `---\nid: ${id}\ntitle: ${id}\n${extra}---\n# ${id}\n`

/** Page list for clients that keep a copy (f451#96), against real containers. */
describe.sequential('Page list API', () => {
  let pg: PgTestInstance
  let forgejo: ForgejoTestInstance
  let handle: Awaited<ReturnType<typeof createDb>>
  let app: FastifyInstance
  let readerSession: string
  let outsiderSession: string

  beforeAll(async () => {
    ;[pg, forgejo] = await Promise.all([startPg(), startForgejo()])
    handle = createDb(pg.connectionString)
    const db = handle.db
    await handle.migrate()
    clearMetadataSchemaCache()

    const provider = new ForgejoProvider({ baseUrl: forgejo.baseUrl, token: forgejo.token })
    const repo = await forgejo.createRepo('page-list', { private: true })
    await write(provider, repo, '_meta/schema.yaml', 'classification:\n  default: internal\n')
    await write(provider, repo, 'index.md', page('home'))
    await write(provider, repo, 'guide/index.md', page('guide'))
    await write(provider, repo, 'guide/old/index.md', page('old', 'archived: true\n'))
    await write(provider, repo, 'secret/index.md', page('secret', 'classification: confidential\n'))

    const space: SpaceConfig = {
      id: 'list', name: 'List', provider: 'forgejo', owner: repo.owner, repo: repo.repo, defaultLang: 'en', repoRef: repo,
    }
    await indexSpace({ db, provider }, space)

    const reader = await forgejo.createUser('pl-reader')
    await forgejo.addCollaborator(repo, reader.username, 'read')
    await db.insert(users).values(
      ['pl-reader', 'pl-outsider'].map((id) => ({ id, email: `${id}@example.org`, displayName: id })),
    )
    await upsertProviderAccount(db, 'pl-reader', 'forgejo', reader.username, { accessToken: reader.token }, TOKEN_KEY)

    app = buildApp({
      databaseUrl: pg.connectionString,
      spaces: [space],
      providerRegistry: () => provider,
      forgejoBaseUrl: forgejo.baseUrl,
      auth: {
        tokenKey: TOKEN_KEY,
        insecureCookies: true,
        connect: { forgejo: { baseUrl: forgejo.baseUrl, clientId: 'x', clientSecret: 'y' } },
      },
    })
    await app.ready()
    readerSession = (await createSession(db, 'pl-reader')).id
    outsiderSession = (await createSession(db, 'pl-outsider')).id
  }, 240_000)

  afterAll(async () => {
    await app?.close()
    await handle?.close()
    await Promise.all([pg?.stop(), forgejo?.stop()])
  })

  const url = '/api/spaces/list/pages'
  const get = (session: string, path = url) =>
    app.inject({ method: 'GET', url: path, cookies: { [SESSION_COOKIE_NAME]: session } })

  it('lists every page with parent and the blob SHA of its Markdown', async () => {
    const res = await get(readerSession)
    expect(res.statusCode).toBe(200)
    const entry = (id: string, path: string, parentId: string | null, extra = '') => ({
      id, title: id, path, parentId, sha: gitBlobSha1(page(id, extra)), archived: extra.includes('archived'), restricted: false,
    })
    expect(res.json()).toEqual({
      pages: [
        entry('guide', 'guide/index.md', 'home'),
        entry('old', 'guide/old/index.md', 'guide', 'archived: true\n'),
        entry('home', 'index.md', null),
        entry('secret', 'secret/index.md', 'home', 'classification: confidential\n'),
      ],
    })
  })

  it('a page above the token limit is restricted and has no SHA', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/tokens',
      cookies: { [SESSION_COOKIE_NAME]: readerSession },
      payload: { label: 'sync', scope: 'read' },
    })
    const res = await app.inject({
      method: 'GET',
      url,
      headers: { authorization: `Bearer ${(created.json() as { token: string }).token}` },
    })
    expect(res.statusCode).toBe(200)
    const { pages } = res.json() as { pages: Array<{ id: string; sha: string | null; restricted: boolean }> }
    expect(pages.filter((p) => p.restricted)).toEqual([expect.objectContaining({ id: 'secret', sha: null })])
    expect(pages.filter((p) => p.sha === null)).toHaveLength(1)
  })

  it('unknown space and missing read access answer the same 404', async () => {
    for (const res of [await get(readerSession, '/api/spaces/nope/pages'), await get(outsiderSession)]) {
      expect(res.statusCode).toBe(404)
      expect(res.json().status).toBe('not_found')
    }
  })
})
