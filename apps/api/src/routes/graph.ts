import { and, eq } from 'drizzle-orm'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { GitProvider } from '@f451/git-provider'
import { exceedsTokenLimit } from '../auth/classification-gate.js'
import type { SpaceAccess } from '../auth/permissions.js'
import type { Db } from '../db/client.js'
import { pages } from '../db/schema.js'
import {
  applyWorkflowStatus,
  buildSpaceGraph,
  folderGroups,
  GRAPH_EDGE_TYPES,
  neighborhood,
  type GraphData,
  type GraphEdgeType,
} from '../graph/space-graph.js'
import type { SpaceConfig } from '../spaces/config.js'
import { loadMetadataSchema } from '../spaces/metadata-schema.js'
import { openReviews } from '../workflow/open-reviews.js'
import { effectiveClassification, type PageFrontmatter } from '@f451/markdown'

export interface GraphDeps {
  db: Db
  spaces: readonly SpaceConfig[]
  providerRegistry: (space: SpaceConfig) => GitProvider
  /** 404-statt-403 wie überall; ungesetzt (kein Auth) ⇒ offen (1c-Verhalten). */
  access?: SpaceAccess
  /** Schreibrechte-Probe — NUR mit ihr wird working/review angereichert
   *  (2d-Grundsatz: Entwurfs-/Review-Info nie an reine Leser). */
  canWrite?: (userId: string, space: SpaceConfig) => Promise<boolean>
}

const errorSchema = {
  type: 'object',
  properties: { status: { type: 'string' }, reason: { type: 'string' } },
  required: ['status', 'reason'],
} as const

const graphResponseSchema = {
  type: 'object',
  properties: {
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          path: { type: 'string' },
          status: { type: 'string', enum: ['released', 'working', 'review', 'archived'] },
          tags: { type: 'array', items: { type: 'string' } },
          updatedAt: { type: 'string' },
        },
        required: ['id', 'title', 'path', 'status', 'tags', 'updatedAt'],
      },
    },
    edges: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          type: { type: 'string', enum: [...GRAPH_EDGE_TYPES] },
          label: { type: 'string' },
        },
        required: ['from', 'to', 'type', 'label'],
      },
    },
    // Folder groups of the whole space, in both routes: the colours of the
    // page graph must match those of the space graph.
    folders: {
      type: 'array',
      items: {
        type: 'object',
        properties: { key: { type: 'string' }, title: { type: 'string' }, count: { type: 'integer' } },
        required: ['key', 'title', 'count'],
      },
    },
  },
  required: ['nodes', 'edges', 'folders'],
} as const

const DEFAULT_TYPES: readonly GraphEdgeType[] = ['hierarchy', 'link', 'relation']

/** Parst `?types=` (CSV). Rückgabe `null` bei unbekanntem Wert — die Route
 *  macht daraus ihre 400 mit dem unbekannten Wert im reason-Text.
 *  Erwartet bereits einen einzelnen String — Mehrfach-Vorkommen (`?types=a&types=b`,
 *  von Fastify/qs als Array geparst) prüft die Route VORHER separat (siehe
 *  Kommentar an der Schema-Deklaration unten). */
function parseTypes(raw: string | undefined): readonly GraphEdgeType[] | { invalid: string } | null {
  if (!raw) return DEFAULT_TYPES
  const parts = raw.split(',').map((t) => t.trim()).filter((t) => t.length > 0)
  if (parts.length === 0) return DEFAULT_TYPES
  for (const p of parts) {
    if (!(GRAPH_EDGE_TYPES as readonly string[]).includes(p)) return { invalid: p }
  }
  return parts as GraphEdgeType[]
}

/**
 * Status enrichment (working/review) — deliberately NOT one provider call per
 * node (that would be N round trips; see the backlog finding on the
 * workflow field of the read API): both come from the shared `openReviews`
 * helper — working from the `ref='draft'` rows (one SELECT), review from ONE
 * `listPullRequests` call per load, matched via `draftBranchName(pageId)`.
 * Provider errors degrade the status (DB knowledge only) — reading never fails.
 */
async function workflowSets(
  deps: GraphDeps,
  space: SpaceConfig,
  log: { warn: (obj: unknown, msg: string) => void },
): Promise<{ working: Set<string>; review: Set<string> }> {
  try {
    const provider = deps.providerRegistry(space)
    const { drafts, open } = await openReviews(deps.db, provider, space)
    return {
      working: new Set(drafts.map((r) => r.id)),
      review: new Set(open.map((o) => o.row.id)),
    }
  } catch (err) {
    log.warn({ err, space: space.id }, 'Graph: PR lookup failed — status degraded (working from DB stays)')
  }
  const draftRows = await deps.db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.spaceId, space.id), eq(pages.ref, 'draft')))
  return { working: new Set(draftRows.map((r) => r.id)), review: new Set<string>() }
}

