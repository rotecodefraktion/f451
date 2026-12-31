import { describe, expect, it } from 'vitest'
import { htmlToPlainText } from '../src/indexer/index-space.js'

describe('htmlToPlainText', () => {
  it('strips tags and decodes entities once', () => {
    expect(htmlToPlainText('<p>Tom &amp; Jerry</p><p>&quot;x&quot;</p>')).toBe('Tom & Jerry "x"')
    expect(htmlToPlainText('<p>&amp;lt;</p>')).toBe('&lt;')
    expect(htmlToPlainText('<p>AT&#x26;T a &#x3C; b &#x26;lt;</p>')).toBe('AT&T a < b &lt;')
  })
})
