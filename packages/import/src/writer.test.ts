import { describe, expect, it, vi } from 'vitest'
import { F451ApiError, type TreeNode } from './api.js'
import type { ImportEvent, ImportNode, ImportOptions, ImportTree } from './model.js'
import { importTree, MAX_UPLOAD, scanExisting, type WriterApi } from './writer.js'

function fakeApi() {
  return {
    tree: vi.fn<WriterApi['tree']>(async () => []),
    raw: vi.fn<WriterApi['raw']>(async () => ''),
    createPage: vi.fn<WriterApi['createPage']>(async (p) => {
      const id = `p-${p.title.toLowerCase()}`
      return { id, path: `${id}.md`, baseSha: `sha-${id}`, content: '' }
    }),
    getDraft: vi.fn<WriterApi['getDraft']>(async () => null),
    openDraft: vi.fn<WriterApi['openDraft']>(async () => ({ baseSha: 'sha-open', content: '' })),
    putDraft: vi.fn<WriterApi['putDraft']>(async () => ({ newSha: 'sha-new' })),
    uploadMedia: vi.fn<WriterApi['uploadMedia']>(async (_id, name) => ({ path: `_media/${name}`, markdown: '', kind: 'image' })),
    requestReview: vi.fn<WriterApi['requestReview']>(async () => ({ number: 1, url: 'https://pr/1' })),
    release: vi.fn<WriterApi['release']>(async () => ({ mergeSha: 'sha-merge' })),
    reorder: vi.fn<WriterApi['reorder']>(async () => undefined),
    media: vi.fn<WriterApi['media']>(async () => null),
    discardDraft: vi.fn<WriterApi['discardDraft']>(async () => undefined),
  }
}

function node(id: string, title: string, extra: Partial<ImportNode> = {}): ImportNode {
  return {
    sourceRef: { type: 'bookstack', id, url: `https://b/${id}` },
    title,
    markdown: `body ${id}`,
    tags: [],
    children: [],
    media: [],
    order: 0,
    ...extra,
  }
}

function tree(root: ImportNode[]): ImportTree {
  return { root, droppedHtml: {}, drawingsAsPng: [], failed: [], mediaSkipped: [] }
}

const OPTS: ImportOptions = { update: false, release: false, dryRun: false }
const TARGET = { space: 's' }

function putFor(api: ReturnType<typeof fakeApi>, pageId: string): string | undefined {
  return api.putDraft.mock.calls.find((c) => c[0] === pageId)?.[1]
}

