import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ForgejoProvider, type RepoRef } from '@f451/git-provider'
import { startForgejo, type ForgejoTestInstance } from '@f451/git-provider/testing'
import { buildApp } from '../src/app.js'
import { upsertProviderAccount } from '../src/auth/connect.js'
import { SESSION_COOKIE_NAME, createSession } from '../src/auth/sessions.js'
import { createDb, type Db } from '../src/db/client.js'
import { edges, pages, users } from '../src/db/schema.js'
import { indexSpace } from '../src/indexer/index-space.js'
import type { SpaceConfig } from '../src/spaces/config.js'
import { clearMetadataSchemaCache } from '../src/spaces/metadata-schema.js'
import { startPg, type PgTestInstance } from './helpers/pg-container.js'
import { write } from './helpers/seed-space.js'

const TOKEN_KEY = Buffer.alloc(32, 9).toString('base64')

interface OutlineResponse {
  pages: Array<{ id: string; title: string; depth: number; headings: Array<{ text: string; slug: string }> }>
  truncated: boolean
}

const page = (id: string, title: string, body = '', extra = ''): string =>
  `---\nid: ${id}\ntitle: ${title}\nlang: en\n${extra}---\n# ${title}\n\n${body}\n`

/** Document outline (f451#174) through `buildApp`/`app.inject()` against real
 *  Forgejo and PG containers. */
