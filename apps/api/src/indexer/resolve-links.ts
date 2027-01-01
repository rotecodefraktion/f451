import path from 'node:path'
import { slugify, type RenderOptions } from '@f451/markdown'
import { trimEndChars } from '../drafts/trim-chars.js'

/**
 * Minimal-Sicht auf eine indexierte Seite, die für die Link-Auflösung nötig ist.
 * `path` ist der `index.md`-Dateipfad (z. B. `betrieb/deployment/index.md`).
 */
export interface ResolvablePage {
  id: string
  path: string
  title: string
  /** Further names from the frontmatter list `aliases`. */
  aliases?: string[]
}

/** Entfernt einen `#anchor`-Suffix von einem Linkziel. */
function stripAnchor(target: string): string {
  const hash = target.indexOf('#')
  return hash === -1 ? target : target.slice(0, hash)
}

/** Enters `page` under `name` (case-insensitive, trimmed). When several pages share a
 *  title or an alias (F3), the shortest path wins, then the alphabetically first —
 *  independent of the order in which the pages were collected. */
function addName(names: Map<string, ResolvablePage>, name: string, page: ResolvablePage): void {
  const key = name.trim().toLowerCase()
  if (key.length === 0) return
  const current = names.get(key)
  const wins =
    !current
    || page.path.length < current.path.length
    || (page.path.length === current.path.length && page.path < current.path)
  if (wins) names.set(key, page)
}

/**
 * Link resolver over all pages of a space (two-pass indexing: collect all pages
 * first, then resolve the edges with this).
 *
 * Rules:
 * - Wikilink and frontmatter relation: page id, then path (`<target>/index.md`), then
 *   title, then alias. Title and alias ignore case.
 * - Relative link: normalized against the directory of the source page.
 * - Not resolvable → null (broken link).
 */
export class LinkResolver {
  readonly #byPath = new Map<string, string>()
  readonly #byTitle = new Map<string, ResolvablePage>()
  readonly #byAlias = new Map<string, ResolvablePage>()
  readonly #ids = new Set<string>()

