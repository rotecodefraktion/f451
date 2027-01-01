/**
 * Same-origin API calls of the client islands that start and follow jobs
 * (`components/import-panel.tsx`, `components/clip-panel.tsx`). What a 401
 * means is up to the caller: the import panel goes to the login page, the
 * clip page must stay because it holds a clip.
 */

export interface CallResult {
  status: number
  /** The JSON body; `{}` if the answer carried none. */
  body: Record<string, unknown>
}

/** Thrown by a caller's wrapper that has handled a 401 itself. */
export class SessionExpired extends Error {}

/** Fetch with the session cookie. HTTP errors are returned, network errors throw. */
export async function apiCall(path: string, init: RequestInit = {}): Promise<CallResult> {
  const res = await fetch(path, { ...init, credentials: 'same-origin' })
  let body: unknown
  try {
    body = await res.json()
  } catch {
    body = undefined
  }
  return { status: res.status, body: body && typeof body === 'object' ? (body as Record<string, unknown>) : {} }
}

/** Server message of an error answer (`{status, reason}` or `{error}`). */
export function serverMessage(body: Record<string, unknown>): string | null {
  if (typeof body.reason === 'string' && body.reason) return body.reason
  if (typeof body.error === 'string' && body.error) return body.error
  return null
}
