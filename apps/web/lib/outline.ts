/** One page of the document outline, as `GET /api/pages/:id/outline` returns it
 *  (f451#174): `depth` 0 is the top of the document, 1 its subpages. */
export interface OutlinePage {
  id: string
  title: string
  depth: number
  headings: Array<{ text: string; slug: string }>
}

export interface Outline {
  pages: OutlinePage[]
  /** The document has more pages than the API lists. */
  truncated: boolean
}

/** Longest outline that is shown fully open. In a flat space every page is a
 *  sibling, and all their headings would push the rest of the rail away. */
const MAX_OPEN_LINES = 30

/** Whether the headings of all pages are open, or only those of the current one. */
export function opensFully(outline: Outline): boolean {
  return outline.pages.reduce((lines, page) => lines + 1 + page.headings.length, 0) <= MAX_OPEN_LINES
}