  constructor(pages: readonly ResolvablePage[]) {
    for (const page of pages) {
      this.#byPath.set(page.path, page.id)
      this.#ids.add(page.id)
      addName(this.#byTitle, page.title, page)
      for (const alias of page.aliases ?? []) addName(this.#byAlias, alias, page)
    }
  }

  /** Title first: an alias never takes a link away from the page that has this title. */
  #resolveName(target: string): string | null {
    const key = target.toLowerCase()
    return (this.#byTitle.get(key) ?? this.#byAlias.get(key))?.id ?? null
  }

  /**
   * Löst ein Linkziel aus dem Seitentext zu einer Seiten-Id auf.
   * `sourcePath` ist der `index.md`-Pfad der Quellseite (für relative Links).
   */
  resolve(rawTarget: string, kind: 'wikilink' | 'relative', sourcePath: string): string | null {
    return kind === 'wikilink'
      ? this.#resolveWikilink(rawTarget)
      : this.#resolveRelative(rawTarget, sourcePath)
  }

  #resolveWikilink(rawTarget: string): string | null {
    const target = stripAnchor(rawTarget).trim()
    if (target.length === 0) return null
    // The page id first: the editor stores ids in wikilinks (user guide, "Wikilinks"),
    // and only root-level pages have a path equal to their id. Then path, title, alias.
    if (this.#ids.has(target)) return target
    const cleaned = trimEndChars(target.replace(/^\.?\//, ''), '/')
    const pathKey = cleaned.endsWith('/index.md') || cleaned === 'index.md'
      ? cleaned
      : `${cleaned}/index.md`
    const byPath = this.#byPath.get(pathKey)
    return byPath ?? this.#resolveName(target)
  }

  #resolveRelative(rawTarget: string, sourcePath: string): string | null {
    const target = stripAnchor(rawTarget).trim()
    if (target.length === 0) return null
    const sourceDir = path.posix.dirname(sourcePath)
    const joined = path.posix.normalize(path.posix.join(sourceDir, target))
    // Verlässt der Pfad die Repo-Wurzel, ist er nicht auflösbar.
    if (joined.startsWith('..')) return null
    const normalized = joined.replace(/^\.?\//, '').replace(/^\.$/, '')
    const direct = this.#byPath.get(normalized)
    if (direct) return direct
    const asDir = `${trimEndChars(normalized, '/')}/index.md`
    return this.#byPath.get(asDir) ?? null
  }

  /**
   * Resolves a frontmatter relation to a page id. Relations usually name page
   * ids, sometimes paths, titles or aliases.
   */
  resolveRelation(rawTarget: string): string | null {
    const target = rawTarget.trim()
    if (target.length === 0) return null
    if (this.#ids.has(target)) return target
    const asPath = this.#byPath.get(`${trimEndChars(target, '/')}/index.md`)
    return asPath ?? this.#resolveName(target)
  }

  /**
   * Versucht, eine gebrochene Kante (toPageId = null) mit dem aktuellen
   * Seitenbestand erneut aufzulösen (Webhook-Heilung, Plan Task 4). Kanten
   * persistieren keine Wikilink/relativ-Unterscheidung, daher werden für
   * `link`-Kanten beide Interpretationen versucht. Hierarchie-Kanten
   * speichern als `rawTarget` bereits den exakten Eltern-Pfad.
   */
  healBroken(rawTarget: string, type: 'link' | 'relation' | 'hierarchy', sourcePath: string): string | null {
    if (type === 'relation') return this.resolveRelation(rawTarget)
    if (type === 'hierarchy') return this.#byPath.get(rawTarget) ?? null
    return this.#resolveWikilink(rawTarget) ?? this.#resolveRelative(rawTarget, sourcePath)
  }

  /**
   * Ermittelt die Hierarchie-Elternseite: die Seite im nächstgelegenen
   * Vorfahren-Verzeichnis, das ein `index.md` enthält. Die Wurzelseite
   * (`index.md`) hat keine Elternseite.
   */
  parentOf(sourcePath: string): { id: string; path: string } | null {
    const ownDir = path.posix.dirname(sourcePath)
    if (ownDir === '.' || ownDir === '/' || ownDir === '') return null
    let cur = path.posix.dirname(ownDir)
    for (;;) {
      const candidate = cur === '.' || cur === '' ? 'index.md' : `${cur}/index.md`
      const id = this.#byPath.get(candidate)
      if (id) return { id, path: candidate }
      if (cur === '.' || cur === '') return null
      cur = path.posix.dirname(cur)
    }
  }
}

/**
 * Erkennt, ob ein relatives Linkziel auf einen Anhang im `_media/`-Ordner zeigt
 * (Datei-Verweis, KEIN Seiten-/Wikiziel). Geteilte Definition für Render- UND
 * Index-Pfad (Bugfix Live-Betrieb: die rote „N Verweise … nicht auflösbar"-
 * Notice erschien weiterhin für `_media/`-Anhänge, obwohl `buildResolveLink`
 * sie längst korrekt als `<a>`-Link rendert — Ursache war, dass
 * `replaceEdgesForPage` (`index-space.ts`) beim Kanten-Aufbau den rohen
 * `LinkResolver` OHNE diese `_media/`-Sonderbehandlung nutzte und den Anhang
 * dadurch als Broken-Link-Kante zählte. Beide Stellen nutzen jetzt denselben
 * Helper statt zweier Kopien der Bedingung, die sonst wieder auseinanderlaufen
 * könnten).
 */
export function isMediaLink(target: string): boolean {
  return target.replace(/^\.?\//, '').startsWith('_media/')
}

/**
 * Baut die Media-URL für einen `_media/…`-Pfad (Bild ODER Dokument-Anhang) —
 * absolute URLs/Pfade unverändert, führendes `_media/`-Segment gestrippt,
 * jedes Pfadsegment einzeln URL-encodiert. Geteilte Grundlage für
 * `buildResolveImage` (Bild-`src`) UND den `_media/`-Sonderfall in
 * `buildResolveLink` (Dokument-Anhang-`href`) — beide brauchen exakt dieselbe
 * Pfadregel/Kodierung, sonst driften Bild- und Anhang-URLs auseinander.
 *
 * `ref` (Default `'main'`) steuert, aus welchem Branch die Datei kommt: die
 * Leseansicht-Indexierung (`upsertPage`) rendert gegen `main` und lässt die
 * URL deshalb query-frei; die Review-Diff (`GET /review`) MUSS dagegen die
 * VORGESCHLAGENE Diagramm-/Bild-/Anhang-Version zeigen und rendert daher mit
 * `ref='draft'` → `?ref=draft` an die Media-URL angehängt (Bugfix: sonst lädt
 * die Diff die alte `main`-Fassung einer im Draft geänderten Datei, weil
 * `GET /media/:pageId/*` ohne `ref` auf `main` defaultet, media.ts). Das
 * `?ref=draft`-Gate der Media-Route ist Schreibrecht — der Reviewer hat es.
 */
function buildMediaUrl(pageId: string, src: string, ref: 'main' | 'draft', release?: string): string {
  const clean = src.replace(/^\.?\//, '')
  const withoutMediaPrefix = clean.startsWith('_media/') ? clean.slice('_media/'.length) : clean
  const encoded = withoutMediaPrefix
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  // pageId kodieren (Bug-Fix, Live-Betrieb): Fallback-Ids ohne Frontmatter-
  // `id` haben die Form `path:<space>/<datei>` (Slashes) — unkodiert bindet
  // die Route `/media/:pageId/*` nur den Teil vor dem nächsten `/` als
  // `pageId`. Gleiche Kodierung wie `mediaHref` im Frontend (`apps/web/lib/
  // urls.ts`), sonst driften Server- und Client-Erzeugung auseinander.
  const base = `/media/${encodeURIComponent(pageId)}/${encoded}`
  if (release) return `${base}?release=${encodeURIComponent(release)}`
  return ref === 'draft' ? `${base}?ref=draft` : base
}

/** Images of a frozen release copy (#40) come from its own `_media/` folder. */
export function buildResolveReleaseImage(pageId: string, version: string): NonNullable<RenderOptions['resolveImage']> {
  return (src: string): string => {
    if (src.includes('://') || src.startsWith('/')) return src
    return buildMediaUrl(pageId, src, 'main', version)
  }
}

/**
 * Baut den `resolveLink`-Callback für `renderHtml`/`diffMarkdown`
 * (`RenderOptions['resolveLink']`) aus einem gefüllten `LinkResolver`, dem
 * `index.md`-Pfad der Quellseite, der Space-Id und der Seiten-Id — dieselbe
 * Konstruktion, die `upsertPage` (`index-space.ts`) für die normale
 * Seiten-Renderung nutzt. Geteilt statt dupliziert (Finding 2, Fix-Runde 1:
 * `GET /review` braucht exakt dieselbe Auflösung wie der Indexer, sonst
 * driften beide Pfade auseinander), Reviewer-Auflage aus derselben Runde
 * ("resolveDiffImage-Duplikation" bereits moniert — hier von vornherein
 * geteilt statt kopiert).
 *
 * Bugfix #27 (Live-Betrieb, jeder Wikilink führte im Browser zu 404): der
 * frühere Href `/pages/<tid>` ist keine App-Route — die App liest Seiten unter
 * `/wiki/<space>/<pageId>` (`apps/web/lib/urls.ts#wikiPageHref`, Route
 * `apps/web/app/wiki/[space]/(shell)/[pageId]/page.tsx`). Zusätzlich fehlte die
 * Kodierung: Fallback-Ids ohne Frontmatter-`id` haben die Form
 * `path:<space>/<datei>` (Doppelpunkt + Slashes) — unkodiert im href hätte das
 * mehr als zwei Pfadsegmente ergeben und die dynamische Route nicht getroffen.
 * Format/Kodierung hier bewusst identisch zu `wikiPageHref` (Space UND
 * pageId je einzeln `encodeURIComponent`-kodiert) und zur Segment-Kodierung
 * in `buildResolveImage` — sonst driften Server- und Client-Erzeugung wieder
 * auseinander.
 *
 * Bugfix (Live-Betrieb, Editor-Erweiterung „Datei-Anhänge"): relative Links auf
 * eine Anhang-Datei im `_media/`-Ordner (z. B. `[test-doc.pdf](_media/test-
 * doc.pdf)`) sind KEIN Seiten-Ziel — der Seiten-Resolver (`LinkResolver
 * #resolveRelative`, sucht ausschließlich in `#byPath`) kannte diesen Fall
 * nicht und lieferte immer `null`, wodurch die Leseansicht jeden Dokument-
 * Anhang-Link als `broken-link`-Span rendert, obwohl Upload/Auslieferung
 * (`GET /media/:pageId/*`) korrekt funktionieren. Fix: `_media/`-Ziele werden
 * VOR dem Seiten-Resolver erkannt und wie `buildResolveImage` auf die
 * Media-URL umgeschrieben (exakt dieselbe Pfadregel/Kodierung/`ref`-
 * Behandlung, `buildMediaUrl`) — echte Seiten-Wikilinks/relative Links bleiben
 * unverändert über `LinkResolver` aufgelöst.
 */
export function buildResolveLink(
  resolver: LinkResolver,
  sourcePath: string,
  space: string,
  pageId: string,
  ref: 'main' | 'draft' = 'main',
): RenderOptions['resolveLink'] {
  return (rawTarget, kind) => {
    if (kind === 'relative' && isMediaLink(rawTarget)) {
      const target = rawTarget.replace(/^\.?\//, '')
      return { href: buildMediaUrl(pageId, target, ref) }
    }
    const tid = resolver.resolve(rawTarget, kind, sourcePath)
    if (!tid) return null
    return { href: `/wiki/${encodeURIComponent(space)}/${encodeURIComponent(tid)}${headingHash(rawTarget)}` }
  }
}

/** The `#slug` part of a page link (#163): the fragment after the first `#`,
 *  URL-decoded and slugified with the renderer's heading-id rule, so
 *  `[[p-x#Some Heading]]` and `[[p-x#some-heading]]` land on the same id.
 *  No fragment or an empty one → no hash. */
function headingHash(rawTarget: string): string {
  const hash = rawTarget.indexOf('#')
  if (hash === -1) return ''
  const fragment = rawTarget.slice(hash + 1)
  let decoded = fragment
  try {
    decoded = decodeURIComponent(fragment)
  } catch {
    // Malformed percent-encoding: slugify the raw fragment instead.
  }
  const slug = slugify(decoded)
  return slug.length === 0 ? '' : `#${slug}`
}

/**
 * Baut den `resolveImage`-Callback (`RenderOptions['resolveImage']`) für eine
 * Seiten-Id — dieselbe Pfadregel wie `upsertPage`s Bild-Resolver (absolute
 * URLs/Pfade unverändert, führendes `_media/`-Segment gestrippt, jedes
 * Pfadsegment einzeln URL-encodiert), hier geteilt zwischen Indexer und
 * Workflow-Routen (`GET /review`) statt als zweite Kopie gepflegt.
 *
 * `ref` (Default `'main'`) siehe `buildMediaUrl`.
 */
export function buildResolveImage(
  pageId: string,
  ref: 'main' | 'draft' = 'main',
): NonNullable<RenderOptions['resolveImage']> {
  return (src: string): string => {
    if (src.includes('://') || src.startsWith('/')) return src
    return buildMediaUrl(pageId, src, ref)
  }
}