/** Gemeinsame Anreicherungs-Entscheidung beider Routen. */
async function maybeEnrich(
  deps: GraphDeps,
  space: SpaceConfig,
  userId: string | undefined,
  graph: GraphData,
  log: { warn: (obj: unknown, msg: string) => void },
): Promise<GraphData> {
  if (!deps.access || !deps.canWrite || !userId) return graph
  if (!(await deps.canWrite(userId, space))) return graph
  const { working, review } = await workflowSets(deps, space, log)
  return applyWorkflowStatus(graph, working, review)
}

/**
 * Registriert die Graph-API (Spec §5, Phase 3b):
 * `GET /api/spaces/:space/graph?types=…` (ganzer Space, Kantentypen schaltbar)
 * und `GET /api/pages/:id/graph?depth=1..4&types=…` (Nachbarschaft inkl.
 * eingehender Kanten — „wer hängt von mir ab?"). Pfad-Konvention wie
 * tree/broken-links (`/api/spaces/:space/<feature>`) statt des Spec-Wortlauts
 * `/graph/space/{s}` — projektweit einheitlich.
 */
/**
 * Pages of a space (`ref='main'`) that space-wide listings must leave out:
 * strictly confidential ones always (#39, the same rule as search and the
 * page graph), and for an API token every page above its limit
 * (`exceedsTokenLimit`, security finding F-05). Without `req` only the
 * strictly-confidential rule applies. `keepId` is never hidden (the page
 * graph's centre). Empty when the space has no classes.
 */
export async function hiddenPageIds(
  deps: { db: Db; providerRegistry?: (space: SpaceConfig) => GitProvider },
  space: SpaceConfig,
  req: FastifyRequest | undefined,
  log: { warn: (obj: unknown, msg: string) => void },
  keepId?: string,
): Promise<Set<string>> {
  if (!deps.providerRegistry) return new Set()
  const schema = await loadMetadataSchema({ providerRegistry: deps.providerRegistry }, space, 'main', log)
  const settings = schema.classification
  if (!settings) return new Set()
  const rows = await deps.db
    .select({ id: pages.id, frontmatter: pages.frontmatter })
    .from(pages)
    .where(and(eq(pages.spaceId, space.id), eq(pages.ref, 'main')))
  const hidden = new Set<string>()
  for (const r of rows) {
    if (r.id === keepId) continue
    const cls = effectiveClassification((r.frontmatter as PageFrontmatter).classification, settings)
    if (cls === 'strictly-confidential' || (req && exceedsTokenLimit(req, cls))) hidden.add(r.id)
  }
  return hidden
}

function withoutNodes(graph: GraphData, hidden: Set<string>): GraphData {
  if (hidden.size === 0) return graph
  return {
    nodes: graph.nodes.filter((n) => !hidden.has(n.id)),
    edges: graph.edges.filter((e) => !hidden.has(e.from) && !hidden.has(e.to)),
  }
}

