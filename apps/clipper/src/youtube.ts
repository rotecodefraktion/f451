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

/** Reads the video from the source of its page. */
export function readVideo(source: string, id: string): Video | undefined {
  const data = playerData(source)
  const details = data?.videoDetails
  // Without the check a consent or error page could pass as the video.
  if (details?.videoId !== id || typeof details.title !== 'string') return undefined
  const facts = data?.microformat?.playerMicroformatRenderer
  return {
    id,
    title: details.title,
    channel: details.author ?? '',
    channelAddress: isWebAddress(facts?.ownerProfileUrl)
      ? facts.ownerProfileUrl.replace(/^http:/, 'https:')
      : undefined,
    published: /^\d{4}-\d{2}-\d{2}/.exec(facts?.publishDate ?? '')?.[0],
    seconds: Number(details.lengthSeconds) || 0,
    description: details.shortDescription ?? '',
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

function playerData(source: string): PlayerData | undefined {
  const start = source.indexOf(PLAYER_DATA)
  if (start === -1) return undefined
  const script = source.slice(start + PLAYER_DATA.length, source.indexOf('</script>', start))
  // Sometimes more statements follow the object.
  for (const end of [script.lastIndexOf('}'), script.indexOf('};')]) {
    try {
      return JSON.parse(script.slice(0, end + 1)) as PlayerData
    } catch {
      // Try the next end.
    }
  }
  return undefined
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
    } else if (!line.trim()) close()
    else if (BULLET.test(line)) add('list', line.replace(BULLET, ''))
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
