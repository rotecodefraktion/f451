import { describe, expect, it } from 'vitest'
import { buildTagEntries } from '../src/routes/tags.js'

const rows = (pageId: string, ...tags: string[]) => tags.map((tag) => ({ pageId, tag }))

describe('buildTagEntries', () => {
  it('returns nothing for no rows', () => {
    expect(buildTagEntries([])).toEqual([])
  })

  it('counts a page once under a parent it reaches several times', () => {
    expect(buildTagEntries([...rows('p1', 'a', 'a/b', 'a/c'), ...rows('p2', 'a/b')])).toEqual([
      { tag: 'a', count: 1, total: 2 },
      { tag: 'a/b', count: 2, total: 2 },
      { tag: 'a/c', count: 1, total: 1 },
    ])
  })

  it('adds parents that exist only as a prefix', () => {
    expect(buildTagEntries(rows('p1', 'a/b/c'))).toEqual([
      { tag: 'a', count: 0, total: 1 },
      { tag: 'a/b', count: 0, total: 1 },
      { tag: 'a/b/c', count: 1, total: 1 },
    ])
  })

  it('does not treat a shared text prefix as a parent', () => {
    expect(buildTagEntries([...rows('p1', 'ops'), ...rows('p2', 'opsx')])).toEqual([
      { tag: 'ops', count: 1, total: 1 },
      { tag: 'opsx', count: 1, total: 1 },
    ])
  })

  it('adds no empty parent for a leading slash', () => {
    expect(buildTagEntries(rows('p1', '/a'))).toEqual([{ tag: '/a', count: 1, total: 1 }])
  })
})
