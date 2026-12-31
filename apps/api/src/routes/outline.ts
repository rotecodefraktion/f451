/**
 * Document outline of a page (f451#174): `GET /api/pages/:id/outline` feeds the
 * "Document" section of the page rail — one page with its direct subpages in
 * tree order, each with its top-level headings.
 *
 * A page with subpages is the top of its own document; a page without shows
 * its parent and siblings. A page with neither gets an empty list. Same gates
 * and same hidden pages as the backlinks (`routes/backlinks.ts`). Archived and
 * hidden subpages do not count: a page that has only those is treated as one
 * without subpages. Only the page asked for is listed even when archived.
 */
import { and, eq, or } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { PageHeading } from '@f451/markdown'
import type { Db } from '../db/client.js'
import { edges, pages } from '../db/schema.js'
import { hiddenPageIds, type GraphDeps } from './graph.js'
import { compareSiblings } from './pages.js'

/** Pages per answer, the top page included. */
const MAX_PAGES = 200

const errorSchema = {
  type: 'object',
  properties: { status: { type: 'string' }, reason: { type: 'string' } },
  required: ['status', 'reason'],
} as const

const outlineSchema = {
  tags: ['graph'],
  params: {
    type: 'object',
    properties: { id: { type: 'string' } },
    required: ['id'],
  },
  response: {
    200: {
      type: 'object',
      properties: {
        pages: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              depth: { type: 'integer', description: '0 for the top page, 1 for its subpages.' },
              headings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { text: { type: 'string' }, slug: { type: 'string' } },
                  required: ['text', 'slug'],
                },
              },
            },
            required: ['id', 'title', 'depth', 'headings'],
          },
        },
        truncated: { type: 'boolean' },
      },
      required: ['pages', 'truncated'],
    },
    404: errorSchema,
  },
} as const

const outlineColumns = {
  id: pages.id,
  title: pages.title,
  headings: pages.headings,
  orderKey: pages.orderKey,
}

/** Direct subpages in tree order, without hidden and archived ones (except `currentId`). */
async function visibleSubpages(db: Db, parentId: string, hidden: ReadonlySet<string>, currentId: string) {
  const rows = await db
    .select(outlineColumns)
    .from(edges)
    .innerJoin(pages, and(eq(pages.id, edges.fromPageId), eq(pages.ref, 'main')))
    .where(
      and(
        eq(edges.toPageId, parentId),
        eq(edges.ref, 'main'),
        eq(edges.type, 'hierarchy'),
        or(eq(pages.archived, false), eq(pages.id, currentId)),
      ),
    )
  return rows.filter((r) => !hidden.has(r.id)).sort(compareSiblings)
}

async function parentPage(db: Db, id: string) {
  const [parent] = await db
    .select(outlineColumns)
    .from(edges)
    .innerJoin(pages, and(eq(pages.id, edges.toPageId), eq(pages.ref, 'main')))
    .where(and(eq(edges.fromPageId, id), eq(edges.ref, 'main'), eq(edges.type, 'hierarchy')))
    .limit(1)
  return parent
}

/** The first heading level below the page title. A first heading is the title,
 *  not a section, if it repeats the title or is the page's only h1. */
function topHeadings(headings: readonly PageHeading[], title: string): Array<{ text: string; slug: string }> {
  const first = headings[0]
  const isTitle =
    first && (first.text.trim() === title.trim() || (first.depth === 1 && !headings.slice(1).some((h) => h.depth === 1)))
  const sections = isTitle ? headings.slice(1) : headings
  const level = Math.min(...sections.map((h) => h.depth))
  return sections.filter((h) => h.depth === level).map(({ text, slug }) => ({ text, slug }))
}

export function registerOutlineRoutes(app: FastifyInstance, deps: GraphDeps): void {
  // Sub-plugin like every route module (OpenAPI visibility, see pages.ts).
  app.register(async (instance) => {
    instance.get<{ Params: { id: string } }>('/api/pages/:id/outline', { schema: outlineSchema }, async (req, reply) => {
      const id = req.params.id
      const [page] = await deps.db
        .select({ ...outlineColumns, spaceId: pages.spaceId })
        .from(pages)
        .where(and(eq(pages.id, id), eq(pages.ref, 'main')))
      const space = page ? deps.spaces.find((s) => s.id === page.spaceId) : undefined
      // Unknown page, unconfigured space and missing read access answer
      // identically (no existence oracle).
      const notFound = () => reply.code(404).send({ status: 'not_found', reason: `Page "${id}" is not indexed.` })
      if (!page || !space) return notFound()
      if (deps.access && !(await deps.access.canRead(req.user!.id, space))) return notFound()

      const hidden = await hiddenPageIds(deps, space, req, req.log, id)
      const ownSubpages = await visibleSubpages(deps.db, id, hidden, id)
      const top = ownSubpages.length > 0 ? page : await parentPage(deps.db, id)
      if (!top || hidden.has(top.id)) return { pages: [], truncated: false }
      const subpages = ownSubpages.length > 0 ? ownSubpages : await visibleSubpages(deps.db, top.id, hidden, id)

      const all = [top, ...subpages]
      return {
        pages: all.slice(0, MAX_PAGES).map((p, i) => ({
          id: p.id,
          title: p.title,
          depth: i === 0 ? 0 : 1,
          headings: topHeadings(p.headings as PageHeading[], p.title),
        })),
        truncated: all.length > MAX_PAGES,
      }
    })
  })
}