describe.sequential('Outline API', () => {
  let pg: PgTestInstance
  let forgejo: ForgejoTestInstance
  let handle: Awaited<ReturnType<typeof createDb>>
  let db: Db
  let app: FastifyInstance
  let readerSession: string
  let outsiderSession: string

  beforeAll(async () => {
    ;[pg, forgejo] = await Promise.all([startPg(), startForgejo()])
    handle = createDb(pg.connectionString)
    db = handle.db
    await handle.migrate()
    clearMetadataSchemaCache()

    const provider = new ForgejoProvider({ baseUrl: forgejo.baseUrl, token: forgejo.token })
    const repo = await forgejo.createRepo('outline', { private: true })
    const strict = 'classification: strictly-confidential\n'
    await write(provider, repo, '_meta/schema.yaml', 'classification:\n  default: internal\n')
    await write(provider, repo, 'index.md', page('home', 'Home'))
    await write(provider, repo, 'guide/index.md', page('guide', 'Guide', '## Start\n\n### Detail\n\n## End'))
    // `beta` is not listed and follows the ordered pages.
    await write(provider, repo, 'guide/.order', 'zeta\nalpha\n')
    await write(provider, repo, 'guide/alpha/index.md', page('alpha', 'Alpha', '## One').replace('# Alpha', '# Another name'))
    await write(provider, repo, 'guide/beta/index.md', page('beta', 'Beta'))
    await write(provider, repo, 'guide/zeta/index.md', page('zeta', 'Zeta', '### Deep\n\n#### Deeper'))
    await write(provider, repo, 'guide/old/index.md', page('old', 'Old', '', 'archived: true\n'))
    await write(provider, repo, 'guide/secret/index.md', page('secret', 'Secret', '', strict))
    // Only an archived subpage: counts as a page without subpages.
    await write(provider, repo, 'shelf/index.md', page('shelf', 'Shelf'))
    await write(provider, repo, 'shelf/past/index.md', page('past', 'Past', '', 'archived: true\n'))
    await write(provider, repo, 'vault/index.md', page('vault', 'Vault', '', strict))
    await write(provider, repo, 'vault/item/index.md', page('item', 'Item'))
    await write(provider, repo, 'big/index.md', page('big', 'Big'))

    const soloRepo = await forgejo.createRepo('outline-solo', { private: true })
    await write(provider, soloRepo, 'index.md', page('solo', 'Solo', '## Section'))

    const spaceOf = (id: string, ref: RepoRef): SpaceConfig => ({
      id, name: id, provider: 'forgejo', owner: ref.owner, repo: ref.repo, defaultLang: 'en', repoRef: ref,
    })
    const space = spaceOf('outline-space', repo)
    const soloSpace = spaceOf('outline-solo-space', soloRepo)
    await indexSpace({ db, provider }, space)
    await indexSpace({ db, provider }, soloSpace)

    const reader = await forgejo.createUser('ol-reader')
    await forgejo.addCollaborator(repo, reader.username, 'read')
    await forgejo.addCollaborator(soloRepo, reader.username, 'read')
    await db.insert(users).values(
      ['ol-reader', 'ol-outsider'].map((id) => ({ id, email: `${id}@example.org`, displayName: id })),
    )
    await upsertProviderAccount(db, 'ol-reader', 'forgejo', reader.username, { accessToken: reader.token }, TOKEN_KEY)

    app = buildApp({
      databaseUrl: pg.connectionString,
      spaces: [space, soloSpace],
      providerRegistry: () => provider,
      forgejoBaseUrl: forgejo.baseUrl,
      auth: {
        tokenKey: TOKEN_KEY,
        insecureCookies: true,
        connect: { forgejo: { baseUrl: forgejo.baseUrl, clientId: 'x', clientSecret: 'y' } },
      },
    })
    await app.ready()
    readerSession = (await createSession(db, 'ol-reader')).id
    outsiderSession = (await createSession(db, 'ol-outsider')).id
  }, 240_000)

  afterAll(async () => {
    await app?.close()
    await handle?.close()
    await Promise.all([pg?.stop(), forgejo?.stop()])
  })

  const get = (id: string, session = readerSession) =>
    app.inject({ method: 'GET', url: `/api/pages/${id}/outline`, cookies: { [SESSION_COOKIE_NAME]: session } })

  const outline = async (id: string): Promise<OutlineResponse> => {
    const res = await get(id)
    expect(res.statusCode).toBe(200)
    return res.json() as OutlineResponse
  }

  const guideOutline: OutlineResponse = {
    pages: [
      { id: 'guide', title: 'Guide', depth: 0, headings: [{ text: 'Start', slug: 'start' }, { text: 'End', slug: 'end' }] },
      { id: 'zeta', title: 'Zeta', depth: 1, headings: [{ text: 'Deep', slug: 'deep' }] },
      { id: 'alpha', title: 'Alpha', depth: 1, headings: [{ text: 'One', slug: 'one' }] },
      { id: 'beta', title: 'Beta', depth: 1, headings: [] },
    ],
    truncated: false,
  }

  it('page with subpages: itself and its direct subpages in tree order, without archived and hidden ones', async () => {
    expect(await outline('guide')).toEqual(guideOutline)
  })

  it('page without subpages: its parent and siblings', async () => {
    expect(await outline('alpha')).toEqual(guideOutline)
  })

  it('one level only; a page with only archived subpages counts as one without', async () => {
    const ids = (await outline('home')).pages.map((p) => p.id)
    expect(ids).toEqual(['home', 'big', 'guide', 'shelf'])
    expect((await outline('shelf')).pages.map((p) => p.id)).toEqual(ids)
  })

  it('an archived page is listed in its own outline', async () => {
    expect((await outline('past')).pages.map((p) => p.id)).toEqual(['shelf', 'past'])
  })

  it('root without subpages → empty list', async () => {
    expect(await outline('solo')).toEqual({ pages: [], truncated: false })
  })

  it('hidden parent → empty list; opened itself, the hidden page is the top', async () => {
    expect(await outline('item')).toEqual({ pages: [], truncated: false })
    expect((await outline('vault')).pages.map((p) => p.id)).toEqual(['vault', 'item'])
  })

  it('unknown page and missing read access → 404', async () => {
    expect((await get('does-not-exist')).statusCode).toBe(404)
    const res = await get('guide', outsiderSession)
    expect(res.statusCode).toBe(404)
    expect(res.json().status).toBe('not_found')
  })

  it('at most 200 pages, then truncated', async () => {
    // Straight into the index: 200 subpages through Git would take minutes.
    const ids = Array.from({ length: 200 }, (_, i) => `big-${String(i).padStart(3, '0')}`)
    await db.insert(pages).values(
      ids.map((id) => ({ id, spaceId: 'outline-space', path: `big/${id}/index.md`, ref: 'main', title: id, lang: 'en' })),
    )
    await db.insert(edges).values(
      ids.map((id) => ({ fromPageId: id, toPageId: 'big', rawTarget: 'big/index.md', type: 'hierarchy', ref: 'main' })),
    )
    const body = await outline('big')
    expect(body.truncated).toBe(true)
    expect(body.pages).toHaveLength(200)
    expect(body.pages[0]!.id).toBe('big')
    expect(body.pages.at(-1)!.id).toBe('big-198')
  })
})
