import { describe, expect, it } from 'vitest'
import { describeBrokenEntry, groupReport, type BrokenEntry, type BrokenLinksReportRow } from './broken-links.js'
import { t as translate } from './i18n/format.js'
import { de } from './i18n/messages/de/index.js'
import { en } from './i18n/messages/en/index.js'
import type { Messages, T } from './i18n/types.js'

const tFor =
  (messages: Messages): T =>
  (key, params) =>
    translate(messages, key, params)

const link = (rawTarget: string): BrokenEntry => ({ rawTarget, type: 'link', label: '' })
const relation = (rawTarget: string, label: string): BrokenEntry => ({ rawTarget, type: 'relation', label })
const row = (pageId: string, ...entries: BrokenEntry[]): BrokenLinksReportRow => ({
  pageId,
  title: `Title ${pageId}`,
  path: `${pageId}/index.md`,
  entries,
})

describe('describeBrokenEntry', () => {
  it('names a link in the UI language', () => {
    expect(describeBrokenEntry(link('x'), tFor(de))).toBe('Verweis')
    expect(describeBrokenEntry(link('x'), tFor(en))).toBe('Link')
  })

  it('names a relation with its type', () => {
    expect(describeBrokenEntry(relation('x', 'depends_on'), tFor(de))).toBe('Beziehung „depends_on“')
    expect(describeBrokenEntry(relation('x', 'depends_on'), tFor(en))).toBe('Relation “depends_on”')
  })
})

describe('groupReport', () => {
  it('returns two empty lists for an empty report', () => {
    expect(groupReport([])).toEqual({ missing: [], broken: [] })
  })

  it('groups missing pages by title, ignoring case and anchor, in the first spelling', () => {
    const { missing, broken } = groupReport([row('a', link('Backup')), row('b', link('backup#Restore'))])
    expect(missing).toEqual([
      {
        title: 'Backup',
        pages: [
          { pageId: 'a', title: 'Title a' },
          { pageId: 'b', title: 'Title b' },
        ],
      },
    ])
    expect(broken).toEqual([])
  })

  it('counts a page once per title', () => {
    const { missing } = groupReport([row('a', link('Backup'), link('BACKUP'), relation('Backup', 'depends_on'))])
    expect(missing).toHaveLength(1)
    expect(missing[0]!.pages).toHaveLength(1)
  })

  it('sorts by the number of linking pages, then by title', () => {
    const { missing } = groupReport([
      row('a', link('Zebra'), link('Monitoring'), link('Alpha')),
      row('b', link('Monitoring')),
    ])
    expect(missing.map((m) => m.title)).toEqual(['Monitoring', 'Alpha', 'Zebra'])
  })

  it('keeps really broken entries per page and drops pages without any', () => {
    const { missing, broken } = groupReport([
      row('a', link('../gone/index.md'), link('Backup')),
      row('b', link('Backup')),
      row('c', relation('p-abc123def4', 'depends_on')),
    ])
    expect(broken).toEqual([
      row('a', link('../gone/index.md')),
      row('c', relation('p-abc123def4', 'depends_on')),
    ])
    expect(missing.map((m) => m.title)).toEqual(['Backup'])
  })
})
