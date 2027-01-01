import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { GitProvider } from '@f451/git-provider'
import type { Db } from '../db/client.js'
import { edges, pages } from '../db/schema.js'
import type { OpsCounters } from '../ops/counters.js'
import type { SpaceConfig } from '../spaces/config.js'
import {
  buildPageInfo,
  isPageFile,
  pageAliases,
  readPageFileSafe,
  replaceEdgesForPage,
  upsertPage,
  type IndexerLogger,
  type PageInfo,
} from './index-space.js'
import { LinkResolver, type ResolvablePage } from './resolve-links.js'

export interface IncrementalDeps {
  db: Db
  provider: GitProvider
  logger?: IndexerLogger
  /** Task 5 (Betrieb): siehe `IndexerDeps.counters` in `index-space.ts` — hier
   *  dieselbe Weitergabe an `readPageFileSafe` für den Webhook-Pfad. */
  counters?: OpsCounters
}

export interface IncrementalReport {
  pagesUpdated: number
  pagesRemoved: number
  brokenLinksHealed: number
  /** Geänderte Dateien, deren `readFile` mit einem transienten IO/Netzwerk-Fehler
   *  abgebrochen ist und die deshalb komplett übersprungen wurden (F1): die
   *  bestehende Index-Zeile bleibt unangetastet statt still mit leerem Inhalt
   *  überschrieben zu werden. Ein erneuter Webhook oder der Drift-Job holt die
   *  Datei nach (der Voll-Reindex rückt `indexedHeadSha` bei IO-Fehlern nicht vor). */
  filesSkippedIo: number
}

/**
 * Ermittelt den Autor des letzten Commits einer Datei (Metadaten-Feature M3b
 * Teil A, `pages.lastAuthor`) über `provider.listCommits(..., {limit: 1})` —
 * fail-soft wie `readPageFileSafe`: JEDER Provider-Fehler (Netzwerk, Rate-
 * Limit, Datei ohne Historie, …) liefert `null` (Autor „unbekannt") statt die
 * inkrementelle Indexierung abzubrechen; „Lesen darf nie ausfallen" (Spec §9)
 * gilt für diese Zusatz-Auskunft genauso wie für den Seiteninhalt selbst.
 * Fehler werden geloggt (WENN ein Logger übergeben wurde), aber NICHT über
 * `OpsCounters` gezählt — anders als `readPageFileSafe`s IO-Fehler ist das
 * hier kein Grund, den gesamten Lauf als unvollständig zu markieren
 * (`indexedHeadSha` wird von diesem Pfad ohnehin nicht gesetzt, s.
 * `index-space.ts#indexSpace`).
 */
async function fetchLastAuthor(
  provider: GitProvider,
  space: SpaceConfig,
  filePath: string,
  ref: string,
  logger?: IndexerLogger,
): Promise<string | null> {
  try {
    const commits = await provider.listCommits(space.repoRef, { ref, path: filePath, limit: 1 })
    return commits[0]?.authorName ?? null
  } catch (err) {
    logger?.warn(`indexer: listCommits fehlgeschlagen, last_author bleibt unbekannt: ${filePath}`, {
      spaceId: space.id,
      path: filePath,
      ref,
      error: err instanceof Error ? err.message : String(err),
    })
    return null
  }
}

/** An outgoing `link` or `relation` edge, with the path of its source page. */
interface EdgeTarget {
  rawTarget: string
  type: string
  fromPath: string
}

/**
 * Does the target of an edge differ between two states of the space? An edge does not
 * store whether it was written as a wikilink or as a relative link, so a `link` edge
 * counts as moved as soon as one of the two readings differs. At worst that renders a
 * page once too often.
 */
function targetMoved(before: LinkResolver, after: LinkResolver, edge: EdgeTarget): boolean {
  const { rawTarget, fromPath } = edge
  if (edge.type === 'relation') return before.resolveRelation(rawTarget) !== after.resolveRelation(rawTarget)
  return (['wikilink', 'relative'] as const).some(
    (kind) => before.resolve(rawTarget, kind, fromPath) !== after.resolve(rawTarget, kind, fromPath),
  )
}

/** Files read at the same time by `rerenderPages`. */
const RERENDER_READS = 8

/**
 * Indexes pages again whose own file did not change, but a page they link to did: their
 * stored HTML still holds the old link (or the broken-link span). Author and date of the
 * last change stay as they are. A file that cannot be read is skipped (and logged); the
 * page then keeps its old HTML until it is indexed again.
 */