describe('importTree', () => {
  it('creates parents before children and resolves links', async () => {
    const api = fakeApi()
    const child = node('2', 'Child', { markdown: 'See [Up](source:1|https://b/1).' })
    const parent = node('1', 'Parent', { children: [child] })

    const report = await importTree(tree([parent]), TARGET, api, OPTS, () => {})

    expect(api.createPage).toHaveBeenCalledTimes(2)
    expect(api.createPage).toHaveBeenNthCalledWith(1, { space: 's', title: 'Parent' })
    expect(api.createPage).toHaveBeenNthCalledWith(2, { space: 's', title: 'Child', parentId: 'p-parent' })
    expect(putFor(api, 'p-child')).toContain('[[p-parent|Up]]')
    expect(api.requestReview).toHaveBeenCalledTimes(2)
    expect(api.requestReview).toHaveBeenCalledWith('p-parent')
    expect(api.requestReview).toHaveBeenCalledWith('p-child')
    expect(api.release).not.toHaveBeenCalled()
    expect(api.reorder).not.toHaveBeenCalled()
    expect(report.created.map((r) => r.pageId)).toEqual(['p-parent', 'p-child'])
  })

  it('releases and reorders siblings when asked to', async () => {
    const api = fakeApi()
    const a = node('1', 'A', { order: 1 })
    const b = node('2', 'B', { order: 0 })

    await importTree(tree([a, b]), TARGET, api, { ...OPTS, release: true }, () => {})

    expect(api.release).toHaveBeenCalledTimes(2)
    expect(api.release).toHaveBeenCalledWith('p-a', expect.objectContaining({ bump: 'major' }))
    expect(api.release).toHaveBeenCalledWith('p-b', expect.objectContaining({ bump: 'major' }))
    expect(api.reorder).toHaveBeenCalledTimes(1)
    expect(api.reorder).toHaveBeenCalledWith('s', null, ['p-b', 'p-a'])
  })

  it('records a 400 on create as failed and continues', async () => {
    const api = fakeApi()
    const createImpl = api.createPage.getMockImplementation()!
    api.createPage.mockImplementation(async (p) => {
      if (p.title === '???') throw new F451ApiError('bad', 400, { error: 'empty slug' })
      return createImpl(p)
    })
    const events: ImportEvent[] = []

    const report = await importTree(
      tree([node('1', '???', { order: 0 }), node('2', 'Good', { order: 1 })]),
      TARGET,
      api,
      OPTS,
      (e) => events.push(e),
    )

    expect(report.failed).toHaveLength(1)
    expect(report.failed[0].sourceId).toBe('1')
    expect(report.failed[0].reason).toContain('400')
    expect(report.created.map((r) => r.sourceId)).toEqual(['2'])
    expect(api.putDraft).toHaveBeenCalledTimes(1)
    expect(events).toContainEqual(expect.objectContaining({ kind: 'page', sourceId: '1', status: 'failed' }))
    // Phases mark the stretches without page events; `writing` precedes the
    // content events, while the create failure is reported during `creating`.
    expect(events.map((e) => (e.kind === 'phase' ? e.phase : e.kind))).toEqual([
      'start', 'creating', 'page', 'writing', 'page', 'done',
    ])
  })

  describe('update of an imported page', () => {
    const published = '---\nid: p-a\ntitle: A\nsource:\n  type: bookstack\n  id: "1"\nversion: 1.0.0\n---\n\n# A\n\n![x](_media/x.png)\n'
    const media = (bytes: number[]) => [{ name: 'x.png', bytes: new Uint8Array(bytes), mime: 'image/png', kind: 'image' as const, ref: '_media/x.png' }]
    const setup = () => {
      const api = fakeApi()
      api.tree.mockResolvedValue([{ id: 'p-a', title: 'A', path: 'a/index.md', archived: false, children: [] }])
      api.raw.mockResolvedValue(published)
      api.openDraft.mockResolvedValue({ baseSha: 'sha-a', content: published })
      api.media.mockResolvedValue(new Uint8Array([1, 2, 3]))
      return api
    }

    it('discards the draft when body, tags and media are unchanged', async () => {
      const api = setup()
      const report = await importTree(
        tree([node('1', 'A', { markdown: '# A\n\n![x](_media/x.png)\n', media: media([1, 2, 3]) })]),
        TARGET, api, { ...OPTS, update: true }, () => {},
      )
      expect(report.skipped).toEqual([expect.objectContaining({ sourceId: '1', reason: 'unchanged' })])
      expect(api.uploadMedia).not.toHaveBeenCalled()
      expect(api.discardDraft).toHaveBeenCalledWith('p-a')
      expect(api.requestReview).not.toHaveBeenCalled()
    })

    it('writes the draft when the only change is a missing origin', async () => {
      const api = setup()
      const page = node('1', 'A', { sourceRef: { type: 'bookstack', id: '1' }, markdown: '# A\n\n![x](_media/x.png)\n', media: media([1, 2, 3]) })
      const report = await importTree(tree([page]), TARGET, api, { ...OPTS, update: true, origin: 'vault-a.zip' }, () => {})
      expect(api.discardDraft).not.toHaveBeenCalled()
      expect(putFor(api, 'p-a')).toContain('origin: vault-a.zip')
      expect(report.updated.map((r) => r.sourceId)).toEqual(['1'])
    })

    it('reuses a stored diagram whose embedded XML is the same', async () => {
      const api = setup()
      const rendered = '<svg id="ge-svg-AAA" content="&lt;mxfile&gt;&lt;diagram id=&quot;a&quot;/&gt;&lt;/mxfile&gt;"><g/></svg>'
      const stored = '<svg xmlns="http://www.w3.org/2000/svg" id="ge-svg-BBB" content="&lt;mxfile&gt;&lt;diagram id=&#x22;a&#x22;/&gt;&lt;/mxfile&gt;"><g></g></svg>'
      api.media.mockResolvedValue(new TextEncoder().encode(stored))
      const drawing = [{ name: 'f.drawio.svg', bytes: new TextEncoder().encode(rendered), mime: 'image/svg+xml', kind: 'drawio' as const, ref: '_media/f.drawio.svg' }]
      api.raw.mockResolvedValue(published.replace('x.png', 'f.drawio.svg'))
      api.openDraft.mockResolvedValue({ baseSha: 'sha-a', content: published.replace('x.png', 'f.drawio.svg') })
      const report = await importTree(
        tree([node('1', 'A', { markdown: '# A\n\n![x](_media/f.drawio.svg)\n', media: drawing })]),
        TARGET, api, { ...OPTS, update: true }, () => {},
      )
      expect(api.uploadMedia).not.toHaveBeenCalled()
      expect(report.skipped).toEqual([expect.objectContaining({ reason: 'unchanged' })])
    })

    it('uploads only a changed file and opens a review', async () => {
      const api = setup()
      const report = await importTree(
        tree([node('1', 'A', { markdown: '# A\n\n![x](_media/x.png)\n', media: media([9, 9]) })]),
        TARGET, api, { ...OPTS, update: true }, () => {},
      )
      expect(api.uploadMedia).toHaveBeenCalledTimes(1)
      expect(api.discardDraft).not.toHaveBeenCalled()
      expect(report.updated.map((r) => r.sourceId)).toEqual(['1'])
    })

    it('reuses an unchanged file stored under a collision suffix', async () => {
      const api = setup()
      const stored = published.replace('x.png', 'foo-1.png')
      api.raw.mockResolvedValue(stored)
      api.openDraft.mockResolvedValue({ baseSha: 'sha-a', content: stored })
      api.media.mockImplementation(async (_id, name) => (name === 'foo-1.png' ? new Uint8Array([1, 2, 3]) : null))
      const foo = [{ name: 'foo.png', bytes: new Uint8Array([1, 2, 3]), mime: 'image/png', kind: 'image' as const, ref: '_media/foo.png' }]

      const report = await importTree(
        tree([node('1', 'A', { markdown: '# A\n\n![x](_media/foo.png)\n', media: foo })]),
        TARGET, api, { ...OPTS, update: true }, () => {},
      )

      expect(api.media).toHaveBeenCalledWith('p-a', 'foo-1.png', 'draft')
      expect(api.uploadMedia).not.toHaveBeenCalled()
      expect(api.putDraft).not.toHaveBeenCalled()
      expect(report.skipped).toEqual([expect.objectContaining({ sourceId: '1', reason: 'unchanged' })])
    })
  })

  it('skips an attachment the API refuses and keeps its source URL', async () => {
    const api = fakeApi()
    api.uploadMedia.mockImplementation(async (_id, name) => {
      if (name === 'doc.pdf') throw new F451ApiError('refused', 415, { error: 'type not allowed' })
      return { path: `_media/${name}`, markdown: '', kind: 'image' }
    })
    const events: ImportEvent[] = []
    const page = node('1', 'X', {
      markdown: '![a](_media/a.png)\n\n## Attachments\n\n- [Doc](_media/doc.pdf)\n',
      media: [
        { name: 'a.png', bytes: new Uint8Array(4), mime: 'image/png', kind: 'image', ref: '_media/a.png', sourceUrl: 'https://b/uploads/a.png' },
        { name: 'doc.pdf', bytes: new Uint8Array(4), mime: 'application/pdf', kind: 'file', ref: '_media/doc.pdf', sourceUrl: 'https://b/attachments/7' },
      ],
    })

    const report = await importTree(tree([page]), TARGET, api, OPTS, (e) => events.push(e))

    expect(report.created.map((r) => r.sourceId)).toEqual(['1'])
    expect(report.failed).toEqual([])
    expect(report.mediaSkipped).toEqual([{ sourceId: '1', name: 'doc.pdf', reason: expect.stringContaining('415') }])
    expect(events).toContainEqual(expect.objectContaining({ kind: 'media', name: 'doc.pdf', status: 'skipped' }))
    const content = putFor(api, 'p-x')
    expect(content).toContain('- [Doc](https://b/attachments/7)')
    expect(content).toContain('![a](_media/a.png)')
    expect(content).not.toContain('_media/doc.pdf')
  })

  it('fails the page and discards its draft on another upload error', async () => {
    const api = fakeApi()
    api.uploadMedia.mockRejectedValue(new F451ApiError('boom', 500, { error: 'internal' }))
    const page = node('1', 'X', {
      markdown: '![a](_media/a.png)',
      media: [{ name: 'a.png', bytes: new Uint8Array(4), mime: 'image/png', kind: 'image', ref: '_media/a.png' }],
    })

    const report = await importTree(tree([page]), TARGET, api, OPTS, () => {})

    expect(report.created).toEqual([])
    expect(report.failed).toEqual([expect.objectContaining({ sourceId: '1', pageId: 'p-x', reason: expect.stringContaining('500') })])
    expect(api.discardDraft).toHaveBeenCalledWith('p-x')
    expect(api.putDraft).not.toHaveBeenCalled()
  })

  it('treats a 409 whose draft has the same origin as imported with an open review', async () => {
    const api = fakeApi()
    api.createPage.mockImplementation(async (p) => {
      if (p.title === 'Book') throw new F451ApiError('conflict', 409, { error: 'exists', pageId: 'p-book' })
      throw new F451ApiError('conflict', 409, { error: 'exists', pageId: 'p-child' })
    })
    api.getDraft.mockImplementation(async (id) => ({
      baseSha: 's',
      content: `---\nid: ${id}\nsource:\n  type: bookstack\n  id: "${id === 'p-book' ? 'book:1' : '2'}"\n---\n\nx\n`,
    }))

    const report = await importTree(tree([node('book:1', 'Book', { children: [node('2', 'Child')] })]), TARGET, api, OPTS, () => {})

    expect(report.failed).toEqual([])
    expect(report.skipped.map((r) => [r.sourceId, r.pageId, r.reason])).toEqual([
      ['book:1', 'p-book', 'already imported, review still open'],
      ['2', 'p-child', 'already imported, review still open'],
    ])
    expect(api.createPage.mock.calls[1]?.[0]).toMatchObject({ parentId: 'p-book' })
    expect(api.putDraft).not.toHaveBeenCalled()
  })

  it('leaves pages whose review is still open out of the order, even with release', async () => {
    const api = fakeApi()
    const ids: Record<string, string> = { Book: 'p-book', A: 'p-a', B: 'p-b' }
    api.createPage.mockImplementation(async (p) => {
      throw new F451ApiError('conflict', 409, { error: 'exists', pageId: ids[p.title] })
    })
    const sources: Record<string, string> = { 'p-book': 'book:1', 'p-a': '1', 'p-b': '2' }
    api.getDraft.mockImplementation(async (id) => ({
      baseSha: 's',
      content: `---\nid: ${id}\nsource:\n  type: bookstack\n  id: "${sources[id]}"\n---\n\nx\n`,
    }))

    const report = await importTree(
      tree([node('book:1', 'Book', { children: [node('1', 'A', { order: 1 }), node('2', 'B', { order: 0 })] })]),
      TARGET, api, { ...OPTS, release: true }, () => {},
    )

    // Not on main yet, so the API would refuse them as children of the book.
    expect(api.reorder).not.toHaveBeenCalled()
    expect(report.failed).toEqual([])
  })

  it('keeps a 409 as failed when the conflicting draft has another origin', async () => {
    const api = fakeApi()
    api.createPage.mockRejectedValue(new F451ApiError('conflict', 409, { error: 'exists', pageId: 'p-other' }))
    api.getDraft.mockResolvedValue({ baseSha: 's', content: '---\nid: p-other\n---\n\nmine\n' })

    const events: ImportEvent[] = []
    const report = await importTree(tree([node('1', 'Same')]), TARGET, api, OPTS, (e) => events.push(e))

    expect(report.failed.map((r) => r.sourceId)).toEqual(['1'])
    expect(report.skipped).toEqual([])
    expect(events).toContainEqual(expect.objectContaining({ status: 'failed', existingId: 'p-other' }))
  })

  it('records a 409 on create as failed and does not reuse the other page', async () => {
    const api = fakeApi()
    let calls = 0
    api.createPage.mockImplementation(async () => {
      calls++
      if (calls === 2) throw new F451ApiError('conflict', 409, { error: 'exists', pageId: 'p-x' })
      return { id: 'p-same', path: 'same.md', baseSha: 'sha-same', content: '' }
    })

    const report = await importTree(
      tree([node('1', 'Same', { order: 0 }), node('2', 'Same', { order: 1 })]),
      TARGET,
      api,
      OPTS,
      () => {},
    )

    expect(report.failed).toHaveLength(1)
    expect(report.failed[0].sourceId).toBe('2')
    expect(report.failed[0].reason).toContain('p-x')
    expect(report.created.map((r) => r.sourceId)).toEqual(['1'])
    expect(api.putDraft.mock.calls.map((c) => c[0])).toEqual(['p-same'])
    expect(api.openDraft).not.toHaveBeenCalled()
  })

  describe('replacing a page', () => {
    const published = '---\nid: p-old\ntitle: Kept title\ntags:\n  - keep\n---\n\nold body\n'
    const replace: ImportOptions = { ...OPTS, update: true, replace: true }
    const clip = (id = 'p-old') => tree([node('c.html', 'Clip title', { markdown: 'new body', knownF451Id: id })])

    function replaceApi() {
      const api = fakeApi()
      api.tree.mockResolvedValue([{ id: 'p-old', title: 'Kept title', path: 'a.md', archived: false, children: [] }])
      api.openDraft.mockResolvedValue({ baseSha: 'sha-old', content: published })
      return api
    }

    it('replaces only the body, through a draft and a review', async () => {
      const api = replaceApi()

      const report = await importTree(clip(), TARGET, api, replace, () => {})

      expect(api.createPage).not.toHaveBeenCalled()
      expect(api.raw).not.toHaveBeenCalled()
      expect(putFor(api, 'p-old')).toBe(published.replace('old body\n', 'new body'))
      expect(api.requestReview).toHaveBeenCalledWith('p-old')
      expect(report.updated).toEqual([{ sourceId: 'c.html', title: 'Kept title', pageId: 'p-old' }])
    })

    it('skips a page with an open draft', async () => {
      const api = replaceApi()
      api.getDraft.mockResolvedValue({ baseSha: 's', content: published })

      const report = await importTree(clip(), TARGET, api, replace, () => {})

      expect(api.openDraft).not.toHaveBeenCalled()
      expect(report.skipped).toEqual([expect.objectContaining({ pageId: 'p-old', reason: 'draft already open' })])
    })

    it('skips a page that only exists as a draft', async () => {
      const api = replaceApi()
      api.getDraft.mockResolvedValue({ baseSha: 's', content: published })

      const report = await importTree(clip('p-draft'), TARGET, api, replace, () => {})

      expect(api.createPage).not.toHaveBeenCalled()
      expect(api.openDraft).not.toHaveBeenCalled()
      expect(report.skipped).toEqual([expect.objectContaining({ pageId: 'p-draft', reason: 'draft already open' })])
    })

    it('fails when the page is not in the space, without creating one', async () => {
      const api = replaceApi()

      const report = await importTree(clip('p-gone'), TARGET, api, replace, () => {})

      expect(api.createPage).not.toHaveBeenCalled()
      expect(api.openDraft).not.toHaveBeenCalled()
      expect(report.failed).toEqual([expect.objectContaining({ reason: expect.stringContaining('does not exist') })])
    })

    it.each([
      ['two pages', tree([node('1', 'A', { knownF451Id: 'p-old' }), node('2', 'B')])],
      ['no page', tree([])],
    ])('fails for an upload with %s', async (_name, upload) => {
      const api = replaceApi()

      const report = await importTree(upload, TARGET, api, replace, () => {})

      expect(api.createPage).not.toHaveBeenCalled()
      expect(api.openDraft).not.toHaveBeenCalled()
      expect(report.failed[0]?.reason).toContain('exactly one page')
    })
  })

  describe('existing page', () => {
    const existingRaw = [
      '---',
      'id: p-old',
      'title: A',
      'classification: internal',
      'source:',
      '  type: bookstack',
      "  id: 'A'",
      '---',
      '',
      'old body',
      '',
    ].join('\n')

    function existingApi() {
      const api = fakeApi()
      const treeNodes: TreeNode[] = [{ id: 'p-old', title: 'A', path: 'a.md', archived: false, children: [] }]
      api.tree.mockResolvedValue(treeNodes)
      api.raw.mockResolvedValue(existingRaw)
      api.openDraft.mockResolvedValue({ baseSha: 'sha-old', content: existingRaw })
      return api
    }
    const entry = () => tree([node('A', 'A', { markdown: 'new body' })])

    it('skips it without update', async () => {
      const api = existingApi()
      const report = await importTree(entry(), TARGET, api, OPTS, () => {})

      expect(api.createPage).not.toHaveBeenCalled()
      expect(api.putDraft).not.toHaveBeenCalled()
      expect(report.skipped).toHaveLength(1)
      expect(report.skipped[0]).toMatchObject({ sourceId: 'A', pageId: 'p-old', reason: 'already imported' })
    })

    it('skips it with update when a draft is already open', async () => {
      const api = existingApi()
      api.getDraft.mockResolvedValue({ baseSha: 'sha-draft', content: 'draft' })

      const report = await importTree(entry(), TARGET, api, { ...OPTS, update: true }, () => {})

      expect(api.openDraft).not.toHaveBeenCalled()
      expect(api.putDraft).not.toHaveBeenCalled()
      expect(report.skipped[0]).toMatchObject({ sourceId: 'A', reason: 'draft already open' })
    })

    it('updates it through a draft, keeping the f451 frontmatter', async () => {
      const api = existingApi()

      const report = await importTree(entry(), TARGET, api, { ...OPTS, update: true }, () => {})

      expect(api.createPage).not.toHaveBeenCalled()
      expect(api.openDraft).toHaveBeenCalledWith('p-old')
      expect(api.putDraft).toHaveBeenCalledTimes(1)
      const [pageId, content, baseSha] = api.putDraft.mock.calls[0]
      expect(pageId).toBe('p-old')
      expect(baseSha).toBe('sha-old')
      expect(content).toContain('classification: internal')
      expect(content).toContain('new body')
      expect(content).not.toContain('old body')
      expect(api.requestReview).toHaveBeenCalledWith('p-old')
      expect(report.updated).toEqual([{ sourceId: 'A', title: 'A', pageId: 'p-old' }])
    })
  })

  describe('page renamed at the source', () => {
    // Same BookStack instance as `node()` (origin https://b).
    const oldRaw = (id: string) =>
      `---\nid: ${id}\ntitle: Old name\nsource:\n  type: bookstack\n  id: "1"\n  url: https://b/1\n---\n\nsame body\n`
    const target = { space: 's', parentId: 'p-book' }

    function renamedApi(treeNodes: TreeNode[]) {
      const api = fakeApi()
      api.tree.mockResolvedValue(treeNodes)
      api.raw.mockImplementation(async (id) => (id === 'p-book' ? '---\nid: p-book\ntitle: Book\n---\n\nx\n' : oldRaw(id)))
      api.openDraft.mockImplementation(async (id) => ({ baseSha: `sha-${id}`, content: oldRaw(id) }))
      return api
    }
    const below = (): TreeNode[] => [
      { id: 'p-book', title: 'Book', path: 'book/index.md', archived: false, children: [
        { id: 'p-old', title: 'Old name', path: 'book/old-name.md', archived: false, children: [] },
      ] },
    ]

    it('updates the page under the same parent instead of creating one', async () => {
      const api = renamedApi(below())

      const report = await importTree(
        tree([node('1', 'New name', { markdown: 'new body\n' })]),
        target, api, { ...OPTS, update: true }, () => {},
      )

      expect(api.createPage).not.toHaveBeenCalled()
      expect(api.raw).toHaveBeenCalledWith('p-old')
      expect(report.created).toEqual([])
      expect(report.updated).toEqual([{ sourceId: '1', title: 'New name', pageId: 'p-old', previousTitle: 'Old name' }])
      const content = putFor(api, 'p-old')
      expect(content).toContain('title: New name')
      expect(content).not.toContain('Old name')
    })

    it('writes a draft when only the title changed', async () => {
      const api = renamedApi(below())

      const report = await importTree(
        tree([node('1', 'New name', { markdown: 'same body\n' })]),
        target, api, { ...OPTS, update: true }, () => {},
      )

      expect(report.skipped).toEqual([])
      expect(api.discardDraft).not.toHaveBeenCalled()
      expect(putFor(api, 'p-old')).toContain('title: New name')
      expect(api.requestReview).toHaveBeenCalledWith('p-old')
      expect(report.updated.map((r) => r.pageId)).toEqual(['p-old'])
    })

    it('creates a new page when the renamed page lies outside the target subtree', async () => {
      const api = renamedApi([
        { id: 'p-book', title: 'Book', path: 'book/index.md', archived: false, children: [] },
        { id: 'p-elsewhere', title: 'Old name', path: 'old-name.md', archived: false, children: [] },
      ])

      const report = await importTree(
        tree([node('1', 'New name', { markdown: 'new body\n' })]),
        target, api, { ...OPTS, update: true }, () => {},
      )

      // Found by title only, and the title changed: a documented limit.
      expect(api.raw).not.toHaveBeenCalledWith('p-elsewhere')
      expect(api.createPage).toHaveBeenCalledWith({ space: 's', title: 'New name', parentId: 'p-book' })
      expect(report.created.map((r) => r.pageId)).toEqual(['p-new name'])
      expect(report.updated).toEqual([])
    })
  })

  describe('origin of a source', () => {
    const page = (id: string, title: string): TreeNode => ({ id, title, path: `${id}.md`, archived: false, children: [] })
    const stored = (title: string, source: string) => `---\nid: p-stored\ntitle: ${title}\nsource:\n${source}---\n\nold body\n`
    const readme = (title: string, extra: Partial<ImportNode> = {}) =>
      node('README.md', title, { sourceRef: { type: 'markdown', id: 'README.md' }, markdown: 'new body\n', ...extra })

    function storedApi(content: string, title: string) {
      const api = fakeApi()
      api.tree.mockResolvedValue([page('p-stored', title)])
      api.raw.mockResolvedValue(content)
      api.openDraft.mockResolvedValue({ baseSha: 'sha-stored', content })
      return api
    }

    it('creates a page when a BookStack page with the same id comes from another instance', async () => {
      const api = storedApi(stored('Old name', '  type: bookstack\n  id: "1"\n  url: https://other/1\n'), 'Old name')

      const report = await importTree(tree([node('1', 'New name')]), TARGET, api, { ...OPTS, update: true }, () => {})

      expect(api.raw).toHaveBeenCalledWith('p-stored')
      expect(api.openDraft).not.toHaveBeenCalled()
      expect(report.created.map((r) => r.pageId)).toEqual(['p-new name'])
      expect(report.updated).toEqual([])
    })

    it('updates a BookStack page of the same instance under its new title', async () => {
      const api = storedApi(stored('Old name', '  type: bookstack\n  id: "1"\n  url: https://b/books/x/page/1\n'), 'Old name')

      const report = await importTree(tree([node('1', 'New name')]), TARGET, api, { ...OPTS, update: true }, () => {})

      expect(api.createPage).not.toHaveBeenCalled()
      expect(report.updated).toEqual([{ sourceId: '1', title: 'New name', pageId: 'p-stored', previousTitle: 'Old name' }])
    })

    it('still matches by equal title whatever the origin', async () => {
      const api = storedApi(stored('Same', '  type: bookstack\n  id: "1"\n  url: https://other/1\n'), 'Same')

      const report = await importTree(tree([node('1', 'Same')]), TARGET, api, { ...OPTS, update: true }, () => {})

      expect(api.createPage).not.toHaveBeenCalled()
      expect(report.updated).toEqual([{ sourceId: '1', title: 'Same', pageId: 'p-stored' }])
    })

    it('creates a page when the same file name comes from another upload', async () => {
      const api = storedApi(stored('Readme', '  type: markdown\n  id: README.md\n  origin: vault-a.zip\n'), 'Readme')

      const report = await importTree(
        tree([readme('Intro')]), TARGET, api, { ...OPTS, update: true, origin: 'vault-b.zip' }, () => {},
      )

      expect(report.created.map((r) => r.pageId)).toEqual(['p-intro'])
      expect(report.updated).toEqual([])
      expect(putFor(api, 'p-intro')).toContain('  origin: vault-b.zip')
    })

    it('updates a renamed page of the same upload and reports its previous title', async () => {
      const api = storedApi(stored('Readme', '  type: markdown\n  id: README.md\n  origin: vault-a.zip\n'), 'Readme')

      const report = await importTree(
        tree([readme('Intro')]), TARGET, api, { ...OPTS, update: true, origin: 'vault-a.zip' }, () => {},
      )

      expect(api.createPage).not.toHaveBeenCalled()
      expect(report.updated).toEqual([{ sourceId: 'README.md', title: 'Intro', pageId: 'p-stored', previousTitle: 'Readme' }])
      expect(putFor(api, 'p-stored')).toContain('title: Intro')
    })

    it('updates a renamed page without origin that is the only one with its id, adding the origin', async () => {
      const api = storedApi(stored('Readme', '  type: markdown\n  id: README.md\n'), 'Readme')

      const report = await importTree(
        tree([readme('Intro')]), TARGET, api, { ...OPTS, update: true, origin: 'vault-a.zip' }, () => {},
      )

      expect(api.createPage).not.toHaveBeenCalled()
      expect(report.updated).toEqual([{ sourceId: 'README.md', title: 'Intro', pageId: 'p-stored', previousTitle: 'Readme' }])
      const content = putFor(api, 'p-stored')
      expect(content).toContain('  id: README.md\n  origin: vault-a.zip')
      expect(content).toContain('title: Intro')
    })

    it('creates a page when two pages without origin share the id (ambiguous)', async () => {
      const api = fakeApi()
      api.tree.mockResolvedValue([page('p-one', 'Readme'), page('p-two', 'Readme too')])
      api.raw.mockImplementation(async (id) =>
        `---\nid: ${id}\ntitle: x\nsource:\n  type: markdown\n  id: README.md\n---\n\nold body\n`)

      const report = await importTree(
        tree([readme('Intro')]), TARGET, api, { ...OPTS, update: true, origin: 'vault-a.zip' }, () => {},
      )

      expect(api.openDraft).not.toHaveBeenCalled()
      expect(report.created.map((r) => r.pageId)).toEqual(['p-intro'])
      expect(report.updated).toEqual([])
    })

    it('finds a page that has only a draft by its draft source', async () => {
      const api = fakeApi()
      api.tree.mockResolvedValue([
        { id: 'p-book', title: 'Book', path: 'book/index.md', archived: false, children: [page('p-draft', 'Old name')] },
      ])
      api.raw.mockImplementation(async (id) => {
        if (id === 'p-draft') throw new F451ApiError('/api/pages/p-draft/raw failed with 404', 404, { status: 'not_found' })
        return '---\nid: p-book\ntitle: Book\n---\n\nx\n'
      })
      api.getDraft.mockImplementation(async (id) =>
        id === 'p-draft'
          ? { baseSha: 'sha-draft', content: '---\nid: p-draft\ntitle: Old name\nsource:\n  type: bookstack\n  id: "1"\n  url: https://b/1\n---\n\nold body\n' }
          : null)

      const report = await importTree(
        tree([node('1', 'New name')]), { space: 's', parentId: 'p-book' }, api, { ...OPTS, update: true }, () => {},
      )

      expect(api.getDraft).toHaveBeenCalledWith('p-draft')
      expect(api.createPage).not.toHaveBeenCalled()
      expect(report.created).toEqual([])
      // Matched; its open draft is left alone as for any page with a draft.
      expect(report.skipped).toEqual([expect.objectContaining({ sourceId: '1', pageId: 'p-draft', reason: 'draft already open' })])
      expect(api.putDraft).not.toHaveBeenCalled()
    })

    it('adds the origin to a stored page without one when updating it', async () => {
      const api = storedApi(stored('Readme', '  type: markdown\n  id: README.md\n'), 'Readme')

      const report = await importTree(
        tree([readme('Readme')]), TARGET, api, { ...OPTS, update: true, origin: 'vault-a.zip' }, () => {},
      )

      expect(report.updated.map((r) => r.pageId)).toEqual(['p-stored'])
      const content = putFor(api, 'p-stored')
      expect(content).toContain('  id: README.md\n  origin: vault-a.zip')
      expect(content).toContain('type: markdown')
    })

    it('reads no page twice with a scan made beforehand', async () => {
      const api = storedApi(stored('Readme', '  type: markdown\n  id: README.md\n  origin: vault-a.zip\n'), 'Readme')
      const existing = await scanExisting(api, 's')
      api.tree.mockClear()
      api.raw.mockClear()

      const report = await importTree(
        tree([readme('Intro')]), TARGET, api, { ...OPTS, update: true, origin: 'vault-a.zip', existing }, () => {},
      )

      expect(api.tree).not.toHaveBeenCalled()
      expect(api.raw).not.toHaveBeenCalled()
      expect(report.updated.map((r) => r.pageId)).toEqual(['p-stored'])
    })
  })

  it('skips media over the limit and follows renamed media paths', async () => {
    const api = fakeApi()
    api.uploadMedia.mockResolvedValue({ path: '_media/a-1.png', markdown: '', kind: 'image' })
    const page = node('1', 'X', {
      markdown: '![a](_media/a.png)\n\n![big](_media/big.png)',
      media: [
        { name: 'big.png', bytes: new Uint8Array(MAX_UPLOAD + 1), mime: 'image/png', kind: 'image', ref: '_media/big.png' },
        { name: 'a.png', bytes: new Uint8Array(4), mime: 'image/png', kind: 'image', ref: '_media/a.png' },
      ],
    })

    const report = await importTree(tree([page]), TARGET, api, OPTS, () => {})

    expect(api.uploadMedia).toHaveBeenCalledTimes(1)
    expect(api.uploadMedia.mock.calls[0][1]).toBe('a.png')
    expect(report.mediaSkipped).toEqual([{ sourceId: '1', name: 'big.png', reason: 'too large' }])
    expect(putFor(api, 'p-x')).toContain('![a](_media/a-1.png)')
  })

  it('calls no writing method on a dry run', async () => {
    const api = fakeApi()
    const child = node('2', 'Child')
    const parent = node('1', 'Parent', { children: [child] })

    const report = await importTree(tree([parent]), TARGET, api, { ...OPTS, dryRun: true, release: true }, () => {})

    expect(api.tree).toHaveBeenCalled()
    for (const m of ['createPage', 'getDraft', 'openDraft', 'putDraft', 'uploadMedia', 'requestReview', 'release', 'reorder'] as const) {
      expect(api[m]).not.toHaveBeenCalled()
    }
    expect(report.created.map((r) => r.sourceId)).toEqual(['1', '2'])
  })

  describe('cancel', () => {
    const tree3 = () => tree([node('1', 'A', { order: 0 }), node('2', 'B', { order: 1 }), node('3', 'C', { order: 2 })])

    it('stops before pass one when already aborted and reports every page as cancelled', async () => {
      const api = fakeApi()
      const ac = new AbortController()
      ac.abort()
      const events: ImportEvent[] = []

      const report = await importTree(tree3(), TARGET, api, { ...OPTS, signal: ac.signal }, (e) => events.push(e))

      expect(api.createPage).not.toHaveBeenCalled()
      expect(api.tree).not.toHaveBeenCalled()
      expect(api.discardDraft).not.toHaveBeenCalled()
      expect(report.cancelled.map((r) => r.title)).toEqual(['A', 'B', 'C'])
      expect(report.cancelled.every((r) => r.reason === 'cancelled' && r.pageId === undefined)).toBe(true)
      expect(events).toContainEqual(expect.objectContaining({ kind: 'page', sourceId: '1', status: 'cancelled' }))
      expect(events.at(-1)).toEqual({ kind: 'done' })
    })

    it('cancel in pass two discards unfilled drafts of new pages', async () => {
      const api = fakeApi()
      const ac = new AbortController()
      api.putDraft.mockImplementationOnce(async () => {
        ac.abort()
        return { newSha: 's' }
      })

      const report = await importTree(tree3(), TARGET, api, { ...OPTS, signal: ac.signal }, () => {})

      expect(api.createPage).toHaveBeenCalledTimes(3)
      expect(report.created.map((r) => r.sourceId)).toEqual(['1'])
      // B and C were created in pass one, never filled
      expect(api.discardDraft).toHaveBeenCalledTimes(2)
      expect(api.discardDraft).toHaveBeenCalledWith('p-b')
      expect(api.discardDraft).toHaveBeenCalledWith('p-c')
      expect(report.cancelled.map((r) => [r.sourceId, r.pageId, r.reason])).toEqual([
        ['2', 'p-b', 'cancelled before content, draft discarded'],
        ['3', 'p-c', 'cancelled before content, draft discarded'],
      ])
    })

    it('reports a failing discard on cancel', async () => {
      const api = fakeApi()
      const ac = new AbortController()
      api.putDraft.mockImplementationOnce(async () => {
        ac.abort()
        return { newSha: 's' }
      })
      api.discardDraft.mockRejectedValue(new F451ApiError('gone', 404, { error: 'no draft' }))

      const report = await importTree(tree3(), TARGET, api, { ...OPTS, signal: ac.signal }, () => {})

      expect(report.cancelled[0]?.reason).toBe('cancelled before content, discarding the draft failed: 404: no draft')
    })

    it('does not apply the order after a cancel, even with release', async () => {
      const api = fakeApi()
      const ac = new AbortController()
      api.putDraft.mockImplementationOnce(async () => {
        ac.abort()
        return { newSha: 's' }
      })

      const report = await importTree(tree3(), TARGET, api, { ...OPTS, release: true, signal: ac.signal }, () => {})

      expect(api.release).toHaveBeenCalledTimes(1)
      expect(api.release).toHaveBeenCalledWith('p-a', expect.anything())
      expect(api.reorder).not.toHaveBeenCalled()
      expect(report.cancelled).toHaveLength(2)
    })
  })
})
