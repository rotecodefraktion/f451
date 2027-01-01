/**
 * Unlinked mentions of a page (f451#99): pages of the same space that name it
 * — by title or by an entry of its frontmatter list `aliases` — without
 * linking to it.
 *
 * - `GET /api/pages/:id/mentions`: searched on demand, same gates and same
 *   hidden pages as the backlinks (`routes/backlinks.ts`).
 * - `POST /api/pages/:id/mentions/link`: turns the first mention in one source
 *   page into a wikilink, on a new draft of that page, and opens its review.
 *   `main` stays untouched, an existing draft is never changed.
 */
import { and, eq, ilike, inArray, ne, or } from 'drizzle-orm'
import type { FastifyBaseLogger, FastifyInstance, FastifyReply } from 'fastify'
import { ConflictError, NotFoundError, type GitProvider, type RepoRef } from '@f451/git-provider'
import { findMention, linkMention, mentionTerms, type PageFrontmatter } from '@f451/markdown'
import { draftRequestClassification, exceedsTokenLimit, sendTokenLimit } from '../auth/classification-gate.js'
import type { Db } from '../db/client.js'
import { edges, pages } from '../db/schema.js'
import { draftBranchName } from '../drafts/branch-name.js'
import { branchExists, discardDraft } from '../drafts/lifecycle.js'
import { DraftConflictError, saveDraft } from '../drafts/save.js'
import { resolveWriteContext } from './drafts.js'
import { hiddenPageIds, type GraphDeps } from './graph.js'
import { findOrCreateOpenPr, reviewPrBody, type WorkflowDeps } from './workflow.js'

const MAX_MENTIONS = 50

export type MentionLinkDeps = WorkflowDeps & Pick<GraphDeps, 'providerRegistry'>

interface Mention {
  id: string
  title: string
  excerpt: string
}

const errorSchema = {
  type: 'object',
  properties: { status: { type: 'string' }, reason: { type: 'string' } },
  required: ['status', 'reason'],
} as const

const forbiddenSchema = {
  type: 'object',
  properties: { error: { type: 'string' }, action: { type: 'string' } },
  required: ['error'],
} as const

const paramsSchema = {
  type: 'object',
  properties: { id: { type: 'string' } },
  required: ['id'],
} as const

const mentionsSchema = {
  tags: ['graph'],
  params: paramsSchema,
  response: {
    200: {
      type: 'object',
      properties: {
        canLink: { type: 'boolean' },
        mentions: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: { type: 'string' }, title: { type: 'string' }, excerpt: { type: 'string' } },
            required: ['id', 'title', 'excerpt'],
          },
        },
      },
      required: ['canLink', 'mentions'],
    },
    404: errorSchema,
  },
} as const

const linkMentionSchema = {
  tags: ['workflow'],
  params: paramsSchema,
  body: {
    type: 'object',
    properties: { source: { type: 'string', minLength: 1 } },
    required: ['source'],
  },
  response: {
    200: {
      type: 'object',
      properties: {
        review: {
          type: 'object',
          properties: { number: { type: 'integer' }, url: { type: 'string' } },
          required: ['number', 'url'],
        },
      },
      required: ['review'],
    },
    403: forbiddenSchema,
    404: errorSchema,
    409: errorSchema,
    422: errorSchema,
    502: errorSchema,
  },
} as const

function pageNotFound(reply: FastifyReply, id: string): FastifyReply {
  return reply.code(404).send({ status: 'not_found', reason: `Page "${id}" is not indexed.` })
}

function termsOf(page: { title: string; frontmatter: unknown }): string[] {
  return mentionTerms(page.title, (page.frontmatter as PageFrontmatter).aliases)
}

/**
 * LIKE pattern for the prefilter on `plain_text`. It may match too much,
 * `findMention` decides. Whitespace, `&` and `<` become wildcards: rows
 * indexed before 1.6 hold the latter two as numeric entities (`&#x26;`).
 */
