// Unlinked mentions of a page (f451#99): find a term in the stored HTML of another page
// (`findMention`) and turn it into a wikilink in that page's source (`linkMention`).
//
// Both sides reduce their document to the same shape — runs of inline text, cut into
// pieces that may or may not carry a link — and share one matcher, so that what is found
// in the HTML can normally also be linked in the source. A match always lies within one
// text node; `**foo** bar` is not a mention of "foo bar".

import { fromHtml } from 'hast-util-from-html'
import { EXIT, visit } from 'unist-util-visit'
import { linkContext, markdownProcessor } from './parse.js'

// Local, minimal node types instead of @types/hast and @types/mdast (as in parse.ts).
interface HNode {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HNode[]
  value?: string
}

interface MdNode {
  type: string
  value?: string
  data?: { alias?: string }
  children?: MdNode[]
  position?: { start: { offset?: number }; end: { offset?: number } }
}

// --- Matching -----------------------------------------------------------------------
//
// Terms are looked up in a trie, starting only at word borders. That needs no regular
// expression built from terms, does not depend on the number of terms, and yields the
// longest term at a position by itself.

/** Longer terms are ignored: no text repeats them, and the limit bounds the work per
 *  position, which keeps the search linear in the length of the text. */
const MAX_TERM_LENGTH = 200

const MIN_TERM_LENGTH = 3

const WHITESPACE = /\s/
/** Combining marks belong to the letter before them ("u" + U+0308 is not a "u"). */
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u

interface Folded {
  text: string
  /** For each UTF-16 unit of `text`: where its original character starts and ends. */
  starts: number[]
  ends: number[]
}

/** Lower case, whitespace runs as one space — with the way back to the original, because
 *  lower-casing can change the length ('İ'). */
function fold(source: string, from = 0, to = source.length): Folded {
  let text = ''
  const starts: number[] = []
  const ends: number[] = []
  let i = from
  while (i < to) {
    const start = i
    const char = String.fromCodePoint(source.codePointAt(i)!)
    i += char.length
    let folded = char.toLowerCase()
    if (WHITESPACE.test(char)) {
      while (i < to && WHITESPACE.test(source[i])) i++
      folded = ' '
    }
    text += folded
    for (let k = 0; k < folded.length; k++) {
      starts.push(start)
      ends.push(i)
    }
  }
  return { text, starts, ends }
}

interface TrieNode {
  next: Map<string, TrieNode>
  terminal: boolean
}

function buildTrie(terms: readonly string[]): TrieNode {
  const root: TrieNode = { next: new Map(), terminal: false }
  for (const term of terms) {
    const { text } = fold(term.trim())
    if (text === '' || text.length > MAX_TERM_LENGTH) continue
    let node = root
    for (let i = 0; i < text.length; i++) {
      let child = node.next.get(text[i])
      if (!child) {
        child = { next: new Map(), terminal: false }
        node.next.set(text[i], child)
      }
      node = child
    }
    node.terminal = true
  }
  return root
}

function wordCharBefore(text: string, index: number): boolean {
  if (index === 0) return false
  const unit = text.charCodeAt(index - 1)
  const isLowSurrogate = unit >= 0xdc00 && unit <= 0xdfff
  return WORD_CHAR.test(text.slice(Math.max(0, index - (isLowSurrogate ? 2 : 1)), index))
}

function wordCharAt(text: string, index: number): boolean {
  const code = text.codePointAt(index)
  return code !== undefined && WORD_CHAR.test(String.fromCodePoint(code))
}

/** Inline text of one block. Text that cannot carry a link (code, link texts) is part of
 *  `text` — it counts for word borders and excerpts — but not of `pieces`. */
interface Run {
  text: string
  pieces: Piece[]
  inTable: boolean
}

/** A text node that may carry a link; `start`/`end` are offsets in `Run.text`. */
interface Piece {
  start: number
  end: number
  /** Source node, Markdown side only. */
  node?: MdNode
}

function newRun(inTable = false): Run {
  return { text: '', pieces: [], inTable }
}

function addPiece(run: Run, value: string, node?: MdNode): void {
  const start = run.text.length
  run.text += value
  run.pieces.push({ start, end: run.text.length, node })
}

