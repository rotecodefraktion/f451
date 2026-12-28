/**
 * Namespace "graph": the graph view of a space
 * (`components/graph/graph-view.tsx`) and the mini graph in the info rail
 * (`components/mini-graph.tsx`). Page titles, folder titles and tags are
 * content and stay untranslated. Status names come from `read.status`, so the
 * graph and the reading view never call a status by two names.
 */
export const graph = {
  backToPages: 'Zur Seitenliste',
  canvasAriaLabel: 'Wissensgraph des Space {name}',
  searchLabel: 'Seite im Graph finden',
  searchPlaceholder: 'Seite im Graph finden …',
  pages_one: '{count} Seite',
  pages_other: '{count} Seiten',
  panel: 'Ansicht',
  colorBy: {
    heading: 'Farbe nach',
    folder: 'Ordner',
    tag: 'Tags',
    status: 'Status',
  },
  legend: {
    other: 'Andere',
    topLevel: 'Oberste Ebene',
    untagged: 'Ohne Tags',
    shapes: 'Form zeigt den Status',
  },
  show: {
    heading: 'Anzeigen',
    hierarchy: 'Hierarchie',
    link: 'Links',
    relation: 'Relationen (gestrichelt)',
    orphans: 'Seiten ohne Verknüpfung',
  },
  neighbourhood: {
    heading: 'Umgebung',
    only: 'Nur Umgebung der Auswahl',
    depth: 'Tiefe',
    hint: 'Erst eine Seite im Graph auswählen.',
  },
  zoom: {
    in: 'Vergrößern',
    out: 'Verkleinern',
    fit: 'Alles zeigen',
  },
  card: {
    ariaLabel: 'Details zur Seite {title}',
    close: 'Schließen',
    edgeTypes_one: '{count} Kantentyp',
    edgeTypes_other: '{count} Kantentypen',
    updated: 'aktualisiert {date}',
    open: 'Seite öffnen',
    showNeighbourhood: 'Umgebung zeigen',
    showAll: 'Ganzen Graph zeigen',
  },
  mini: {
    ariaLabel: 'Mini-Graph verknüpfter Seiten',
    depth: 'Tiefe',
    more: '+{count} weitere',
    open: 'Im großen Graph öffnen',
    failed: 'Tiefe 2 konnte nicht geladen werden.',
  },
} as const
