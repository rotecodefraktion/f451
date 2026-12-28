'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  defaultColorBy,
  filterGraph,
  groupNodes,
  neighbourIds,
  STATUSES,
  type ColorBy,
  type LegendRow,
} from '../../lib/graph/model'
import { createGraphRenderer, type GraphRenderer } from '../../lib/graph/renderer'
import { statusShape } from '../../lib/graph/status-shape'
import type { GraphEdgeType, GraphNodeStatus, GraphResponse } from '../../lib/graph/types'
import { useT } from '../../lib/i18n/provider'
import { formatUpdatedAt, relationLabel } from '../../lib/page-view'
import { wikiPageHref, wikiSpaceHref, wikiTagsHref } from '../../lib/urls'

export interface GraphViewProps {
  graph: GraphResponse
  space: string
  spaceName: string
  /** Page the view opens on (`?page=`): selected, with its neighbourhood. */
  initialPageId: string | null
}

const COLOR_BY: readonly ColorBy[] = ['folder', 'tag', 'status']
const EDGE_TYPES = ['hierarchy', 'link', 'relation'] as const

/** Below this width the panel starts closed (twin of the limit in `65-graph.css`). */
const NARROW = '(max-width: 899px)'

/** `local`: only the neighbourhood of the selected page is shown. */
interface Selection {
  id: string | null
  local: boolean
}
const NOTHING: Selection = { id: null, local: false }

function toggled<V>(set: ReadonlySet<V>, value: V): ReadonlySet<V> {
  const next = new Set(set)
  if (!next.delete(value)) next.add(value)
  return next
}

/** The shape a node of this status has in the graph. */
function StatusMark({ status, r, style }: { status: GraphNodeStatus; r: number; style?: CSSProperties }) {
  const shape = statusShape(status, r)
  return shape.kind === 'circle' ? (
    <circle className="graph-dot" r={shape.r} style={style} />
  ) : (
    <path className="graph-dot" d={shape.d} style={style} />
  )
}

/**
 * Graph view of a space (#98). React owns the controls around the canvas; the
 * canvas itself belongs to `lib/graph/renderer.ts`, which this component only
 * tells what to show. Pointing at a node therefore renders nothing here.
 */
