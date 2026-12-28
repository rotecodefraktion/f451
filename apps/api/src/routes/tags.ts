import { and, eq, inArray, or, sql } from 'drizzle-orm'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { pages, tags } from '../db/schema.js'
import type { SpaceConfig } from '../spaces/config.js'
import { hiddenPageIds, type GraphDeps } from './graph.js'

export interface TagEntry {
  tag: string
  /** Pages carrying exactly this tag. */
  count: number
  /** Pages carrying this tag or one below it, each page counted once. */
  total: number
}

/**
 * Builds the flat tag tree from (page, tag) pairs: one entry per distinct tag
 * plus one per parent that exists only as a prefix (`count: 0`), sorted by tag.
 * `a/b/c` lies below `a` and `a/b`.
 */
export function buildTagEntries(rows: ReadonlyArray<{ pageId: string; tag: string }>): TagEntry[] {
  const nodes = new Map<string, { exact: Set<string>; all: Set<string> }>()
  const node = (tag: string) => {
    let found = nodes.get(tag)
    if (!found) {
      found = { exact: new Set(), all: new Set() }
      nodes.set(tag, found)
    }
    return found
  }
  for (const { pageId, tag } of rows) {
    const own = node(tag)
    own.exact.add(pageId)
    own.all.add(pageId)
    // A leading slash yields no empty parent: start at index 1.
    for (let at = tag.indexOf('/', 1); at !== -1; at = tag.indexOf('/', at + 1)) {
      node(tag.slice(0, at)).all.add(pageId)
    }
  }
  return [...nodes]
    .map(([tag, { exact, all }]) => ({ tag, count: exact.size, total: all.size }))
    .sort((a, b) => a.tag.localeCompare(b.tag))
}

const errorSchema = {
  type: 'object',
  properties: { status: { type: 'string' }, reason: { type: 'string' } },
  required: ['status', 'reason'],
} as const

const paramsSchema = {
  type: 'object',
  properties: { space: { type: 'string' } },
  required: ['space'],
} as const

const tagsResponseSchema = {
  type: 'object',
  properties: {
    tags: {
      type: 'array',
      items: {
        type: 'object',
        properties: { tag: { type: 'string' }, count: { type: 'integer' }, total: { type: 'integer' } },
        required: ['tag', 'count', 'total'],
      },
    },
  },
  required: ['tags'],
} as const

const tagPagesResponseSchema = {
  type: 'object',
  properties: {
    tag: { type: 'string' },
    pages: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          path: { type: 'string' },
          updatedAt: { type: 'string' },
        },
        required: ['id', 'title', 'path', 'updatedAt'],
      },
    },
  },
  required: ['tag', 'pages'],
} as const

/** The readable space of the request, or `null` after sending the 404 — the
 *  same answer for "unknown" and "no access" (as in `graph.ts`). */
async function readableSpace(
  deps: GraphDeps,
  req: FastifyRequest<{ Params: { space: string } }>,
  reply: FastifyReply,
): Promise<SpaceConfig | null> {
  const spaceId = req.params.space
  const space = deps.spaces.find((s) => s.id === spaceId)
  if (space && (!deps.access || (await deps.access.canRead(req.user!.id, space)))) return space
  reply.code(404).send({ status: 'not_found', reason: `Space "${spaceId}" ist nicht konfiguriert.` })
  return null
}

/** Published, unarchived pages of a space. */
const listedPages = (spaceId: string) =>
  and(eq(pages.spaceId, spaceId), eq(pages.ref, 'main'), eq(pages.archived, false))

/**
 * Tag overview (#102): `GET /api/spaces/:space/tags` (all tags with counts) and
 * `GET /api/spaces/:space/tags/pages?tag=a/b` (pages at or below a tag). Both
 * leave out the pages `hiddenPageIds` hides.
 */
export function registerTagRoutes(app: FastifyInstance, deps: GraphDeps): void {
  app.register(async (instance) => {
    instance.get<{ Params: { space: string } }>(
      '/api/spaces/:space/tags',
      { schema: { tags: ['pages'], params: paramsSchema, response: { 200: tagsResponseSchema, 404: errorSchema } } },
      async (req, reply) => {
        const space = await readableSpace(deps, req, reply)
        if (!space) return reply
        const rows = await deps.db
          .select({ pageId: tags.pageId, tag: tags.tag })
          .from(tags)
          .innerJoin(pages, and(eq(pages.id, tags.pageId), eq(pages.ref, tags.ref)))
          .where(listedPages(space.id))
        const hidden = await hiddenPageIds(deps, space, req, req.log)
        return { tags: buildTagEntries(rows.filter((r) => !hidden.has(r.pageId))) }
      },
    )

    instance.get<{ Params: { space: string }; Querystring: { tag?: string | string[] } }>(
      '/api/spaces/:space/tags/pages',
      // `tag` without a type constraint: a repeated key arrives as an array and
      // the handler answers 400 itself (see the `types` comment in `graph.ts`).
      { schema: { tags: ['pages'], params: paramsSchema, querystring: { type: 'object', properties: { tag: {} } }, response: { 200: tagPagesResponseSchema, 400: errorSchema, 404: errorSchema } } },
      async (req, reply) => {
        const space = await readableSpace(deps, req, reply)
        if (!space) return reply
        const tag = req.query.tag
        if (typeof tag !== 'string' || tag.trim() === '') {
          return reply.code(400).send({ status: 'bad_request', reason: 'tag muss genau einmal und nicht leer angegeben werden.' })
        }
        // `starts_with` instead of LIKE: `%` and `_` in a tag stay literal.
        const tagged = deps.db
          .select({ pageId: tags.pageId })
          .from(tags)
          .where(and(eq(tags.ref, 'main'), or(eq(tags.tag, tag), sql`starts_with(${tags.tag}, ${`${tag}/`})`)))
        const rows = await deps.db
          .select({ id: pages.id, title: pages.title, path: pages.path, updatedAt: pages.updatedAt })
          .from(pages)
          .where(and(listedPages(space.id), inArray(pages.id, tagged)))
        const hidden = await hiddenPageIds(deps, space, req, req.log)
        return {
          tag,
          pages: rows
            .filter((r) => !hidden.has(r.id))
            .sort((a, b) => a.title.localeCompare(b.title))
            .map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })),
        }
      },
    )
  })
}
