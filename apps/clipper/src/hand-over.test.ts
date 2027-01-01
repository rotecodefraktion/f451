import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Clip } from './clip.js'
import { handOver } from './hand-over.js'

const ORIGIN = 'https://wiki.example.com'
const CLIP: Clip = { title: 'T', url: 'https://example.com/', html: '<p>x</p>', images: [], omitted: [] }
const PRESET = { space: 'notes', parentId: 'p-1' }

type Listener = (event: { source: unknown; origin: string; data: unknown }) => void

describe('handOver', () => {
  const listeners = new Set<Listener>()
  const page = {
    postMessage: vi.fn(),
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
  }
  const answer = (event: Partial<Parameters<Listener>[0]> = {}) => {
    const data = { type: 'f451-clip-received', version: 1 }
    for (const listener of [...listeners]) listener({ source: page, origin: ORIGIN, data, ...event })
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('window', page)
    vi.stubGlobal('location', { origin: ORIGIN })
    page.postMessage.mockClear()
    listeners.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('repeats the message until the page answers', async () => {
    const result = handOver(CLIP, ORIGIN, PRESET)
    vi.advanceTimersByTime(500)
    expect(page.postMessage).toHaveBeenCalledTimes(3)
    expect(page.postMessage).toHaveBeenLastCalledWith({ type: 'f451-clip', version: 1, clip: CLIP, preset: PRESET }, ORIGIN)
    answer()
    await expect(result).resolves.toBe(true)
    vi.advanceTimersByTime(1000)
    expect(page.postMessage).toHaveBeenCalledTimes(3)
    expect(listeners.size).toBe(0)
  })

  it('ignores answers from elsewhere and gives up after 20 seconds', async () => {
    const result = handOver(CLIP, ORIGIN, PRESET)
    answer({ source: {} })
    answer({ origin: 'https://example.com' })
    answer({ data: { type: 'f451-clip', version: 1 } })
    answer({ data: null })
    vi.advanceTimersByTime(20_000)
    await expect(result).resolves.toBe(false)
    expect(listeners.size).toBe(0)
  })

  it('posts nothing on another site', async () => {
    vi.stubGlobal('location', { origin: 'https://example.com' })
    await expect(handOver(CLIP, ORIGIN, PRESET)).resolves.toBe(false)
    expect(page.postMessage).not.toHaveBeenCalled()
  })
})
