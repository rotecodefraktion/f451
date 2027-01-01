// Tells a link to a page that does not exist yet from a really broken one. Keep this file
// free of imports: client components may use it without pulling in the pipeline.

/** Generated page id (`apps/api/src/indexer/page-id.ts`). */
const PAGE_ID = /^p-[a-z0-9]{10}$/

/** Extensions that mark a target as a file. Source and config files are left out on
 *  purpose: `llama.cpp` or `Node.js` are page titles. */
const FILE_EXTENSION = new RegExp(
  `\\.(?:${[
    'md|markdown|html?|pdf|txt|rtf|csv|tsv',
    'png|jpe?g|gif|svg|webp|avif|bmp|ico|tiff?|heic|drawio|excalidraw',
    'docx?|xlsx?|pptx?|od[tsp]',
    'zip|tar|t?gz|7z|rar',
    'mp[34]|m4a|wav|ogg|mov|webm',
  ].join('|')})$`,
  'i',
)

/** An address, not a title. A list, because `2026: a review` is a title. */
const SCHEME = /^(?:tel|sms|mailto|file|data|javascript|obsidian):/i

/** `[text](Foo%20Bar)` means the page "Foo Bar"; `100%` stays as it is. */
function decoded(target: string): string {
  try {
    return decodeURIComponent(target)
  } catch {
    return target
  }
}

/** The title of the page an unresolvable link target asks for, without `#anchor`. `null`:
 *  no title but a broken link — empty, a path, a page id or a file name. */
export function missingPageTitle(rawTarget: string): string | null {
  const hash = rawTarget.indexOf('#')
  const title = decoded(hash === -1 ? rawTarget : rawTarget.slice(0, hash)).trim()
  if (title === '' || title.includes('/') || PAGE_ID.test(title)) return null
  if (FILE_EXTENSION.test(title) || SCHEME.test(title)) return null
  return title
}
