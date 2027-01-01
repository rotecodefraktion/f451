/**
 * Pure logic of the clip page (`app/clip/page.tsx`, f451#107): reads the
 * message of the web clipper extension and turns a clip into the ZIP that the
 * HTML file import takes (`POST /api/spaces/:space/import/file`).
 *
 * The clip's HTML is foreign. It is parsed into an inert tree here and never
 * put into the page; the import sanitises it as for every upload.
 */
import { strToU8, zipSync, type Zippable } from 'fflate'
import { fromHtml } from 'hast-util-from-html'
import { toHtml } from 'hast-util-to-html'
import { zipBlob } from './folder-zip'
import { eventHref, type JobView } from './import-job'
import { wikiPageHref, wikiPageReviewHref } from './urls'

export const CLIP_MESSAGE = 'f451-clip'
/** The page's answer; the extension repeats its message until it sees this. */
export const CLIP_RECEIVED = { type: 'f451-clip-received', version: 1 } as const

const MB = 1024 * 1024
export const MAX_CLIP_IMAGES = 50
export const MAX_IMAGE_BYTES = 10 * MB
/** HTML and decoded images together. */
export const MAX_CLIP_BYTES = 25 * MB

/** The image types f451 stores (`apps/api/src/drafts/upload.ts`). The name
 *  becomes a path in the ZIP, so nothing else is let through: `image-1.html`
 *  would become a second page. */
const IMAGE_NAME = /^image-\d{1,4}\.(?:png|jpe?g|gif|webp|svg)$/

const OMIT_REASONS = ['permission', 'size', 'count', 'error'] as const
export type OmitReason = (typeof OMIT_REASONS)[number]

export interface ClipImage {
  name: string
  /** base64 */
  data: string
}

export interface Clip {
  title: string
  /** Normalised `http(s)` address of the clipped page. */
  url: string
  html: string
  images: ClipImage[]
  /** Images that are not part of the clip, with the reason. */
  omitted: { url: string; reason: OmitReason }[]
}

/** Target chosen in the extension's settings. Only selects it in the form; whether
 *  the user may write there is for the API to decide. */
export interface ClipPreset {
  space: string
  /** Empty: top level of the space. */
  parentId: string
}

export type ClipMessage = { ok: true; clip: Clip; preset: ClipPreset | null } | { ok: false; reason: 'shape' | 'size' }

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function httpUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/** Extensions before 1.6.2 send none. */
function readPreset(raw: unknown): ClipPreset | null {
  if (!isRecord(raw) || typeof raw.space !== 'string' || typeof raw.parentId !== 'string') return null
  return { space: raw.space, parentId: raw.parentId }
}

/** Decoded size of a base64 string; null if it is not base64. */
function base64Size(data: string): number | null {
  const body = data.replace(/={1,2}$/, '')
  if (data.length % 4 !== 0 || /[^A-Za-z0-9+/]/.test(body)) return null
  return Math.floor((body.length * 3) / 4)
}

function decodeBase64(data: string): Uint8Array {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * Reads the data of a `message` event. `null` means the message is not a clip
 * at all (other scripts post messages, too); `ok: false` is a clip that cannot
 * be taken. Images with a name outside {@link IMAGE_NAME}, or with a name
 * already used, are not taken and listed in `omitted`.
 */
export function readClipMessage(data: unknown): ClipMessage | null {
  if (!isRecord(data) || data.type !== CLIP_MESSAGE) return null
  const shape = { ok: false, reason: 'shape' } as const
  const size = { ok: false, reason: 'size' } as const
  const raw = data.clip
  if (data.version !== 1 || !isRecord(raw)) return shape
  const url = httpUrl(raw.url)
  if (!url || typeof raw.title !== 'string' || typeof raw.html !== 'string') return shape
  if (!Array.isArray(raw.images) || !Array.isArray(raw.omitted)) return shape
  if (raw.images.length > MAX_CLIP_IMAGES) return size

  const omitted: Clip['omitted'] = []
  for (const entry of raw.omitted as unknown[]) {
    if (!isRecord(entry) || typeof entry.url !== 'string') return shape
    omitted.push({ url: entry.url, reason: OMIT_REASONS.find((r) => r === entry.reason) ?? 'error' })
  }

  let total = strToU8(raw.html).length
  const images: ClipImage[] = []
  const names = new Set<string>()
  for (const entry of raw.images as unknown[]) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || typeof entry.data !== 'string') return shape
    const bytes = base64Size(entry.data)
    if (bytes === null) return shape
    total += bytes
    if (bytes > MAX_IMAGE_BYTES) return size
    if (!IMAGE_NAME.test(entry.name) || names.has(entry.name)) {
      omitted.push({ url: entry.name, reason: 'error' })
      continue
    }
    names.add(entry.name)
    images.push({ name: entry.name, data: entry.data })
  }
  if (total > MAX_CLIP_BYTES) return size

  return {
    ok: true,
    clip: { title: collapse(raw.title) || url.hostname, url: url.href, html: raw.html, images, omitted },
    preset: readPreset(data.preset),
  }
}

/** Whether two messages carry the same clip: the extension repeats its message
 *  until the answer arrives, so a clip can come in more than once. */
export function sameClip(a: Clip, b: Clip): boolean {
  return (
    a.title === b.title &&
    a.url === b.url &&
    a.html === b.html &&
    a.images.length === b.images.length &&
    a.images.every((image, i) => image.name === b.images[i]!.name && image.data === b.images[i]!.data)
  )
}

