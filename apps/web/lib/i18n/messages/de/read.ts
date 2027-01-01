/**
 * Namespace „read" — Leseansicht einer Wiki-Seite (Phase 3): Toolbar/Subbar/
 * Notices in `components/page-view.tsx`, rechte Info-Leiste `components/rail.tsx`,
 * YouTube-Embed-Titel `components/page-body.tsx` sowie die Fehlerkarte in
 * `app/wiki/[space]/(shell)/[pageId]/page.tsx`. Der gerenderte Markdown-
 * SEITENINHALT selbst (`data.html`) ist NICHT Teil dieses Namespace — nur das
 * UI-Chrome drumherum.
 *
 * Plural-Konvention (siehe `lib/i18n/format.ts`): `brokenLinks` existiert NUR
 * als `brokenLinks_one`/`brokenLinks_other`-Paar.
 */
export const read = {
  breadcrumbAriaLabel: 'Brotkrumen',
  // Kolumnentitel (Erscheinungsbild 2026, Etappe 3): Brotkrumenpfad +
  // Positionsanzeige, s. `components/reading-position.tsx`. `total` zählt die
  // Abschnitte der GANZEN Seite (Serverdaten), nicht die gerade gerenderten.
  runhead: {
    position: 'Abschnitt {current} von {total}',
  },
  status: {
    review: 'In Review',
    draft: 'Entwurf',
    archived: 'Archiviert',
    released: 'Released',
  },
  // Security classifications (`components/page-view.tsx`, editor metadata panel).
  classification: {
    label: 'Klassifizierung',
    public: 'Öffentlich',
    internal: 'Intern',
    confidential: 'Vertraulich',
    'strictly-confidential': 'Streng vertraulich',
    spaceDefault: 'Space-Vorgabe ({value})',
    banner: 'Streng vertraulich — nicht weitergeben.',
    hint: 'Klassifizierung dieser Seite',
  },
  edit: 'Bearbeiten',
  subbar: {
    updated: 'Aktualisiert',
    space: 'Space',
    // Seitenversionierung Etappe 1 (Task 8): Version + „geändert seit"-
    // Hinweis, wenn seit der letzten Freigabe direkt (an der Freigabe
    // vorbei) committet wurde — nur sichtbar, wenn der Space versioniert
    // ist UND eine Version bekannt ist (s. `components/page-view.tsx`).
    version: 'Version {version}',
    changedSince: 'geändert seit {version}',
    changedSinceHint: 'Diese Seite wurde nach der letzten Freigabe direkt bearbeitet.',
    versionsLink: 'Alle Versionen dieser Seite',
  },
  // Seitenversionierung Etappe 2: Versionsliste und Versionsdiff
  // (`app/wiki/[space]/(shell)/[pageId]/versions/page.tsx`).
  // Release-Archiv (#40): festgeschriebene Fassung, `releases/[version]/page.tsx`.
  releases: {
    crumb: 'Release {version}',
    banner: 'Release {version} vom {date} — festgeschriebene Fassung.',
    toCurrent: 'Aktuelle Fassung ({version}) →',
    toPage: 'Zur Seite →',
    tampered: 'Diese Fassung wurde nach der Festschreibung im Repository verändert.',
    allVersions: 'Alle Versionen dieser Seite',
    loadError: 'Das Release konnte nicht geladen werden — der Server ist nicht erreichbar.',
    marker: 'Release',
    open: 'Festgeschriebene Fassung öffnen',
    subbarLink: 'Release {version}',
  },
  versions: {
    heading: 'Versionen',
    empty: 'Diese Seite hat noch keine freigegebene Version.',
    unversioned: 'Dieser Space führt keine Versionen.',
    current: 'aktuell',
    initial: 'Ausgangsstand',
    by: 'von {author}',
    compare: 'Mit heute vergleichen',
    diffHeading: 'Änderungen seit Version {from}',
    diffTo: 'bis Version {to}',
    diffToday: 'bis heute',
    noChanges: 'Seit Version {from} hat sich am Inhalt nichts geändert.',
    gone: 'Der Stand von Version {version} ist nicht mehr verfügbar — die Git-Historie wurde umgeschrieben oder die Seite seither verschoben.',
    unknownVersion: 'Version {version} ist für diese Seite nicht bekannt.',
    loadError: 'Die Versionen konnten nicht geladen werden — der Server ist nicht erreichbar.',
    backToPage: 'Zur Seite',
    railHeading: 'Alle Versionen',
    railAriaLabel: 'Versionen',
  },
  loadError: 'Die Seite konnte nicht geladen werden — der Server ist nicht erreichbar.',
  retry: 'Erneut versuchen',
  notices: {
    draftInReview: 'Es existiert ein Entwurf dieser Seite — er ist im Review.',
    draftPending: 'Es existiert ein Entwurf dieser Seite — noch nicht freigegeben.',
    deletionInReview: 'Löschung wartet auf Review — die Seite und ihre Unterseiten verschwinden mit der Freigabe.',
    viewDraft: 'Entwurf ansehen →',
    viewReview: 'Review ansehen →',
    lockedBySuffix: 'bearbeitet gerade den Entwurf.',
    parseErrorTitle: 'Diese Seite enthält Verarbeitungsfehler',
    frontmatterTitle: 'Hinweise zum Seitenkopf (Frontmatter)',
    frontmatterFallback: 'Der Inhalt wird angezeigt, konnte aber nicht vollständig verarbeitet werden.',
    brokenLinks_one: 'Ein Verweis auf dieser Seite ist nicht auflösbar',
    brokenLinks_other: '{count} Verweise auf dieser Seite sind nicht auflösbar',
  },
  // Title text of a link to a page that does not exist yet (`components/page-body.tsx`).
  missingPage: {
    create: 'Noch nicht angelegt – Seite anlegen',
    hint: 'Noch nicht angelegt',
  },
  rail: {
    ariaLabel: 'Seiteninformationen',
    toc: 'Inhaltsverzeichnis',
    // Outline across the subpages (`components/document-outline.tsx`, f451#174).
    document: 'Dokument',
    documentTruncated: 'Nur die ersten {count} Seiten werden angezeigt.',
    tags: 'Tags',
    metadata: 'Metadaten',
    status: 'Status',
    space: 'Space',
    updated: 'Aktualisiert',
    relatedPages: 'Verknüpfte Seiten',
    // Phone list in place of the mini graph (`components/linked-pages.tsx`, f451#1).
    linksTo: 'Verweist auf',
    // Backlinks section with excerpts (`components/backlinks.tsx`, f451#97).
    backlinks: 'Verlinkt von',
  },
  // Unlinked mentions section (`components/unlinked-mentions.tsx`, f451#99).
  mentions: {
    title: 'Unverlinkte Erwähnungen',
    show: 'Unverlinkte Erwähnungen anzeigen',
    loading: 'Wird gesucht …',
    empty: 'Keine unverlinkten Erwähnungen',
    loadError: 'Die Erwähnungen konnten nicht geladen werden.',
    count_one: '{count} unverlinkte Erwähnung',
    count_other: '{count} unverlinkte Erwähnungen',
    link: 'Verlinken',
    linkLabel: 'Erwähnung in „{title}“ verlinken',
    linking: 'Wird verlinkt …',
    viewReview: 'Prüfung ansehen →',
    errors: {
      draftPending: 'Diese Seite hat einen offenen Entwurf, deshalb wurde nichts verlinkt.',
      noMention: 'Auf dieser Seite gibt es keine Stelle, die sich verlinken lässt.',
      forbidden: 'Du darfst diese Seite nicht ändern.',
      linkFailed: 'Der Verweis konnte nicht angelegt werden.',
    },
  },
  // Phone stand-in for the graph view (`components/graph/graph-phone-list.tsx`, f451#1).
  graph: {
    phoneHint: 'Die Graph-Ansicht gibt es auf Tablet und Computer.',
    backToSpace: 'Zurück zum Space',
    connections_one: '{count} Verknüpfung',
    connections_other: '{count} Verknüpfungen',
  },
  relations: {
    depends_on: 'Hängt ab von',
    supersedes: 'Ersetzt',
    superseded_by: 'Ersetzt durch',
    related: 'Verwandt',
    parent: 'Übergeordnet',
    child: 'Untergeordnet',
    references: 'Verweist auf',
  },
  youtubeTitle: 'YouTube-Video',
  // Beschriftungen für serverseitig gerendertes Seiten-HTML (Issue #9): Markdown
  // speichert diese Callout-/Embed-Titel sprachneutral (leeres <p>/<span> in
  // packages/markdown/src/alerts.ts bzw. render.ts) — der Text folgt der
  // UI-Sprache, nicht der Seitensprache, und wird per CSS Custom Property
  // eingeblendet (s. `apps/web/app/layout.tsx`, `app/styles/61-lese.css`/
  // `62-editor.css`, `::before { content: var(--label-…) }`).
  alerts: {
    note: 'Hinweis',
    tip: 'Tipp',
    important: 'Wichtig',
    warning: 'Warnung',
    caution: 'Achtung',
  },
  youtube: {
    play: 'Video abspielen (YouTube)',
  },
  // Title of the GFM end list (empty `p.footnotes-title`, filled via
  // `--label-footnotes`, f451#63).
  footnotes: {
    title: 'Fußnoten',
  },
  // Vollbild für Bilder und Diagramme bei Fingerbedienung (#67).
  lightbox: {
    ariaLabel: 'Bild im Vollbild',
    close: 'Schließen',
    original: 'Originalgröße',
    fit: 'Einpassen',
    hint: 'Mit zwei Fingern zoomen, zum Verschieben wischen.',
  },
} as const
