import { describe, expect, it, vi } from 'vitest'
import {
  imageRoute,
  imageType,
  loadImages,
  MAX_CLIP_BYTES,
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  parseSrcset,
  pickFromSrcset,
  pickImageAddress,
  type ImageResult,
} from './images.js'

const PAGE = 'https://example.com'

describe('parseSrcset', () => {
  it('reads descriptors and keeps commas inside addresses', () => {
    expect(parseSrcset('/w_300,h_200/a.jpg 300w, /b.jpg 2x,\n /c.jpg')).toEqual([
      { address: '/w_300,h_200/a.jpg', descriptor: '300w' },
      { address: '/b.jpg', descriptor: '2x' },
      { address: '/c.jpg', descriptor: '' },
    ])
  })

  it('accepts a candidate without descriptor before the comma', () => {
    expect(parseSrcset('a.jpg, b.jpg 2x').map(({ address }) => address)).toEqual(['a.jpg', 'b.jpg'])
  })

  it('is empty for an empty value', () => {
    expect(parseSrcset(' ')).toEqual([])
  })
})

describe('pickFromSrcset', () => {
  it('takes the largest candidate up to 2000 pixels', () => {
    expect(pickFromSrcset('s.jpg 640w, l.jpg 4000w, m.jpg 1280w')).toBe('m.jpg')
    expect(pickFromSrcset('a.jpg, b.jpg 2x, c.jpg 3x')).toBe('b.jpg')
  })

  it('takes the smallest one if all are larger', () => {
    expect(pickFromSrcset('xl.jpg 5000w, l.jpg 3000w')).toBe('l.jpg')
  })

  it('has no answer without candidates', () => {
    expect(pickFromSrcset(null)).toBeUndefined()
  })
})

describe('pickImageAddress', () => {
  const pick = (attributes: Record<string, string>, sources: string[] = []) =>
    pickImageAddress((name) => attributes[name] ?? null, sources, `${PAGE}/docs/`)

  it('resolves src against the page', () => {
    expect(pick({ src: 'a.png' })).toBe(`${PAGE}/docs/a.png`)
  })

  it('prefers lazy-loading attributes to the placeholder', () => {
    expect(pick({ src: 'spinner.gif', 'data-src': '/real.png' })).toBe(`${PAGE}/real.png`)
    expect(pick({ src: 'data:image/gif;base64,AAAA', 'data-srcset': 'x.png 800w' })).toBe(`${PAGE}/docs/x.png`)
  })

  it('ignores lazy-loading attributes that hold no address', () => {
    expect(pick({ src: 'a.png', 'data-original': '4711' })).toBe(`${PAGE}/docs/a.png`)
  })

  it('uses the sources of a picture instead of an inline placeholder', () => {
    expect(pick({ src: 'data:image/gif;base64,AAAA' }, ['b.webp 1x'])).toBe(`${PAGE}/docs/b.webp`)
  })

  it('keeps an inline image if there is nothing else', () => {
    expect(pick({ src: 'data:image/png;base64,AAAA' })).toBe('data:image/png;base64,AAAA')
    expect(pick({})).toBeUndefined()
  })
})

describe('imageRoute', () => {
  it('needs the permission only for other hosts', () => {
    expect(imageRoute(`${PAGE}/a.png`, PAGE, false)).toBe('tab')
    expect(imageRoute(`blob:${PAGE}/1`, PAGE, false)).toBe('tab')
    expect(imageRoute('data:image/png;base64,AAAA', PAGE, false)).toBe('extension')
    expect(imageRoute('https://cdn.example.com/a.png', PAGE, false)).toBe('permission')
    expect(imageRoute('https://cdn.example.com/a.png', PAGE, true)).toBe('extension')
  })
})

describe('imageType', () => {
  it('normalises the declared type', () => {
    expect(imageType('image/svg+xml; charset=utf-8', `${PAGE}/a`)).toBe('image/svg+xml')
    expect(imageType('image/jpg', `${PAGE}/a`)).toBe('image/jpeg')
  })

  it('falls back to the extension if no type is declared', () => {
    expect(imageType('application/octet-stream', `${PAGE}/a.JPEG?x=1`)).toBe('image/jpeg')
    expect(imageType('', `${PAGE}/a`)).toBeUndefined()
  })

  it('rejects what f451 does not take', () => {
    expect(imageType('text/html', `${PAGE}/a.png`)).toBeUndefined()
    expect(imageType('image/avif', `${PAGE}/a.avif`)).toBeUndefined()
  })
})

describe('loadImages', () => {
  const image = (size: number): ImageResult => ({ type: 'image/png', size, data: 'AAAA' })
  const run = (addresses: string[], load: (address: string) => ImageResult, usedBytes = 0) =>
    loadImages(addresses, { pageOrigin: PAGE, allSites: false, usedBytes, load: async (address) => load(address) })

  it('loads each address once', async () => {
    const load = vi.fn(() => image(1))
    const results = await run([`${PAGE}/a.png`, `${PAGE}/a.png`], load)
    expect(load).toHaveBeenCalledTimes(1)
    expect(results.get(`${PAGE}/a.png`)).toEqual(image(1))
  })

  it('does not try images of other hosts without the permission', async () => {
    const load = vi.fn(() => image(1))
    const results = await run(['https://cdn.example.com/a.png'], load)
    expect(load).not.toHaveBeenCalled()
    expect(results.get('https://cdn.example.com/a.png')).toEqual({ omitted: 'permission' })
  })

  it('stops at the maximum number', async () => {
    const addresses = Array.from({ length: MAX_IMAGES + 2 }, (_, index) => `${PAGE}/${index}.png`)
    const load = vi.fn(() => image(1))
    const results = await run(addresses, load)
    expect(load).toHaveBeenCalledTimes(MAX_IMAGES)
    expect(results.get(addresses[MAX_IMAGES - 1])).toEqual(image(1))
    expect(results.get(addresses[MAX_IMAGES])).toEqual({ omitted: 'count' })
  })

  it('leaves out what is too large on its own or in total', async () => {
    const sizes: Record<string, number> = {
      [`${PAGE}/huge.png`]: MAX_IMAGE_BYTES + 1,
      [`${PAGE}/1.png`]: MAX_IMAGE_BYTES,
      [`${PAGE}/2.png`]: MAX_IMAGE_BYTES,
      [`${PAGE}/3.png`]: MAX_IMAGE_BYTES,
      [`${PAGE}/small.png`]: 10,
    }
    const results = await run(Object.keys(sizes), (address) => image(sizes[address]))
    const omitted = [...results].filter(([, result]) => 'omitted' in result).map(([address]) => address)
    expect(omitted).toEqual([`${PAGE}/huge.png`, `${PAGE}/3.png`])
  })

  it('counts the text of the clip', async () => {
    const results = await run([`${PAGE}/a.png`], () => image(2), MAX_CLIP_BYTES - 1)
    expect(results.get(`${PAGE}/a.png`)).toEqual({ omitted: 'size' })
  })

  it('reports failures and unusable types as error', async () => {
    const results = await run([`${PAGE}/a.png`, `${PAGE}/b.png`], (address) =>
      address.endsWith('a.png') ? { omitted: 'error' } : { type: 'text/html', size: 1, data: 'AAAA' },
    )
    expect([...results.values()]).toEqual([{ omitted: 'error' }, { omitted: 'error' }])
  })
})
