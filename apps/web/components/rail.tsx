import type { MetadataSchema } from '@f451/markdown'
import Link from 'next/link'
import { Fragment } from 'react'
import type { Backlink } from '../lib/backlinks'
import { linkedPages } from '../lib/graph/linked'
import { miniGraphModel } from '../lib/graph/mini'
import type { GraphResponse } from '../lib/graph/types'
import { getT } from '../lib/i18n/server.js'
import { buildMetadataView } from '../lib/metadata-view'
import { relationLabel } from '../lib/page-view'
import type { Outline } from '../lib/outline'
import { wikiTagsHref } from '../lib/urls'
import { Backlinks } from './backlinks'
import { DocumentOutline } from './document-outline'
import { LinkedPages } from './linked-pages'
import { MiniGraph } from './mini-graph'
import type { PageHeading } from './page-view'
import { UnlinkedMentions } from './unlinked-mentions'

export interface RailProps {
  /** Überschriften der Seite (für das Inhaltsverzeichnis). */
  headings: PageHeading[]
  tags: string[]
  relations: Record<string, string[]>
  /** Space-Id (Metadaten-Zeile). */
  space: string
  /** Status-Label „Released"/„Archiviert"/„Entwurf"/„In Review" (redundant zum
   *  Chip in der Toolbar — Aufrufer baut es über `lib/page-view.ts#pageStatusLabel`,
   *  damit beide Anzeigen nie widersprechen, Phase 2d Task 6). Dies ist der
   *  fest verdrahtete WORKFLOW-Status, unabhängig von einem evtl.
   *  schema-eigenen `status`-Feld (s. `metadataSchema`/`metadata` unten) —
   *  beide werden nebeneinander mit ihrem jeweils eigenen Label gerendert,
   *  nie zusammengeführt (s. Kommentar bei `metadataEntries` unten). */
  status: string
  /** Bereits formatiertes, lokalisiertes Aktualisierungsdatum. */
  updatedAtLabel: string
  /** Neighbourhood of the page (`GET /api/pages/:id/graph?depth=1`) for the
   *  mini graph "Linked pages". `null` when the request failed: the reading
   *  view never breaks for it, the mini graph just drops out. */
  miniGraph: GraphResponse | null
  /** Id der aktuellen Seite (Zentrum des Mini-Graphen). */
  pageId: string
  /** Metadaten-Schema des Space (`GET /api/spaces/:space/metadata-schema`,
   *  Metadaten-Feature M2). `null`, wenn der Schema-Request fehlgeschlagen ist
   *  oder kein Schema konfiguriert ist — Fail-Soft wie `miniGraph`: die Rail
   *  zeigt dann einfach keinen zusätzlichen Metadaten-Block (keine Regression
   *  zum Verhalten vor M2). */
  metadataSchema: MetadataSchema | null
  /** Rohe Frontmatter-Metadaten-Werte der Seite (`GET /api/pages/:id`, Feld
   *  `metadata`). Formatierung/Filterung übernimmt
   *  `lib/metadata-view.ts#buildMetadataView`. */
  metadata: Record<string, unknown>
  /** Pages linking to this one, with excerpts (`GET /api/pages/:id/backlinks`,
   *  f451#97). `null` when the request failed — fail-soft like `miniGraph`:
   *  the reading view never breaks for it, the backlinks section just drops
   *  out. Also covers the phone, whose linked-pages list shows outgoing links
   *  only. */
  backlinks: Backlink[] | null
  /** The document around this page (`GET /api/pages/:id/outline`, f451#174).
   *  `null` when the request failed or the view has none — fail-soft like
   *  `backlinks`. */
  outline: Outline | null
}

/**
 * Rechte Info-Leiste der Leseansicht (`.rail`, abgenommenes Mockup): gestapelte
 * `.card.rp`-Sektionen für Inhaltsverzeichnis (Sprung-Anker `#slug`, nach
 * `depth` eingerückt), Tags, Metadaten und Relationen (nach Typ gruppiert).
 * Reine Server Component. Wird ab 1160px per CSS ausgeblendet.
 *
 * Die h1-Ebene (Seitentitel) bleibt im Inhaltsverzeichnis außen vor — sie ist
 * bereits als Titel/Breadcrumb sichtbar; das TOC listet die Gliederung ab h2.
 */
