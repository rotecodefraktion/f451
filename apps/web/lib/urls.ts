/**
 * Zentrale Helfer für Wiki-URLs (Server- und Client-Code).
 *
 * Space- und Seiten-Ids kommen aus Frontmatter oder — als Fallback, wenn eine
 * Seite keine `id` im Frontmatter hat — aus dem Repo-Pfad der Quelldatei
 * (`path:<relativer/pfad.md>`, siehe Indexer aus Phase 1c/1d). Genau dieser
 * Fallback ist der Regelfall beim Einbinden eines Bestands-Repos und enthält
 * Slashes (`/`) und einen Doppelpunkt (`:`), z. B. `path:demo/runbooks/deployment.md`.
 *
 * Ohne `encodeURIComponent` würde eine solche Id im `<a href>` oder API-Pfad
 * als mehrere Segmente interpretiert — `/wiki/demo/path:demo/runbooks/deployment.md`
 * hat vier statt zwei Segmente, die dynamische Route `/wiki/[space]/[pageId]`
 * würde also nicht treffen (404) bzw. der API-Aufruf ginge an den falschen
 * Pfad. Jede URL-Konstruktion für den Wiki-Bereich MUSS deshalb über diese
 * Helfer laufen (Finding 1, Task 3 Review).
 *
 * Korrektur ggü. der ursprünglichen Annahme im Task-3-Review: Next.js
 * dekodiert Dynamic-Segment-`params` in diesem Projekt NICHT automatisch —
 * empirisch geprüft per Render-Smoke gegen `next dev` UND den Production-Build
 * (`next build` + `next start`) mit einer Id, die `%3A`/`%2F`/`%20` enthält:
 * `params.pageId` liefert in allen drei Fällen den rohen, noch kodierten
 * Segment-String zurück (z. B. `path%3Ademo%2Fa%2Fb.md` statt
 * `path:demo/a/b.md`). Jede Stelle, die `params.space`/`params.pageId`
 * konsumiert, MUSS sie deshalb zuerst über {@link decodeRouteParam}
 * dekodieren — vor jedem Vergleich mit API-Daten, jeder Anzeige und vor jedem
 * Weiterreichen an `apiFetch` (das dort wieder über `apiSpaceTreePath`
 * kodiert werden muss). Bei Ids ohne Sonderzeichen (z. B. `demo`) bleibt der
 * Unterschied unsichtbar, weil `decodeURIComponent`/`encodeURIComponent` dort
 * No-Ops sind — das hat den Fehler in der ursprünglichen Annahme lange
 * verdeckt.
 */

/**
 * Dekodiert einen rohen Next.js-Routen-Param-Wert (`params.space`,
 * `params.pageId`) zurück in die ursprüngliche, unkodierte Id. Siehe
 * Modul-Kommentar oben für den empirischen Beleg, warum das nötig ist.
 */
export function decodeRouteParam(raw: string): string {
  return decodeURIComponent(raw)
}

/** Href der Space-Startseite, z. B. `wikiSpaceHref('demo')` → `/wiki/demo`. */
export function wikiSpaceHref(space: string): string {
  return `/wiki/${encodeURIComponent(space)}`
}

/**
 * Href einer einzelnen Wiki-Seite, z. B.
 * `wikiPageHref('demo', 'path:demo/runbooks/deployment.md')` →
 * `/wiki/demo/path%3Ademo%2Frunbooks%2Fdeployment.md`.
 */
export function wikiPageHref(space: string, pageId: string): string {
  return `/wiki/${encodeURIComponent(space)}/${encodeURIComponent(pageId)}`
}

/**
 * Inverse of {@link wikiPageHref}: reads `/wiki/<enc space>/<enc pageId>` with
 * an optional `#section` (decoded) back into its parts. A query string is
 * dropped. Anything else — absolute URLs, `/wiki/x`, sub-routes such as
 * `/wiki/x/y/edit`, malformed percent escapes — yields `null`. Only paths
 * starting with `/wiki/` are accepted, so other origins can never match.
 */
/** Space-level routes that share the `/wiki/<space>/<segment>` shape with pages. */
const SPACE_ROUTES = new Set(['report', 'graph', 'schema', 'templates', 'import', 'reviews', 'tags'])

export function parseWikiPageHref(
  href: string,
): { space: string; pageId: string; section: string | null } | null {
  const hashAt = href.indexOf('#')
  const beforeHash = hashAt >= 0 ? href.slice(0, hashAt) : href
  const rawHash = hashAt >= 0 ? href.slice(hashAt + 1) : ''
  const queryAt = beforeHash.indexOf('?')
  const path = queryAt >= 0 ? beforeHash.slice(0, queryAt) : beforeHash
  if (!path.startsWith('/wiki/')) return null
  const segments = path.slice('/wiki/'.length).split('/')
  if (segments.length !== 2) return null
  const [rawSpace, rawPageId] = segments
  if (!rawSpace || !rawPageId || SPACE_ROUTES.has(rawPageId)) return null
  try {
    return {
      space: decodeURIComponent(rawSpace),
      pageId: decodeURIComponent(rawPageId),
      section: rawHash ? decodeURIComponent(rawHash) : null,
    }
  } catch {
    return null
  }
}

