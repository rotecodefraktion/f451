import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { AccountMenu } from '../../../../components/account-menu'
import { GraphPhoneList } from '../../../../components/graph/graph-phone-list'
import { GraphView } from '../../../../components/graph/graph-view'
import { ApiError, apiFetch } from '../../../../lib/api'
import type { GraphResponse } from '../../../../lib/graph/types'
import { getMe } from '../../../../lib/session'
import { apiSpaceGraphPath, decodeRouteParam, wikiGraphHref } from '../../../../lib/urls'
import { Shell } from '../../../shell'

interface SpaceSummary { id: string; name: string; defaultLang: string; canWrite?: boolean }

interface GraphPageProps {
  params: Promise<{ space: string }>
  searchParams: Promise<{ page?: string | string[] }>
}

/**
 * Graph view of a space. Server Component: loads the graph and the space list;
 * drawing and interaction are the client component's. Full-size layout through
 * `<Shell variant="graph">`, without the page tree. `?page=<id>` opens the
 * graph on that page and its neighbourhood.
 */
export default async function GraphPage({ params, searchParams }: GraphPageProps) {
  const { space: rawSpaceId } = await params
  const spaceId = decodeRouteParam(rawSpaceId)
  // Unlike `params`, Next.js delivers `searchParams` already decoded.
  const { page: rawPage } = await searchParams
  const pageId = (Array.isArray(rawPage) ? rawPage[0] : rawPage) || null
  const cookieHeader = (await cookies()).toString() || undefined

  const me = await getMe(cookieHeader)
  if (!me) redirect(`/?next=${encodeURIComponent(wikiGraphHref(spaceId, pageId ?? undefined))}`)

  let graph: GraphResponse
  let spaces: SpaceSummary[]
  try {
    ;[graph, spaces] = await Promise.all([
      apiFetch<GraphResponse>(apiSpaceGraphPath(spaceId), { cookie: cookieHeader }),
      apiFetch<SpaceSummary[]>('/api/spaces?canWrite=true', { cookie: cookieHeader }),
    ])
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound()
    throw err
  }
  const space = spaces.find((s) => s.id === spaceId)
  if (!space) notFound()

  return (
    <Shell
      variant="graph"
      space={space.name}
      spaces={spaces}
      currentSpaceId={spaceId}
      spaceTools={{ canWrite: space.canWrite }}
      avatar={<AccountMenu displayName={me.displayName} />}
    >
      <GraphView
        // A link to another page of the same graph starts the view afresh.
        key={`${spaceId} ${pageId ?? ''}`}
        graph={graph}
        space={spaceId}
        spaceName={space.name}
        initialPageId={pageId}
      />
      {/* Phone stand-in for the canvas (f451#1); CSS shows one of the two. */}
      <GraphPhoneList graph={graph} space={spaceId} />
    </Shell>
  )
}
