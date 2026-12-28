import { describe, expect, it } from 'vitest'
import { fitView, layoutGraph, placeLabels, tickCount, zoomView, type Label } from './layout.js'
import type { GraphData } from './types.js'

function star(n: number): GraphData {
  const nodes = Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, title: `P${i}`, path: `p${i}/index.md`, status: 'released' as const, tags: [], updatedAt: '2026-07-12T00:00:00.000Z',
  }))
  const edges = nodes.slice(1).map((node) => ({ from: node.id, to: 'p0', type: 'hierarchy' as const, label: '' }))
  return { nodes, edges }
}

describe('layoutGraph', () => {
  it('is deterministic', () => {
    expect([...layoutGraph(star(8), false)]).toEqual([...layoutGraph(star(8), false)])
  })

  it('keeps nodes apart and places all of them', () => {
    const points = [...layoutGraph(star(12), false).values()]
    expect(points).toHaveLength(12)
    for (const [i, a] of points.entries()) {
      for (const b of points.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(12)
    }
  })

  it('ignores self-links and edges to pages that are not there', () => {
    const graph = star(2)
    graph.edges.push({ from: 'p0', to: 'p0', type: 'link', label: '' }, { from: 'p0', to: 'gone', type: 'link', label: '' })
    expect(layoutGraph(graph, true).size).toBe(2)
  })

  it('empty graph: empty map', () => {
    expect(layoutGraph({ nodes: [], edges: [] }, false).size).toBe(0)
  })
})

describe('tickCount', () => {
  it('drops for large graphs', () => {
    expect(tickCount(0)).toBe(260)
    expect(tickCount(100)).toBe(260)
    expect(tickCount(1000)).toBe(100)
    expect(tickCount(50_000)).toBe(60)
  })
})

describe('fitView', () => {
  const opts = { padX: 50, padY: 50, maxZoom: 2 }

  it('centres the points and leaves the padding', () => {
    const view = fitView([{ x: -400, y: -100 }, { x: 400, y: 100 }], { width: 900, height: 600 }, opts)
    expect(view).toEqual({ k: 1, x: 450, y: 300 })
  })

  it('keeps the strip on the right free', () => {
    const view = fitView([{ x: -400, y: -100 }, { x: 400, y: 100 }], { width: 900, height: 600 }, { ...opts, right: 100 })
    expect(view.x).toBe(400)
    expect(400 * view.k + view.x).toBeLessThanOrEqual(900 - 100 - 50)
  })

  it('does not zoom in beyond the limit for a single node', () => {
    expect(fitView([{ x: 10, y: 10 }], { width: 900, height: 600 }, opts).k).toBe(2)
  })
})

describe('zoomView', () => {
  it('keeps the point under the pointer', () => {
    const view = zoomView({ k: 1, x: 0, y: 0 }, 2, { x: 100, y: 50 })
    expect(view).toEqual({ k: 2, x: -100, y: -50 })
  })

  it('a pinch moves the point along with the fingers', () => {
    const view = zoomView({ k: 1, x: 0, y: 0 }, 2, { x: 100, y: 50 }, { x: 120, y: 60 })
    expect(100 * view.k + view.x).toBe(120)
    expect(50 * view.k + view.y).toBe(60)
  })

  it('respects the limits, but does not jump from a view below them', () => {
    expect(zoomView({ k: 4, x: 0, y: 0 }, 10, { x: 0, y: 0 }).k).toBe(5)
    expect(zoomView({ k: 1, x: 0, y: 0 }, 0.01, { x: 0, y: 0 }).k).toBe(0.25)
    expect(zoomView({ k: 0.1, x: 0, y: 0 }, 0.5, { x: 0, y: 0 }).k).toBe(0.1)
  })
})

describe('placeLabels', () => {
  const label = (id: string, over: Partial<Label> = {}): Label => ({
    id, x: 0, y: 0, width: 60, rank: 1, opacity: 1, avoidDots: true, ...over,
  })

  it('of two overlapping labels the higher rank stays', () => {
    const shown = placeLabels([label('low'), label('high', { rank: 5, x: 20 })], [])
    expect([...shown.keys()]).toEqual(['high'])
  })

  it('labels side by side both stay, also across a cell border', () => {
    expect(placeLabels([label('a', { x: 30 }), label('b', { x: 95 })], []).size).toBe(2)
  })

  it('gives way to the dot of another node, not to its own', () => {
    const dot = { id: 'a', x: 0, y: -4, r: 5 }
    expect(placeLabels([label('a')], [dot]).size).toBe(1)
    expect(placeLabels([label('b')], [dot]).size).toBe(0)
    expect(placeLabels([label('b', { avoidDots: false })], [dot]).size).toBe(1)
  })

  it('a faint label does not push others away, a hidden one is left out', () => {
    const shown = placeLabels([label('faint', { rank: 9, opacity: 0.1 }), label('b'), label('off', { opacity: 0 })], [])
    expect([...shown]).toEqual([['faint', 0.1], ['b', 1]])
  })
})