/** API path of a page's hover preview (#100), e.g.
 *  `apiPagePreviewPath('home', 'setup')` → `/api/pages/home/preview?section=setup`. */
export function apiPagePreviewPath(pageId: string, section?: string | null): string {
  const base = `/api/pages/${encodeURIComponent(pageId)}/preview`
  return section ? `${base}?section=${encodeURIComponent(section)}` : base
}

/** API-Pfad für den Seitenbaum eines Space, z. B. `/api/spaces/demo/tree`. */
export function apiSpaceTreePath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/tree`
}

/** API-Pfad des Space-weiten Broken-Link-Reports (Phase 3a),
 *  z. B. `/api/spaces/demo/broken-links`. */
export function apiSpaceBrokenLinksPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/broken-links`
}

/** Href der Verweis-Report-Seite eines Space (Phase 3a),
 *  z. B. `wikiReportHref('demo')` → `/wiki/demo/report`. */
export function wikiReportHref(space: string): string {
  return `${wikiSpaceHref(space)}/report`
}

/** Href of a space's graph view; with `pageId` it opens on that page's
 *  neighbourhood (#98), e.g. `wikiGraphHref('demo', 'path:a/b.md')` →
 *  `/wiki/demo/graph?page=path%3Aa%2Fb.md`. */
export function wikiGraphHref(space: string, pageId?: string): string {
  const base = `${wikiSpaceHref(space)}/graph`
  return pageId ? `${base}?page=${encodeURIComponent(pageId)}` : base
}

/** API path of a page's neighbourhood, e.g.
 *  `apiPageGraphPath('home', 2)` → `/api/pages/home/graph?depth=2`. */
export function apiPageGraphPath(pageId: string, depth: number): string {
  return `/api/pages/${encodeURIComponent(pageId)}/graph?depth=${depth}`
}

/** API-Pfad des Space-Graphen (Phase 3b), z. B. `/api/spaces/demo/graph`. */
export function apiSpaceGraphPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/graph`
}

/** Href der Metadaten-Schema-Editor-Seite eines Space (Metadaten-Feature M4),
 *  z. B. `wikiMetadataSchemaHref('demo')` → `/wiki/demo/schema`. */
export function wikiMetadataSchemaHref(space: string): string {
  return `${wikiSpaceHref(space)}/schema`
}

/** Href der Vorlagen-Pflege-Seite eines Space (Werkzeuge-Bereich „Vorlagen"),
 *  z. B. `wikiTemplatesHref('demo')` → `/wiki/demo/templates`. */
export function wikiTemplatesHref(space: string): string {
  return `${wikiSpaceHref(space)}/templates`
}

/** Href of a space's import/export page (#128), e.g.
 *  `wikiImportHref('demo')` → `/wiki/demo/import`. */
export function wikiImportHref(space: string): string {
  return `${wikiSpaceHref(space)}/import`
}

/** Href of a space's review overview (#131), e.g.
 *  `wikiReviewsHref('demo')` → `/wiki/demo/reviews`. */
export function wikiReviewsHref(space: string): string {
  return `${wikiSpaceHref(space)}/reviews`
}

/** API path of a space's open reviews (#131), e.g. `/api/spaces/demo/reviews`. */
export function apiSpaceReviewsPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/reviews`
}

/** Href of a space's tag overview (#102), with `tag` the list filtered to it,
 *  e.g. `wikiTagsHref('demo', 'a/b')` → `/wiki/demo/tags?tag=a%2Fb`. */
export function wikiTagsHref(space: string, tag?: string): string {
  const base = `${wikiSpaceHref(space)}/tags`
  return tag ? `${base}?tag=${encodeURIComponent(tag)}` : base
}

