import { isWebAddress } from './address.js'
import { imageExtension, type ImageResult, type OmitReason } from './images.js'

/** The clip as f451's page `/clip` expects it (message version 1). */
export interface Clip {
  title: string
  url: string
  html: string
  images: { name: string; type: string; data: string }[]
  omitted: { url: string; reason: OmitReason }[]
}

/** An image found in the page. */
export interface PageImage {
  address: string
  alt: string
}

/** What was read from the tab. In `html` the text `imageMarker(marker, n)`
 *  stands where `images[n]` belongs. */
export interface PageContent {
  title: string
  html: string
  images: PageImage[]
}

/** The markers let the extension put in the images without a DOM, which a
 *  service worker does not have. `marker` is random, so page text cannot match. */
export function imageMarker(marker: string, index: number): string {
  return `${marker}-${index};`
}

export function buildClip(page: PageContent, url: string, marker: string, loaded: Map<string, ImageResult>): Clip {
  const images: Clip['images'] = []
  const omitted: Clip['omitted'] = []
  const names = new Map<string, string>()
  for (const [address, result] of loaded) {
    if ('omitted' in result) {
      omitted.push({ url: shortAddress(address), reason: result.omitted })
    } else {
      const name = `image-${images.length + 1}.${imageExtension(result.type)}`
      names.set(address, name)
      images.push({ name, type: result.type, data: result.data })
    }
  }

  const html = page.html.replace(new RegExp(`${marker}-(\\d+);`, 'g'), (_, index: string) => {
    const { address, alt } = page.images[Number(index)]
    const name = names.get(address)
    if (name) return `<img src="${name}" alt="${escapeHtml(alt)}">`
    // An inline image has no address a link could lead to.
    if (!isWebAddress(address)) return escapeHtml(alt)
    return `<a href="${escapeHtml(address)}">${escapeHtml(alt || address)}</a>`
  })

  return { title: page.title.replace(/\s+/g, ' ').trim() || url, url, html, images, omitted }
}

/** Inline images are named by their type only, not by their whole content. */
function shortAddress(address: string): string {
  return address.startsWith('data:') ? address.split(/[;,]/, 1)[0] : address
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