export function registerGraphRoutes(app: FastifyInstance, deps: GraphDeps): void {
  // Sub-Plugin wie alle Routen-Module (OpenAPI-Sichtbarkeit, s. pages.ts).
  app.register(async (instance) => {
    instance.get<{ Params: { space: string }; Querystring: { types?: string | string[] } }>(
      '/api/spaces/:space/graph',
      // `types` bewusst OHNE Schema-Typ-Constraint (kein `type: 'string'`):
      // dieselbe AJV-Kollisionsklasse wie bei `depth` unten (siehe dortiger
      // Kommentar) — inkl. Array-Koerzierung. Fastify parst wiederholte
      // Query-Keys (`?types=a&types=b`) als Array; ein `type: 'string'`-
      // Constraint würde daran scheitern, AJVs Fehlerbody kollidiert mit dem
      // deklarierten `400`-`errorSchema` (`{status, reason}` required) →
      // Serialisierung der 400-Antwort scheitert selbst → 500
      // (FST_ERR_FAILED_ERROR_SERIALIZATION) statt der gewollten 400. Deshalb
      // `types: {}` (kein Typ) im Schema, vollständige manuelle Prüfung im
      // Handler — Array zuerst, danach die bestehende `parseTypes`-Prüfung.
      { schema: { tags: ['graph'], params: { type: 'object', properties: { space: { type: 'string' } }, required: ['space'] }, querystring: { type: 'object', properties: { types: {} } }, response: { 200: graphResponseSchema, 400: errorSchema, 404: errorSchema } } },
      async (req, reply) => {
        const spaceId = req.params.space
        const space = deps.spaces.find((s) => s.id === spaceId)
        if (!space) {
          return reply.code(404).send({ status: 'not_found', reason: `Space "${spaceId}" ist nicht konfiguriert.` })
        }
        // Kein Zugriff → dieselbe 404 (kein Existenz-Orakel).
        if (deps.access && !(await deps.access.canRead(req.user!.id, space))) {
          return reply.code(404).send({ status: 'not_found', reason: `Space "${spaceId}" ist nicht konfiguriert.` })
        }
        if (Array.isArray(req.query.types)) {
          return reply.code(400).send({ status: 'bad_request', reason: 'types darf nur einmal angegeben werden.' })
        }
        const types = parseTypes(req.query.types)
        if (types && 'invalid' in types) {
          return reply.code(400).send({ status: 'bad_request', reason: `Unbekannter Kantentyp "${types.invalid}".` })
        }
        const spaceGraph = await buildSpaceGraph(deps.db, spaceId, types ?? DEFAULT_TYPES)
        // Security finding F-05: same rule as search and the page graph, plus
        // the token limit — hidden pages lose their node and every edge.
        const hidden = await hiddenPageIds(deps, space, req, req.log)
        const visible = withoutNodes(spaceGraph, hidden)
        const graph = await maybeEnrich(deps, space, req.user?.id, visible, req.log)
        return { ...graph, folders: folderGroups(visible.nodes) }
      },
    )

    instance.get<{ Params: { id: string }; Querystring: { depth?: string | string[]; types?: string | string[] } }>(
      '/api/pages/:id/graph',
      // `depth` und `types` bewusst OHNE jeden Typ-Constraint (`type: 'integer'`/
      // `minimum`/`maximum`/`type: 'string'`) im JSON-Schema (`{}` = kein
      // Typ), sondern vollständig manuell im Handler geprüft: Fastifys
      // eingebaute AJV-Validierung würde bei einem Verstoß (z. B.
      // `depth=abc`/`depth=1.5`, nicht-koerzierbar zu integer) ihre eigene
      // Fehlerform (`{statusCode, error, message}`) senden, die nicht zum
      // projektweiten `{status, reason}`-Vertrag (`errorSchema`) passt —
      // die Serialisierung der 400-Antwort würde dann selbst scheitern
      // ("status" is required!) und Fastify fällt auf 500 zurück
      // (FST_ERR_FAILED_ERROR_SERIALIZATION). Dieselbe Kollisionsklasse
      // trifft auch ein `type: 'string'`-Constraint: Fastify parst
      // wiederholte Query-Keys (`?depth=1&depth=2`, `?types=a&types=b`) als
      // Array, das gegen `type: 'string'` genauso an AJV scheitert wie ein
      // falscher Skalarwert. Deshalb bleiben beide Felder OHNE
      // Schema-Typ-Constraint; der Handler prüft zuerst `Array.isArray`
      // (Mehrfachangabe → 400) und danach den (Einzel-)Wert wie gehabt.
      // Projektweit gibt es noch keinen Schema-Error-Formatter, der AJV-
      // Fehler ins `{status, reason}`-Format umwandeln würde — bis es den
      // gibt, bleiben `depth`/`types` ohne Schema-Typ-Constraint.
      { schema: { tags: ['graph'], params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }, querystring: { type: 'object', properties: { depth: {}, types: {} } }, response: { 200: graphResponseSchema, 400: errorSchema, 404: errorSchema } } },
      async (req, reply) => {
        const id = req.params.id
        const rows = await deps.db
          .select({ spaceId: pages.spaceId })
          .from(pages)
          .where(and(eq(pages.id, id), eq(pages.ref, 'main')))
        const spaceId = rows[0]?.spaceId
        const space = spaceId ? deps.spaces.find((s) => s.id === spaceId) : undefined
        // Unbekannte Seite, unkonfigurierter Space und fehlendes Leserecht
        // antworten identisch (kein Existenz-Orakel).
        const notFound = () => reply.code(404).send({ status: 'not_found', reason: `Seite "${id}" ist nicht indexiert.` })
        if (!space) return notFound()
        if (deps.access && !(await deps.access.canRead(req.user!.id, space))) return notFound()
        if (Array.isArray(req.query.types)) {
          return reply.code(400).send({ status: 'bad_request', reason: 'types darf nur einmal angegeben werden.' })
        }
        const types = parseTypes(req.query.types)
        if (types && 'invalid' in types) {
          return reply.code(400).send({ status: 'bad_request', reason: `Unbekannter Kantentyp "${types.invalid}".` })
        }
        if (Array.isArray(req.query.depth)) {
          return reply.code(400).send({ status: 'bad_request', reason: 'depth darf nur einmal angegeben werden.' })
        }
        const rawDepth = req.query.depth
        let depth = 2
        if (rawDepth !== undefined) {
          if (!/^[1-4]$/.test(rawDepth)) {
            return reply.code(400).send({ status: 'bad_request', reason: `depth muss eine ganze Zahl zwischen 1 und 4 sein (erhalten: "${rawDepth}").` })
          }
          depth = Number(rawDepth)
        }
        const spaceGraph = await buildSpaceGraph(deps.db, space.id, types ?? DEFAULT_TYPES)
        // Security classifications (#39): strictly confidential pages are not
        // listed as neighbours of other pages (the rail's "related pages" reads
        // this route), and an API token does not see neighbours above its
        // limit either (the gate only checks the centre page). The page
        // itself (`id`) keeps its own graph.
        const hidden = await hiddenPageIds(deps, space, req, req.log)
        // Folders are counted without the exception for the centre page: same
        // groups as in the space graph, whichever page is asked for.
        const folders = folderGroups(withoutNodes(spaceGraph, hidden).nodes)
        hidden.delete(id)
        const graph = await maybeEnrich(
          deps,
          space,
          req.user?.id,
          neighborhood(withoutNodes(spaceGraph, hidden), id, depth),
          req.log,
        )
        return { ...graph, folders }
      },
    )
  })
}
