import type { Simulation } from 'd3-force'
import {
  createSimulation,
  fitView,
  layoutGraph,
  nodeRadius,
  placeLabels,
  zoomView,
  type Body,
  type Label,
  type Point,
  type Spring,
  type View,
} from './layout.js'
import { neighbourIds, truncateLabel } from './model.js'
import { statusShape } from './status-shape.js'
import type { GraphData, GraphEdge, GraphNode, GraphNodeStatus } from './types.js'

/**
 * Draws a graph into an `<svg>`: the large one of the graph view and the mini
 * graph of the info rail. No framework: the caller owns the element, tells the
 * renderer what to show and calls `destroy()` in the end. Hovering, zooming
 * and dragging therefore never go through React state. Look: `65-graph.css`.
 */
export interface GraphRendererOptions {
  /** Fixed node sizes, all labels, no zoom, no pan. */
  mini?: boolean
  /** The unfiltered graph. It is laid out once; what `show` draws is a part of
   *  it and keeps these positions. */
  whole?: GraphData
  /** Accessible name of a node. */
  nodeLabel: (node: GraphNode, connections: number) => string
  /** Caption of an edge, shown at the edges of the page in focus. */
  edgeLabel?: (edge: GraphEdge) => string
  /** Makes the nodes links (all but the centre) instead of buttons. */
  href?: (node: GraphNode) => string
  /** A node was chosen, or the background (`null`). */
  onSelect: (id: string | null) => void
  /** Width covered by the open panel on the right. */
  inset?: () => number
}

export interface GraphScene extends GraphData {
  /** The mini graph's own page, or the centre of a neighbourhood. */
  center: string | null
  colorOf: (node: GraphNode) => string
}

export interface GraphHighlight {
  /** Search text; matches stay lit. */
  query: string
  /** Nodes that stay lit while a legend row is pointed at. */
  group: ((node: GraphNode) => boolean) | null
}

export interface GraphRenderer {
  /** Draws another part of the graph. Known nodes keep their position. */
  show: (scene: GraphScene) => void
  select: (id: string | null) => void
  highlight: (highlight: GraphHighlight) => void
  zoom: (factor: number) => void
  /** Shows everything. */
  fit: () => void
  /** Moves the keyboard focus to a node. */
  focus: (id: string) => void
  destroy: () => void
}

interface DrawnNode extends Body {
  page: GraphNode
  near: ReadonlySet<string>
  el: SVGElement
  text: SVGTextElement
  textWidth: number
  opacity: number
  lit: boolean
}

interface DrawnEdge extends Spring<DrawnNode> {
  el: SVGPathElement
  text: SVGTextElement | null
}

const NS = 'http://www.w3.org/2000/svg'
const NOBODY: ReadonlySet<string> = new Set()
/** Average glyph width at `--text-xs`; measuring would cost a layout per label. */
const GLYPH = 6.6
/** Pointer travel in px below which a press counts as a click. */
const CLICK_SLOP = 4
const FLIGHT_MS = 350

function append<K extends keyof SVGElementTagNameMap>(
  parent: SVGElement,
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag)
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value))
  parent.append(el)
  return el
}

function appendShape(parent: SVGElement, status: GraphNodeStatus, r: number): SVGElement {
  const shape = statusShape(status, r)
  return shape.kind === 'circle' ? append(parent, 'circle', { r: shape.r }) : append(parent, 'path', { d: shape.d })
}

