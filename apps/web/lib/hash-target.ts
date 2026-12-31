/**
 * Fallback for links to anchors from inline HTML (#118). The renderer prefixes
 * those ids with `user-content-` and rewrites links on the same page; a link
 * from another page still carries the bare name. Pure so it can be tested
 * without a DOM: the caller says which ids exist.
 */

const ID_PREFIX = 'user-content-'

/** The prefixed id a `location.hash` stands for, or null when the hash is
 *  empty, already names an element, or has no prefixed counterpart. */
export function fallbackAnchorId(hash: string, hasId: (id: string) => boolean): string | null {
  const fragment = hash.replace(/^#/, '')
  if (fragment === '') return null
  let id = fragment
  try {
    id = decodeURIComponent(fragment)
  } catch {
    // Malformed escape: compare the fragment as it is.
  }
  if (hasId(id)) return null
  const prefixed = ID_PREFIX + id
  return hasId(prefixed) ? prefixed : null
}
