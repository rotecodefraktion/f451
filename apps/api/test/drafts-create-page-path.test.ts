import { describe, expect, it } from 'vitest'
import { normalizeTitle, pathSegmentFromTitle } from '../src/drafts/create-page.js'

/**
 * `pathSegmentFromTitle` (Phase 2d Task 5, Fix-Runde 2 — Finding „Pfad-Slug aus
 * Titeln ist nicht git-pfadsicher"): reiner Unit-Test ohne Container, deckt die
 * Slug-Härtung isoliert ab. Der Integrations-Beweis (Forgejo akzeptiert den
 * gehärteten Pfad tatsächlich) liegt in `create-page.test.ts`.
 */
describe('pathSegmentFromTitle', () => {
  it('lässt einen normalen Titel unverändert (identisch zu slugify)', () => {
    expect(pathSegmentFromTitle('Neue Seite')).toBe('neue-seite')
  })

  it('strippt einen führenden Bindestrich, den slugify aus "- Titel" erzeugt', () => {
    // slugify("- Strich zuerst") -> "--strich-zuerst" (jedes Leerzeichen wird
    // einzeln zu '-', siehe packages/markdown/src/slug.ts) — git-unsicher als
    // erstes Pfadsegment.
    expect(pathSegmentFromTitle('- Strich zuerst')).toBe('strich-zuerst')
  })

  it('strippt einen abschließenden Bindestrich', () => {
    expect(pathSegmentFromTitle('Strich am Ende -')).toBe('strich-am-ende')
  })

  it('strippt mehrfache Bindestriche an beiden Rändern', () => {
    expect(pathSegmentFromTitle('--- Titel ---')).toBe('titel')
  })

  it('liefert null für einen Titel ohne verwertbare Zeichen (leerer Slug)', () => {
    expect(pathSegmentFromTitle('!!!')).toBeNull()
  })

  it('liefert null für einen Titel, der nur aus Bindestrichen/Leerzeichen besteht', () => {
    expect(pathSegmentFromTitle('---')).toBeNull()
    expect(pathSegmentFromTitle('- - -')).toBeNull()
  })

  it('lässt einen inneren Bindestrich unangetastet', () => {
    expect(pathSegmentFromTitle('Vor-Nachbereitung')).toBe('vor-nachbereitung')
  })

  it('handles a long run of hyphens or spaces in linear time', { timeout: 2000 }, () => {
    const hyphens = '-'.repeat(500_000)
    expect(pathSegmentFromTitle(`a${hyphens}b`)).toBe(`a${hyphens}b`)
    expect(pathSegmentFromTitle(`a${' '.repeat(500_000)}b`)).toBe(`a${hyphens}b`)
  })
})

describe('normalizeTitle', () => {
  it('turns line breaks and the space around them into one space', () => {
    expect(normalizeTitle('a \n \n b')).toBe('a b')
    expect(normalizeTitle('\r\n a\r\nb \n')).toBe('a b')
    expect(normalizeTitle('a  b')).toBe('a  b')
  })

  it('handles a long run of spaces in linear time', { timeout: 2000 }, () => {
    const title = `a${' '.repeat(500_000)}b`
    expect(normalizeTitle(title)).toBe(title)
  })
})
