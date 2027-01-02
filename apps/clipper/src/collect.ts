// Injected into the clipped tab as a file. Everything here works on copies; the
// page itself stays as it is.
import { Readability } from '@mozilla/readability'
import { resolveLink } from './address.js'
import { imageMarker, type PageContent, type PageImage } from './clip.js'
import { IMAGE_ADDRESS_ATTRIBUTES, pickImageAddress } from './images.js'
import { keepLineBreaks, textsIn } from './line-breaks.js'
import { playerHtml, readVideo, videoHtml, watchAddress, youtubeVideoId, type Video } from './youtube.js'

export type CollectResult =
  | ({ status: 'ok'; address: string; origin: string } & PageContent)
  | { status: 'unreadable' | 'empty' }

declare global {
  // `var`: only that declares a property of globalThis.
  var f451Collect: (marker: string) => Promise<CollectResult>
}

/** Elements without use in a wiki page. */
const DROPPED = 'script, style, noscript, template, link, meta, iframe, object, embed, canvas'

const VIDEO_TIMEOUT_MS = 15_000

/** Elements whose children lose their meaning without them. */
const STRUCTURE = new Set(['ul', 'ol', 'dl', 'table', 'thead', 'tbody', 'tfoot', 'tr'])

globalThis.f451Collect = async (marker) => {
  if (isPdfViewer()) return { status: 'unreadable' }

  const base = document.baseURI
  const selected = fromSelection()
  const videoId = selected ? undefined : youtubeVideoId(location.href)
  const video = videoId && (await loadVideo(videoId))
  if (video) {
    return {
      status: 'ok',
      title: shownTitle(videoId) || video.title,
      // Without playlist and tracking, and on a phone not the mobile page.
      address: watchAddress(videoId),
      origin: location.origin,
      html: videoHtml(video, navigator.language),
      images: [],
    }
  }
  const chosen = selected ?? fromArticle(base)
  const { root, title } = chosen ?? fromPage()
  // After Readability, too: it brings in images from <noscript>.
  resolveAddresses(root, base)
  for (const element of root.querySelectorAll(DROPPED)) element.remove()
  if (chosen) keepSections(root)
  const hasText = hasContent(root.textContent)
  const images = takeImages(root, marker)
  if (!hasText && images.length === 0 && !videoId) return { status: 'empty' }

  return {
    status: 'ok',
    title: title || document.title,
    address: location.href,
    origin: location.origin,
    html: (videoId ? playerHtml(videoId) : '') + root.innerHTML,
    images,
  }
}

interface Found {
  root: Element
  title?: string | null
}

function isPdfViewer(): boolean {
  return (
    document.contentType === 'application/pdf' ||
    document.querySelector('body > embed[type="application/pdf"]') !== null
  )
}

/** YouTube changes from video to video without loading a page, so the source of
 *  the open one may describe another video. Hence it is requested anew. */
async function loadVideo(id: string): Promise<Video | undefined> {
  try {
    const { pathname, search } = new URL(watchAddress(id))
    const response = await fetch(new URL(pathname + search, location.origin), {
      signal: AbortSignal.timeout(VIDEO_TIMEOUT_MS),
    })
    return response.ok ? readVideo(await response.text(), id) : undefined
  } catch (error) {
    console.warn('f451 clipper: YouTube did not return the video, taking the page', error)
    return undefined
  }
}

/** YouTube also tries out several titles; the one the user sees counts. */
function shownTitle(id: string): string | undefined {
  return document.querySelector(`ytd-watch-metadata[video-id="${id}"] h1`)?.textContent?.trim()
}

function fromSelection(): Found | undefined {
  const selection = getSelection()
  if (!selection || selection.isCollapsed) return undefined
  // A document of its own, so that the copied images are not loaded again.
  const root = document.implementation.createHTMLDocument('').body
  for (let index = 0; index < selection.rangeCount; index++) {
    root.append(copyRange(selection.getRangeAt(index)))
  }
  return hasContent(root.textContent) || root.querySelector('img') ? { root } : undefined
}