/** Whole-word occurrences in `piece`, in text order, the longest term at each position.
 *  Offsets refer to `run.text`. */
function* occurrences(run: Run, piece: Piece, trie: TrieNode): Generator<{ start: number; end: number }> {
  const { text, starts, ends } = fold(run.text, piece.start, piece.end)
  for (let i = 0; i < text.length; i++) {
    if (!trie.next.has(text[i])) continue
    // Second unit of one original character: no match can start there.
    if (i > 0 && starts[i - 1] === starts[i]) continue
    if (wordCharBefore(run.text, starts[i])) continue

    let node: TrieNode | undefined = trie
    let end = -1
    for (let j = i; j < text.length; j++) {
      node = node.next.get(text[j])
      if (!node) break
      if (node.terminal && !wordCharAt(run.text, ends[j])) end = ends[j]
    }
    if (end !== -1) yield { start: starts[i], end }
  }
}

/** Elements whose text never becomes a link, in the HTML as in raw HTML in the source. */
const EXCLUDED_TAGS = new Set([
  'a', 'code', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'script', 'style',
])

// --- HTML side ----------------------------------------------------------------------

/** Elements that do not interrupt the text around them; every other one ends the run. */
const INLINE_TAGS = new Set([
  'a', 'b', 'code', 'del', 'em', 'i', 'ins', 'kbd', 'q', 's', 'samp', 'span', 'strike',
  'strong', 'sub', 'sup', 'tt', 'var',
])

function htmlRuns(root: HNode): Run[] {
  const runs: Run[] = []
  let run = newRun()
  const flush = (): void => {
    if (run.pieces.length > 0) runs.push(run)
    run = newRun()
  }
  const walk = (node: HNode, excluded: boolean): void => {
    if (node.type === 'text') {
      if (excluded) run.text += node.value ?? ''
      else addPiece(run, node.value ?? '')
      return
    }
    if (node.type !== 'element') {
      for (const child of node.children ?? []) walk(child, excluded)
      return
    }
    const tag = node.tagName ?? ''
    const props = node.properties ?? {}
    // The number of a footnote reference is not text: "Term[^1]" ends after "Term".
    if (props.dataFootnoteRef !== undefined || props.dataFootnoteBackref !== undefined) return
    if (tag === 'br' || tag === 'img') {
      run.text += ' '
      return
    }
    const isBrokenLink =
      Array.isArray(props.className) &&
      (props.className.includes('broken-link') || props.className.includes('missing-page'))
    const inline = INLINE_TAGS.has(tag)
    if (!inline) flush()
    for (const child of node.children ?? []) {
      walk(child, excluded || isBrokenLink || EXCLUDED_TAGS.has(tag))
    }
    if (!inline) flush()
  }
  walk(root, false)
  flush()
  return runs
}

/** First whole-word occurrence of one of `terms` in the stored HTML of a page, outside
 *  links, broken links, code and headings, with the text around it (`linkContext`).
 *  Any case; the longer term wins at the same position. */
export function findMention(html: string, terms: readonly string[]): { excerpt: string } | null {
  const trie = buildTrie(terms)
  if (trie.next.size === 0) return null

  for (const run of htmlRuns(fromHtml(html, { fragment: true }) as unknown as HNode)) {
    for (const piece of run.pieces) {
      for (const { start, end } of occurrences(run, piece, trie)) {
        return { excerpt: linkContext(run.text, start, end) }
      }
    }
  }
  return null
}

// --- Markdown side ------------------------------------------------------------------

/** Updates the set of open excluded elements from a piece of raw HTML. Markdown inside
 *  `<a>…</a>` or `<h2>…</h2>` is parsed as ordinary text between two `html` nodes, hence
 *  the bookkeeping across nodes. Scans forward only. */
