import { describe, expect, it } from 'vitest'
import { missingPageTitle } from '../src/missing-page.js'

describe('missingPageTitle', () => {
  it('returns the title of a page that does not exist yet', () => {
    expect(missingPageTitle('Backup')).toBe('Backup')
    expect(missingPageTitle('Größe ändern')).toBe('Größe ändern')
  })

  it('strips the anchor and surrounding whitespace', () => {
    expect(missingPageTitle('  Backup #Restore')).toBe('Backup')
  })

  it('takes a dot alone for part of the title', () => {
    for (const title of ['llama.cpp', 'Node.js', 'Release 1.6.2', 'ASP.NET', 'Dr. No']) {
      expect(missingPageTitle(title)).toBe(title)
    }
  })

  it('returns null for an empty target or an anchor alone', () => {
    for (const target of ['', '   ', '#section']) expect(missingPageTitle(target)).toBeNull()
  })

  it('returns null for paths', () => {
    for (const target of ['ops/backup', '../backup', './backup', '/backup']) {
      expect(missingPageTitle(target)).toBeNull()
    }
  })

  it('returns null for page ids only', () => {
    expect(missingPageTitle('p-abc123def4')).toBeNull()
    expect(missingPageTitle('p-abc123def4#setup')).toBeNull()
    expect(missingPageTitle('p-value')).toBe('p-value')
    expect(missingPageTitle('p-abc123def45')).toBe('p-abc123def45')
  })

  it('returns null for file names, in any case', () => {
    for (const target of ['index.md', 'a.html', 'Plan.PDF', 'x.jpeg', 'x.drawio.svg', 'b.xlsx', 'c.zip', 'd.tar.gz', 'e.csv', 'f.txt']) {
      expect(missingPageTitle(target)).toBeNull()
    }
  })
})