/** Copies a range together with the list, table or code block it lies in: a
 *  range within one list contains only its items, for example. */
function copyRange(range: Range): Node {
  const container = range.commonAncestorContainer
  let element = container instanceof Element ? container : container.parentElement
  let copy: Node = range.cloneContents()
  keepLineBreaks(
    textsIn(container).filter((text) => range.intersectsNode(text)),
    textsIn(copy),
  )
  const wrap = (outer: Element) => {
    const shell = outer.cloneNode(false)
    shell.appendChild(copy)
    copy = shell
  }

  const pre = element?.closest('pre')
  if (pre) {
    const code = element?.closest('code')
    if (code && pre.contains(code)) wrap(code)
    wrap(pre)
    return copy
  }
  while (element && STRUCTURE.has(element.localName)) {
    wrap(element)
    element = element.parentElement
  }
  return copy
}

function copyDocument(): Document {
  const copy = document.cloneNode(true) as Document
  keepLineBreaks(textsIn(document), textsIn(copy))
  return copy
}

function fromArticle(base: string): Found | undefined {
  const copy = copyDocument()
  // Before Readability: it judges images by their address, and it drops
  // attributes that lazy loading needs.
  resolveAddresses(copy, base)
  try {
    const article = new Readability<Element>(copy, {
      // Classes such as `language-js` carry the language of code blocks.
      keepClasses: true,
      serializer: (node) => node as Element,
    }).parse()
    if (!article?.content || !hasContent(article.textContent)) return undefined
    return { root: article.content, title: article.title }
  } catch (error) {
    console.warn('f451 clipper: Readability failed, taking the whole page', error)
    return undefined
  }
}

function fromPage(): Found {
  const copy = copyDocument()
  return {
    root: copy.querySelector('main') ?? copy.querySelector('article') ?? copy.body ?? copy.documentElement,
  }
}

/** The import drops these elements as page chrome. What the user selected or
 *  Readability kept is content: an article's lead often sits in `<header>`. An
 *  `<h1>` becomes `<h2>`, as Readability does it: the clip's title is the h1. */
function keepSections(root: Element): void {
  for (const element of root.querySelectorAll('header, footer, aside, nav, h1')) {
    const plain = element.ownerDocument.createElement(element.localName === 'h1' ? 'h2' : 'div')
    plain.append(...element.childNodes)
    element.replaceWith(plain)
  }
}

/** Makes links and images independent of the page address. Can run twice. */
function resolveAddresses(root: ParentNode, base: string): void {
  for (const link of root.querySelectorAll('a[href]')) {
    const address = resolveLink(link.getAttribute('href') ?? '', base)
    if (address) link.setAttribute('href', address)
    else link.removeAttribute('href')
  }
  for (const image of root.querySelectorAll('img')) {
    const sources = image.closest('picture')?.querySelectorAll('source') ?? []
    const address = pickImageAddress(
      (name) => image.getAttribute(name),
      [...sources].map((source) => source.getAttribute('srcset') ?? source.getAttribute('data-srcset')),
      base,
    )
    if (address) image.setAttribute('src', address)
    else image.removeAttribute('src')
    for (const name of IMAGE_ADDRESS_ATTRIBUTES) image.removeAttribute(name)
  }
}

/** Replaces the images by markers; drops tracking pixels and images without address. */
function takeImages(root: Element, marker: string): PageImage[] {
  const images: PageImage[] = []
  for (const image of root.querySelectorAll('img')) {
    const address = image.getAttribute('src')
    const place = image.closest('picture') ?? image
    if (!address || isPixel(image.getAttribute('width')) || isPixel(image.getAttribute('height'))) {
      place.remove()
      continue
    }
    place.replaceWith(imageMarker(marker, images.length))
    images.push({ address, alt: image.getAttribute('alt') ?? '' })
  }
  return images
}

function isPixel(size: string | null): boolean {
  return size === '0' || size === '1'
}

function hasContent(text: string | null | undefined): boolean {
  return Boolean(text?.trim())
}
