import { strFromU8, unzipSync } from 'fflate'
import { fromHtml } from 'hast-util-from-html'
import { describe, expect, it } from 'vitest'
import {
  MAX_CLIP_IMAGES,
  buildClipHtml,
  buildClipZip,
  clipFileBase,
  clipOutcome,
  plainTextStart,
  readClipMessage,
  sameClip,
  type Clip,
} from './clip'
import type { JobEvent, JobView } from './import-job'

const PNG = btoa('png bytes')

function message(clip: Record<string, unknown> = {}, over: Record<string, unknown> = {}): unknown {
  return {
    type: 'f451-clip',
    version: 1,
    clip: {
      title: 'A page',
      url: 'https://example.org/a',
      html: '<p>Text</p>',
      images: [{ name: 'image-1.png', type: 'image/png', data: PNG }],
      omitted: [],
      ...clip,
    },
    ...over,
  }
}

function read(clip: Record<string, unknown> = {}): Clip {
  const result = readClipMessage(message(clip))
  if (!result?.ok) throw new Error('expected a clip')
  return result.clip
}

/** base64 of `bytes` zero bytes (`bytes` divisible by 3). */
function zeros(bytes: number): string {
  return 'A'.repeat((bytes / 3) * 4)
}

const MB = 1024 * 1024
const NINE_MB = 9 * MB
const page = { title: 'A page', url: 'https://example.org/a', html: '<p>Text</p>', sourceLabel: 'Source', clippedOn: 'clipped on May 1' }

describe('readClipMessage', () => {
  it('reads the target set in the extension and ignores a malformed one', () => {
    const preset = { space: 'notes', parentId: 'p-1' }
    expect(readClipMessage(message({}, { preset }))).toMatchObject({ ok: true, preset })
    expect(readClipMessage(message({}, { preset: { space: 'notes', parentId: 1 } }))).toMatchObject({ ok: true, preset: null })
  })

  it('reads a clip', () => {
    expect(readClipMessage(message({ omitted: [{ url: 'https://x/y.png', reason: 'size' }] }))).toEqual({
      ok: true,
      clip: {
        title: 'A page',
        url: 'https://example.org/a',
        html: '<p>Text</p>',
        images: [{ name: 'image-1.png', data: PNG }],
        omitted: [{ url: 'https://x/y.png', reason: 'size' }],
      },
      preset: null,
    })
  })

  it.each([
    ['null', null],
    ['a string', 'f451-clip'],
    ['another type', { type: 'webpackOk' }],
    ['the own answer', { type: 'f451-clip-received', version: 1 }],
  ])('ignores %s', (_label, data) => {
    expect(readClipMessage(data)).toBeNull()
  })

  it.each([
    ['another version', message({}, { version: 2 })],
    ['a missing clip', message({}, { clip: undefined })],
    ['a missing title', message({ title: undefined })],
    ['HTML that is no string', message({ html: 1 })],
    ['a javascript: address', message({ url: 'javascript:alert(1)' })],
    ['a file: address', message({ url: 'file:///etc/passwd' })],
    ['a relative address', message({ url: '/a' })],
    ['images that are no list', message({ images: {} })],
    ['a missing omitted list', message({ omitted: undefined })],
    ['image data that is not base64', message({ images: [{ name: 'image-1.png', type: '', data: 'data:image/png' }] })],
  ])('refuses %s', (_label, data) => {
    expect(readClipMessage(data)).toEqual({ ok: false, reason: 'shape' })
  })

  it('takes images only with a name of the contract, each name once', () => {
    const names = ['image-1.png', '../image-2.png', 'image-3.html', 'photo.png', 'image-1.png', 'image-4.jpeg']
    const clip = read({ images: names.map((name) => ({ name, type: 'image/png', data: PNG })) })
    expect(clip.images.map((i) => i.name)).toEqual(['image-1.png', 'image-4.jpeg'])
    expect(clip.omitted.map((o) => o.url)).toEqual(['../image-2.png', 'image-3.html', 'photo.png', 'image-1.png'])
  })

  it('refuses more images than allowed', () => {
    const images = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ name: `image-${i + 1}.png`, type: 'image/png', data: PNG }))
    expect(readClipMessage(message({ images: images(MAX_CLIP_IMAGES) }))).toMatchObject({ ok: true })
    expect(readClipMessage(message({ images: images(MAX_CLIP_IMAGES + 1) }))).toEqual({ ok: false, reason: 'size' })
  })

  it('refuses an image over 10 MB and a clip over 25 MB', () => {
    const image = (n: number, bytes: number) => ({ name: `image-${n}.png`, type: 'image/png', data: zeros(bytes) })
    expect(readClipMessage(message({ images: [image(1, NINE_MB), image(2, NINE_MB)] }))).toMatchObject({ ok: true })
    expect(readClipMessage(message({ images: [image(1, 12 * MB)] }))).toEqual({ ok: false, reason: 'size' })
    expect(readClipMessage(message({ images: [1, 2, 3].map((n) => image(n, NINE_MB)) }))).toEqual({
      ok: false,
      reason: 'size',
    })
  })

  it('uses the host as title of an untitled page', () => {
    expect(read({ title: ' \n ' }).title).toBe('example.org')
  })

  it('maps an unknown omit reason to "error"', () => {
    expect(read({ omitted: [{ url: 'x', reason: 'new' }] }).omitted).toEqual([{ url: 'x', reason: 'error' }])
  })
})

