import Fastify, { type FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ForgejoProvider, NotFoundError, ProviderError, type RepoRef } from '@f451/git-provider'
import { startForgejo, type ForgejoTestInstance } from '@f451/git-provider/testing'
import type { Classification } from '@f451/markdown'
import { buildApp } from '../src/app.js'
import { upsertProviderAccount } from '../src/auth/connect.js'
import { SESSION_COOKIE_NAME, createSession } from '../src/auth/sessions.js'
import { createDb, type Db } from '../src/db/client.js'
import { users } from '../src/db/schema.js'
import { draftBranchName } from '../src/drafts/branch-name.js'
import { indexSpace } from '../src/indexer/index-space.js'
import { registerMentionLinkRoute } from '../src/routes/mentions.js'
import type { SpaceConfig } from '../src/spaces/config.js'
import { clearMetadataSchemaCache } from '../src/spaces/metadata-schema.js'
import { startPg, type PgTestInstance } from './helpers/pg-container.js'
import { write } from './helpers/seed-space.js'

const TOKEN_KEY = Buffer.alloc(32, 9).toString('base64')

interface MentionsResponse {
  canLink: boolean
  mentions: Array<{ id: string; title: string; excerpt: string }>
}

const page = (id: string, title: string, body: string, extra = ''): string =>
  `---\nid: ${id}\ntitle: ${title}\nlang: en\n${extra}---\n# ${title}\n\n${body}\n`

/**
 * Unlinked mentions (f451#99) through `buildApp`/`app.inject()` against real
 * Forgejo and PG containers. `target` is the mentioned page: title "Release
 * process", alias "Rollout".
 */
