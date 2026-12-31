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
