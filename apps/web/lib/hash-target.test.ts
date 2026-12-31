import { describe, expect, it } from 'vitest'
import { fallbackAnchorId } from './hash-target.js'

const ids = (...list: string[]) => (id: string) => list.includes(id)

describe('fallbackAnchorId (#118)', () => {
  it('falls back to the prefixed id when the hash names no element', () => {
    expect(fallbackAnchorId('#x', ids('user-content-x'))).toBe('user-content-x')
  })

  it('leaves a hash alone that names an element', () => {
    expect(fallbackAnchorId('#setup', ids('setup', 'user-content-setup'))).toBeNull()
    expect(fallbackAnchorId('#user-content-x', ids('user-content-x'))).toBeNull()
  })

  it('returns null for an empty hash and for an unknown anchor', () => {
    expect(fallbackAnchorId('', ids('user-content-'))).toBeNull()
    expect(fallbackAnchorId('#', ids('user-content-'))).toBeNull()
    expect(fallbackAnchorId('#nowhere', ids('user-content-x'))).toBeNull()
  })

  it('decodes the hash and survives a malformed escape', () => {
    expect(fallbackAnchorId('#gr%C3%B6%C3%9Fe', ids('user-content-größe'))).toBe('user-content-größe')
    expect(fallbackAnchorId('#100%', ids('user-content-100%'))).toBe('user-content-100%')
  })
})
