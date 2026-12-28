'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { miniGraphModel, type MiniDepth, type MiniGraphModel } from '../lib/graph/mini'
import { defaultColorBy, groupNodes } from '../lib/graph/model'
import { createGraphRenderer, type GraphRenderer } from '../lib/graph/renderer'
import type { GraphFolder, GraphResponse } from '../lib/graph/types'
import { useT } from '../lib/i18n/provider'
import { apiPageGraphPath, wikiGraphHref, wikiPageHref } from '../lib/urls'

const DEPTHS: readonly MiniDepth[] = [1, 2]

export interface MiniGraphProps {
  /** Neighbours at depth 1; depth 2 is fetched when it is asked for. */
  model: MiniGraphModel
  /** Folder groups of the space, for the same colours as in the large graph. */
  folders: GraphFolder[]
  pageId: string
  space: string
}

/**
 * "Linked pages" of the info rail as a small graph (#98), drawn by the same
 * renderer as the large one. It brings the section's heading along, because
 * the depth switch sits beside it. The nodes are links to their pages.
 * On the phone `66-telefon.css` hides graph and switch; the list of linked
 * pages takes over.
 *
 * Give it `key={pageId}`: depth and fetched data belong to one page.
 */
export function MiniGraph({ model, folders, pageId, space }: MiniGraphProps) {
  const { t } = useT()
  const router = useRouter()
  const svgRef = useRef<SVGSVGElement>(null)
  const rendererRef = useRef<GraphRenderer | null>(null)
  const [depth, setDepth] = useState<MiniDepth>(1)
  const [wide, setWide] = useState<MiniGraphModel | null>(null)
  const [failed, setFailed] = useState(false)
  const shown = depth === 2 && wide ? wide : model

  useEffect(() => {
    const renderer = createGraphRenderer(svgRef.current!, {
      mini: true,
      nodeLabel: (node) => node.title,
      href: (node) => wikiPageHref(space, node.id),
      onSelect: (id) => {
        if (id !== null) router.push(wikiPageHref(space, id))
      },
    })
    rendererRef.current = renderer
    return () => {
      renderer.destroy()
      rendererRef.current = null
    }
  }, [router, space])

  useEffect(() => {
    const { colorOf } = groupNodes(defaultColorBy(folders), shown.nodes, folders)
    rendererRef.current?.show({ nodes: shown.nodes, edges: shown.edges, center: pageId, colorOf })
  }, [router, space, shown, folders, pageId])

  useEffect(() => {
    if (depth !== 2 || wide) return
    const controller = new AbortController()
    fetch(apiPageGraphPath(pageId, 2), { credentials: 'same-origin', signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`graph: ${res.status}`)
        return (await res.json()) as GraphResponse
      })
      .then((graph) => setWide(miniGraphModel(graph, pageId, 2) ?? model))
      .catch(() => {
        if (controller.signal.aborted) return
        setFailed(true)
        setDepth(1)
      })
    return () => controller.abort()
  }, [depth, wide, model, pageId])

  return (
    <>
      <div className="mini-graph-head">
        <h4>{t('read.rail.relatedPages')}</h4>
        <div className="segmented mini-graph-depth" role="group" aria-label={t('graph.mini.depth')}>
          {DEPTHS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={depth === value}
              aria-label={`${t('graph.mini.depth')} ${value}`}
              onClick={() => {
                setFailed(false)
                setDepth(value)
              }}
            >
              {value}
            </button>
          ))}
        </div>
      </div>
      <div className="mini-graph">
        {/* `group`, not `img`: the nodes in it are links. */}
        <svg ref={svgRef} role="group" aria-label={t('graph.mini.ariaLabel')} />
        {shown.more > 0 ? <p className="graph-hint">{t('graph.mini.more', { count: shown.more })}</p> : null}
        <p className="graph-hint" role="status" hidden={!failed}>
          {failed ? t('graph.mini.failed') : ''}
        </p>
        <Link className="btn" href={wikiGraphHref(space, pageId)}>
          {t('graph.mini.open')}
        </Link>
      </div>
    </>
  )
}