function trackOpenTags(html: string, open: Set<string>): void {
  let i = html.indexOf('<')
  while (i !== -1) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4)
      if (end === -1) return
      i = html.indexOf('<', end + 3)
      continue
    }
    i++
    const closing = html[i] === '/'
    if (closing) i++
    const nameStart = i
    while (i < html.length && !' \t\r\n/>'.includes(html[i])) i++
    const name = html.slice(nameStart, i).toLowerCase()
    if (EXCLUDED_TAGS.has(name)) {
      if (closing) open.delete(name)
      else open.add(name)
    }
    // Skip the attributes; a quoted value may contain '<' and '>'.
    let quote = ''
    while (i < html.length && (quote !== '' || html[i] !== '>')) {
      if (quote !== '') {
        if (html[i] === quote) quote = ''
      } else if (html[i] === '"' || html[i] === "'") {
        quote = html[i]
      }
      i++
    }
    i = html.indexOf('<', i)
  }
}

const HTML_BREAK = /^<br[\s/>]/i

function markdownRuns(root: MdNode): Run[] {
  const runs: Run[] = []
  const openTags = new Set<string>()

  const walkInline = (run: Run, node: MdNode, excluded: boolean): void => {
    switch (node.type) {
      case 'text':
        if (excluded || openTags.size > 0) run.text += node.value ?? ''
        else addPiece(run, node.value ?? '', node)
        return
      case 'html':
        trackOpenTags(node.value ?? '', openTags)
        if (HTML_BREAK.test(node.value ?? '')) run.text += ' '
        return
      case 'break':
      case 'image':
      case 'imageReference':
        run.text += ' '
        return
      case 'wikiLink':
        run.text += node.data?.alias ?? node.value ?? ''
        return
      case 'inlineCode':
        run.text += node.value ?? ''
        return
      default: {
        const inLink = node.type === 'link' || node.type === 'linkReference'
        for (const child of node.children ?? []) walkInline(run, child, excluded || inLink)
      }
    }
  }

  const walkBlock = (node: MdNode): void => {
    if (node.type === 'html') {
      trackOpenTags(node.value ?? '', openTags)
      return
    }
    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell') {
      const run = newRun(node.type === 'tableCell')
      for (const child of node.children ?? []) walkInline(run, child, node.type === 'heading')
      if (run.pieces.length > 0) runs.push(run)
      return
    }
    for (const child of node.children ?? []) walkBlock(child)
  }

  walkBlock(root)
  return runs
}

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/
/** Bounded on purpose: the longest name in HTML has 31 characters. */
const CHARACTER_REFERENCE = /^&#?[0-9a-z]{1,31};/i

/** Decodes the character reference at `offset`; null if there is none. */
function referenceAt(
  markdown: string,
  offset: number,
  cache: Map<string, string>,
): { value: string; length: number } | null {
  const raw = CHARACTER_REFERENCE.exec(markdown.slice(offset, offset + 34))?.[0]
  if (raw === undefined) return null
  let value = cache.get(raw)
  if (value === undefined) {
    const root = fromHtml(raw, { fragment: true }) as unknown as HNode
    value = root.children?.[0]?.value ?? raw
    cache.set(raw, value)
  }
  return value === raw ? null : { value, length: raw.length }
}

const isSpaceOrTab = (char: string | undefined): boolean => char === ' ' || char === '\t'

/** For each UTF-16 unit of the text node `value`, the source range it comes from, found by
 *  walking the value and `markdown.slice(from, to)` side by side. They differ in escapes,
 *  character references and what surrounds a soft line break (trailing spaces,
 *  indentation, `>` of a quote). Stops at the first position that does not fit; the rest
 *  then has no range. */