async function rerenderPages(
  deps: IncrementalDeps,
  space: SpaceConfig,
  ref: string,
  sources: readonly { id: string; path: string }[],
  resolver: LinkResolver,
): Promise<void> {
  // A release waits for this, and a popular topic can have many pages linking to it.
  for (let start = 0; start < sources.length; start += RERENDER_READS) {
    const batch = sources.slice(start, start + RERENDER_READS)
    const files = await Promise.all(
      batch.map(({ path }) => readPageFileSafe(deps.provider, space, path, ref, deps.logger, deps.counters)),
    )
    for (const [i, { id, path }] of batch.entries()) {
      const file = files[i]
      if (!file) continue
      // The id of the existing row, also when the file no longer carries one (see the
      // stable id in `indexChangedFiles`).
      const info = { ...buildPageInfo(space.id, path, file.content, space.defaultLang, space.name), id }
      await deps.db.transaction(async (tx) => {
        const result = await upsertPage(tx, space.id, ref, info, resolver, {
          lastBlobSha: file.sha,
          keepUpdatedAt: true,
        })
        if (result.written) await replaceEdgesForPage(tx, info, resolver)
      })
    }
  }
}

/**
 * Incremental indexing after a push webhook. Reads the changed files (not the
 * whole tree), updates pages, edges and search, and removes deleted pages
 * (incoming edges become broken links through `ON DELETE SET NULL`, see the
 * schema). Then it tries to resolve all broken links of the space again — a newly
 * pushed page can heal old ones. Pages that were not pushed themselves but whose
 * link targets moved are rendered again at the end (`rerenderPages`); they do not
 * count in the report.
 *
 * Only `index.md` paths are considered (`isPageFile`); all other changed or
 * removed paths are ignored.
 */
