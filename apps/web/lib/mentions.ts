/** Unlinked mentions (f451#99): response checks and error mapping for
 *  `components/unlinked-mentions.tsx`. */

export interface Mention {
  id: string
  title: string
  excerpt: string
}

/** Answer of `GET /api/pages/:id/mentions`. */
export interface MentionsResponse {
  canLink: boolean
  mentions: Mention[]
}

export type LinkErrorKey =
  | 'read.mentions.errors.draftPending'
  | 'read.mentions.errors.noMention'
  | 'read.mentions.errors.forbidden'
  | 'read.mentions.errors.linkFailed'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isMention(value: unknown): value is Mention {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.excerpt === 'string'
  )
}

/** The checked list answer, or `null` if the body has another shape. */
export function parseMentions(body: unknown): MentionsResponse | null {
  if (!isRecord(body) || typeof body.canLink !== 'boolean') return null
  if (!Array.isArray(body.mentions) || !body.mentions.every(isMention)) return null
  return { canLink: body.canLink, mentions: body.mentions }
}

/** Whether the answer of `POST …/mentions/link` names the opened review. */
export function isLinkResult(body: unknown): boolean {
  return isRecord(body) && isRecord(body.review) && typeof body.review.number === 'number'
}

/** Message for a failed link request, from HTTP status and body. */
export function linkErrorKey(status: number, body: unknown): LinkErrorKey {
  const code = isRecord(body) ? body.status : undefined
  if (status === 409 && code === 'draft_pending') return 'read.mentions.errors.draftPending'
  if (status === 422 && code === 'no_mention') return 'read.mentions.errors.noMention'
  if (status === 403) return 'read.mentions.errors.forbidden'
  return 'read.mentions.errors.linkFailed'
}
