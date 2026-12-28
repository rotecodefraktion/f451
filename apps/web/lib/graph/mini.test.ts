import { describe, expect, it } from 'vitest'
import { miniGraphModel } from './mini.js'
import type { GraphData, GraphEdge } from './types.js'

const node = (id: string) => ({
  id, title: id, path: `${id}/index.md`, status: 'released' as const, tags: [], updatedAt: '2026-07-12T00:00:00.000Z',
})
const edge = (from: string, to: string): GraphEdge => ({ from, to, type: 'link', label: '' })

/** Centre `c` with `direct` neighbours, each with `outer` further pages. */
function fix(direct: number, outer = 0): GraphData {
  const nodes = [node('c')]
  const edges: GraphEdge[] = []
  for (let i = 0; i < direct; i++) {
    nodes.push(node(`n${i}`))
    edges.push(edge('c', `n${i}`))
    for (let j = 0; j < outer; j++) {
      nodes.push(node(`n${i}-${j}`))
      edges.push(edge(`n${i}`, `n${i}-${j}`))
    }
  }
  return { nodes, edges }
}

describe('miniGraphModel', () => {
  it('no neighbour, only a self-link or an unknown centre: null', () => {
    expect(miniGraphModel(fix(0), 'c', 1)).toBeNull()
    expect(miniGraphModel({ nodes: [node('c')], edges: [edge('c', 'c')] }, 'c', 1)).toBeNull()
    expect(miniGraphModel(fix(2), 'nope', 1)).toBeNull()
  })

  it('shows all neighbours of a small neighbourhood', () => {
    const model = miniGraphModel(fix(3), 'c', 1)!
    expect(model.nodes).toHaveLength(4)
    expect(model.edges).toHaveLength(3)
    expect(model.more).toBe(0)
  })

  it('depth 1: 12 neighbours at most, best connected first', () => {
    const graph = fix(15)
    graph.edges.push(edge('n14', 'n13'))
    const model = miniGraphModel(graph, 'c', 1)!
    const ids = model.nodes.map((n) => n.id)
    expect(ids).toHaveLength(13)
    expect(ids).toEqual(expect.arrayContaining(['c', 'n13', 'n14']))
    expect(model.more).toBe(3)
  })

  it('leaves out edges between pages of the same distance', () => {
    const graph = fix(2, 1)
    graph.edges.push(edge('n0', 'n1'), edge('n0-0', 'n1-0'))
    expect(miniGraphModel(graph, 'c', 1)!.edges).toHaveLength(2)
    expect(miniGraphModel(graph, 'c', 2)!.edges).toHaveLength(4)
  })

  it('depth 2: 30 nodes at most, every one connected to the rest', () => {
    const model = miniGraphModel(fix(15, 4), 'c', 2)!
    expect(model.nodes).toHaveLength(30)
    expect(model.more).toBe(15 + 15 * 4 - 29)
    const linked = new Set(model.edges.flatMap((e) => [e.from, e.to]))
    expect(model.nodes.every((n) => linked.has(n.id))).toBe(true)
  })

  it('depth 2 reaches the neighbours of the neighbours, not further', () => {
    const graph = fix(1, 1)
    graph.nodes.push(node('far'))
    graph.edges.push(edge('n0-0', 'far'))
    expect(miniGraphModel(graph, 'c', 2)!.nodes.map((n) => n.id)).toEqual(['c', 'n0', 'n0-0'])
  })
})
