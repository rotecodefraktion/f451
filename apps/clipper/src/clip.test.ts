import { describe, expect, it } from 'vitest'
import { buildClip, imageMarker, type PageImage } from './clip.js'
import type { ImageResult } from './images.js'

const MARKER = 'f451-image-0b9e'
const URL_OF_PAGE = 'https://example.com/page'

function clip(images: PageImage[], loaded: [string, ImageResult][], title = 'Title') {
  const html = `<p>${images.map((_, index) => imageMarker(MARKER, index)).join('|')}</p>`
  return buildClip({ title, html, images }, URL_OF_PAGE, MARKER, new Map(loaded))
}

describe('buildClip', () => {
  it('names loaded images and refers to them', () => {
    const a = 'https://example.com/a.png'
    const b = 'https://example.com/b'
    const result = clip(
      [{ address: a, alt: 'A' }, { address: b, alt: '' }, { address: a, alt: 'again' }],
      [
        [a, { type: 'image/png', size: 3, data: 'AAAA' }],
        [b, { type: 'image/jpeg', size: 3, data: 'BBBB' }],
      ],
    )
    expect(result).toEqual({
      title: 'Title',
      url: URL_OF_PAGE,
      html: '<p><img src="image-1.png" alt="A">|<img src="image-2.jpg" alt="">|<img src="image-1.png" alt="again"></p>',
      images: [
        { name: 'image-1.png', type: 'image/png', data: 'AAAA' },
        { name: 'image-2.jpg', type: 'image/jpeg', data: 'BBBB' },
      ],
      omitted: [],
    })
  })

  it('turns an omitted image into a link and escapes page text', () => {
    const address = 'https://cdn.example.com/a.png?x=1&y=2'
    const result = clip([{ address, alt: '"<b>$&' }, { address, alt: '' }], [[address, { omitted: 'permission' }]])
    expect(result.html).toBe(
      '<p><a href="https://cdn.example.com/a.png?x=1&amp;y=2">&quot;&lt;b&gt;$&amp;</a>|' +
        '<a href="https://cdn.example.com/a.png?x=1&amp;y=2">https://cdn.example.com/a.png?x=1&amp;y=2</a></p>',
    )
    expect(result.images).toEqual([])
    expect(result.omitted).toEqual([{ url: address, reason: 'permission' }])
  })

  it('leaves only the description of an omitted inline image', () => {
    const address = 'data:image/png;base64,AAAA'
    const result = clip([{ address, alt: 'Chart' }], [[address, { omitted: 'size' }]])
    expect(result.html).toBe('<p>Chart</p>')
    expect(result.omitted).toEqual([{ url: 'data:image/png', reason: 'size' }])
  })

  it('tidies the title and replaces an empty one by the address', () => {
    expect(clip([], [], ' A\n  title ').title).toBe('A title')
    expect(clip([], [], ' ').title).toBe(URL_OF_PAGE)
  })
})
