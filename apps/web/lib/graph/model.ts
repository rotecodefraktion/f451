import type { GraphData, GraphEdge, GraphEdgeType, GraphFolder, GraphNode, GraphNodeStatus } from './types.js'

/** What the node colours stand for. The shape always shows the status. */
export type ColorBy = 'folder' | 'tag' | 'status'

/** Order of the statuses in the legends. */
export const STATUSES: readonly GraphNodeStatus[] = ['released', 'review', 'working', 'archived']

/** Category colours available: `--graph-1` to `--graph-6`. */
const SLOTS = 6

// Fixed collation: the slots must not depend on the locale of the server or
// the browser, else a folder would change its colour between the two.
const collator = new Intl.Collator('en')

function byTitle(a: GraphFolder, b: GraphFolder): number {
  return collator.compare(a.title, b.title) || collator.compare(a.key, b.key)
}

/** The largest groups that get a colour, ordered by title. The position in the
 *  result is the colour slot. */
export function pickSlots(groups: readonly GraphFolder[]): GraphFolder[] {
  return [...groups]
    .sort((a, b) => b.count - a.count || byTitle(a, b))
    .slice(0, SLOTS)
    .sort(byTitle)
}

/** Tags of the nodes with their number of pages, in the shape of the folders. */
function tagGroups(nodes: readonly GraphNode[]): GraphFolder[] {
  const counts = new Map<string, number>()
  for (const node of nodes) for (const tag of node.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts].map(([tag, count]) => ({ key: tag, title: tag, count }))
}

/** A row of the colour legend. `name` is the folder title or the tag; the rows
 *  `other`, `none` and `status` are named by the interface. */
export interface LegendRow {
  key: string
  kind: 'slot' | 'other' | 'none' | 'status'
  name: string
  color: string
  count: number
}

export interface Grouping {
  keyOf: (node: GraphNode) => string
  colorOf: (node: GraphNode) => string
  /** Rows with at least one node. */
  rows: LegendRow[]
}

const NEUTRAL = 'var(--graph-none)'

/** Without any folder group a colour by folder would show a single grey. */
export function defaultColorBy(folders: readonly GraphFolder[]): ColorBy {
  return folders.length > 0 ? 'folder' : 'status'
}

/**
 * Colours and legend for `nodes`. `folders` always covers the whole space, so
 * the folder colours are the same in the large and in the mini graph.
 */
export function groupNodes(by: ColorBy, nodes: readonly GraphNode[], folders: readonly GraphFolder[]): Grouping {
  let keyOf: Grouping['keyOf']
  let rows: LegendRow[]
  if (by === 'status') {
    keyOf = (node) => node.status
    rows = STATUSES.map((s) => ({ key: s, kind: 'status', name: s, color: `var(--color-status-${s})`, count: 0 }))
  } else {
    const slots = pickSlots(by === 'folder' ? folders : tagGroups(nodes))
    // The prefix keeps a folder or tag called "other" apart from the rest row.
    const slotKeys = new Map(slots.map((s) => [s.key, `slot:${s.key}`]))
    const groups = new Set(folders.map((f) => f.key))
    keyOf =
      by === 'folder'
        ? (node) => {
            const folder = node.path.split('/', 1)[0]!
            return groups.has(folder) ? (slotKeys.get(folder) ?? 'other') : 'none'
          }
        : (node) => {
            const tag = node.tags.find((t) => slotKeys.has(t))
            if (tag !== undefined) return slotKeys.get(tag)!
            return node.tags.length > 0 ? 'other' : 'none'
          }
    rows = [
      ...slots.map((s, i): LegendRow => ({ key: `slot:${s.key}`, kind: 'slot', name: s.title, color: `var(--graph-${i + 1})`, count: 0 })),
      { key: 'other', kind: 'other', name: '', color: NEUTRAL, count: 0 },
      { key: 'none', kind: 'none', name: '', color: NEUTRAL, count: 0 },
    ]
  }
  const byKey = new Map(rows.map((r) => [r.key, r]))
  for (const node of nodes) byKey.get(keyOf(node))!.count++
  return {
    keyOf,
    colorOf: (node) => byKey.get(keyOf(node))?.color ?? NEUTRAL,
    rows: rows.filter((r) => r.count > 0),
  }
}

/** Distinct neighbours per page, in both directions, without the page itself.
 *  Pages without an edge are missing. */
export function neighbourIds(edges: readonly GraphEdge[]): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>()
  const add = (from: string, to: string) => {
    const set = result.get(from)
    if (set) set.add(to)
    else result.set(from, new Set([to]))
  }
  for (const { from, to } of edges) {
    if (from === to) continue
    add(from, to)
    add(to, from)
  }
  return result
}

/** Pages at most `depth` steps from `centerId`, the centre included. */
export function pagesAround(
  neighbours: ReadonlyMap<string, ReadonlySet<string>>,
  centerId: string,
  depth: number,
): Set<string> {
  const reached = new Set([centerId])
  let ring = [centerId]
  for (let step = 0; step < depth && ring.length > 0; step++) {
    const next: string[] = []
    for (const id of ring) {
      for (const other of neighbours.get(id) ?? []) {
        if (reached.has(other)) continue
        reached.add(other)
        next.push(other)
      }
    }
    ring = next
  }
  return reached
}

export interface GraphFilter {
  /** Legend rows switched off, as keys of `keyOf`. */
  off: ReadonlySet<string>
  keyOf: (node: GraphNode) => string
  hiddenTypes: ReadonlySet<GraphEdgeType>
  /** Show pages without a connection of a visible type. */
  orphans: boolean
  /** Only the neighbourhood of this page; `null` shows everything. */
  center: string | null
  depth: number
}

/** The part of the graph the filters leave over. */
export function filterGraph(graph: GraphData, filter: GraphFilter): GraphData {
  const edges = graph.edges.filter((e) => e.from !== e.to && !filter.hiddenTypes.has(e.type))
  const neighbours = neighbourIds(edges)
  const around = filter.center === null ? null : pagesAround(neighbours, filter.center, filter.depth)
  const nodes = graph.nodes.filter(
    (n) =>
      n.id === filter.center ||
      (!filter.off.has(filter.keyOf(n)) && (filter.orphans || neighbours.has(n.id)) && (around === null || around.has(n.id))),
  )
  const ids = new Set(nodes.map((n) => n.id))
  return { nodes, edges: edges.filter((e) => ids.has(e.from) && ids.has(e.to)) }
}

/** Shortens a title for the label at a node. The full title stays in the
 *  accessible name and in the detail card. */
export function truncateLabel(title: string, max = 26): string {
  if (title.length <= max) return title
  return `${title.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}
