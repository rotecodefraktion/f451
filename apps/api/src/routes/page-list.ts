/**
 * Flat page list of a space with a change mark per page (f451#96):
 * `GET /api/spaces/:space/pages`. Made for clients that keep a copy, such as
 * the Obsidian plugin: `sha` is the Git blob SHA of the page's Markdown on
 * `main`, so a client only loads (`GET /api/pages/:id/raw`) what has changed.
 *
 * Titles appear as in the tree. A page above the token's classification limit
 * is `restricted` and has no `sha`: its content is out of reach for the token.
 */
import { and, eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { effectiveClassification, type PageFrontmatter } from '@f451/markdown'
import { exceedsTokenLimit } from '../auth/classification-gate.js'
import { edges, pages } from '../db/schema.js'
import { loadMetadataSchema } from '../spaces/metadata-schema.js'
import type { GraphDeps } from './graph.js'

const errorSchema = {
  type: 'object',
  properties: { status: { type: 'string' }, reason: { type: 'string' } },
  required: ['status', 'reason'],
} as const

const pageListSchema = {
  tags: ['pages'],
  params: { type: 'object', properties: { space: { type: 'string' } }, required: ['space'] },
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
              path: { type: 'string' },
              parentId: { type: ['string', 'null'] },
              sha: { type: ['string', 'null'] },
              archived: { type: 'boolean' },
              restricted: { type: 'boolean' },
            },
            required: ['id', 'title', 'path', 'parentId', 'sha', 'archived', 'restricted'],
          },
        },
      },
      required: ['pages'],
    },
    404: errorSchema,
  },
} as const

export function registerPageListRoute(app: FastifyInstance, deps: GraphDeps): void {
  // Sub-plugin like every route module (OpenAPI visibility, see pages.ts).
  app.register(async (instance) => {
    instance.get<{ Params: { space: string } }>('/api/spaces/:space/pages', { schema: pageListSchema }, async (req, reply) => {
      const space = deps.spaces.find((s) => s.id === req.params.space)
      // Unknown space and missing read access answer identically.
      if (!space || (deps.access && !(await deps.access.canRead(req.user!.id, space)))) {
        return reply.code(404).send({ status: 'not_found', reason: `Space "${req.params.space}" is not configured.` })
      }

      const rows = await deps.db
        .select({
          id: pages.id,
          title: pages.title,
          path: pages.path,
          sha: pages.lastBlobSha,
          archived: pages.archived,
          frontmatter: pages.frontmatter,
          parentId: edges.toPageId,
        })
        .from(pages)
        .leftJoin(edges, and(eq(edges.fromPageId, pages.id), eq(edges.ref, 'main'), eq(edges.type, 'hierarchy')))
        .where(and(eq(pages.spaceId, space.id), eq(pages.ref, 'main')))
        .orderBy(pages.path)

      const settings = (await loadMetadataSchema({ providerRegistry: deps.providerRegistry }, space, 'main', req.log))
        .classification
      return {
        pages: rows.map(({ frontmatter, ...page }) => {
          const restricted = exceedsTokenLimit(
            req,
            effectiveClassification((frontmatter as PageFrontmatter).classification, settings),
          )
          return { ...page, sha: restricted ? null : page.sha, restricted }
        }),
      }
    })
  })
}