describe.sequential('Mentions API', () => {
  let pg: PgTestInstance
  let forgejo: ForgejoTestInstance
  let handle: Awaited<ReturnType<typeof createDb>>
  let db: Db
  let provider: ForgejoProvider
  let repo: RepoRef
  let space: SpaceConfig
  let app: FastifyInstance

  let writerSession: string
  let readerSession: string
  let outsiderSession: string

  beforeAll(async () => {
    ;[pg, forgejo] = await Promise.all([startPg(), startForgejo()])
    handle = createDb(pg.connectionString)
    db = handle.db
    await handle.migrate()
    clearMetadataSchemaCache()

    provider = new ForgejoProvider({ baseUrl: forgejo.baseUrl, token: forgejo.token })
    repo = await forgejo.createRepo('mentions', { private: true })
    await write(provider, repo, '_meta/schema.yaml', 'classification:\n  default: internal\n')
    await write(provider, repo, 'index.md', page('home', 'Home', 'Welcome.'))
    await write(provider, repo, 'target/index.md', page('target', 'Release process', 'The release process itself.', 'aliases:\n  - Rollout\n'))
    await write(provider, repo, 'by-title/index.md', page('by-title', 'Zulu notes', 'We follow the release process every week.'))
    await write(provider, repo, 'by-alias/index.md', page('by-alias', 'Alpha notes', 'The Rollout starts on Monday.'))
    await write(provider, repo, 'busy/index.md', page('busy', 'Busy notes', 'Keep the release process up to date.'))
    await write(provider, repo, 'conf/index.md', page('conf', 'Mike notes', 'Secret release process.', 'classification: confidential\n'))
    await write(provider, repo, 'linked/index.md', page('linked', 'Linked notes', 'See [[target|the steps]]. The release process is short.'))
    await write(provider, repo, 'partial/index.md', page('partial', 'Partial notes', 'Our release processes differ.'))
    await write(provider, repo, 'old/index.md', page('old', 'Old notes', 'The release process of 2019.', 'archived: true\n'))
    await write(provider, repo, 'hidden/index.md', page('hidden', 'Hidden notes', 'The release process, secretly.', 'classification: strictly-confidential\n'))
    await write(provider, repo, 'nothing/index.md', page('nothing', 'Other notes', 'Nothing to see here.'))

    const otherRepo = await forgejo.createRepo('mentions-other', { private: true })
    await write(provider, otherRepo, 'index.md', page('foreign', 'Foreign', 'Another release process.'))

    const spaceOf = (id: string, ref: RepoRef): SpaceConfig => ({
      id, name: id, provider: 'forgejo', owner: ref.owner, repo: ref.repo, defaultLang: 'en', repoRef: ref,
    })
    space = spaceOf('mentions-space', repo)
    const otherSpace = spaceOf('mentions-other-space', otherRepo)
    await indexSpace({ db, provider }, space)
    await indexSpace({ db, provider }, otherSpace)

    const writer = await forgejo.createUser('mn-writer')
    await forgejo.addCollaborator(repo, writer.username, 'write')
    await forgejo.addCollaborator(otherRepo, writer.username, 'write')
    const reader = await forgejo.createUser('mn-reader')
    await forgejo.addCollaborator(repo, reader.username, 'read')

    await db.insert(users).values(
      ['mn-writer', 'mn-reader', 'mn-outsider'].map((id) => ({ id, email: `${id}@example.org`, displayName: id })),
    )
    await upsertProviderAccount(db, 'mn-writer', 'forgejo', writer.username, { accessToken: writer.token }, TOKEN_KEY)
    await upsertProviderAccount(db, 'mn-reader', 'forgejo', reader.username, { accessToken: reader.token }, TOKEN_KEY)

    app = buildApp({
      databaseUrl: pg.connectionString,
      spaces: [space, otherSpace],
      providerRegistry: () => provider,
      forgejoBaseUrl: forgejo.baseUrl,
      auth: {
        tokenKey: TOKEN_KEY,
        insecureCookies: true,
        connect: { forgejo: { baseUrl: forgejo.baseUrl, clientId: 'x', clientSecret: 'y' } },
      },
    })
    await app.ready()

    writerSession = (await createSession(db, 'mn-writer')).id
    readerSession = (await createSession(db, 'mn-reader')).id
    outsiderSession = (await createSession(db, 'mn-outsider')).id
  }, 240_000)

  afterAll(async () => {
    await app?.close()
    await handle?.close()
    await Promise.all([pg?.stop(), forgejo?.stop()])
  })

  const listAs = (session: string, id: string) =>
    app.inject({ method: 'GET', url: `/api/pages/${id}/mentions`, cookies: { [SESSION_COOKIE_NAME]: session } })

  const linkAs = (session: string, id: string, source: string) =>
    app.inject({
      method: 'POST',
      url: `/api/pages/${id}/mentions/link`,
      cookies: { [SESSION_COOKIE_NAME]: session },
      payload: { source },
    })

  /** API token of the writer; its class limit is the default, `internal`. */
  const mintToken = async (scope: 'read' | 'write'): Promise<Record<string, string>> => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/tokens',
      cookies: { [SESSION_COOKIE_NAME]: writerSession },
      payload: { label: `mentions ${scope}`, scope },
    })
    expect(res.statusCode).toBe(200)
    return { authorization: `Bearer ${(res.json() as { token: string }).token}` }
  }

  const expectNoDraft = async (id: string): Promise<void> => {
    await expect(provider.getHeadSha(repo, draftBranchName(id))).rejects.toBeInstanceOf(NotFoundError)
  }

  it('lists mentions by title and alias, sorted by title; linked, archived and hidden pages are left out', async () => {
    const res = await listAs(writerSession, 'target')
    expect(res.statusCode).toBe(200)
    const body = res.json() as MentionsResponse
    expect(body.canLink).toBe(true)
    // Not listed: `linked` (has a link), `partial` (no whole word), `old`
    // (archived), `hidden` (strictly confidential), `foreign` (other space).
    expect(body.mentions.map((m) => m.id)).toEqual(['by-alias', 'busy', 'conf', 'by-title'])
    expect(body.mentions[0]!.title).toBe('Alpha notes')
    expect(body.mentions[0]!.excerpt).toContain('Rollout')
    expect(body.mentions[3]!.excerpt).toContain('release process')
  })

  it('page nobody mentions → empty list', async () => {
    const res = await listAs(writerSession, 'nothing')
    expect(res.statusCode).toBe(200)
    expect((res.json() as MentionsResponse).mentions).toEqual([])
  })

  it('reader sees the list without canLink', async () => {
    const body = (await listAs(readerSession, 'target')).json() as MentionsResponse
    expect(body.canLink).toBe(false)
    expect(body.mentions).toHaveLength(4)
  })

  it('API token: pages above its limit are left out, canLink needs write scope', async () => {
    const url = '/api/pages/target/mentions'
    const asReadToken = await app.inject({ method: 'GET', url, headers: await mintToken('read') })
    expect(asReadToken.statusCode).toBe(200)
    const body = asReadToken.json() as MentionsResponse
    expect(body.canLink).toBe(false)
    expect(body.mentions.map((m) => m.id)).toEqual(['by-alias', 'busy', 'by-title'])

    const asWriteToken = await app.inject({ method: 'GET', url, headers: await mintToken('write') })
    expect((asWriteToken.json() as MentionsResponse).canLink).toBe(true)
  })

  it('unknown page and missing read access → 404 for both routes', async () => {
    expect((await listAs(writerSession, 'does-not-exist')).statusCode).toBe(404)
    expect((await listAs(outsiderSession, 'target')).statusCode).toBe(404)
    expect((await linkAs(outsiderSession, 'target', 'by-title')).statusCode).toBe(404)
    expect((await linkAs(writerSession, 'target', 'does-not-exist')).statusCode).toBe(404)
    expect((await linkAs(writerSession, 'does-not-exist', 'by-title')).statusCode).toBe(404)
    await expectNoDraft('by-title')
  })

  it('source in another space → 404', async () => {
    expect((await linkAs(writerSession, 'target', 'foreign')).statusCode).toBe(404)
  })

  it('link without write access → 403', async () => {
    expect((await linkAs(readerSession, 'target', 'by-title')).statusCode).toBe(403)
    await expectNoDraft('by-title')
  })

  it('source above the token limit → 403, no draft', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/pages/target/mentions/link',
      headers: await mintToken('write'),
      payload: { source: 'conf' },
    })
    expect(res.statusCode).toBe(403)
    expect(res.json().reason).toBe('token_classification_limit')
    await expectNoDraft('conf')
  })

  it('source with a draft → 409 draft_pending, the draft stays as it is', async () => {
    const branch = draftBranchName('busy')
    await provider.createBranch(repo, branch, 'main')
    const head = await provider.getHeadSha(repo, branch)

    const res = await linkAs(writerSession, 'target', 'busy')
    expect(res.statusCode).toBe(409)
    expect(res.json().status).toBe('draft_pending')
    expect(await provider.getHeadSha(repo, branch)).toBe(head)
  })

  it('source without a mention → 422 no_mention, no draft', async () => {
    const res = await linkAs(writerSession, 'target', 'nothing')
    expect(res.statusCode).toBe(422)
    expect(res.json().status).toBe('no_mention')
    await expectNoDraft('nothing')
  })

  it('link → 200 with review; the draft carries the link, main is untouched', async () => {
    const mainHead = await provider.getHeadSha(repo, 'main')

    const res = await linkAs(writerSession, 'target', 'by-title')
    expect(res.statusCode).toBe(200)
    const { review } = res.json() as { review: { number: number; url: string } }
    expect(review.url).toBeTruthy()

    const branch = draftBranchName('by-title')
    const draft = await provider.readFile(repo, 'by-title/index.md', branch)
    expect(draft.content).toBe(
      page('by-title', 'Zulu notes', 'We follow the [[target|release process]] every week.'),
    )
    const open = await provider.listPullRequests(repo, { head: branch, base: 'main', state: 'open' })
    expect(open.map((pr) => pr.number)).toEqual([review.number])
    expect(await provider.getHeadSha(repo, 'main')).toBe(mainHead)

    // The new draft now blocks a second request.
    expect((await linkAs(writerSession, 'target', 'by-title')).statusCode).toBe(409)
  })

  it('review cannot be opened → 502 and the new draft is discarded again', async () => {
    const failing = new ForgejoProvider({ baseUrl: forgejo.baseUrl, token: forgejo.token })
    failing.createPullRequest = async () => {
      throw new ProviderError('no pull request today', 500, '')
    }
    const a = Fastify()
    a.decorateRequest('user', null)
    a.decorateRequest('apiTokenMaxClassification', null)
    a.addHook('onRequest', async (req) => {
      req.user = { id: 'mn-writer', email: 'mn-writer@example.org', displayName: 'mn-writer' }
      req.apiTokenMaxClassification = null as Classification | null
    })
    registerMentionLinkRoute(a, {
      db,
      spaces: [space],
      access: { canRead: async () => true },
      canWrite: async () => true,
      getUserProvider: async () => failing,
      providerRegistry: () => provider,
    })

    const res = await a.inject({
      method: 'POST',
      url: '/api/pages/target/mentions/link',
      payload: { source: 'by-alias' },
    })
    expect(res.statusCode).toBe(502)
    await expectNoDraft('by-alias')
    await a.close()
  })

  it('a failed write → 502, and what someone else saved on the branch meanwhile is kept', async () => {
    const branch = draftBranchName('by-alias')
    const failing = new ForgejoProvider({ baseUrl: forgejo.baseUrl, token: forgejo.token })
    failing.writeFile = async () => {
      await provider.commitFiles(repo, [{ op: 'write', path: 'by-alias/other.md', content: Buffer.from('Saved by someone else') }], {
        branch,
        message: 'docs: other',
      })
      throw new ProviderError('no write today', 500, '')
    }
    const a = Fastify()
    a.decorateRequest('user', null)
    a.decorateRequest('apiTokenMaxClassification', null)
    a.addHook('onRequest', async (req) => {
      req.user = { id: 'mn-writer', email: 'mn-writer@example.org', displayName: 'mn-writer' }
      req.apiTokenMaxClassification = null as Classification | null
    })
    registerMentionLinkRoute(a, {
      db,
      spaces: [space],
      access: { canRead: async () => true },
      canWrite: async () => true,
      getUserProvider: async () => failing,
      providerRegistry: () => provider,
    })

    const res = await a.inject({
      method: 'POST',
      url: '/api/pages/target/mentions/link',
      payload: { source: 'by-alias' },
    })
    expect(res.statusCode).toBe(502)
    expect((await provider.readFile(repo, 'by-alias/other.md', branch)).content).toBe('Saved by someone else')
    await a.close()
  })
})
