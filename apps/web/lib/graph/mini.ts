import { neighbourIds } from './model.js'
import type { GraphData } from './types.js'

/** Depths the mini graph offers. */
export type MiniDepth = 1 | 2

/** Neighbours shown at depth 1. */
const MAX_NEIGHBOURS = 12
/** Nodes shown at depth 2, the page itself included. */
const MAX_NODES = 30

export interface MiniGraphModel extends GraphData {
  /** Pages within the depth that are left out. */
  more: number
}

/**
 * The part of a neighbourhood the mini graph draws: the best connected pages
 * first, ties by title. Depth 2 starts from the same neighbours as depth 1 and
 * fills up with pages linked to one of them, so nothing floats unconnected.
 * Edges between two pages of the same distance are left out: in the narrow rail
 * they only tangle what the graph is about. `null` without any neighbour.
 */
export function miniGraphModel(graph: GraphData, centerId: string, depth: MiniDepth): MiniGraphModel | null {
  const pages = new Map(graph.nodes.map((n) => [n.id, n]))
  const neighbours = neighbourIds(graph.edges.filter((e) => pages.has(e.from) && pages.has(e.to)))
  const direct = neighbours.get(centerId)
  if (!pages.has(centerId) || !direct) return null

  const degree = (id: string) => neighbours.get(id)?.size ?? 0
  const ranked = [...pages.keys()].sort(
    (a, b) => degree(b) - degree(a) || pages.get(a)!.title.localeCompare(pages.get(b)!.title),
  )
  const kept = new Set([centerId, ...ranked.filter((id) => direct.has(id)).slice(0, MAX_NEIGHBOURS)])
  let reachable = direct.size
  if (depth === 2) {
    const within = new Set(direct)
    for (const id of direct) for (const other of neighbours.get(id)!) within.add(other)
    within.delete(centerId)
    reachable = within.size
    const linkedToKept = (id: string) => [...neighbours.get(id)!].some((other) => direct.has(other) && kept.has(other))
    while (kept.size < MAX_NODES) {
      const next = ranked.find((id) => within.has(id) && !kept.has(id) && linkedToKept(id))
      if (next === undefined) break
      kept.add(next)
    }
  }
  const distance = (id: string) => (id === centerId ? 0 : direct.has(id) ? 1 : 2)
  return {
    nodes: graph.nodes.filter((n) => kept.has(n.id)),
    edges: graph.edges.filter((e) => kept.has(e.from) && kept.has(e.to) && distance(e.from) !== distance(e.to)),
    more: reachable - (kept.size - 1),
  }
}
