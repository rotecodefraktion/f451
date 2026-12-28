import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationNodeDatum,
} from 'd3-force'
import { neighbourIds } from './model.js'
import type { GraphData, GraphEdgeType } from './types.js'

/** Geometry of the graph without any DOM: positions, view and label placement. */

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }

/** Screen position = world position * k + (x, y). */
export interface View { k: number; x: number; y: number }

/** A node as the simulation sees it. */
export interface Body extends SimulationNodeDatum {
  id: string
  degree: number
  radius: number
  x: number
  y: number
}

export interface Spring<B extends Body> {
  source: B
  target: B
  type: GraphEdgeType
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 5

/** Dot radius in the large graph: better connected pages are larger. */
export function nodeRadius(degree: number): number {
  return Math.min(24, 4 + Math.sqrt(degree) * 1.9)
}

/** Simulation of both graphs, stopped. The caller ticks or restarts it. */
export function createSimulation<B extends Body>(bodies: B[], springs: Spring<B>[], mini: boolean): Simulation<B, undefined> {
  return forceSimulation<B>(bodies)
    .stop()
    .velocityDecay(0.55)
    .alphaDecay(0.035)
    .force(
      'link',
      forceLink<B, Spring<B>>(springs)
        .distance((s) => (mini ? 52 : s.type === 'hierarchy' ? 46 : 70))
        .strength((s) => (s.type === 'hierarchy' ? 0.55 : 0.16)),
    )
    .force('charge', forceManyBody<B>().strength(mini ? -170 : -190).distanceMax(420))
    .force('collide', forceCollide<B>((b) => b.radius + (mini ? 9 : 7)))
    // Pages without a connection are pulled in harder, else they drift away.
    // The mini graph is taller than wide.
    .force('x', forceX<B>(0).strength((b) => (mini ? 0.12 : b.degree > 0 ? 0.055 : 0.22)))
    .force('y', forceY<B>(0).strength((b) => (mini ? 0.06 : b.degree > 0 ? 0.085 : 0.3)))
}

/** Synchronous ticks: 260 for a normal space, fewer for a large one, because
 *  each tick costs more there and the page waits for them. */
export function tickCount(nodes: number): number {
  return Math.round(Math.max(60, Math.min(260, 100_000 / Math.max(1, nodes))))
}

/**
 * Positions for all nodes. Nodes start where `startAt` puts them, else on a
 * golden-angle spiral, so the same graph always gets the same layout.
 */
export function layoutGraph(
  graph: GraphData,
  mini: boolean,
  startAt: (id: string) => Point | undefined = () => undefined,
): Map<string, Point> {
  const neighbours = neighbourIds(graph.edges)
  const bodies = graph.nodes.map((node, i): Body => {
    const degree = neighbours.get(node.id)?.size ?? 0
    const start = startAt(node.id) ?? {
      x: Math.cos(i * 2.4) * Math.sqrt(i + 1) * 26,
      y: Math.sin(i * 2.4) * Math.sqrt(i + 1) * 26,
    }
    return { id: node.id, degree, radius: mini ? 5 : nodeRadius(degree), x: start.x, y: start.y }
  })
  const byId = new Map(bodies.map((b) => [b.id, b]))
  const springs = graph.edges.flatMap((e): Spring<Body>[] => {
    const source = byId.get(e.from)
    const target = byId.get(e.to)
    return source && target && source !== target ? [{ source, target, type: e.type }] : []
  })
  const ticks = tickCount(bodies.length)
  // The decay follows the tick count: the layout cools down completely.
  createSimulation(bodies, springs, mini).alphaDecay(1 - 0.0001 ** (1 / ticks)).tick(ticks)
  return new Map(bodies.map((b) => [b.id, { x: b.x, y: b.y }]))
}

/** View that shows all points. `right` keeps a strip free for the open panel. */
export function fitView(
  points: readonly Point[],
  size: Size,
  opts: { padX: number; padY: number; maxZoom: number; right?: number },
): View {
  const width = size.width - (opts.right ?? 0)
  if (points.length === 0) return { k: 1, x: width / 2, y: size.height / 2 }
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const p of points) {
    x0 = Math.min(x0, p.x)
    x1 = Math.max(x1, p.x)
    y0 = Math.min(y0, p.y)
    y1 = Math.max(y1, p.y)
  }
  const k = Math.max(
    0.05,
    Math.min(
      (width - 2 * opts.padX) / Math.max(60, x1 - x0),
      (size.height - 2 * opts.padY) / Math.max(60, y1 - y0),
      opts.maxZoom,
    ),
  )
  return { k, x: width / 2 - (k * (x0 + x1)) / 2, y: size.height / 2 - (k * (y0 + y1)) / 2 }
}