export function createGraphRenderer(svg: SVGSVGElement, options: GraphRendererOptions): GraphRenderer {
  const mini = options.mini === true
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
  const listeners = new AbortController()
  const { signal } = listeners

  const root = append(svg, 'g')
  const edgeLayer = append(root, 'g')
  const nodeLayer = append(root, 'g')
  const labelLayer = append(root, 'g')

  let size = { width: 0, height: 0 }
  let view: View = { k: 1, x: 0, y: 0 }
  /** The reader has zoomed or panned: leave the view alone on filter changes. */
  let viewTaken = false

  let nodes: DrawnNode[] = []
  let edges: DrawnEdge[] = []
  let byId = new Map<string, DrawnNode>()
  let byElement = new Map<Element, DrawnNode>()

  /** Scene that waits for the element to get a size (hidden on the phone). */
  let waiting: GraphScene | null = null
  let center: string | null = null
  let shown = false
  let selected: string | null = null
  let hover: string | null = null
  let query = ''
  let group: GraphHighlight['group'] = null

  // Positions of the whole graph, and those of a neighbourhood: the latter is
  // laid out on its own, and leaving it brings the former back unchanged.
  const positions = new Map<string, Point>()
  const nearby = new Map<string, Point>()
  let current = positions

  const isNeighbourhood = () => !mini && center !== null
  const nodeScale = () => (mini ? 1 : Math.max(0.75, Math.min(1.6, Math.sqrt(view.k))))
  const rightInset = () => options.inset?.() ?? 0

  /* ---------- Drawing ---------- */

  let frame = 0
  let placeDue = false
  let markDue = false

  /** Collects the changes of one frame. Panning alone moves only the root. */
  function redraw(what: { place?: boolean; mark?: boolean } = {}) {
    placeDue ||= what.place === true
    markDue ||= what.mark === true
    frame ||= requestAnimationFrame(() => {
      const [place, mark] = [placeDue, markDue]
      frame = 0
      placeDue = markDue = false
      root.setAttribute('transform', `translate(${view.x},${view.y})`)
      if (mark) markAll()
      if (place) placeAll()
      if (mark || place) labelAll()
    })
  }

  function focusId(): string | null {
    return hover ?? (mini || isNeighbourhood() ? null : selected)
  }

  /** Who is lit, dimmed, hovered or selected. */
  function markAll() {
    const focus = focusId()
    const focused = focus === null ? undefined : byId.get(focus)
    for (const node of nodes) {
      node.lit = query
        ? node.page.title.toLowerCase().includes(query)
        : focused
          ? node === focused || focused.near.has(node.id)
          : group
            ? group(node.page)
            : true
      node.el.classList.toggle('is-dim', !node.lit)
      node.el.classList.toggle('is-selected', node.id === selected)
      node.el.classList.toggle('is-hover', node.id === hover)
      node.text.classList.toggle('is-strong', node.id === hover || node.id === selected || node.id === center)
    }
    for (const edge of edges) {
      const hot = focused !== undefined && (edge.source === focused || edge.target === focused)
      edge.el.classList.toggle('is-hot', hot)
      edge.el.classList.toggle('is-dim', !hot && (focused !== undefined || !(edge.source.lit && edge.target.lit)))
      edge.text?.classList.toggle('is-hot', hot)
    }
  }

  function placeAll() {
    const { k } = view
    const scale = nodeScale()
    for (const node of nodes) node.el.setAttribute('transform', `translate(${node.x * k},${node.y * k}) scale(${scale})`)
    for (const { source: a, target: b, el, text } of edges) {
      el.setAttribute('d', `M${a.x * k} ${a.y * k}L${b.x * k} ${b.y * k}`)
      if (text) {
        text.setAttribute('x', String(((a.x + b.x) / 2) * k))
        text.setAttribute('y', String(((a.y + b.y) / 2) * k - 4))
      }
    }
  }

  /** Important titles first; the others fade in while zooming. */
  function labelAll() {
    const { k } = view
    const scale = nodeScale()
    const focus = focusId()
    const near = (focus === null ? undefined : byId.get(focus))?.near ?? NOBODY
    const always = mini || isNeighbourhood()
    const labels = nodes.map((node): Label => {
      const important = node.id === hover || node.id === selected || node.id === center
      const isNear = near.has(node.id)
      const wanted = always || important || isNear || ((query !== '' || group !== null) && node.lit)
      const half = node.textWidth / 2 + 6
      const x = node.x * k
      return {
        id: node.id,
        // The mini graph has no room beside it: keep the title inside.
        x: mini ? Math.max(half - view.x, Math.min(size.width - half - view.x, x)) : x,
        y: node.y * k + node.radius * scale + 13,
        width: node.textWidth,
        rank: (important ? 10_000 : 0) + (isNear ? 1_000 : 0) + node.degree,
        opacity: !node.lit ? 0 : wanted ? 1 : Math.min(1, (k * (1 + node.degree * 0.13) - 1.05) * 2.2),
        avoidDots: !mini && !important && !isNear,
      }
    })
    const dots = nodes
      .filter((node) => node.lit)
      .map((node) => ({ id: node.id, x: node.x * k, y: node.y * k, r: node.radius * scale + 1 }))
    const visible = placeLabels(labels, dots)
    for (const [i, node] of nodes.entries()) {
      const opacity = visible.get(node.id) ?? 0
      if (opacity === 0 && node.opacity === 0) continue
      const label = labels[i]!
      node.text.setAttribute('x', String(label.x))
      node.text.setAttribute('y', String(label.y))
      if (opacity !== node.opacity) node.text.style.opacity = String(opacity)
      node.opacity = opacity
    }
  }

  /* ---------- View ---------- */

  let flight = 0

  function moveTo(to: View, animated: boolean) {
    cancelAnimationFrame(flight)
    if (!animated || calm.matches) {
      view = to
      redraw({ place: true })
      return
    }
    const from = view
    const start = performance.now()
    const step = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / FLIGHT_MS))
      const q = 1 - (1 - p) ** 3
      view = { k: from.k + (to.k - from.k) * q, x: from.x + (to.x - from.x) * q, y: from.y + (to.y - from.y) * q }
      redraw({ place: true })
      if (p < 1) flight = requestAnimationFrame(step)
    }
    flight = requestAnimationFrame(step)
  }

  function fit(animated: boolean) {
    viewTaken = false
    const opts = mini ? { padX: 44, padY: 26, maxZoom: 1.5 } : { padX: 70, padY: 60, maxZoom: 1.7, right: rightInset() }
    moveTo(fitView(nodes, size, opts), animated)
  }

  function takeView(to: View) {
    cancelAnimationFrame(flight)
    const zoomed = to.k !== view.k
    view = to
    viewTaken = true
    redraw({ place: zoomed })
  }

  /* ---------- Scene ---------- */

  /** Running only while a node is dragged. */
  let live: Simulation<DrawnNode, undefined> | null = null

  function show(scene: GraphScene) {
    if (size.width === 0) {
      waiting = scene
      return
    }
    waiting = null
    // Dragging may have moved nodes since the last scene.
    for (const node of nodes) current.set(node.id, { x: node.x, y: node.y })
    live?.stop()
    live = null
    gesture = null

    let refit = !shown || scene.center !== center || !viewTaken
    center = scene.center
    if (options.whole && positions.size === 0) assign(positions, layoutGraph(options.whole, mini))
    if (isNeighbourhood()) {
      current = nearby
    } else {
      current = positions
      nearby.clear()
    }
    if (scene.nodes.some((n) => !current.has(n.id))) {
      assign(current, layoutGraph(scene, mini, (id) => current.get(id) ?? positions.get(id)))
      refit = true
    }
    build(scene)
    markAll()
    if (refit) fit(shown)
    else redraw({ place: true })
    shown = true
  }

  function assign(target: Map<string, Point>, source: ReadonlyMap<string, Point>) {
    for (const [id, point] of source) target.set(id, point)
  }

  function build(scene: GraphScene) {
    edgeLayer.replaceChildren()
    nodeLayer.replaceChildren()
    labelLayer.replaceChildren()
    hover = null
    const neighbours = neighbourIds(scene.edges)

    nodes = scene.nodes.map((page): DrawnNode => {
      const near = neighbours.get(page.id) ?? NOBODY
      const isCenter = page.id === center
      const radius = mini ? (isCenter ? 7 : 4.5) : nodeRadius(near.size)
      const label = options.nodeLabel(page, near.size)
      let el: SVGElement
      if (options.href && !isCenter) {
        el = append(nodeLayer, 'a', { href: options.href(page), 'aria-label': label })
      } else if (mini) {
        el = append(nodeLayer, 'g', { role: 'img', 'aria-label': label })
      } else {
        el = append(nodeLayer, 'g', { role: 'button', tabindex: 0, 'aria-label': label, 'aria-pressed': String(page.id === selected) })
      }
      el.classList.add('graph-node')
      append(el, 'circle', { r: Math.max(14, radius + 6) }).classList.add('graph-hit')
      append(el, 'circle', { r: radius + 5 }).classList.add('graph-halo')
      const dot = appendShape(el, page.status, radius)
      dot.classList.add('graph-dot')
      dot.style.fill = mini && isCenter ? 'var(--color-accent)' : scene.colorOf(page)

      const title = truncateLabel(page.title)
      const text = append(labelLayer, 'text')
      text.classList.add('graph-title')
      text.textContent = title
      text.style.opacity = '0'
      const { x, y } = current.get(page.id)!
      return {
        id: page.id, page, near, degree: near.size, radius, x, y, el, text,
        textWidth: title.length * GLYPH, opacity: 0, lit: true,
      }
    })
    byId = new Map(nodes.map((n) => [n.id, n]))
    byElement = new Map(nodes.map((n) => [n.el, n]))

    edges = scene.edges.flatMap((edge): DrawnEdge[] => {
      const source = byId.get(edge.from)
      const target = byId.get(edge.to)
      if (!source || !target || source === target) return []
      const el = append(edgeLayer, 'path')
      el.classList.add('graph-edge', `is-${edge.type}`)
      const caption = options.edgeLabel?.(edge) ?? ''
      let text: SVGTextElement | null = null
      if (caption) {
        text = append(labelLayer, 'text')
        text.classList.add('graph-relation')
        text.textContent = caption
      }
      return [{ source, target, type: edge.type, el, text }]
    })
  }

  /* ---------- Pointer and keyboard ---------- */

  function nodeAt(target: EventTarget | null): DrawnNode | null {
    const el = target instanceof Element ? target.closest('.graph-node') : null
    return (el && byElement.get(el)) ?? null
  }

  function setHover(id: string | null) {
    if (id === hover) return
    hover = id
    redraw({ mark: true })
  }

  const pointers = new Map<number, Point>()
  let origin = { left: 0, top: 0 }
  let gesture: { node: DrawnNode | null; start: Point[]; view: View; moved: boolean } | null = null

  const pointIn = (ev: MouseEvent): Point => ({ x: ev.clientX - origin.left, y: ev.clientY - origin.top })

  function begin(node: DrawnNode | null, moved: boolean) {
    gesture = { node, start: [...pointers.values()], view, moved }
  }

  function letGo() {
    if (!gesture?.node) return
    gesture.node.fx = gesture.node.fy = null
    live?.alphaTarget(0)
  }

  function drag(node: DrawnNode, to: Point) {
    const x = (to.x - view.x) / view.k
    const y = (to.y - view.y) / view.k
    if (calm.matches) {
      node.x = x
      node.y = y
      redraw({ place: true })
      return
    }
    node.fx = x
    node.fy = y
    // A low start heat: only the surroundings give way.
    live ??= createSimulation(nodes, edges, mini).alpha(0.02).on('tick', () => redraw({ place: true }))
    if (live.alphaTarget() === 0) live.alphaTarget(0.12).restart()
  }

  function onPointerMove(ev: PointerEvent) {
    if (!gesture || !pointers.has(ev.pointerId)) return
    pointers.set(ev.pointerId, pointIn(ev))
    const [a, b] = gesture.start
    const [p, q] = [...pointers.values()]
    if (!a || !p) return
    if (b && q) {
      const factor = Math.hypot(p.x - q.x, p.y - q.y) / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
      const middle = (m: Point, n: Point) => ({ x: (m.x + n.x) / 2, y: (m.y + n.y) / 2 })
      takeView(zoomView(gesture.view, factor, middle(a, b), middle(p, q)))
      return
    }
    const dx = p.x - a.x
    const dy = p.y - a.y
    if (!gesture.moved && Math.hypot(dx, dy) < CLICK_SLOP) return
    gesture.moved = true
    svg.classList.add('is-panning')
    if (gesture.node) drag(gesture.node, p)
    else takeView({ ...gesture.view, x: gesture.view.x + dx, y: gesture.view.y + dy })
  }

  function onPointerEnd(ev: PointerEvent) {
    if (!pointers.delete(ev.pointerId)) return
    letGo()
    if (pointers.size > 0) {
      // One finger of a pinch is left: it goes on panning, it does not click.
      begin(null, true)
      return
    }
    svg.classList.remove('is-panning')
    const done = gesture
    gesture = null
    if (done && !done.moved && ev.type === 'pointerup') options.onSelect(done.node?.id ?? null)
  }

  svg.addEventListener('pointerover', (ev) => { if (!gesture) setHover(nodeAt(ev.target)?.id ?? null) }, { signal })
  svg.addEventListener('pointerleave', () => { if (!gesture) setHover(null) }, { signal })
  svg.addEventListener('focusout', () => setHover(null), { signal })
  svg.addEventListener(
    'focusin',
    (ev) => {
      const node = nodeAt(ev.target)
      if (!node) return
      setHover(node.id)
      if (mini || !node.el.matches(':focus-visible')) return
      // A focused node outside the visible part comes to its middle.
      const x = node.x * view.k + view.x
      const y = node.y * view.k + view.y
      const width = size.width - rightInset()
      if (x < 0 || y < 0 || x > width || y > size.height) {
        viewTaken = true
        moveTo({ k: view.k, x: view.x + width / 2 - x, y: view.y + size.height / 2 - y }, true)
      }
    },
    { signal },
  )

  if (mini) {
    svg.addEventListener(
      'click',
      (ev) => {
        const node = nodeAt(ev.target)
        // Leave "open in a new tab" to the browser: the nodes are real links.
        if (!node || node.id === center || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
        ev.preventDefault()
        options.onSelect(node.id)
      },
      { signal },
    )
  } else {
    svg.addEventListener(
      'pointerdown',
      (ev) => {
        if (ev.button !== 0) return
        cancelAnimationFrame(flight)
        if (pointers.size === 0) origin = svg.getBoundingClientRect()
        letGo()
        pointers.set(ev.pointerId, pointIn(ev))
        svg.setPointerCapture(ev.pointerId)
        begin(pointers.size === 1 ? nodeAt(ev.target) : null, pointers.size > 1)
      },
      { signal },
    )
    svg.addEventListener('pointermove', onPointerMove, { signal })
    svg.addEventListener('pointerup', onPointerEnd, { signal })
    svg.addEventListener('pointercancel', onPointerEnd, { signal })
    svg.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault()
        if (pointers.size > 0) return
        origin = svg.getBoundingClientRect()
        takeView(zoomView(view, Math.exp(-ev.deltaY * 0.0016), pointIn(ev)))
      },
      { signal, passive: false },
    )
    svg.addEventListener(
      'keydown',
      (ev) => {
        const node = nodeAt(ev.target)
        if (!node || (ev.key !== 'Enter' && ev.key !== ' ')) return
        ev.preventDefault()
        options.onSelect(node.id)
      },
      { signal },
    )
  }

  // Reports the size once right after `observe`, so nothing is measured here.
  const observer = new ResizeObserver((entries) => {
    const box = entries[entries.length - 1]!.contentRect
    size = { width: box.width, height: box.height }
    if (size.width === 0) return
    if (waiting) show(waiting)
    else if (shown && !viewTaken) fit(false)
  })
  observer.observe(svg)

  return {
    show,
    select(id) {
      if (id === selected) return
      if (selected !== null) byId.get(selected)?.el.setAttribute('aria-pressed', 'false')
      if (id !== null) byId.get(id)?.el.setAttribute('aria-pressed', 'true')
      selected = id
      redraw({ mark: true })
    },
    highlight(next) {
      query = next.query.trim().toLowerCase()
      group = next.group
      redraw({ mark: true })
    },
    zoom(factor) {
      takeView(zoomView(view, factor, { x: (size.width - rightInset()) / 2, y: size.height / 2 }))
    },
    fit: () => fit(true),
    focus: (id) => byId.get(id)?.el.focus(),
    destroy() {
      listeners.abort()
      observer.disconnect()
      live?.stop()
      cancelAnimationFrame(frame)
      cancelAnimationFrame(flight)
      svg.replaceChildren()
    },
  }
}