function likePattern(term: string): string {
  const escaped = term.replace(/[\\%_]/g, '\\$&')
  return `%${escaped.replace(/[\s&<]+/g, '%')}%`
}

/** Pages that mention `terms` without a link to `targetId`, sorted by title. */
async function unlinkedMentions(
  db: Db,
  spaceId: string,
  targetId: string,
  terms: string[],
  hidden: ReadonlySet<string>,
): Promise<Mention[]> {
  // Without terms `or()` would be no condition at all.
  if (terms.length === 0) return []

  const linkRows = await db
    .select({ id: edges.fromPageId })
    .from(edges)
    .where(and(eq(edges.toPageId, targetId), eq(edges.ref, 'main'), eq(edges.type, 'link')))
  const linked = new Set(linkRows.map((r) => r.id))

  const rows = await db
    .select({ id: pages.id, title: pages.title })
    .from(pages)
    .where(
      and(
        eq(pages.spaceId, spaceId),
        eq(pages.ref, 'main'),
        eq(pages.archived, false),
        ne(pages.id, targetId),
        or(...terms.map((term) => ilike(pages.plainText, likePattern(term)))),
      ),
    )
  const candidates = rows
    .filter((r) => !linked.has(r.id) && !hidden.has(r.id))
    .sort((a, b) => a.title.localeCompare(b.title))

  // The HTML is loaded in batches: a common title matches many pages, and the
  // list ends at MAX_MENTIONS.
  const mentions: Mention[] = []
  for (let i = 0; i < candidates.length && mentions.length < MAX_MENTIONS; i += MAX_MENTIONS) {
    const batch = candidates.slice(i, i + MAX_MENTIONS)
    const htmlRows = await db
      .select({ id: pages.id, html: pages.htmlRendered })
      .from(pages)
      .where(and(eq(pages.ref, 'main'), inArray(pages.id, batch.map((c) => c.id))))
    const htmlById = new Map(htmlRows.map((r) => [r.id, r.html]))
    for (const { id, title } of batch) {
      const hit = findMention(htmlById.get(id) ?? '', terms)
      if (hit) mentions.push({ id, title, excerpt: hit.excerpt })
    }
  }
  return mentions.slice(0, MAX_MENTIONS)
}

export function registerMentionRoutes(app: FastifyInstance, deps: GraphDeps): void {
  // Sub-plugin like every route module (OpenAPI visibility, see pages.ts).
  app.register(async (instance) => {
    instance.get<{ Params: { id: string } }>('/api/pages/:id/mentions', { schema: mentionsSchema }, async (req, reply) => {
      const id = req.params.id
      const [target] = await deps.db
        .select({ spaceId: pages.spaceId, title: pages.title, frontmatter: pages.frontmatter })
        .from(pages)
        .where(and(eq(pages.id, id), eq(pages.ref, 'main')))
      const space = target ? deps.spaces.find((s) => s.id === target.spaceId) : undefined
      // Unknown page, unconfigured space and missing read access answer
      // identically (no existence oracle).
      if (!target || !space) return pageNotFound(reply, id)
      if (deps.access && !(await deps.access.canRead(req.user!.id, space))) return pageNotFound(reply, id)

      const hidden = await hiddenPageIds(deps, space, req, req.log, id)
      const mentions = await unlinkedMentions(deps.db, space.id, id, termsOf(target), hidden)
      const canLink = Boolean(
        deps.access
          && deps.canWrite
          && req.user
          && req.apiTokenScope !== 'read'
          && (await deps.canWrite(req.user.id, space)),
      )
      return { canLink, mentions }
    })
  })
}

/**
 * Discards the draft this request created after a later step failed. Someone
 * may have opened the editor on the new branch in the meantime: a branch with
 * more commits than `ownCommits` is kept. Never throws — the caller reports the
 * original error.
 */
