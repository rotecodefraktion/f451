import { and, desc, eq, notInArray, sql } from 'drizzle-orm'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { SpaceAccess } from '../auth/permissions.js'
import type { Db } from '../db/client.js'
import { bookmarks, pages, recentPages } from '../db/schema.js'
import type { SpaceConfig } from '../spaces/config.js'
import { forbiddenSchema } from './theme.js'

/**
 * Bookmarks and recently opened pages of the signed-in user (#106).
 *
 * Session only, like `me-theme.ts`: an API token gets 403 `session_required` on
 * every method; the session gate in `app.ts` answers 401 without a session.
 *
 * Both lists are joined with the published pages and filtered by read access on
 * every request. An entry whose page is missing or unreadable is left out but
 * kept: the page may come back with the next reindex, the access as well.
 */

export interface MePagesDeps {
  db: Db
  spaces: readonly SpaceConfig[]
  access: SpaceAccess
}

/** Entries `GET /api/me/recent` returns at most. */
const RECENT_LIMIT = 8
/** Rows kept per user in `recent_pages`; more than are shown, so unreadable or
 *  missing pages do not empty the list. */
const RECENT_KEPT = 30

interface PageRef {
  id: string
  title: string
  space: string
}

const errorSchema = {
  type: 'object',
  properties: { status: { type: 'string' }, reason: { type: 'string' } },
  required: ['status', 'reason'],
} as const

const paramsSchema = {
  type: 'object',
  properties: { id: { type: 'string' } },
  required: ['id'],
} as const

const listSchema = {
  tags: ['me'],
  response: {
    200: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, title: { type: 'string' }, space: { type: 'string' } },
        required: ['id', 'title', 'space'],
      },
    },
    403: forbiddenSchema,
  },
} as const

const doneSchema = { type: 'null', description: 'Done, also when nothing had to change.' } as const

const putSchema = {
  tags: ['me'],
  params: paramsSchema,
  response: { 204: doneSchema, 403: forbiddenSchema, 404: errorSchema },
} as const

const deleteBookmarkSchema = {
  tags: ['me'],
  params: paramsSchema,
  response: { 204: doneSchema, 403: forbiddenSchema },
} as const

const clearRecentSchema = {
  tags: ['me'],
  response: { 204: doneSchema, 403: forbiddenSchema },
} as const

const pageRef = { id: pages.id, title: pages.title, space: pages.spaceId }

export function registerMePagesRoutes(app: FastifyInstance, deps: MePagesDeps): void {
  async function canRead(userId: string, spaceId: string): Promise<boolean> {
    const space = deps.spaces.find((s) => s.id === spaceId)
    return space !== undefined && (await deps.access.canRead(userId, space))
  }

  async function onlyReadable(userId: string, rows: PageRef[]): Promise<PageRef[]> {
    const spaceIds = [...new Set(rows.map((r) => r.space))]
    const allowed = await Promise.all(spaceIds.map((id) => canRead(userId, id)))
    const readable = new Set(spaceIds.filter((_, i) => allowed[i]))
    return rows.filter((r) => readable.has(r.space))
  }

  /** Space of a published page the user may read, or `null` after sending the
   *  404 of the page route — the same for "unknown" and "no access". */
  async function readablePageSpace(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ): Promise<string | null> {
    const { id } = req.params
    const [row] = await deps.db
      .select({ spaceId: pages.spaceId })
      .from(pages)
      .where(and(eq(pages.id, id), eq(pages.ref, 'main')))
    if (row && (await canRead(req.user!.id, row.spaceId))) return row.spaceId
    reply.code(404).send({ status: 'not_found', reason: `Seite "${id}" ist nicht bekannt.` })
    return null
  }

  app.register(async (instance) => {
    instance.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
      if (req.apiTokenScope != null) {
        return reply.code(403).send({ error: 'session_required' })
      }
    })

    instance.get('/api/me/bookmarks', { schema: listSchema }, async (req) => {
      const userId = req.user!.id
      const rows = await deps.db
        .select(pageRef)
        .from(bookmarks)
        .innerJoin(
          pages,
          and(eq(pages.id, bookmarks.pageId), eq(pages.spaceId, bookmarks.spaceId), eq(pages.ref, 'main')),
        )
        .where(eq(bookmarks.userId, userId))
      return (await onlyReadable(userId, rows)).sort((a, b) => a.title.localeCompare(b.title))
    })

    instance.put<{ Params: { id: string } }>('/api/me/bookmarks/:id', { schema: putSchema }, async (req, reply) => {
      const spaceId = await readablePageSpace(req, reply)
      if (spaceId === null) return reply
      await deps.db
        .insert(bookmarks)
        .values({ userId: req.user!.id, pageId: req.params.id, spaceId })
        .onConflictDoUpdate({ target: [bookmarks.userId, bookmarks.pageId], set: { spaceId } })
      return reply.code(204).send()
    })

    // No access check: removing one's own entry reveals nothing about the page.
    instance.delete<{ Params: { id: string } }>(
      '/api/me/bookmarks/:id',
      { schema: deleteBookmarkSchema },
      async (req, reply) => {
        await deps.db
          .delete(bookmarks)
          .where(and(eq(bookmarks.userId, req.user!.id), eq(bookmarks.pageId, req.params.id)))
        return reply.code(204).send()
      },
    )

    instance.get('/api/me/recent', { schema: listSchema }, async (req) => {
      const userId = req.user!.id
      const rows = await deps.db
        .select(pageRef)
        .from(recentPages)
        .innerJoin(
          pages,
          and(eq(pages.id, recentPages.pageId), eq(pages.spaceId, recentPages.spaceId), eq(pages.ref, 'main')),
        )
        .where(eq(recentPages.userId, userId))
        .orderBy(desc(recentPages.openedAt))
      // Cut after the access filter (at most RECENT_KEPT rows come back).
      return (await onlyReadable(userId, rows)).slice(0, RECENT_LIMIT)
    })

    instance.put<{ Params: { id: string } }>('/api/me/recent/:id', { schema: putSchema }, async (req, reply) => {
      const spaceId = await readablePageSpace(req, reply)
      if (spaceId === null) return reply
      const userId = req.user!.id
      // Database time: its microseconds keep pages opened in quick succession in order.
      const openedAt = sql`now()`
      await deps.db
        .insert(recentPages)
        .values({ userId, pageId: req.params.id, spaceId, openedAt })
        .onConflictDoUpdate({ target: [recentPages.userId, recentPages.pageId], set: { spaceId, openedAt } })
      const newest = deps.db
        .select({ pageId: recentPages.pageId })
        .from(recentPages)
        .where(eq(recentPages.userId, userId))
        .orderBy(desc(recentPages.openedAt))
        .limit(RECENT_KEPT)
      await deps.db
        .delete(recentPages)
        .where(and(eq(recentPages.userId, userId), notInArray(recentPages.pageId, newest)))
      return reply.code(204).send()
    })

    instance.delete('/api/me/recent', { schema: clearRecentSchema }, async (req, reply) => {
      await deps.db.delete(recentPages).where(eq(recentPages.userId, req.user!.id))
      return reply.code(204).send()
    })
  })
}
