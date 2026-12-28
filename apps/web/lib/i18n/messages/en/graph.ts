/** English counterpart of `messages/de/graph.ts` (same structure, see the
 *  comment there). */
import type { Messages } from '../../types.js'

export const graph: Messages['graph'] = {
  backToPages: 'Back to the pages',
  canvasAriaLabel: 'Knowledge graph of space {name}',
  searchLabel: 'Find a page in the graph',
  searchPlaceholder: 'Find a page in the graph …',
  pages_one: '{count} page',
  pages_other: '{count} pages',
  panel: 'View',
  colorBy: {
    heading: 'Colour by',
    folder: 'Folder',
    tag: 'Tags',
    status: 'Status',
  },
  legend: {
    other: 'Other',
    topLevel: 'Top level',
    untagged: 'No tags',
    shapes: 'The shape shows the status',
  },
  show: {
    heading: 'Show',
    hierarchy: 'Hierarchy',
    link: 'Links',
    relation: 'Relations (dashed)',
    orphans: 'Pages without connections',
  },
  neighbourhood: {
    heading: 'Neighbourhood',
    only: 'Only around the selection',
    depth: 'Depth',
    hint: 'Select a page in the graph first.',
  },
  zoom: {
    in: 'Zoom in',
    out: 'Zoom out',
    fit: 'Show everything',
  },
  card: {
    ariaLabel: 'Details of the page {title}',
    close: 'Close',
    edgeTypes_one: '{count} edge type',
    edgeTypes_other: '{count} edge types',
    updated: 'updated {date}',
    open: 'Open page',
    showNeighbourhood: 'Show neighbourhood',
    showAll: 'Show the whole graph',
  },
  mini: {
    ariaLabel: 'Mini graph of linked pages',
    depth: 'Depth',
    more: '+{count} more',
    open: 'Open in the full graph',
    failed: 'Depth 2 could not be loaded.',
  },
}
