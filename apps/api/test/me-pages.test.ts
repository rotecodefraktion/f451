import Fastify, { type FastifyInstance } from 'fastify'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { GitProvider } from '@f451/git-provider'
import { buildApp } from '../src/app.js'
import { createSession, SESSION_COOKIE_NAME } from '../src/auth/sessions.js'
import { createDb, type Db } from '../src/db/client.js'
import { bookmarks, pages, recentPages, spaces, users } from '../src/db/schema.js'
import { registerMePagesRoutes } from '../src/routes/me-pages.js'
import type { SpaceConfig } from '../src/spaces/config.js'
import { startPg, type PgTestInstance } from './helpers/pg-container.js'

/**
 * Bookmarks and recently opened pages (#106) against the Postgres test
 * database. The routes run in a bare Fastify whose user comes from a header and
 * whose read access is a set the tests change; the token test uses `buildApp`
 * with the real session gate (pattern `me-theme.test.ts`).
 */

const spaceConfig = (id: string): SpaceConfig => ({
  id,
  name: id,
  provider: 'forgejo',
  owner: 'f451',
  repo: id,
  defaultLang: 'en',
  repoRef: { provider: 'forgejo', owner: 'f451', repo: id },
})

const SPACES = [spaceConfig('alpha'), spaceConfig('beta')]