function sourceRanges(
  markdown: string,
  value: string,
  from: number,
  to: number,
  references: Map<string, string>,
): { starts: number[]; ends: number[] } {
  const starts: number[] = []
  const ends: number[] = []
  let s = from
  const take = (units: number, length: number): void => {
    for (let k = 0; k < units; k++) {
      starts.push(s)
      ends.push(s + length)
    }
    s += length
  }

  while (starts.length < value.length && s < to) {
    const i = starts.length
    const char = value[i]

    if (markdown[s] === '&') {
      const reference = referenceAt(markdown, s, references)
      if (reference && value.startsWith(reference.value, i)) {
        take(reference.value.length, reference.length)
        continue
      }
    }

    if (char === '\n' || char === '\r') {
      while (isSpaceOrTab(markdown[s])) s++
      if (markdown[s] !== char) break
      take(1, 1)
      if (char === '\r' && value[i + 1] === '\n' && markdown[s] === '\n') take(1, 1)
      // A `>` in the value itself is text (a continuation line indented too far to be a
      // quote), not a marker.
      const next = value[starts.length]
      while (s < to && (isSpaceOrTab(markdown[s]) || (markdown[s] === '>' && next !== '>'))) s++
      continue
    }

    if (markdown[s] === '\\' && markdown[s + 1] === char && ASCII_PUNCTUATION.test(char)) {
      take(1, 2)
    } else if (markdown[s] === char) {
      take(1, 1)
    } else {
      break
    }
  }
  return { starts, ends }
}

/** Does `markdown` parse to exactly this wikilink at `offset`? */
function hasWikiLinkAt(markdown: string, offset: number, targetId: string, alias: string): boolean {
  let found = false
  visit(markdownProcessor.parse(markdown), (node) => {
    const link = node as unknown as MdNode
    if (link.type !== 'wikiLink' || link.position?.start.offset !== offset) return
    found = link.value === targetId && link.data?.alias === alias
    return EXIT
  })
  return found
}

/** Each check of a result parses the whole page; more failures than this mean a page that
 *  is not worth the time. */
const MAX_CHECKS = 5

/** Replaces the first linkable occurrence of one of `terms` in the source of a page with
 *  `[[targetId|matched text]]` (`\|` in a table cell). Every other byte stays as it is.
 *  Same places and rules as `findMention`. An occurrence that cannot be mapped to the
 *  source or that no wikilink can hold is passed over; null if none is left. */
export function linkMention(markdown: string, terms: readonly string[], targetId: string): string | null {
  const trie = buildTrie(terms)
  if (trie.next.size === 0) return null

  // The parser drops a byte order mark and does not count it in its offsets.
  const bom = markdown.charCodeAt(0) === 0xfeff ? 1 : 0
  const references = new Map<string, string>()
  let checks = 0

  for (const run of markdownRuns(markdownProcessor.parse(markdown) as unknown as MdNode)) {
    for (const piece of run.pieces) {
      const from = piece.node?.position?.start.offset
      const to = piece.node?.position?.end.offset
      // Nodes split by the GFM autolink transform carry no position.
      if (from === undefined || to === undefined) continue

      let ranges: ReturnType<typeof sourceRanges> | undefined
      for (const match of occurrences(run, piece, trie)) {
        // A wikilink must stay on one line; other whitespace (nbsp) is kept.
        const text = run.text.slice(match.start, match.end).replace(/[ \t\r\n]+/g, ' ')
        if (/[|[\]]/.test(text)) continue

        ranges ??= sourceRanges(markdown, run.text.slice(piece.start, piece.end), from + bom, to + bom, references)
        const start = ranges.starts[match.start - piece.start]
        const end = ranges.ends[match.end - 1 - piece.start]
        if (start === undefined || end === undefined) continue
        // `[`, `!` and `\` would change the meaning of the opening brackets.
        if (start > 0 && '[!\\'.includes(markdown[start - 1])) continue

        const link = `[[${targetId}${run.inTable ? '\\|' : '|'}${text}]]`
        const result = markdown.slice(0, start) + link + markdown.slice(end)
        if (hasWikiLinkAt(result, start - bom, targetId, text)) return result
        if (++checks === MAX_CHECKS) return null
      }
    }
  }
  return null
}

// --- Terms --------------------------------------------------------------------------

/** Search terms of a page: title and aliases, trimmed, at least 3 characters, without
 *  duplicates (ignoring case), longest first. */
export function mentionTerms(title: string, aliases: readonly string[] = []): string[] {
  const terms = new Map<string, string>()
  for (const raw of [title, ...aliases]) {
    const term = raw.trim()
    if ([...term].length < MIN_TERM_LENGTH) continue
    const key = fold(term).text
    if (!terms.has(key)) terms.set(key, term)
  }
  return [...terms.values()].sort((a, b) => b.length - a.length)
}