export async function Rail({
  headings,
  tags,
  relations,
  space,
  status,
  updatedAtLabel,
  miniGraph,
  pageId,
  metadataSchema,
  metadata,
  backlinks,
  outline,
}: RailProps) {
  const { t, locale } = await getT()
  const tocEntries = headings.filter((h) => h.depth >= 2)
  const relationGroups = Object.entries(relations).filter(([, targets]) => targets.length > 0)
  const mini = miniGraph ? miniGraphModel(miniGraph, pageId, 1) : null
  // The phone shows these as a list instead of the mini graph (f451#1).
  const linked = miniGraph ? linkedPages(miniGraph, pageId) : null
  const hasLinked = linked !== null && linked.linksTo.length > 0
  // Schema-getriebene Zusatzfelder (Metadaten-Feature M2) — unabhängig vom
  // festen Workflow-`status` oben; ein Schema-Feld mit `key: 'status'`
  // erscheint hier als GEWÖHNLICHER, eigenständiger Eintrag mit seinem
  // eigenen Label (s. `metadata-view.ts#buildMetadataView`-Kommentar).
  const metadataEntries = buildMetadataView(metadataSchema, metadata, locale)

  return (
    // `id="pane-rail"` ist das Ziel des `aria-controls` am rechten
    // Daumenregister (`app/pane-edges.tsx`) — der Schalter, der diese Leiste
    // ein- und ausklappt.
    <aside className="rail" id="pane-rail" aria-label={t('read.rail.ariaLabel')}>
      {tocEntries.length > 0 ? (
        // `rp-toc`: the phone bar shows this section and the document outline
        // below as "Outline", all others as "Info" (`app/phone-bar.tsx`).
        <section className="rp rp-toc">
          <h4>{t('read.rail.toc')}</h4>
          <ul className="toc">
            {tocEntries.map((h) => (
              // `data-sub` marks entries below the top level: they take no
              // chapter number under `toc-style: numbered-progress` (60-chrome-leiste.css).
              <li key={h.slug} data-sub={h.depth > 2 ? '' : undefined}>
                <a
                  href={`#${h.slug}`}
                  style={{
                    paddingLeft: `calc(var(--space-3) + ${h.depth - 2} * var(--space-4))`,
                  }}
                >
                  {h.text}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {outline ? <DocumentOutline outline={outline} space={space} pageId={pageId} /> : null}

      {tags.length > 0 ? (
        <section className="rp">
          <h4>{t('read.rail.tags')}</h4>
          <div className="tags">
            {tags.map((tag) => (
              <Link className="tag" key={tag} href={wikiTagsHref(space, tag)}>
                <span className="h">#</span>
                {tag}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="rp">
        <h4>{t('read.rail.metadata')}</h4>
        <dl className="meta">
          <dt>{t('read.rail.status')}</dt>
          <dd>{status}</dd>
          <dt>{t('read.rail.space')}</dt>
          <dd>{space}</dd>
          <dt>{t('read.rail.updated')}</dt>
          <dd>{updatedAtLabel}</dd>
          {metadataEntries.map((entry) => (
            <Fragment key={entry.key}>
              <dt>{entry.label}</dt>
              <dd>
                {entry.kind === 'chips' ? (
                  <div className="tags">
                    {entry.values.map((value) => (
                      <span className="tag" key={value}>
                        {value}
                      </span>
                    ))}
                  </div>
                ) : (
                  entry.value
                )}
              </dd>
            </Fragment>
          ))}
        </dl>
      </section>

      {mini !== null || relationGroups.length > 0 || hasLinked ? (
        <section className="rp">
          {miniGraph && mini ? (
            <MiniGraph key={pageId} model={mini} folders={miniGraph.folders} pageId={pageId} space={space} />
          ) : (
            <h4>{t('read.rail.relatedPages')}</h4>
          )}
          {linked && hasLinked ? <LinkedPages groups={linked} space={space} /> : null}
          {relationGroups.map(([type, targets]) => (
            <div className="rel-group" key={type}>
              <div className="rel-type">{relationLabel(t, type)}</div>
              <ul className="rel-list">
                {targets.map((target) => (
                  <li key={target}>{target}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : null}

      {backlinks ? <Backlinks backlinks={backlinks} space={space} /> : null}
      <UnlinkedMentions key={pageId} pageId={pageId} space={space} />
    </aside>
  )
}