describe.sequential('bookmarks and recently opened pages (#106)', () => {
  let pg: PgTestInstance
  let handle: Awaited<ReturnType<typeof createDb>>
  let db: Db
  let app: FastifyInstance
  let userCounter = 0
  /** `<user>/<space>` pairs without read access. */
  const denied = new Set<string>()

  beforeAll(async () => {
    pg = await startPg()
    handle = createDb(pg.connectionString)
    db = handle.db
    await handle.migrate()

    for (const { id, name, provider, owner, repo, defaultLang } of SPACES) {
      await db.insert(spaces).values({ id, name, provider, owner, repo, defaultLang })
    }
    await addPage('home', 'Zulu')
    await addPage('guide', 'Alpha')
    await addPage('other', 'Mike', 'beta')

    app = Fastify()
    app.decorateRequest('user', null)
    app.addHook('onRequest', async (req) => {
      req.user = { id: req.headers['x-user'] } as never
    })
    registerMePagesRoutes(app, {
      db,
      spaces: SPACES,
      access: { canRead: async (userId, space) => !denied.has(`${userId}/${space.id}`) },
    })
    await app.ready()
  }, 120_000)

  afterAll(async () => {
    await app?.close()
    await handle?.close()
    await pg?.stop()
  })

  async function addPage(id: string, title: string, spaceId = 'alpha') {
    await db.insert(pages).values({ id, spaceId, path: `${id}/index.md`, ref: 'main', title, lang: 'en' })
  }

  async function newUser(): Promise<string> {
    userCounter += 1
    const id = `user-${userCounter}`
    await db.insert(users).values({ id, email: `${id}@example.org`, displayName: id })
    return id
  }

  const call = (user: string, method: 'GET' | 'PUT' | 'DELETE', path: string) =>
    app.inject({ method, url: `/api/me/${path}`, headers: { 'x-user': user } })

  const ids = async (user: string, list: 'bookmarks' | 'recent') =>
    ((await call(user, 'GET', list)).json() as Array<{ id: string }>).map((p) => p.id)

  it('stores bookmarks per user, sorted by title across spaces', async () => {
    const [ann, bob] = [await newUser(), await newUser()]
    for (const id of ['home', 'other', 'guide']) {
      expect((await call(ann, 'PUT', `bookmarks/${id}`)).statusCode).toBe(204)
    }
    const res = await call(ann, 'GET', 'bookmarks')
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual([
      { id: 'guide', title: 'Alpha', space: 'alpha' },
      { id: 'other', title: 'Mike', space: 'beta' },
      { id: 'home', title: 'Zulu', space: 'alpha' },
    ])

    expect(await ids(bob, 'bookmarks')).toEqual([])
    // Another user's DELETE does not touch the entry.
    expect((await call(bob, 'DELETE', 'bookmarks/home')).statusCode).toBe(204)
    expect(await ids(ann, 'bookmarks')).toContain('home')
  })

  it('PUT and DELETE of a bookmark are idempotent', async () => {
    const user = await newUser()
    for (let i = 0; i < 2; i++) expect((await call(user, 'PUT', 'bookmarks/home')).statusCode).toBe(204)
    expect(await ids(user, 'bookmarks')).toEqual(['home'])
    for (let i = 0; i < 2; i++) expect((await call(user, 'DELETE', 'bookmarks/home')).statusCode).toBe(204)
    expect(await ids(user, 'bookmarks')).toEqual([])
  })

  it('answers the same 404 for an unknown and an unreadable page and stores nothing', async () => {
    const user = await newUser()
    denied.add(`${user}/beta`)
    for (const list of ['bookmarks', 'recent']) {
      for (const id of ['nope', 'other']) {
        const res = await call(user, 'PUT', `${list}/${id}`)
        expect(res.statusCode).toBe(404)
        expect(res.json()).toEqual({ status: 'not_found', reason: `Seite "${id}" ist nicht bekannt.` })
      }
    }
    expect(await db.select().from(bookmarks).where(eq(bookmarks.userId, user))).toEqual([])
    expect(await db.select().from(recentPages).where(eq(recentPages.userId, user))).toEqual([])
  })

  it('leaves out entries of a space that is no longer readable, without deleting them', async () => {
    const user = await newUser()
    for (const list of ['bookmarks', 'recent'] as const) {
      await call(user, 'PUT', `${list}/home`)
      await call(user, 'PUT', `${list}/other`)
    }
    denied.add(`${user}/beta`)
    expect(await ids(user, 'bookmarks')).toEqual(['home'])
    expect(await ids(user, 'recent')).toEqual(['home'])
    denied.delete(`${user}/beta`)
    expect(await ids(user, 'bookmarks')).toEqual(['other', 'home'])
    expect(await ids(user, 'recent')).toEqual(['other', 'home'])
  })

  it('entries survive deletion and re-creation of their page row', async () => {
    const user = await newUser()
    await addPage('volatile', 'Volatile')
    await call(user, 'PUT', 'bookmarks/volatile')
    await call(user, 'PUT', 'recent/volatile')

    await db.delete(pages).where(and(eq(pages.id, 'volatile'), eq(pages.ref, 'main')))
    expect(await ids(user, 'bookmarks')).toEqual([])
    expect(await ids(user, 'recent')).toEqual([])

    await addPage('volatile', 'Renamed')
    for (const list of ['bookmarks', 'recent']) {
      expect((await call(user, 'GET', list)).json()).toEqual([{ id: 'volatile', title: 'Renamed', space: 'alpha' }])
    }
  })

  it('lists recently opened pages newest first, at most 8', async () => {
    const user = await newUser()
    const opened = Array.from({ length: 9 }, (_, i) => `r${i}`)
    for (const id of opened) {
      await addPage(id, id)
      expect((await call(user, 'PUT', `recent/${id}`)).statusCode).toBe(204)
    }
    expect(await ids(user, 'recent')).toEqual(['r8', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2', 'r1'])

    // Opening a page again moves it to the front instead of adding a row.
    await call(user, 'PUT', 'recent/r4')
    expect((await ids(user, 'recent')).slice(0, 3)).toEqual(['r4', 'r8', 'r7'])
  })

  it('keeps only the newest 30 rows per user', async () => {
    const [user, bystander] = [await newUser(), await newUser()]
    const old = (userId: string, i: number) => ({
      userId,
      pageId: `old-${i}`,
      spaceId: 'alpha',
      openedAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    })
    const indexes = Array.from({ length: 30 }, (_, i) => i)
    await db.insert(recentPages).values(indexes.flatMap((i) => [old(user, i), old(bystander, i)]))

    await call(user, 'PUT', 'recent/home')
    const kept = (await db.select().from(recentPages).where(eq(recentPages.userId, user))).map((r) => r.pageId)
    expect(kept).toHaveLength(30)
    expect(kept).toContain('home')
    expect(kept).toContain('old-1')
    expect(kept).not.toContain('old-0')
    expect(await db.select().from(recentPages).where(eq(recentPages.userId, bystander))).toHaveLength(30)
  })

  it('DELETE clears the history of the caller only and keeps the bookmarks', async () => {
    const [ann, bob] = [await newUser(), await newUser()]
    await call(ann, 'PUT', 'bookmarks/home')
    await call(ann, 'PUT', 'recent/home')
    await call(bob, 'PUT', 'recent/home')
    for (let i = 0; i < 2; i++) expect((await call(ann, 'DELETE', 'recent')).statusCode).toBe(204)
    expect(await ids(ann, 'recent')).toEqual([])
    expect(await ids(ann, 'bookmarks')).toEqual(['home'])
    expect(await ids(bob, 'recent')).toEqual(['home'])
  })

  it('deleting the user removes both lists (on delete cascade)', async () => {
    const user = await newUser()
    await call(user, 'PUT', 'bookmarks/home')
    await call(user, 'PUT', 'recent/home')
    await db.delete(users).where(eq(users.id, user))
    expect(await db.select().from(bookmarks).where(eq(bookmarks.userId, user))).toEqual([])
    expect(await db.select().from(recentPages).where(eq(recentPages.userId, user))).toEqual([])
  })

  it('an API token gets 403 session_required on every route', async () => {
    const real = buildApp({
      databaseUrl: pg.connectionString,
      auth: { tokenKey: Buffer.alloc(32, 7).toString('base64'), insecureCookies: true },
      spaces: SPACES,
      providerRegistry: () => ({}) as GitProvider,
    })
    try {
      const session = await createSession(db, await newUser())
      const minted = await real.inject({
        method: 'POST',
        url: '/api/tokens',
        cookies: { [SESSION_COOKIE_NAME]: session.id },
        payload: { label: 'bookmark probe', scope: 'write' },
      })
      expect(minted.statusCode).toBe(200)
      const authorization = `Bearer ${(minted.json() as { token: string }).token}`

      for (const [method, path] of [
        ['GET', 'bookmarks'],
        ['PUT', 'bookmarks/home'],
        ['DELETE', 'bookmarks/home'],
        ['GET', 'recent'],
        ['PUT', 'recent/home'],
        ['DELETE', 'recent'],
      ] as const) {
        const res = await real.inject({ method, url: `/api/me/${path}`, headers: { authorization } })
        expect(res.statusCode, `${method} ${path}`).toBe(403)
        expect(res.json().error, `${method} ${path}`).toBe('session_required')
      }

      expect((await real.inject({ method: 'GET', url: '/api/me/bookmarks' })).statusCode).toBe(401)
    } finally {
      await real.close()
    }
  })
})
