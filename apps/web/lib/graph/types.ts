/** Response of `GET /api/spaces/:space/graph` and `/api/pages/:id/graph`
 *  (contract: apps/api/README.md). */
export type GraphEdgeType = 'link' | 'relation' | 'hierarchy' | 'tag'
export type GraphNodeStatus = 'released' | 'working' | 'review' | 'archived'

export interface GraphNode {
  id: string
  title: string
  path: string
  status: GraphNodeStatus
  tags: string[]
  updatedAt: string
}

export interface GraphEdge {
  from: string
  to: string
  type: GraphEdgeType
  label: string
}

export interface GraphData {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/** First path segment shared by at least two pages of the space. */
export interface GraphFolder {
  key: string
  title: string
  count: number
}

/** `folders` covers the whole space in both responses, also where `nodes` is
 *  only a neighbourhood. */
export interface GraphResponse extends GraphData {
  folders: GraphFolder[]
}