async function discardOwnDraft(
  db: Db,
  provider: GitProvider,
  repo: RepoRef,
  pageId: string,
  ownCommits: 0 | 1,
  log: FastifyBaseLogger,
): Promise<void> {
  try {
    if ((await provider.countCommitsAhead(repo, 'main', draftBranchName(pageId))) > ownCommits) return
    await discardDraft({ db }, provider, repo, pageId)
  } catch (err) {
    log.error({ err, pageId }, 'mentions: draft could not be discarded after a failed link')
  }
}

/** Only registered with auth, like every write route. */
export function registerMentionLinkRoute(app: FastifyInstance, deps: MentionLinkDeps): void {
  app.register(async (instance) => {
    instance.post<{ Params: { id: string }; Body: { source: string } }>(
      '/api/pages/:id/mentions/link',
      { schema: linkMentionSchema },
      async (req, reply) => {
        const targetId = req.params.id
        const ctx = await resolveWriteContext(deps, req.user!.id, req.body.source)
        if (!ctx.ok) return reply.code(ctx.status).send(ctx.body)

        const { row, space, provider } = ctx
        // The classification gate only judged `:id`, not the page to change.
        if (exceedsTokenLimit(req, await draftRequestClassification(deps, row.id, req.log))) {
          return sendTokenLimit(reply)
        }

        const [target] = await deps.db
          .select({ title: pages.title, frontmatter: pages.frontmatter })
          .from(pages)
          .where(and(eq(pages.id, targetId), eq(pages.ref, 'main'), eq(pages.spaceId, space.id)))
        if (!target) return pageNotFound(reply, targetId)

        const repo = space.repoRef
        const branch = draftBranchName(row.id)
        const draftPending = () =>
          reply.code(409).send({
            status: 'draft_pending',
            reason: 'The source page has an open draft. Discard or release it first.',
          })

        let created = false
        // Only what is certain: after a failed write, a commit on the branch may be someone else's.
        let ownCommits: 0 | 1 = 0
        try {
          // Without a `main` row the source page only exists as a draft.
          if (row.ref !== 'main' || (await branchExists(provider, repo, branch))) return draftPending()

          // Linked before the branch is created: no draft when there is
          // nothing to link.
          const file = await provider.readFile(repo, row.path, 'main')
          const terms = termsOf(target)
          const linked = row.id === targetId || terms.length === 0 ? null : linkMention(file.content, terms, targetId)
          if (linked === null) {
            return reply.code(422).send({
              status: 'no_mention',
              reason: 'The source page has no mention that can be linked.',
            })
          }

          // Not `createOrGetDraft`: it also returns a draft that someone else
          // created in the meantime.
          try {
            await provider.createBranch(repo, branch, 'main')
          } catch (err) {
            if (err instanceof ConflictError) return draftPending()
            throw err
          }
          created = true

          await saveDraft(
            { db: deps.db },
            provider,
            repo,
            space,
            row.id,
            row.path,
            row.title,
            linked,
            file.sha,
            `docs: link "${target.title}" in "${row.title}"`,
          )
          ownCommits = 1
          const { pr } = await findOrCreateOpenPr(
            provider,
            repo,
            branch,
            row.title,
            reviewPrBody(row.id, row.title, space.id, deps.publicBaseUrl),
          )
          return { review: { number: pr.number, url: pr.url } }
        } catch (err) {
          if (created) await discardOwnDraft(deps.db, provider, repo, row.id, ownCommits, req.log)
          if (err instanceof DraftConflictError) {
            return reply.code(409).send({
              status: 'conflict',
              reason: 'The source page was changed in the meantime. Try again.',
            })
          }
          if (err instanceof NotFoundError) return pageNotFound(reply, row.id)
          const message = err instanceof Error ? err.message : String(err)
          return reply.code(502).send({ status: 'error', reason: `Provider error: ${message}` })
        }
      },
    )
  })
}
