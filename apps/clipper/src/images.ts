import { isWebAddress, resolveImage } from './address.js'

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_IMAGES = 50
/** f451 takes 25 MB; the rest is for the tags and links that replace the image markers. */
export const MAX_CLIP_BYTES = 24 * 1024 * 1024

/** Images loaded at the same time. */
const PARALLEL = 6

/** Width in pixels that is plenty for a wiki page; larger variants only use up the limits. */
const PREFERRED_WIDTH = 2000

const LAZY_SRCSET = ['data-srcset', 'data-lazy-srcset']
const LAZY_SRC = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy']

/** Attributes that are obsolete once the address of an image is settled. */
export const IMAGE_ADDRESS_ATTRIBUTES = [...LAZY_SRCSET, ...LAZY_SRC, 'srcset', 'sizes', 'loading']

/** Image types f451 accepts, with the extension it expects. */
const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}

export type OmitReason = 'permission' | 'size' | 'count' | 'error'

export interface LoadedImage {
  type: string
  size: number
  /** base64 */
  data: string
}

export type ImageResult = LoadedImage | { omitted: OmitReason }

/** The candidates of a `srcset`. Addresses may contain commas themselves, so
 *  splitting at commas is not enough. */
export function parseSrcset(srcset: string): { address: string; descriptor: string }[] {
  const candidates = []
  let rest = srcset
  for (;;) {
    rest = rest.replace(/^[\s,]+/, '')
    const address = /^\S+/.exec(rest)?.[0]
    if (!address) return candidates
    rest = rest.slice(address.length)
    if (address.endsWith(',')) {
      candidates.push({ address: address.replace(/,+$/, ''), descriptor: '' })
      continue
    }
    const comma = rest.indexOf(',')
    const end = comma < 0 ? rest.length : comma
    candidates.push({ address, descriptor: rest.slice(0, end).trim() })
    rest = rest.slice(end)
  }
}

/** The largest candidate up to the preferred width, else the smallest one.
 *  A density counts as if `1x` were half of that width. */
export function pickFromSrcset(srcset: string | null): string | undefined {
  const candidates = parseSrcset(srcset ?? '')
    .map(({ address, descriptor }) => {
      const value = Number.parseFloat(descriptor) || 1
      return { address, width: descriptor.endsWith('w') ? value : (value * PREFERRED_WIDTH) / 2 }
    })
    .sort((a, b) => a.width - b.width)
  const best = candidates.filter(({ width }) => width <= PREFERRED_WIDTH).at(-1) ?? candidates[0]
  return best?.address
}

/** Absolute address of the image behind an `<img>`. Lazy-loading attributes come
 *  first because `src` and `srcset` hold a placeholder until the image is
 *  scrolled into view; for the same reason an inline image is the last choice. */
export function pickImageAddress(
  attribute: (name: string) => string | null,
  pictureSrcsets: (string | null)[],
  base: string,
): string | undefined {
  const candidates = [
    ...LAZY_SRCSET.map((name) => pickFromSrcset(attribute(name))),
    // Some pages keep an ID in these attributes instead of an address.
    ...LAZY_SRC.map(attribute).filter((value) => value !== null && /[./]/.test(value)),
    pickFromSrcset(attribute('srcset')),
    attribute('src'),
    ...pictureSrcsets.map(pickFromSrcset),
  ]
    .map((candidate) => resolveImage(candidate, base))
    .filter((address) => address !== undefined)
  return candidates.find(isWebAddress) ?? candidates[0]
}

/** Who can load an image: the tab itself (same origin, with the user's session
 *  there), the extension, or nobody without the permission for all websites. */
export function imageRoute(address: string, pageOrigin: string, allSites: boolean): 'tab' | 'extension' | 'permission' {
  if (new URL(address).origin === pageOrigin) return 'tab'
  if (allSites || address.startsWith('data:')) return 'extension'
  return 'permission'
}

/** The image type to use, `undefined` if f451 does not take it. Servers that
 *  declare no type get the benefit of the doubt if the address has a known extension. */
export function imageType(declared: string, address: string): string | undefined {
  const type = declared.split(';')[0].trim().toLowerCase()
  if (type === 'image/jpg') return 'image/jpeg'
  if (Object.hasOwn(EXTENSIONS, type)) return type
  if (type !== '' && !type.endsWith('/octet-stream')) return undefined
  const extension = /\.(\w+)$/.exec(new URL(address).pathname)?.[1].toLowerCase().replace('jpeg', 'jpg')
  return Object.keys(EXTENSIONS).find((key) => EXTENSIONS[key] === extension)
}

export function imageExtension(type: string): string {
  return EXTENSIONS[type]
}

export interface LoadOptions {
  pageOrigin: string
  allSites: boolean
  /** Bytes the clip already needs without images. */
  usedBytes: number
  load: (address: string, route: 'tab' | 'extension') => Promise<ImageResult>
  /** Called before each group of images. */
  onProgress?: () => Promise<void>
}

/** Loads every address once, in page order and within the limits. */
export async function loadImages(addresses: string[], options: LoadOptions): Promise<Map<string, ImageResult>> {
  const results = new Map<string, ImageResult>()
  const queue: { address: string; route: 'tab' | 'extension' }[] = []
  for (const address of new Set(addresses)) {
    const route = imageRoute(address, options.pageOrigin, options.allSites)
    if (route === 'permission') results.set(address, { omitted: 'permission' })
    else if (queue.length === MAX_IMAGES) results.set(address, { omitted: 'count' })
    else queue.push({ address, route })
  }

  let left = MAX_CLIP_BYTES - options.usedBytes
  for (let start = 0; start < queue.length; start += PARALLEL) {
    await options.onProgress?.()
    const group = queue.slice(start, start + PARALLEL)
    const loaded = await Promise.all(group.map(({ address, route }) => options.load(address, route)))
    group.forEach(({ address }, index) => {
      const image = loaded[index]
      if ('omitted' in image) {
        results.set(address, image)
        return
      }
      const type = imageType(image.type, address)
      if (!type) {
        results.set(address, { omitted: 'error' })
      } else if (image.size > MAX_IMAGE_BYTES || image.size > left) {
        results.set(address, { omitted: 'size' })
      } else {
        left -= image.size
        results.set(address, { ...image, type })
      }
    })
  }
  return results
}
