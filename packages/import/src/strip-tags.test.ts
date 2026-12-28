import { describe, expect, it } from 'vitest'
import { stripTags } from './strip-tags.js'

describe('stripTags', () => {
  it('removes tags and keeps the text', () => {
    expect(stripTags('a <b class="x">bold</b> c')).toBe('a bold c')
    expect(stripTags('1 > 0')).toBe('1 > 0')
    expect(stripTags('')).toBe('')
  })

  it('leaves no tag behind when tags are nested or unterminated', () => {
    expect(stripTags('<<b>script>x')).toBe('script>x')
    expect(stripTags('a<script')).toBe('a')
  })
})