export async function indexChangedFiles(
  deps: IncrementalDeps,
  space: SpaceConfig,
  changedPaths: readonly string[],
  removedPaths: readonly string[],
): Promise<IncrementalReport> {
  const { db, provider, logger, counters } = deps
  const ref = 'main'

  // Entfernte Pfade gewinnen bei Überschneidung (Endzustand des Push zählt).
  const removedSet = new Set(removedPaths.filter((p) => isPageFile(p, 'file')))
  const changedPageFiles = [...new Set(changedPaths.filter((p) => isPageFile(p, 'file') && !removedSet.has(p)))]
  const removedPageFiles = [...removedSet]

  // --- Lesen + Parsen der geänderten Seiten (nur diese, nicht der ganze Baum) ---
  const changedInfos: PageInfo[] = []
  // Autor des letzten Commits je geänderter Seite (Metadaten-Feature M3b Teil A,
  // `pages.lastAuthor`) — NUR hier (inkrementell, kleine Dateimenge pro Aufruf)
  // ermittelt, NICHT im Voll-Reindex (`index-space.ts#indexSpace`, s. dortiger
  // `UpsertPageOptions.lastAuthor`-Kommentar: dort wäre ein `listCommits`-Aufruf
  // PRO Seite ein unverhältnismäßiger O(n)-Mehraufwand bei potenziell sehr
  // vielen Dateien). `indexChangedFiles` läuft dagegen genau dann, wenn sich
  // WIRKLICH etwas geändert hat (Webhook-Push ODER `POST /release`) — die
  // Dateimenge ist inhärent klein (typischerweise 1).
  const lastAuthorByPath = new Map<string, string | null>()
  // Blob-SHA der gelesenen Fassung je geänderter Seite (Seitenversionierung
  // Etappe 1, Task 5, `pages.lastBlobSha`) — kommt beim ohnehin nötigen
  // `readPageFileSafe`-Aufruf unten OHNE zusätzlichen Provider-Aufruf mit (der
  // Provider liefert ihn als `GitFile.sha` aus `/contents/{path}`, s.
  // `readPageFileSafe`/`fillReleaseMetadataOnDraft` in `drafts/release-metadata.ts`
  // — BEWUSST der Blob-SHA des Dateiinhalts, nicht der Commit-SHA, s.
  // `UpsertPageOptions.lastBlobSha`-Kommentar in `index-space.ts` für das WARUM),
  // anders als `lastAuthor` oben, der einen eigenen `listCommits`-Aufruf braucht.
  const lastBlobShaByPath = new Map<string, string | null>()
  let filesSkippedIo = 0
  for (const filePath of changedPageFiles) {
    const file = await readPageFileSafe(provider, space, filePath, ref, logger, counters)
    if (file === null) {
      // Transienter IO/Netzwerk-Fehler beim Lesen (F1, bereits geloggt): Datei
      // komplett überspringen statt eine leere Seite zu upserten. Die bestehende
      // Index-Zeile bleibt über `existingRows`/`byPath` unten auch für die
      // Link-Auflösung erhalten.
      filesSkippedIo += 1
      continue
    }
    changedInfos.push(buildPageInfo(space.id, filePath, file.content, space.defaultLang, space.name))
    lastAuthorByPath.set(filePath, await fetchLastAuthor(provider, space, filePath, ref, logger))
    lastBlobShaByPath.set(filePath, file.sha)
  }

  const existingRows = await db
    .select({ id: pages.id, path: pages.path, title: pages.title, aliases: pageAliases })
    .from(pages)
    .where(and(eq(pages.spaceId, space.id), eq(pages.ref, ref)))

  const removedRows =
    removedPageFiles.length > 0
      ? existingRows.filter((r) => removedPageFiles.includes(r.path))
      : []

  // Stabile-id-Bewahrung beim inkrementellen Reindex (zweite Verteidigungslinie
  // gegen den Reindex-Duplicate-Key, s. `drafts/save.ts#ensureFrontmatterId`
  // für die primäre an der Schreibquelle): Trägt eine geänderte Datei im
  // Frontmatter keine `id`, hat `derivePageId` oben eine pfadbasierte
  // Fallback-Id (`path:...`) vergeben. Existiert für denselben Pfad aber
  // bereits eine STABILE Zeile (etwa nach einem Direkt-Commit in Forgejo, der
  // die `id` entfernt hat), muss deren id beibehalten werden — sonst legt
  // `upsertPage` die Datei unter der neuen Fallback-Id an und kollidiert mit
  // dem `(space_id, path, ref)`-Unique-Constraint der Altzeile (Duplicate-Key,
  // im Release-/Webhook-Pfad still gefangen → Index veraltet unbemerkt).
  const stableIdByPath = new Map(existingRows.map((r) => [r.path, r.id]))
  for (const info of changedInfos) {
    if (info.id.startsWith('path:')) {
      const stable = stableIdByPath.get(info.path)
      if (stable !== undefined && !stable.startsWith('path:')) info.id = stable
    }
  }

  // Gesamtsicht auf alle Seiten des Space für die Link-Auflösung: bestehende
  // Seiten (ohne entfernte) plus die neuen/aktualisierten Fassungen der
  // geänderten Seiten (überschreiben ggf. den alten Stand desselben Pfads).
  const byPath = new Map<string, ResolvablePage>()
  for (const row of existingRows) {
    if (!removedPageFiles.includes(row.path)) byPath.set(row.path, row)
  }
  for (const info of changedInfos) {
    byPath.set(info.path, { id: info.id, path: info.path, title: info.title, aliases: info.aliases })
  }
  const resolver = new LinkResolver([...byPath.values()])
  const previousResolver = new LinkResolver(existingRows)

  let brokenLinksHealed = 0
  // Paths of the pages with a link whose target moves in this run.
  const relinkedPaths = new Set<string>()

  await db.transaction(async (tx) => {
    // Links to the removed and changed pages, read before the delete below sets the
    // edges of the removed ones to null. Hierarchy edges are left out: they do not
    // show in the HTML, and the hierarchy step below corrects them itself.
    const touchedIds = [...new Set([...removedRows, ...changedInfos].map((p) => p.id))]
    const inboundEdges =
      touchedIds.length > 0
        ? await tx
            .select({
              fromPageId: edges.fromPageId,
              toPageId: edges.toPageId,
              rawTarget: edges.rawTarget,
              type: edges.type,
              label: edges.label,
              fromPath: pages.path,
            })
            .from(edges)
            .innerJoin(pages, and(eq(edges.fromPageId, pages.id), eq(pages.ref, ref)))
            .where(
              and(
                eq(pages.spaceId, space.id),
                inArray(edges.toPageId, touchedIds),
                inArray(edges.type, ['link', 'relation']),
              ),
            )
        : []
    const edgeKey = (e: { fromPageId: string; rawTarget: string; type: string; label: string }) =>
      JSON.stringify([e.fromPageId, e.rawTarget, e.type, e.label])
    const previousTarget = new Map(inboundEdges.map((e) => [edgeKey(e), e.toPageId]))
    for (const edge of inboundEdges) {
      if (targetMoved(previousResolver, resolver, edge)) relinkedPaths.add(edge.fromPath)
    }

    if (removedRows.length > 0) {
      // ref-Filter (Fix Review-Befund 1, Task 2a-3): seit der Composite-PK-
      // Umstellung `(id, ref)` kann dieselbe `id` gleichzeitig als
      // `ref='main'`- UND `ref='draft'`-Zeile existieren (offener Autoren-
      // Entwurf zu genau dieser Seite). Ein ungescoptes Delete über `id`
      // allein würde BEIDE Zeilen treffen, sobald main gelöscht wird, und den
      // Draft-Index-Eintrag still mitreißen. Dieser Indexer arbeitet — wie
      // der Rest der Funktion (`const ref = 'main'` oben) — ausschließlich
      // auf main, daher hier explizit danach filtern (analog `index-space.ts`).
      await tx.delete(pages).where(and(eq(pages.ref, ref), inArray(pages.id, removedRows.map((r) => r.id))))
    }

    // Issue #7: dieselbe Id-Konflikt-Grenze wie der Voll-Reindex
    // (`index-space.ts#indexSpace`) — `upsertPage` verweigert das Schreiben,
    // wenn `(p.id, ref)` bereits einem ANDEREN Space gehört (WHERE-Klausel im
    // `onConflictDoUpdate`, s. dortiger Kommentar). Eine so übersprungene Seite
    // bekommt hier keine Kanten — sie würden sonst unter der Id der FREMDEN
    // Zeile landen, obwohl der Inhalt von DIESEM Space stammt.
    const conflictedIds = new Set<string>()
    for (const p of changedInfos) {
      const result = await upsertPage(tx, space.id, ref, p, resolver, {
        lastAuthor: lastAuthorByPath.get(p.path) ?? null,
        lastBlobSha: lastBlobShaByPath.get(p.path) ?? null,
      })
      if (!result.written) {
        conflictedIds.add(p.id)
        logger?.warn(`indexer: id-Konflikt (inkrementell), Seite gehört bereits einem anderen Space: ${p.id}`, {
          spaceId: space.id,
          path: p.path,
          ownerSpace: result.conflictingSpaceId ?? 'unknown',
        })
      }
    }
    for (const p of changedInfos) {
      if (conflictedIds.has(p.id)) continue
      await replaceEdgesForPage(tx, p, resolver)
    }

    // f451#133: a parent page that appears or goes away changes the parent of
    // pages that were not touched (a child indexed before its parent hangs
    // below the nearest existing ancestor). Re-resolve their hierarchy edge.
    const changedIds = new Set(changedInfos.map((p) => p.id))
    const hierarchyRows = await tx
      .select({ from: edges.fromPageId, to: edges.toPageId })
      .from(edges)
      .innerJoin(pages, and(eq(edges.fromPageId, pages.id), eq(pages.ref, ref)))
      .where(and(eq(pages.spaceId, space.id), eq(edges.type, 'hierarchy')))
    const parentNow = new Map(hierarchyRows.map((r) => [r.from, r.to]))
    for (const page of byPath.values()) {
      if (changedIds.has(page.id)) continue
      const found = resolver.parentOf(page.path)
      const want = found && found.id !== page.id ? found : null
      if (want ? parentNow.get(page.id) === want.id : !parentNow.has(page.id)) continue
      await tx.delete(edges).where(and(eq(edges.fromPageId, page.id), eq(edges.type, 'hierarchy')))
      if (want) {
        await tx.insert(edges).values({
          fromPageId: page.id,
          toPageId: want.id,
          rawTarget: want.path,
          type: 'hierarchy',
          label: '',
          ref: 'main',
        })
      }
    }

    // --- Broken link healing: all edges of the space with toPageId IS NULL ----
    // Joined with the main row only: edges exist for main alone, and a page with an
    // open draft would otherwise come back twice, once with the path of its draft.
    const brokenRows = await tx
      .select({
        fromPageId: edges.fromPageId,
        rawTarget: edges.rawTarget,
        type: edges.type,
        label: edges.label,
        fromPath: pages.path,
      })
      .from(edges)
      .innerJoin(pages, and(eq(edges.fromPageId, pages.id), eq(pages.ref, ref)))
      .where(and(eq(pages.spaceId, space.id), isNull(edges.toPageId)))

    for (const row of brokenRows) {
      const healedId = resolver.healBroken(
        row.rawTarget,
        row.type as 'link' | 'relation' | 'hierarchy',
        row.fromPath,
      )
      if (healedId === null) continue
      await tx
        .update(edges)
        .set({ toPageId: healedId })
        .where(
          and(
            eq(edges.fromPageId, row.fromPageId),
            eq(edges.rawTarget, row.rawTarget),
            eq(edges.type, row.type),
            eq(edges.label, row.label),
          ),
        )
      brokenLinksHealed += 1
      // No new HTML for an edge that is back at its previous target (a moved page is
      // deleted and inserted under the same id), nor for one that resolved the same way
      // before this run: `healBroken` takes some broken relative links for wikilinks,
      // and their pages would be read again in every run.
      if (
        row.type !== 'hierarchy' &&
        previousTarget.get(edgeKey(row)) !== healedId &&
        targetMoved(previousResolver, resolver, row)
      ) {
        relinkedPaths.add(row.fromPath)
      }
    }
  })

  // Changed pages were rendered above; one that could not be read waits for the next run.
  const changedPathSet = new Set(changedPageFiles)
  await rerenderPages(
    deps,
    space,
    ref,
    existingRows.filter((r) => relinkedPaths.has(r.path) && !removedSet.has(r.path) && !changedPathSet.has(r.path)),
    resolver,
  )

  return {
    pagesUpdated: changedInfos.length,
    pagesRemoved: removedRows.length,
    brokenLinksHealed,
    filesSkippedIo,
  }
}