export function GraphView({ graph, space, spaceName, initialPageId }: GraphViewProps) {
  const { t, locale } = useT()
  const svgRef = useRef<SVGSVGElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLElement>(null)
  const rendererRef = useRef<GraphRenderer | null>(null)

  // An unknown page (deleted, or hidden from this reader) opens the whole graph.
  const [selection, setSelection] = useState<Selection>(() =>
    initialPageId !== null && graph.nodes.some((n) => n.id === initialPageId) ? { id: initialPageId, local: true } : NOTHING,
  )
  const [depth, setDepth] = useState(selection.local ? 1 : 2)
  const [by, setBy] = useState<ColorBy>(() => defaultColorBy(graph.folders))
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const [hiddenTypes, setHiddenTypes] = useState<ReadonlySet<GraphEdgeType>>(new Set())
  const [orphans, setOrphans] = useState(true)
  const [query, setQuery] = useState('')
  const [pointedRow, setPointedRow] = useState<string | null>(null)
  const [panelOpen, setPanelOpen] = useState(true)

  const center = selection.local ? selection.id : null
  const grouping = useMemo(() => groupNodes(by, graph.nodes, graph.folders), [by, graph])
  const visible = useMemo(
    () => filterGraph(graph, { off, keyOf: grouping.keyOf, hiddenTypes, orphans, center, depth }),
    [graph, off, grouping, hiddenTypes, orphans, center, depth],
  )
  const neighbours = useMemo(() => neighbourIds(graph.edges), [graph])

  const statusLabels = useMemo<Record<GraphNodeStatus, string>>(
    () => ({
      released: t('read.status.released'),
      review: t('read.status.review'),
      working: t('read.status.draft'),
      archived: t('read.status.archived'),
    }),
    [t],
  )

  // The order of the following effects matters: the renderer first, then what
  // it shows, then what is marked in it.
  useEffect(() => {
    const narrow = window.matchMedia(NARROW)
    const renderer = createGraphRenderer(svgRef.current!, {
      whole: graph,
      nodeLabel: (node, connections) =>
        `${node.title}, ${statusLabels[node.status]}, ${t('read.graph.connections', { count: connections })}`,
      edgeLabel: (edge) => (edge.type === 'relation' ? relationLabel(t, edge.label) : ''),
      onSelect: (id) => setSelection((prev) => (id === null || id === prev.id ? NOTHING : { ...prev, id })),
      inset: () => {
        const panel = panelRef.current
        return !panel || panel.hidden || narrow.matches ? 0 : panel.offsetWidth + 16
      },
    })
    rendererRef.current = renderer
    return () => {
      renderer.destroy()
      rendererRef.current = null
    }
  }, [graph, t, statusLabels])

  useEffect(() => {
    rendererRef.current?.show({ ...visible, center, colorOf: grouping.colorOf })
  }, [graph, t, visible, center, grouping])

  // Moves the focus into the card of a newly selected page, and back to its
  // node when the card was closed with the keyboard. The page of `?page=` does
  // not take the focus on load.
  const cardFor = useRef(selection.id)
  const returnTo = useRef<string | null>(null)
  useEffect(() => {
    rendererRef.current?.select(selection.id)
    if (selection.id !== cardFor.current) {
      if (selection.id !== null) cardRef.current?.focus({ preventScroll: true })
      else if (returnTo.current !== null) rendererRef.current?.focus(returnTo.current)
    }
    cardFor.current = selection.id
    returnTo.current = null
  }, [graph, t, selection.id])

  useEffect(() => {
    const row = pointedRow !== null && !off.has(pointedRow) ? pointedRow : null
    rendererRef.current?.highlight({ query, group: row === null ? null : (node) => grouping.keyOf(node) === row })
  }, [graph, t, query, pointedRow, off, grouping])

  useEffect(() => {
    if (window.matchMedia(NARROW).matches) setPanelOpen(false)
  }, [])

  // The panel covers a part of the canvas: use the room it leaves.
  const firstPanel = useRef(true)
  useEffect(() => {
    if (!firstPanel.current) rendererRef.current?.fit()
    firstPanel.current = false
  }, [panelOpen])

  function close(byKeyboard: boolean) {
    if (byKeyboard) returnTo.current = selection.id
    setSelection(NOTHING)
  }

  useEffect(() => {
    if (selection.id === null) return
    const id = selection.id
    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key !== 'Escape') return
      // An Escape for an open dialog (e.g. the search) is not meant for the card.
      if (ev.target instanceof Node && document.querySelector('dialog[open]')?.contains(ev.target)) return
      // Leaving a neighbourhood draws the nodes anew, so a focused one is lost, too.
      const active = document.activeElement
      if (cardRef.current?.contains(active) || svgRef.current?.contains(active)) returnTo.current = id
      setSelection(NOTHING)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selection.id])

  function rowName(row: LegendRow): string {
    switch (row.kind) {
      case 'slot':
        return by === 'tag' ? `#${row.name}` : row.name
      case 'status':
        return statusLabels[row.key as GraphNodeStatus]
      case 'other':
        return t('graph.legend.other')
      case 'none':
        return by === 'tag' ? t('graph.legend.untagged') : t('graph.legend.topLevel')
    }
  }

  const selected = selection.id === null ? undefined : graph.nodes.find((n) => n.id === selection.id)
  const selectedFolder = selected && graph.folders.find((f) => selected.path.startsWith(`${f.key}/`))
  const selectedTypes = selected
    ? new Set(graph.edges.filter((e) => e.from === selected.id || e.to === selected.id).map((e) => e.type)).size
    : 0

  return (
    <section className="stage">
      <div className="graph-top">
        <Link className="btn" href={wikiSpaceHref(space)} aria-label={t('graph.backToPages')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="M19 12H5M11 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="graph-back-label">{t('graph.backToPages')}</span>
        </Link>
        <div className="graph-float graph-search">
          <input
            className="graph-query"
            type="search"
            placeholder={t('graph.searchPlaceholder')}
            aria-label={t('graph.searchLabel')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="graph-count" role="status">
            {t('graph.pages', { count: visible.nodes.length })} · {t('read.graph.connections', { count: visible.edges.length })}
          </span>
        </div>
        <button
          className="btn graph-toggle"
          type="button"
          aria-expanded={panelOpen}
          aria-controls="graph-panel"
          onClick={() => setPanelOpen(!panelOpen)}
        >
          {t('graph.panel')}
        </button>
      </div>

      <div className="graph-float graph-panel" id="graph-panel" ref={panelRef} hidden={!panelOpen}>
        <h2>{t('graph.colorBy.heading')}</h2>
        <div className="segmented" role="group" aria-label={t('graph.colorBy.heading')}>
          {COLOR_BY.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={by === value}
              onClick={() => {
                setBy(value)
                setOff(new Set())
              }}
            >
              {t(`graph.colorBy.${value}`)}
            </button>
          ))}
        </div>
        <div className="graph-legend">
          {grouping.rows.map((row) => (
            <button
              key={row.key}
              type="button"
              aria-pressed={!off.has(row.key)}
              onClick={() => setOff(toggled(off, row.key))}
              onPointerEnter={() => setPointedRow(row.key)}
              onPointerLeave={() => setPointedRow(null)}
              onFocus={() => setPointedRow(row.key)}
              onBlur={() => setPointedRow(null)}
            >
              <svg viewBox="-9 -9 18 18" aria-hidden="true">
                <StatusMark
                  status={row.kind === 'status' ? (row.key as GraphNodeStatus) : 'released'}
                  r={6.5}
                  style={{ fill: row.color }}
                />
              </svg>
              <span className="graph-legend-name">{rowName(row)}</span>
              <span className="graph-legend-count">{row.count}</span>
            </button>
          ))}
        </div>

        <h2>{t('graph.legend.shapes')}</h2>
        <ul className="graph-shapes">
          {STATUSES.map((status) => (
            <li key={status}>
              <svg viewBox="-7 -7 14 14" aria-hidden="true">
                <StatusMark status={status} r={5} />
              </svg>
              {statusLabels[status]}
            </li>
          ))}
        </ul>

        <h2>{t('graph.show.heading')}</h2>
        {EDGE_TYPES.map((type) => (
          <label className="check" key={type}>
            <input
              type="checkbox"
              checked={!hiddenTypes.has(type)}
              onChange={() => setHiddenTypes(toggled<GraphEdgeType>(hiddenTypes, type))}
            />
            {t(`graph.show.${type}`)}
          </label>
        ))}
        <label className="check">
          <input type="checkbox" checked={orphans} onChange={(e) => setOrphans(e.target.checked)} />
          {t('graph.show.orphans')}
        </label>

        <h2>{t('graph.neighbourhood.heading')}</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={selection.local}
            disabled={selection.id === null}
            onChange={(e) => setSelection({ id: selection.id, local: e.target.checked })}
          />
          {t('graph.neighbourhood.only')}
        </label>
        <label>
          <span className="graph-depth">
            {t('graph.neighbourhood.depth')} <b>{depth}</b>
          </span>
          <input
            type="range"
            min={1}
            max={4}
            value={depth}
            disabled={!selection.local}
            aria-label={t('graph.neighbourhood.depth')}
            onChange={(e) => setDepth(Number(e.target.value))}
          />
        </label>
        {selection.id === null ? <p className="graph-hint">{t('graph.neighbourhood.hint')}</p> : null}
      </div>

      {selected ? (
        <aside
          className="graph-float graph-card"
          ref={cardRef}
          tabIndex={-1}
          aria-label={t('graph.card.ariaLabel', { title: selected.title })}
        >
          <h2>{selected.title}</h2>
          {/* `detail` is 0 for a click made with the keyboard. */}
          <button
            className="btn quiet icon graph-card-close"
            type="button"
            aria-label={t('graph.card.close')}
            title={t('graph.card.close')}
            onClick={(e) => close(e.detail === 0)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
          <p>{selectedFolder ? `${spaceName} / ${selectedFolder.title}` : spaceName}</p>
          {/* The date depends on the time zone, which server and browser may not share. */}
          <p suppressHydrationWarning>
            {[
              t('read.graph.connections', { count: neighbours.get(selected.id)?.size ?? 0 }),
              t('graph.card.edgeTypes', { count: selectedTypes }),
              t('graph.card.updated', { date: formatUpdatedAt(selected.updatedAt, locale) }),
            ].join(' · ')}
          </p>
          <div className="graph-card-row">
            <span className={`chip ${selected.status}`}>{statusLabels[selected.status]}</span>
            {selected.tags.map((tag) => (
              <Link key={tag} className="tag" href={wikiTagsHref(space, tag)}>
                <span className="h">#</span>
                {tag}
              </Link>
            ))}
          </div>
          <div className="graph-card-row">
            <Link className="btn primary" href={wikiPageHref(space, selected.id)}>
              {t('graph.card.open')}
            </Link>
            <button
              className="btn"
              type="button"
              onClick={() => setSelection({ id: selected.id, local: !selection.local })}
            >
              {selection.local ? t('graph.card.showAll') : t('graph.card.showNeighbourhood')}
            </button>
          </div>
        </aside>
      ) : null}

      <div className="graph-float graph-zoom">
        <button className="btn quiet icon" type="button" aria-label={t('graph.zoom.out')} title={t('graph.zoom.out')} onClick={() => rendererRef.current?.zoom(1 / 1.35)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="M5 12h14" strokeLinecap="round" />
          </svg>
        </button>
        <button className="btn quiet icon" type="button" aria-label={t('graph.zoom.fit')} title={t('graph.zoom.fit')} onClick={() => rendererRef.current?.fit()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button className="btn quiet icon" type="button" aria-label={t('graph.zoom.in')} title={t('graph.zoom.in')} onClick={() => rendererRef.current?.zoom(1.35)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="M5 12h14M12 5v14" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {/* `group`, not `img`: the nodes in it are operable. */}
      <svg className="graph-canvas" ref={svgRef} role="group" aria-label={t('graph.canvasAriaLabel', { name: spaceName })} />
    </section>
  )
}
