import { describe, expect, it } from 'vitest'
import { defaultColorBy, filterGraph, groupNodes, neighbourIds, pagesAround, pickSlots, truncateLabel, type GraphFilter } from './model.js'
import type { GraphData, GraphEdge, GraphEdgeType, GraphNode } from './types.js'

const node = (path: string, over: Partial<GraphNode> = {}): GraphNode => ({
  id: path, title: path, path: `${path}/index.md`, status: 'released', tags: [], updatedAt: '2026-07-12T00:00:00.000Z', ...over,
})
const edge = (from: string, to: string, type: GraphEdgeType = 'link'): GraphEdge => ({ from, to, type, label: '' })
const folder = (key: string, count: number, title = key) => ({ key, title, count })

describe('pickSlots', () => {
  it('takes the six largest groups and orders them by title', () => {
    const groups = [folder('g', 2), folder('f', 9), folder('e', 8), folder('d', 7), folder('c', 6), folder('b', 5), folder('a', 4)]
    expect(pickSlots(groups).map((g) => g.key)).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  })

  it('orders by title, not by key, and breaks ties in size by title', () => {
    expect(pickSlots([folder('a', 3, 'Zeta'), folder('z', 3, 'Alpha')]).map((g) => g.key)).toEqual(['z', 'a'])
  })
})

describe('groupNodes', () => {
  it('folder: slot, other and top level', () => {
    const folders = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => folder(k, 5)).concat(folder('small', 2))
    const nodes = [node('a'), node('a/x'), node('f/y'), node('small/z'), node('single'), { ...node('root'), path: 'index.md' }]
    const { rows, colorOf } = groupNodes('folder', nodes, folders)
    expect(rows.map((r) => [r.key, r.kind, r.count])).toEqual([
      ['slot:a', 'slot', 2],
      ['slot:f', 'slot', 1],
      ['other', 'other', 1],
      ['none', 'none', 2],
    ])
    expect(nodes.map(colorOf)).toEqual([
      'var(--graph-1)', 'var(--graph-1)', 'var(--graph-6)', 'var(--graph-none)', 'var(--graph-none)', 'var(--graph-none)',
    ])
  })

  it('folder: the colour does not depend on the nodes shown', () => {
    const folders = [folder('a', 5), folder('b', 5)]
    expect(groupNodes('folder', [node('b/x')], folders).colorOf(node('b/x'))).toBe('var(--graph-2)')
  })

  it('tag: a node takes its first tag that has a slot', () => {
    const frequent = ['b', 'c', 'd', 'e', 'f', 'g'].flatMap((t) => [node(`${t}1`, { tags: [t] }), node(`${t}2`, { tags: [t] })])
    const mixed = node('mixed', { tags: ['a-rare', 'c', 'b'] })
    const { keyOf } = groupNodes('tag', [...frequent, mixed], [])
    expect(keyOf(mixed)).toBe('slot:c')
    expect(keyOf(node('x', { tags: ['a-rare'] }))).toBe('other')
    expect(keyOf(node('y'))).toBe('none')
  })

  it('status: only statuses that occur, in the fixed order', () => {
    const { rows, colorOf } = groupNodes('status', [node('a', { status: 'archived' }), node('b')], [])
    expect(rows.map((r) => r.key)).toEqual(['released', 'archived'])
    expect(colorOf(node('b'))).toBe('var(--color-status-released)')
  })

  it('starts with the status when the space has no folder group', () => {
    expect(defaultColorBy([])).toBe('status')
    expect(defaultColorBy([folder('a', 2)])).toBe('folder')
  })
})

describe('neighbourIds / pagesAround', () => {
  const neighbours = neighbourIds([edge('a', 'b'), edge('b', 'a', 'relation'), edge('c', 'b'), edge('d', 'c'), edge('a', 'a')])

  it('counts a pair once, in both directions, without self-links', () => {
    expect([...neighbours.get('a')!]).toEqual(['b'])
    expect([...neighbours.get('b')!].sort()).toEqual(['a', 'c'])
  })

  it('walks the given number of steps', () => {
    expect([...pagesAround(neighbours, 'a', 1)].sort()).toEqual(['a', 'b'])
    expect([...pagesAround(neighbours, 'a', 2)].sort()).toEqual(['a', 'b', 'c'])
    expect([...pagesAround(neighbours, 'a', 4)].sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('a page without edges is alone', () => {
    expect([...pagesAround(neighbours, 'solo', 3)]).toEqual(['solo'])
  })
})

describe('filterGraph', () => {
  const graph: GraphData = {
    nodes: [node('a'), node('b'), node('c', { status: 'archived' }), node('solo')],
    edges: [edge('b', 'a', 'hierarchy'), edge('b', 'c'), edge('a', 'a')],
  }
  const all: GraphFilter = {
    off: new Set(), keyOf: (n) => n.status, hiddenTypes: new Set(), orphans: true, center: null, depth: 1,
  }
  const ids = (filter: Partial<GraphFilter>) => filterGraph(graph, { ...all, ...filter }).nodes.map((n) => n.id)

  it('without a filter everything but self-links', () => {
    expect(ids({})).toEqual(['a', 'b', 'c', 'solo'])
    expect(filterGraph(graph, all).edges).toHaveLength(2)
  })

  it('a group switched off takes its nodes and edges along', () => {
    const result = filterGraph(graph, { ...all, off: new Set(['archived']) })
    expect(result.nodes.map((n) => n.id)).toEqual(['a', 'b', 'solo'])
    expect(result.edges.map((e) => e.type)).toEqual(['hierarchy'])
  })

  it('orphans are pages without an edge of a visible type', () => {
    expect(ids({ orphans: false })).toEqual(['a', 'b', 'c'])
    expect(ids({ orphans: false, hiddenTypes: new Set<GraphEdgeType>(['hierarchy']) })).toEqual(['b', 'c'])
  })

  it('neighbourhood follows only visible edge types and always keeps its centre', () => {
    expect(ids({ center: 'a', depth: 1 })).toEqual(['a', 'b'])
    expect(ids({ center: 'a', depth: 2 })).toEqual(['a', 'b', 'c'])
    expect(ids({ center: 'a', depth: 2, hiddenTypes: new Set<GraphEdgeType>(['hierarchy']) })).toEqual(['a'])
    expect(ids({ center: 'solo', orphans: false })).toEqual(['solo'])
  })
})

describe('truncateLabel', () => {
  it('keeps a title up to the limit', () => {
    expect(truncateLabel('1234567890', 10)).toBe('1234567890')
  })

  it('cuts a longer one to the limit, ellipsis included', () => {
    expect(truncateLabel('12345678901', 10)).toBe('123456789…')
    expect(truncateLabel('a'.repeat(40))).toHaveLength(26)
  })
})
