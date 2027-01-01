import { hostPattern } from './address.js'

/** Where a clip goes unless the user chooses otherwise on f451's page `/clip`. */
export interface Preset {
  space: string
  /** Empty: top level of the space. */
  parentId: string
}

export interface SpaceOption {
  id: string
  name: string
}

export interface PageOption {
  id: string
  title: string
  depth: number
}

export type Loaded<T> = { ok: true; value: T } | { ok: false; reason: 'signedOut' | 'failed' }

interface Answer {
  status: number
  body: unknown
}

export async function loadSpaces(f451: string): Promise<Loaded<SpaceOption[]>> {
  return asList(await ask(f451, '/api/spaces?canWrite=true'), readSpaces)
}

export async function loadPages(f451: string, space: string): Promise<Loaded<PageOption[]>> {
  return asList(await ask(f451, `/api/spaces/${encodeURIComponent(space)}/tree`), readPages)
}

export function readSpaces(body: unknown[]): SpaceOption[] {
  return (body as (SpaceOption & { canWrite?: boolean })[])
    .filter((space) => space.canWrite === true)
    .map(({ id, name }) => ({ id, name }))
}

/** The tree as a list in reading order, without archived pages and what is below
 *  them, like the page picker of f451. */
export function readPages(body: unknown[]): PageOption[] {
  const pages: PageOption[] = []
  const add = (nodes: unknown[], depth: number) => {
    for (const node of nodes as { id: string; title: string; archived?: boolean; children?: unknown[] }[]) {
      if (node.archived) continue
      pages.push({ id: node.id, title: node.title, depth })
      add(node.children ?? [], depth + 1)
    }
  }
  add(body, 0)
  return pages
}

function asList<T>(answer: Answer, read: (body: unknown[]) => T): Loaded<T> {
  if (answer.status === 401) return { ok: false, reason: 'signedOut' }
  if (answer.status !== 200 || !Array.isArray(answer.body)) return { ok: false, reason: 'failed' }
  return { ok: true, value: read(answer.body) }
}

/** Asks f451 with the user's session. Not every browser sends the session's
 *  cookie along from an extension page; an open f451 tab always does. */
async function ask(f451: string, path: string): Promise<Answer> {
  const answer = await fetchJson(f451 + path)
  if (answer.status !== 401) return answer
  for (const tab of await chrome.tabs.query({ url: hostPattern(f451) })) {
    if (tab.id === undefined || tab.discarded || !tab.url || new URL(tab.url).origin !== f451) continue
    const inTab = await chrome.scripting
      .executeScript({ target: { tabId: tab.id }, func: fetchJson, args: [f451 + path] })
      .then(([injection]) => injection?.result)
      .catch(() => undefined)
    if (inTab?.status === 200) return inTab
  }
  return answer
}

/** Status 0: no answer, or none in JSON. Also injected into a tab as source text,
 *  so it must not use anything from this module or its imports. */
async function fetchJson(address: string): Promise<Answer> {
  try {
    const response = await fetch(address, { credentials: 'include', signal: AbortSignal.timeout(15_000) })
    return { status: response.status, body: response.ok ? await response.json() : null }
  } catch {
    return { status: 0, body: null }
  }
}