/** API path of a space's tags (#102), e.g. `/api/spaces/demo/tags`. */
export function apiSpaceTagsPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/tags`
}

/** API path of the pages at or below a tag (#102), e.g.
 *  `/api/spaces/demo/tags/pages?tag=a%2Fb`. */
export function apiSpaceTagPagesPath(space: string, tag: string): string {
  return `${apiSpaceTagsPath(space)}/pages?tag=${encodeURIComponent(tag)}`
}

/** API path of the user's bookmarks (#106). */
export function apiMeBookmarksPath(): string {
  return '/api/me/bookmarks'
}

/** API path that sets (`PUT`) or removes (`DELETE`) one bookmark (#106). */
export function apiMeBookmarkPath(pageId: string): string {
  return `${apiMeBookmarksPath()}/${encodeURIComponent(pageId)}`
}

/** API path of the user's recently opened pages (#106); `DELETE` clears them. */
export function apiMeRecentPath(): string {
  return '/api/me/recent'
}

/** API path that records a page as just opened (`PUT`, #106). */
export function apiMeRecentPagePath(pageId: string): string {
  return `${apiMeRecentPath()}/${encodeURIComponent(pageId)}`
}

/** API path that releases a page's draft (`POST /api/pages/:id/release`). */
export function apiPageReleasePath(pageId: string): string {
  return `/api/pages/${encodeURIComponent(pageId)}/release`
}

/** API path of the BookStack instances the operator allows (#128). */
export function apiImportInstancesPath(): string {
  return '/api/import/instances'
}

/** API path that lists the books and shelves of a BookStack instance (#128). */
export function apiImportCatalogPath(): string {
  return '/api/import/bookstack/catalog'
}

/** API path that starts a BookStack import into a space (#128), e.g.
 *  `/api/spaces/demo/import/bookstack`. */
export function apiSpaceImportPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/import/bookstack`
}

/** API path that starts a file import (ZIP upload) into a space (#90), e.g.
 *  `/api/spaces/demo/import/file`. */
export function apiSpaceFileImportPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/import/file`
}

/** API path that starts a BookStack export of a space (#128), e.g.
 *  `/api/spaces/demo/export/bookstack`. */
export function apiSpaceExportPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/export/bookstack`
}

/** API path that starts an Office export job of a space (f451#88). */
export function apiSpaceFileExportPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/export/file`
}

/** Instant Office export of a page (f451#88), e.g.
 *  `/api/pages/home/export?format=docx&subpages=1`. */
export function apiPageExportPath(pageId: string, format: string, subpages: boolean): string {
  return `/api/pages/${encodeURIComponent(pageId)}/export?format=${encodeURIComponent(format)}&subpages=${subpages ? '1' : '0'}`
}

/** Result file of a finished export job (f451#88). */
export function apiJobFilePath(id: string): string {
  return `/api/jobs/${encodeURIComponent(id)}/file`
}

/** API path of an import/export job (#128), e.g. `/api/jobs/<id>`. */
export function apiJobPath(id: string): string {
  return `/api/jobs/${encodeURIComponent(id)}`
}

/** API path that cancels an import/export job (#128). */
export function apiJobCancelPath(id: string): string {
  return `${apiJobPath(id)}/cancel`
}

/** API-Pfad der Vorlagen-Liste eines Space (`GET .../templates`), z. B.
 *  `apiSpaceTemplatesPath('demo')` → `/api/spaces/demo/templates`. Die
 *  Vorlagen-Pflege (`PATCH`/`DELETE .../templates/:id`) läuft client-seitig
 *  über `lib/editor/client-api.ts` (Muster {@link apiPageRawPath}: eigene
 *  Pfadkonstruktion dort, kein zusätzlicher Helfer hier nötig). */
export function apiSpaceTemplatesPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/templates`
}

/** API-Pfad des Metadaten-Schemas eines Space (Metadaten-Feature M1/M4,
 *  `GET`/`PUT`), z. B. `/api/spaces/demo/metadata-schema`. */
export function apiSpaceMetadataSchemaPath(space: string): string {
  return `/api/spaces/${encodeURIComponent(space)}/metadata-schema`
}

/**
 * Href der Bearbeiten-Ansicht einer Wiki-Seite, z. B.
 * `wikiPageEditHref('demo', 'p-overview')` → `/wiki/demo/p-overview/edit`.
 * Kodierung wie {@link wikiPageHref} — dasselbe `pageId`-Encoding-Problem
 * gilt hier unverändert (Modul-Kommentar oben).
 */
export function wikiPageEditHref(space: string, pageId: string): string {
  return `${wikiPageHref(space, pageId)}/edit`
}

/** Whether a pathname (as `usePathname()` returns it) is the editor of a page. */
export function isPageEditPath(pathname: string | null): boolean {
  return /^\/wiki\/[^/]+\/[^/]+\/edit$/.test(pathname ?? '')
}

/**
 * Href der Review-Ansicht einer Wiki-Seite (Phase 2d Task 6), z. B.
 * `wikiPageReviewHref('demo', 'p-overview')` → `/wiki/demo/p-overview/review`.
 * Kodierung wie {@link wikiPageHref}/{@link wikiPageEditHref} — dasselbe
 * `pageId`-Encoding-Problem gilt hier unverändert (Modul-Kommentar oben).
 * Muss mit `reviewPageUrl` in `apps/api/src/routes/workflow.ts` (dortiger
 * PR-Body-Link) übereinstimmen.
 */
