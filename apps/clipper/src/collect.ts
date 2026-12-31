// Injected into the clipped tab as a file. Everything here works on copies; the
// page itself stays as it is.
import { Readability } from '@mozilla/readability'
import { resolveLink } from './address.js'
import { imageMarker, type PageContent, type PageImage } from './clip.js'
import { IMAGE_ADDRESS_ATTRIBUTES, pickImageAddress } from './images.js'

export type CollectResult =
  | ({ status: 'ok'; address: string; origin: string } & PageContent)
  | { status: 'unreadable' | 'empty' }

declare global {
  // `var`: only that declares a property of globalThis.
  var f451Collect: (marker: string) => CollectResult
}

/** Elements without use in a wiki page. */
const DROPPED = 'script, style, noscript, template, link, meta, iframe, object, embed, canvas'

/** Elements whose children lose their meaning without them. */
const STRUCTURE = new Set(['ul', 'ol', 'dl', 'table', 'thead', 'tbody', 'tfoot', 'tr'])

globalThis.f451Collect = (marker) => {
  if (isPdfViewer()) return { status: 'unreadable' }

  const base = document.baseURI
  const chosen = fromSelection() ?? fromArticle(base)
  const { root, title } = chosen ?? fromPage()
  // After Readability, too: it brings in images from <noscript>.
  resolveAddresses(root, base)
  for (const element of root.querySelectorAll(DROPPED)) element.remove()
  if (chosen) keepSections(root)
  const hasText = hasContent(root.textContent)
  const images = takeImages(root, marker)
  if (!hasText && images.length === 0) return { status: 'empty' }

  return {
    status: 'ok',
    title: title || document.title,
    address: location.href,
    origin: location.origin,
    html: root.innerHTML,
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

function fromArticle(base: string): Found | undefined {
  const copy = document.cloneNode(true) as Document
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
  const copy = document.cloneNode(true) as Document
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
