import { describe, expect, it } from 'vitest'
import { checkF451Address, hostPattern, isLocalHost, isWebAddress, resolveImage, resolveLink } from './address.js'

describe('checkF451Address', () => {
  it('reduces the address to its origin', () => {
    expect(checkF451Address(' https://wiki.example.com/spaces/a?x=1#y ')).toEqual({
      ok: true,
      address: 'https://wiki.example.com',
    })
    expect(checkF451Address('https://user:secret@wiki.example.com:8443/')).toEqual({
      ok: true,
      address: 'https://wiki.example.com:8443',
    })
  })

  it('accepts http only for local addresses', () => {
    expect(checkF451Address('http://localhost:3000')).toEqual({ ok: true, address: 'http://localhost:3000' })
    expect(checkF451Address('http://wiki.example.com')).toEqual({ ok: false, reason: 'insecure' })
  })

  it.each(['', 'wiki.example.com', 'localhost:3000', 'ftp://wiki.example.com', 'javascript:alert(1)', 'https://'])(
    'rejects %j',
    (input) => {
      expect(checkF451Address(input)).toEqual({ ok: false, reason: 'invalid' })
    },
  )
})

describe('isLocalHost', () => {
  it.each(['localhost', 'f451.localhost', 'wiki', 'wiki.local', '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.0.1', '192.168.1.1', '[::1]', '[fd00::1]'])(
    '%s is local',
    (host) => {
      expect(isLocalHost(host)).toBe(true)
    },
  )

  it.each(['example.com', 'local.example.com', '10.example.com', '172.32.0.1', '8.8.8.8', '[2001:db8::1]'])(
    '%s is not local',
    (host) => {
      expect(isLocalHost(host)).toBe(false)
    },
  )
})

describe('hostPattern', () => {
  it('leaves out the port', () => {
    expect(hostPattern('http://localhost:3000')).toBe('http://localhost/*')
    expect(hostPattern('https://wiki.example.com')).toBe('https://wiki.example.com/*')
  })
})

describe('isWebAddress', () => {
  it('knows pages an extension can read', () => {
    expect(isWebAddress('https://example.com/')).toBe(true)
    expect(isWebAddress('chrome://settings')).toBe(false)
    expect(isWebAddress('file:///tmp/a.html')).toBe(false)
    expect(isWebAddress(undefined)).toBe(false)
  })
})

describe('resolveLink', () => {
  const base = 'https://example.com/docs/page.html'

  it('resolves against the page address', () => {
    expect(resolveLink('../a.html', base)).toBe('https://example.com/a.html')
    expect(resolveLink('#part', base)).toBe('https://example.com/docs/page.html#part')
    expect(resolveLink('//cdn.example.com/x', base)).toBe('https://cdn.example.com/x')
    expect(resolveLink('mailto:a@example.com', base)).toBe('mailto:a@example.com')
  })

  it('drops links that only work in the page', () => {
    expect(resolveLink('javascript:void(0)', base)).toBeUndefined()
    expect(resolveLink('https://', base)).toBeUndefined()
  })
})

describe('resolveImage', () => {
  const base = 'https://example.com/docs/'

  it('takes web, inline and blob images', () => {
    expect(resolveImage('a.png', base)).toBe('https://example.com/docs/a.png')
    expect(resolveImage('data:image/gif;base64,AAAA', base)).toBe('data:image/gif;base64,AAAA')
    expect(resolveImage('blob:https://example.com/1', base)).toBe('blob:https://example.com/1')
  })

  it('ignores everything else', () => {
    expect(resolveImage('', base)).toBeUndefined()
    expect(resolveImage(null, base)).toBeUndefined()
    expect(resolveImage('data:text/html,x', base)).toBeUndefined()
  })
})
