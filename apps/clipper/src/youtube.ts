import { isWebAddress } from './address.js'

/** What a clip of a video page contains; read from YouTube's page source. */
export interface Video {
  id: string
  title: string
  channel: string
  channelAddress?: string
  /** `YYYY-MM-DD` */
  published?: string
  seconds: number
  description: string
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const PLAYER_DATA = 'ytInitialPlayerResponse = '
const PAGE_DATA = 'ytInitialData = '

/** The video a YouTube address shows; `undefined` for every other address.
 *  Expects a valid address, such as `location.href`. */
export function youtubeVideoId(address: string): string | undefined {
  const { hostname, pathname, searchParams } = new URL(address)
  if (!/^(?:www\.|m\.|music\.)?youtube\.com$/.test(hostname)) return undefined
  const id =
    pathname === '/watch' ? searchParams.get('v') : /^\/(?:shorts|live)\/([^/]+)\/?$/.exec(pathname)?.[1]
  return id && VIDEO_ID.test(id) ? id : undefined
}

/** The only form f451 shows as a video, together with standing alone in its paragraph. */
export function watchAddress(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`
}

/** Reads the video from the source of its page. YouTube may show title and
 *  description translated; what it shows counts, the original is the fallback. */
export function readVideo(source: string, id: string): Video | undefined {
  const data = scriptData<PlayerData>(source, PLAYER_DATA)
  const details = data?.videoDetails
  // Without the check a consent or error page could pass as the video.
  if (details?.videoId !== id || typeof details.title !== 'string') return undefined
  const shown = shownTexts(scriptData<PageData>(source, PAGE_DATA))
  const facts = data?.microformat?.playerMicroformatRenderer
  return {
    id,
    title: shown.title || details.title,
    channel: details.author ?? '',
    channelAddress: isWebAddress(facts?.ownerProfileUrl)
      ? facts.ownerProfileUrl.replace(/^http:/, 'https:')
      : undefined,
    published: /^\d{4}-\d{2}-\d{2}/.exec(facts?.publishDate ?? '')?.[0],
    seconds: Number(details.lengthSeconds) || 0,
    description: shown.description ?? details.shortDescription ?? '',
  }
}

interface PlayerData {
  videoDetails?: {
    videoId?: string
    title?: string
    author?: string
    lengthSeconds?: string
    shortDescription?: string
  }
  microformat?: { playerMicroformatRenderer?: { ownerProfileUrl?: string; publishDate?: string } }
}

interface PageData {
  contents?: { twoColumnWatchNextResults?: { results?: { results?: { contents?: PageSection[] } } } }
  // The page for phones has the texts only in these two.
  playerOverlays?: {
    playerOverlayRenderer?: { videoDetails?: { playerOverlayVideoDetailsRenderer?: { title?: TitleText } } }
  }
  engagementPanels?: {
    engagementPanelSectionListRenderer?: {
      content?: {
        structuredDescriptionContentRenderer?: {
          items?: { expandableVideoDescriptionBodyRenderer?: { attributedDescriptionBodyText?: LinkedText } }[]
        }
      }
    }
  }[]
}

interface PageSection {
  videoPrimaryInfoRenderer?: { title?: TitleText }
  videoSecondaryInfoRenderer?: { attributedDescription?: LinkedText }
}

interface TitleText {
  runs?: { text?: string }[]
}

interface LinkedText {
  content?: string
  commandRuns?: LinkRun[]
}

interface LinkRun {
  startIndex: number
  length: number
  onTap?: { innertubeCommand?: { commandMetadata?: { webCommandMetadata?: { url?: string } } } }
}

function shownTexts(data: PageData | undefined): { title?: string; description?: string } {
  const sections = data?.contents?.twoColumnWatchNextResults?.results?.results?.contents ?? []
  const title =
    sections.find((section) => section.videoPrimaryInfoRenderer)?.videoPrimaryInfoRenderer?.title ??
    data?.playerOverlays?.playerOverlayRenderer?.videoDetails?.playerOverlayVideoDetailsRenderer?.title
  const description =
    sections.find((section) => section.videoSecondaryInfoRenderer)?.videoSecondaryInfoRenderer
      ?.attributedDescription ??
    data?.engagementPanels
      ?.flatMap((panel) =>
        panel.engagementPanelSectionListRenderer?.content?.structuredDescriptionContentRenderer?.items ?? [],
      )
      .find((item) => item.expandableVideoDescriptionBodyRenderer)?.expandableVideoDescriptionBodyRenderer
      ?.attributedDescriptionBodyText
  return {
    title: title?.runs?.map((run) => run.text ?? '').join(''),
    description:
      description?.content === undefined
        ? undefined
        : withFullAddresses(description.content, description.commandRuns ?? []),
  }
}

/** YouTube shortens addresses and shows videos by their title. Puts the whole
 *  address there; times and hashtags stay as they are. */
function withFullAddresses(text: string, runs: LinkRun[]): string {
  let result = ''
  let end = 0
  for (const { startIndex, length, onTap } of [...runs].sort((a, b) => a.startIndex - b.startIndex)) {
    const shown = text.slice(startIndex, startIndex + length)
    const target = onTap?.innertubeCommand?.commandMetadata?.webCommandMetadata?.url
    if (startIndex < end || !target || /^\s*(?:#|[\d:]+\s*$)/.test(shown)) continue
    result += `${text.slice(end, startIndex)}${/^\s/.test(shown) ? ' ' : ''}${linkedAddress(target)}${/\s$/.test(shown) ? ' ' : ''}`
    end = startIndex + length
  }
  return result + text.slice(end)
}

/** The address a link leads to, without YouTube's detour and tracking. */
function linkedAddress(target: string): string {
  const url = new URL(target, 'https://www.youtube.com')
  const beyond = url.pathname === '/redirect' ? url.searchParams.get('q') : null
  if (beyond && isWebAddress(beyond)) return beyond
  url.searchParams.delete('pp')
  return url.href
}

/** The page for phones first sets the player's data to `null`, and has the
 *  page's data as a string. */
function scriptData<T>(source: string, name: string): T | undefined {
  const start = source.indexOf(name)
  if (start === -1) return undefined
  const from = start + name.length
  const script = source.slice(from, source.indexOf('</script>', from))
  if (script.startsWith('null')) return scriptData(source.slice(from), name)
  const text = script.startsWith("'") ? unescaped(script.slice(1, script.indexOf("';"))) : script
  // Sometimes more statements follow the object.
  for (const end of [text.lastIndexOf('}'), text.indexOf('};')]) {
    try {
      return JSON.parse(text.slice(0, end + 1)) as T
    } catch {
      // Try the next end.
    }
  }
  return undefined
}

/** The value of a JavaScript string that escapes with `\x22` and `\\`. */
function unescaped(text: string): string {
  return text.replace(/\\(?:x([0-9a-f]{2})|(.))/gi, (_, hex?: string, other?: string) =>
    hex ? String.fromCharCode(parseInt(hex, 16)) : (other ?? ''),
  )
}

/** The player, as f451 recognises it. */
export function playerHtml(id: string): string {
  return `<p>${link(watchAddress(id))}</p>`
}

export function videoHtml(video: Video, language: string): string {
  const channel = video.channelAddress
    ? link(video.channelAddress, video.channel)
    : escapeHtml(video.channel)
  const published =
    video.published &&
    new Date(video.published).toLocaleDateString(language, { dateStyle: 'long', timeZone: 'UTC' })
  const facts = [channel, published, video.seconds > 0 && duration(video.seconds)].filter(Boolean)
  return `${playerHtml(video.id)}<p>${facts.join(' · ')}</p>${descriptionHtml(video.description, video.id)}`
}

function duration(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  const two = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}

const BULLET = /^\s*[•◦▪‣*–-]\s+/

/** A description is plain text. Blank lines separate paragraphs, lines with a
 *  bullet become a list, a command continued with `\` becomes a code block. */
export function descriptionHtml(text: string, id: string): string {
  const html: string[] = []
  let kind: 'text' | 'list' | 'code' | undefined
  let lines: string[] = []
  const close = () => {
    if (kind === 'text') html.push(`<p>${lines.map((line) => inline(line, id)).join('<br>')}</p>`)
    if (kind === 'list') html.push(`<ul>${lines.map((line) => `<li>${inline(line, id)}</li>`).join('')}</ul>`)
    if (kind === 'code') html.push(`<pre><code>${escapeHtml(lines.join('\n'))}</code></pre>`)
    kind = undefined
    lines = []
  }
  const add = (next: typeof kind, line: string) => {
    if (kind !== next) close()
    kind = next
    lines.push(line)
  }
  for (const line of text.split(/\r?\n/)) {
    const continued = /\s\\\s*$/.test(line)
    if (kind === 'code' || continued) {
      add('code', line.trimEnd())
      if (!continued) close()
    } else if (!line.trim()) {
      // Translated descriptions have blank lines between the points of a list.
      if (kind !== 'list') close()
    } else if (BULLET.test(line)) add('list', line.replace(BULLET, ''))
    else add('text', line.trim())
  }
  close()
  return html.join('')
}

/** Web addresses become links, and so does the time a chapter starts with. */
function inline(line: string, id: string): string {
  const chapter = /^\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?(?=\s|$)/.exec(line)
  if (chapter) {
    const seconds = chapter[1].split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
    return link(`${watchAddress(id)}&t=${seconds}s`, chapter[1]) + inline(line.slice(chapter[0].length), id)
  }
  return line
    .split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/)
    .map((part, index) => (index % 2 ? link(part) : escapeHtml(part)))
    .join('')
}

function link(address: string, text = address): string {
  return `<a href="${escapeHtml(address)}">${escapeHtml(text)}</a>`
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
