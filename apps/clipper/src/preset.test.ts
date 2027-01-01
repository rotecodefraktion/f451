import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPages, loadSpaces, readPages } from './preset.js'

const F451 = 'http://wiki.local:8090'
const SPACES = [
  { id: 'notes', name: 'Notes', canWrite: true },
  { id: 'handbook', name: 'Handbook', canWrite: false },
]
const answer = (status: number, body: unknown = null) => ({ status, ok: status === 200, json: async () => body })

describe('loading from f451', () => {
  const fetchMock = vi.fn()
  const query = vi.fn()
  const executeScript = vi.fn()

  beforeEach(() => {
    vi.resetAllMocks()
    query.mockResolvedValue([])
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('chrome', { tabs: { query }, scripting: { executeScript } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('offers only spaces the user may write to', async () => {
    fetchMock.mockResolvedValue(answer(200, SPACES))
    await expect(loadSpaces(F451)).resolves.toEqual({ ok: true, value: [{ id: 'notes', name: 'Notes' }] })
    expect(query).not.toHaveBeenCalled()
  })

  it('asks through an open f451 tab if the session does not come along', async () => {
    fetchMock.mockResolvedValue(answer(401))
    query.mockResolvedValue([
      { id: 1, url: 'http://wiki.local:3000/' },
      { id: 2, url: `${F451}/wiki/notes` },
    ])
    executeScript.mockResolvedValue([{ result: { status: 200, body: SPACES } }])
    await expect(loadSpaces(F451)).resolves.toMatchObject({ ok: true })
    expect(executeScript).toHaveBeenCalledTimes(1)
    expect(executeScript.mock.calls[0]![0].target).toEqual({ tabId: 2 })
  })

  it('tells a missing session from any other failure', async () => {
    fetchMock.mockResolvedValue(answer(401))
    await expect(loadSpaces(F451)).resolves.toEqual({ ok: false, reason: 'signedOut' })
    fetchMock.mockRejectedValue(new TypeError('offline'))
    await expect(loadPages(F451, 'notes')).resolves.toEqual({ ok: false, reason: 'failed' })
  })
})

it('lists the tree in reading order with its depth, without archived branches', () => {
  const tree = [
    { id: 'a', title: 'A', children: [{ id: 'b', title: 'B', children: [] }] },
    { id: 'x', title: 'X', archived: true, children: [{ id: 'y', title: 'Y', children: [] }] },
    { id: 'c', title: 'C', children: [] },
  ]
  expect(readPages(tree).map(({ id, depth }) => [id, depth])).toEqual([['a', 0], ['b', 1], ['c', 0]])
})