export function wikiPageReviewHref(space: string, pageId: string): string {
  return `${wikiPageHref(space, pageId)}/review`
}

/** Versionsliste einer Seite (Seitenversionierung Etappe 2); mit `from` der
 *  Vergleich dieser Version gegen den heutigen Stand. */
/** A frozen release of a page (#40). */
export function wikiPageReleaseHref(space: string, pageId: string, version: string): string {
  return `${wikiPageHref(space, pageId)}/releases/${encodeURIComponent(version)}`
}

export function wikiPageVersionsHref(space: string, pageId: string, from?: string): string {
  const base = `${wikiPageHref(space, pageId)}/versions`
  return from ? `${base}?from=${encodeURIComponent(from)}` : base
}

/**
 * Href einer Mediendatei einer Seite (Bilder in `_media/`), z. B.
 * `mediaHref('home', '_media/diagram.png')` → `/media/home/diagram.png?ref=main`.
 * `pageId` wird als EIN Segment kodiert (wie bei den anderen Helfern —
 * Fallback-Ids enthalten Slashes), `relPath` dagegen segmentweise: seine
 * Slashes sind echte Pfadtrenner (`_media/<Name>`), keine kodierten Zeichen
 * einer opaken Id.
 *
 * Bugfix (Phase 2c Task 7, E2E Flow 3 — real beobachtet: weder das
 * bestehende Seed-Bild noch ein frisch hochgeladenes Draft-Bild luden im
 * Editor, beide 404): `GET /media/:pageId/*` (`apps/api/src/routes/media.ts`)
 * baut den Git-Pfad selbst als `<Seitenordner>/_media/<Wildcard>` — der
 * Wildcard-Teil der URL darf das `_media/`-Präfix aus der (unveränderten)
 * Markdown-Bildreferenz also NICHT mehr enthalten, sonst entsteht serverseitig
 * ein doppeltes `_media/_media/…` und `readFileBinary` wirft `NotFoundError`
 * (→ 404). Ein führendes `_media/`-Segment in `relPath` wird deshalb hier
 * entfernt — konsistent zu `index-space.ts`s eigenem Bild-Src-Rewriting für
 * die Leseansicht (`_media/arch.svg` → `/media/<id>/arch.svg`, s. dortiger
 * Kommentar), das denselben Server-Vertrag korrekt bedient.
 */
export function mediaHref(pageId: string, relPath: string, ref: 'main' | 'draft' = 'main'): string {
  const withoutMediaPrefix = relPath.replace(/^_media\//, '')
  const encodedRelPath = withoutMediaPrefix.split('/').map(encodeURIComponent).join('/')
  return `/media/${encodeURIComponent(pageId)}/${encodedRelPath}?ref=${encodeURIComponent(ref)}`
}

/**
 * API-Pfad des rohen Markdowns einer Seite (`GET /api/pages/:id/raw`,
 * `apps/api/src/routes/pages.ts`), z. B. `apiPageRawPath('home')` →
 * `/api/pages/home/raw`. `download: true` (Feature „Markdown-Export") hängt
 * `?download=1` an — der Server setzt dann zusätzlich `Content-Disposition:
 * attachment`, ohne den Parameter bleibt die Antwort der unveränderte
 * Interop-Endpunkt. Kodierung wie {@link wikiPageHref}.
 */
export function apiPageRawPath(pageId: string, opts?: { download?: boolean }): string {
  const base = `/api/pages/${encodeURIComponent(pageId)}/raw`
  return opts?.download ? `${base}?download=1` : base
}

/** API path of a page's backlinks with excerpts (`GET /api/pages/:id/backlinks`,
 *  f451#97), e.g. `apiPageBacklinksPath('home')` → `/api/pages/home/backlinks`.
 *  Encoding as in {@link wikiPageHref}. */
export function apiPageBacklinksPath(pageId: string): string {
  return `/api/pages/${encodeURIComponent(pageId)}/backlinks`
}

/** API path of the document outline around a page
 *  (`GET /api/pages/:id/outline`, f451#174). Encoding as in {@link wikiPageHref}. */
export function apiPageOutlinePath(pageId: string): string {
  return `/api/pages/${encodeURIComponent(pageId)}/outline`
}

/** API path of the unlinked mentions of a page
 *  (`GET /api/pages/:id/mentions`, f451#99). Encoding as in {@link wikiPageHref}. */
export function apiPageMentionsPath(pageId: string): string {
  return `/api/pages/${encodeURIComponent(pageId)}/mentions`
}

/** API path that links a mention of this page in a source page
 *  (`POST /api/pages/:id/mentions/link`, f451#99). */
export function apiPageMentionsLinkPath(pageId: string): string {
  return `${apiPageMentionsPath(pageId)}/link`
}