// Local, minimal hast node type instead of an @types/hast dependency.
interface HNode {
  type: string
  tagName?: string
  children?: HNode[]
  value?: string
}

const NO_TEXT = new Set(['script', 'style', 'noscript', 'template', 'svg'])
/** Elements that do not separate words; every other element does. */
const INLINE = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'font', 'i', 'ins', 'kbd', 'mark', 'q',
  's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr',
])
/** Enough markup for the first few hundred characters of text. */
const TEXT_SOURCE_CHARS = 200_000

function textOf(node: HNode): string {
  if (node.type === 'text') return node.value ?? ''
  if (NO_TEXT.has(node.tagName ?? '')) return ''
  const text = (node.children ?? []).map(textOf).join('')
  return node.type === 'element' && !INLINE.has(node.tagName ?? '') ? ` ${text} ` : text
}

/** The start of the clip as plain text, for the form (spec D6: the foreign
 *  HTML itself is never shown). */
export function plainTextStart(html: string, maxChars = 600): string {
  let text: string
  try {
    text = collapse(textOf(fromHtml(html.slice(0, TEXT_SOURCE_CHARS), { fragment: true }) as unknown as HNode))
  } catch {
    // Absurdly deep nesting overflows the stack; the form works without a text.
    return ''
  }
  const chars = [...text]
  return chars.length > maxChars ? `${chars.slice(0, maxChars).join('').trimEnd()} …` : text
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export interface ClipPage {
  title: string
  url: string
  html: string
  /** Texts of the source line (spec D3): `<sourceLabel>: <url>, <clippedOn>`. */
  sourceLabel: string
  clippedOn: string
}

/**
 * The HTML file of a clip as the import reads it
 * (`packages/import/src/adapters/markdown/html.ts`): the title from `<title>`,
 * the content from the first `<main>`. The source line is a plain paragraph in
 * there, because the import drops `<header>`. The foreign HTML goes through the
 * parser first: a stray `</main>` in it would otherwise end the content early.
 */
export function buildClipHtml(page: ClipPage): string {
  const url = escapeHtml(page.url)
  const content = toHtml(fromHtml(page.html, { fragment: true }))
  return [
    '<!doctype html>',
    `<html><head><meta charset="utf-8"><title>${escapeHtml(page.title)}</title></head><body><main>`,
    `<p>${escapeHtml(page.sourceLabel)}: <a href="${url}">${url}</a>, ${escapeHtml(page.clippedOn)}</p>`,
    content,
    '</main></body></html>',
    '',
  ].join('\n')
}

/**
 * File name of a clip without extension: the title plus the time the clip came
 * in. The import recognises pages it has written before by this name, so two
 * clips with the same title need different names (the second would be skipped
 * as "already imported"), and a repeated attempt with one clip needs the same.
 */
export function clipFileBase(title: string, receivedAt: Date): string {
  const slug = title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
  const short = [...slug].slice(0, 60).join('')
  return `${short || 'clip'}-${receivedAt.toISOString().replace(/\D/g, '')}`
}

/** The upload of a clip: one HTML file and its images, side by side. */
export function buildClipZip(
  clip: Clip,
  page: Pick<ClipPage, 'title' | 'sourceLabel' | 'clippedOn'>,
  receivedAt: Date,
): { blob: Blob; name: string } {
  const base = clipFileBase(page.title, receivedAt)
  const files: Zippable = { [`${base}.html`]: strToU8(buildClipHtml({ ...page, url: clip.url, html: clip.html })) }
  for (const image of clip.images) files[image.name] = decodeBase64(image.data)
  // Stored, not compressed: the import refuses archives that unpack to more
  // than ten times their size, which repetitive HTML easily does.
  return { blob: zipBlob(zipSync(files, { level: 0 })), name: `${base}.zip` }
}

export type ClipOutcome =
  | { kind: 'done'; href: string }
  /** A page or draft with the same path is in the way. */
  | { kind: 'exists'; href: string; pageId: string }
  /** The page to replace has an open draft; nothing was written. */
  | { kind: 'draft-open'; href: string }
  /** The page to replace already has this content. */
  | { kind: 'unchanged'; href: string }
  | { kind: 'failed'; reason: string | null }

/** What a finished import job means for its one page. A job also ends as
 *  `done` when the page failed, so the page's event decides. */
export function clipOutcome(view: JobView): ClipOutcome {
  for (const event of view.events) {
    if (event.status === 'skipped' && event.pageId) {
      // The review address also serves a page that only exists as a draft.
      if (event.reason === 'draft already open') {
        return { kind: 'draft-open', href: wikiPageReviewHref(view.space, event.pageId) }
      }
      if (event.reason === 'unchanged') return { kind: 'unchanged', href: wikiPageHref(view.space, event.pageId) }
    }
    const href = eventHref(view.space, event)
    if (href) return { kind: 'done', href }
  }
  const existingId = view.events.find((e) => e.existingId)?.existingId
  // The review address leads on to the page if there is no open review.
  if (existingId) return { kind: 'exists', href: wikiPageReviewHref(view.space, existingId), pageId: existingId }
  return { kind: 'failed', reason: view.events.find((e) => e.reason)?.reason ?? null }
}