describe('sameClip', () => {
  it('recognises a repeated message and tells two clips apart', () => {
    expect(sameClip(read(), read())).toBe(true)
    expect(sameClip(read(), read({ html: '<p>Other</p>' }))).toBe(false)
    expect(sameClip(read(), read({ images: [] }))).toBe(false)
  })
})

describe('plainTextStart', () => {
  it('separates blocks, keeps inline text together and leaves out scripts', () => {
    const html = '<h1>Title</h1><p>One w<b>or</b>d<br>next</p><script>alert(1)</script><style>p{}</style>'
    expect(plainTextStart(html)).toBe('Title One word next')
  })

  it('returns text, not markup', () => {
    expect(plainTextStart('<p>1 &lt; 2 &amp;&amp; <img src=x onerror=alert(1)>ok</p>')).toBe('1 < 2 && ok')
  })

  it('cuts long text', () => {
    expect(plainTextStart('<p>abcdef</p>', 3)).toBe('abc …')
  })
})

describe('buildClipHtml', () => {
  it('puts the title in the head and the source line first in <main>', () => {
    const html = buildClipHtml(page)
    expect(html).toContain('<title>A page</title>')
    expect(html).toContain(
      '<main>\n<p>Source: <a href="https://example.org/a">https://example.org/a</a>, clipped on May 1</p>\n<p>Text</p>',
    )
  })

  it('escapes title, address and source line', () => {
    const html = buildClipHtml({
      ...page,
      title: '</title><script>alert(1)</script>',
      url: 'https://example.org/?a="><script>&b=\'',
      sourceLabel: '<b>Source</b>',
      clippedOn: '<i>today</i>',
    })
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>')
    expect(html).not.toContain('<i>')
    expect(html).toContain('<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>')
    expect(html).toContain('href="https://example.org/?a=&quot;&gt;&lt;script&gt;&amp;b=&#39;"')
  })

  it('keeps everything in the first <main>, whatever the foreign HTML closes', () => {
    const html = buildClipHtml({ ...page, html: '<p>One</p></main></body></html><p>Two</p><main><p>Three</p></main>' })
    const body = html.slice(html.indexOf('<main>'), html.lastIndexOf('</main>'))
    for (const text of ['Source', 'One', 'Two', 'Three']) expect(body).toContain(text)
    // Exactly one <main> below <body>, with nothing but whitespace beside it.
    interface Node { type: string; tagName?: string; value?: string; children?: Node[] }
    const root = fromHtml(html) as unknown as Node
    const htmlNode = root.children!.find((n) => n.tagName === 'html')!
    const bodyNode = htmlNode.children!.find((n) => n.tagName === 'body')!
    expect(bodyNode.children!.filter((n) => n.type !== 'text' || n.value!.trim() !== '').map((n) => n.tagName)).toEqual([
      'main',
    ])
  })
})

