import { describe, expect, it } from 'vitest'
import { isLinkResult, linkErrorKey, parseMentions } from './mentions'

describe('parseMentions', () => {
  const body = { canLink: true, mentions: [{ id: 'a', title: 'A', excerpt: 'text' }] }

  it('accepts the list answer', () => {
    expect(parseMentions(body)).toEqual(body)
    expect(parseMentions({ canLink: false, mentions: [] })).toEqual({ canLink: false, mentions: [] })
  })

  it('rejects other shapes', () => {
    expect(parseMentions(undefined)).toBeNull()
    expect(parseMentions({ mentions: [] })).toBeNull()
    expect(parseMentions({ canLink: true })).toBeNull()
    expect(parseMentions({ canLink: true, mentions: [{ id: 'a', title: 'A' }] })).toBeNull()
  })
})

describe('isLinkResult', () => {
  it('needs a review number', () => {
    expect(isLinkResult({ review: { number: 3, url: 'u' } })).toBe(true)
    expect(isLinkResult({})).toBe(false)
    expect(isLinkResult(undefined)).toBe(false)
  })
})

describe('linkErrorKey', () => {
  it('has own messages for draft_pending, no_mention and 403', () => {
    expect(linkErrorKey(409, { status: 'draft_pending' })).toBe('read.mentions.errors.draftPending')
    expect(linkErrorKey(422, { status: 'no_mention' })).toBe('read.mentions.errors.noMention')
    expect(linkErrorKey(403, {})).toBe('read.mentions.errors.forbidden')
  })

  it('falls back for everything else', () => {
    expect(linkErrorKey(409, { status: 'conflict' })).toBe('read.mentions.errors.linkFailed')
    expect(linkErrorKey(500, undefined)).toBe('read.mentions.errors.linkFailed')
  })
})