/** Zooms by `factor`: the point under `from` ends up under `to`. The two
 *  differ only in a pinch that also moves. */
export function zoomView(view: View, factor: number, from: Point, to: Point = from): View {
  // A very large graph may fit only below the lower limit; do not jump then.
  const k = Math.max(Math.min(MIN_ZOOM, view.k), Math.min(MAX_ZOOM, view.k * factor))
  const r = k / view.k
  return { k, x: to.x - (from.x - view.x) * r, y: to.y - (from.y - view.y) * r }
}

/** A label that wants to be shown: centred on `x`, baseline at `y`. */
export interface Label {
  id: string
  x: number
  y: number
  width: number
  /** Higher ranks are placed first. */
  rank: number
  opacity: number
  /** Give way to the dots of other nodes, too. */
  avoidDots: boolean
}

export interface Dot extends Point {
  id: string
  r: number
}

type Box = readonly [left: number, top: number, right: number, bottom: number]

/** Boxes by grid cell, so that a check looks at the surroundings only. */
class BoxGrid {
  private static readonly CELL = 64
  private readonly cells = new Map<string, Array<{ id: string; box: Box }>>()

  private *keys(box: Box): Generator<string> {
    const c = BoxGrid.CELL
    for (let i = Math.floor(box[0] / c); i <= Math.floor(box[2] / c); i++) {
      for (let j = Math.floor(box[1] / c); j <= Math.floor(box[3] / c); j++) yield `${i},${j}`
    }
  }

  add(id: string, box: Box): void {
    for (const key of this.keys(box)) {
      const cell = this.cells.get(key)
      if (cell) cell.push({ id, box })
      else this.cells.set(key, [{ id, box }])
    }
  }

  /** Whether `box` touches a box of another node. */
  hits(id: string, box: Box): boolean {
    for (const key of this.keys(box)) {
      for (const o of this.cells.get(key) ?? []) {
        if (o.id !== id && box[0] < o.box[2] && box[2] > o.box[0] && box[1] < o.box[3] && box[3] > o.box[1]) return true
      }
    }
    return false
  }
}

/** Opacity per label id. Labels never overlap: the higher rank stays, the
 *  other one gets 0. Labels that are hidden anyway are missing. */
export function placeLabels(labels: readonly Label[], dots: readonly Dot[]): Map<string, number> {
  const dotGrid = new BoxGrid()
  for (const d of dots) dotGrid.add(d.id, [d.x - d.r, d.y - d.r, d.x + d.r, d.y + d.r])
  const placed = new BoxGrid()
  const result = new Map<string, number>()
  for (const label of [...labels].sort((a, b) => b.rank - a.rank)) {
    if (label.opacity <= 0) continue
    const box: Box = [label.x - label.width / 2, label.y - 11, label.x + label.width / 2, label.y + 4]
    if (placed.hits(label.id, box) || (label.avoidDots && dotGrid.hits(label.id, box))) continue
    // A label that is only fading in does not push others away yet.
    if (label.opacity > 0.15) placed.add(label.id, box)
    result.set(label.id, label.opacity)
  }
  return result
}