describe('clipFileBase', () => {
  const at = new Date('2026-12-31T10:20:30.456Z')

  it('is safe as a file name and unique per clip', () => {
    expect(clipFileBase('../a/b: "Größe" 100%', at)).toBe('a-b-Größe-100-20261231102030456')
    expect(clipFileBase('???', at)).toBe('clip-20261231102030456')
    expect(clipFileBase('A', at)).toBe(clipFileBase('A', new Date(at)))
    expect(clipFileBase('A', at)).not.toBe(clipFileBase('A', new Date(at.getTime() + 1)))
  })

  it('shortens long titles', () => {
    expect(clipFileBase('x'.repeat(300), at)).toBe(`${'x'.repeat(60)}-20261231102030456`)
  })
})

describe('buildClipZip', () => {
  it('holds one HTML file with the entered title and the images', async () => {
    const at = new Date('2026-12-31T10:20:30.456Z')
    const { blob, name } = buildClipZip(read(), { title: 'My title', sourceLabel: 'Source', clippedOn: 'today' }, at)
    expect(name).toBe('My-title-20261231102030456.zip')
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    expect(Object.keys(files).sort()).toEqual(['My-title-20261231102030456.html', 'image-1.png'])
    expect(strFromU8(files['image-1.png']!)).toBe('png bytes')
    expect(strFromU8(files['My-title-20261231102030456.html']!)).toContain('<title>My title</title>')
  })

  it('is not compressed (the import refuses a ratio above ten)', () => {
    const clip = read({ html: '<p>same</p>'.repeat(10_000) })
    const { blob } = buildClipZip(clip, { title: 'A', sourceLabel: 'Source', clippedOn: 'today' }, new Date())
    expect(blob.size).toBeGreaterThan(clip.html.length)
  })
})

describe('clipOutcome', () => {
  function view(events: JobEvent[], over: Partial<JobView> = {}): JobView {
    return {
      id: 'j1',
      kind: 'import-file',
      space: 'demo',
      status: 'done',
      startedAt: '2026-12-31T10:00:00.000Z',
      finishedAt: '2026-12-31T10:00:01.000Z',
      total: 1,
      done: 1,
      events,
      counts: {},
      report: null,
      phase: null,
      ...over,
    }
  }

  it('links to the review of the created page', () => {
    expect(clipOutcome(view([{ status: 'created', title: 'A', pageId: 'p-a', link: 'review' }]))).toEqual({
      kind: 'done',
      href: '/wiki/demo/p-a/review',
    })
  })

  it('links to the page that is in the way', () => {
    expect(clipOutcome(view([{ status: 'failed', title: 'A', reason: '409: exists', existingId: 'p-b' }]))).toEqual({
      kind: 'exists',
      href: '/wiki/demo/p-b/review',
      pageId: 'p-b',
    })
  })

  it('tells an open draft and unchanged content apart from a new draft', () => {
    const skipped = (reason: string) => view([{ status: 'skipped', title: 'A', pageId: 'p-a', link: 'page', reason }])
    expect(clipOutcome(skipped('draft already open'))).toEqual({ kind: 'draft-open', href: '/wiki/demo/p-a/review' })
    expect(clipOutcome(skipped('unchanged'))).toEqual({ kind: 'unchanged', href: '/wiki/demo/p-a' })
  })

  it('is failed when the page failed, although the job is done', () => {
    expect(clipOutcome(view([{ status: 'failed', title: 'A', reason: '409: exists' }]))).toEqual({
      kind: 'failed',
      reason: '409: exists',
    })
  })

  it('is failed without a page', () => {
    expect(clipOutcome(view([], { status: 'failed' }))).toEqual({ kind: 'failed', reason: null })
  })
})
