import { describe, expect, it } from 'vitest'
import de from '../static/_locales/de/messages.json'
import en from '../static/_locales/en/messages.json'
import { isNotice, NOTICES } from './messages.js'

describe('messages', () => {
  it('exist in both languages', () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort())
  })

  it('cover every notice', () => {
    for (const key of Object.values(NOTICES)) expect(en).toHaveProperty(key)
  })
})

describe('isNotice', () => {
  it('accepts only known notices', () => {
    expect(isNotice('empty')).toBe(true)
    expect(isNotice('toString')).toBe(false)
    expect(isNotice(null)).toBe(false)
  })
})
