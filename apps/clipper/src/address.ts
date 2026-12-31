/** Match pattern of the optional permission "all websites". */
export const ALL_SITES = '*://*/*'

export type AddressCheck =
  | { ok: true; address: string }
  | { ok: false; reason: 'invalid' | 'insecure' }

/** Checks what the user typed as f451 address and reduces it to the origin, so
 *  that the address of any f451 page works, too. */
export function checkF451Address(input: string): AddressCheck {
  const url = parse(input.trim())
  if (!url || !isWebAddress(url.href)) return { ok: false, reason: 'invalid' }
  if (url.protocol === 'http:' && !isLocalHost(url.hostname)) return { ok: false, reason: 'insecure' }
  return { ok: true, address: url.origin }
}

/** Hosts only reachable locally: loopback, private networks, names without a
 *  dot and the endings used in local networks. Expects `URL.hostname`. */
export function isLocalHost(hostname: string): boolean {
  if (hostname.startsWith('[')) return /^\[(::1\]|f[cd]|fe[89ab])/.test(hostname)
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname)
  }
  return !hostname.includes('.') || /\.(localhost|local|lan|internal|home\.arpa)$/.test(hostname)
}

/** Match pattern for the host permission. Without the port: Firefox rejects
 *  patterns with one, and a pattern without covers every port. */
export function hostPattern(address: string): string {
  const { protocol, hostname } = new URL(address)
  return `${protocol}//${hostname}/*`
}

export function isWebAddress(address: string | undefined): address is string {
  return address !== undefined && /^https?:\/\//i.test(address)
}

/** Absolute address of a link; `undefined` for anything that is no use outside
 *  the page (`javascript:`, `blob:`, …). */
export function resolveLink(href: string, base: string): string | undefined {
  const url = parse(href, base)
  return url && /^(https?|mailto|tel):$/.test(url.protocol) ? url.href : undefined
}

/** Absolute address of an image, including inline (`data:`) and `blob:` images. */
export function resolveImage(src: string | null | undefined, base: string): string | undefined {
  if (!src?.trim()) return undefined
  const url = parse(src, base)
  return url && /^(https?:|blob:|data:image\/)/i.test(url.href) ? url.href : undefined
}

function parse(address: string, base?: string): URL | undefined {
  try {
    return new URL(address, base)
  } catch {
    return undefined
  }
}
