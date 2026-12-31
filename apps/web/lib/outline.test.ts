import { describe, expect, it } from 'vitest'
import { opensFully, type OutlinePage } from './outline'

const page = (id: string, headings: number): OutlinePage => ({
  id,
  title: id,
  depth: 1,
  headings: Array.from({ length: headings }, (_, i) => ({ text: `H${i}`, slug: `h${i}` })),
})

describe('opensFully', () => {
  it('counts titles and headings, up to 30 lines', () => {
    expect(opensFully({ pages: [page('a', 14), page('b', 14)], truncated: false })).toBe(true)
    expect(opensFully({ pages: [page('a', 14), page('b', 15)], truncated: false })).toBe(false)
  })
})
