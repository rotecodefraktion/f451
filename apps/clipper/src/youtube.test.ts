import { describe, expect, it } from 'vitest'
import { descriptionHtml, playerHtml, readVideo, videoHtml, youtubeVideoId } from './youtube.js'

const ID = 'abcDEF12_-3'
const WATCH = `https://www.youtube.com/watch?v=${ID}`

function source(data: unknown, after = ';'): string {
  return `<script>var a = {};</script><script>var ytInitialPlayerResponse = ${JSON.stringify(data)}${after}</script><p>}</p>`
}

const DATA = {
  videoDetails: { videoId: ID, title: 'A & B', author: 'Some Channel', lengthSeconds: '489', shortDescription: 'Text' },
  microformat: {
    playerMicroformatRenderer: {
      ownerProfileUrl: 'http://www.youtube.com/@some',
      publishDate: '2026-03-01T23:30:00-08:00',
    },
  },
}

describe('youtubeVideoId', () => {
  it.each([
    WATCH,
    `https://www.youtube.com/watch?list=PL1&v=${ID}&t=5s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
  ])('finds the video of %s', (address) => {
    expect(youtubeVideoId(address)).toBe(ID)
  })

  it.each([
    'https://www.youtube.com/',
    'https://www.youtube.com/@some',
    'https://www.youtube.com/watch?v=short',
    `https://example.com/watch?v=${ID}`,
    `https://notyoutube.com/watch?v=${ID}`,
  ])('finds none in %s', (address) => {
    expect(youtubeVideoId(address)).toBeUndefined()
  })
})

describe('readVideo', () => {
  it('reads the video from the page source', () => {
    expect(readVideo(source(DATA), ID)).toEqual({
      id: ID,
      title: 'A & B',
      channel: 'Some Channel',
      channelAddress: 'https://www.youtube.com/@some',
      published: '2026-03-01',
      seconds: 489,
      description: 'Text',
    })
  })

  it('reads it if more statements follow', () => {
    expect(readVideo(source(DATA, ';var meta = {};'), ID)?.title).toBe('A & B')
  })

  it('prefers the title and description YouTube shows', () => {
    const link = (shown: string, url: string) => ({ shown, url })
    const parts = [
      '🎬 Kapitel\n',
      link('0:55', `/watch?v=${ID}&t=55s`),
      ' Start\nQuelle: ',
      link('https://example.com/lon...', 'https://www.youtube.com/redirect?event=x&q=https%3A%2F%2Fexample.com%2Flong%3Fa%3D1&v=1'),
      '\nMehr:',
      link('   • Another video...  ', '/watch?v=xxxxxxxxxxx&pp=abc'),
      '\n',
      link('#Tag', '/hashtag/tag'),
    ]
    let content = ''
    const commandRuns = parts.flatMap((part) => {
      const startIndex = content.length
      content += typeof part === 'string' ? part : part.shown
      if (typeof part === 'string') return []
      const onTap = { innertubeCommand: { commandMetadata: { webCommandMetadata: { url: part.url } } } }
      return [{ startIndex, length: part.shown.length, onTap }]
    })
    const contents = [
      { videoPrimaryInfoRenderer: { title: { runs: [{ text: 'Der ' }, { text: 'Titel' }] } } },
      { videoSecondaryInfoRenderer: { attributedDescription: { content, commandRuns } } },
    ]
    const page = { contents: { twoColumnWatchNextResults: { results: { results: { contents } } } } }
    const video = readVideo(`${source(DATA)}<script>var ytInitialData = ${JSON.stringify(page)};</script>`, ID)
    expect(video?.title).toBe('Der Titel')
    expect(video?.description).toBe(
      '🎬 Kapitel\n0:55 Start\nQuelle: https://example.com/long?a=1\nMehr: https://www.youtube.com/watch?v=xxxxxxxxxxx \n#Tag',
    )
  })

  it('reads the page for phones, which puts the data differently', () => {
    const shown = 'Der „Titel“ \\ Teil 1'
    const page = {
      playerOverlays: {
        playerOverlayRenderer: {
          videoDetails: { playerOverlayVideoDetailsRenderer: { title: { runs: [{ text: shown }] } } },
        },
      },
      engagementPanels: [
        { engagementPanelSectionListRenderer: {} },
        {
          engagementPanelSectionListRenderer: {
            content: {
              structuredDescriptionContentRenderer: {
                items: [
                  {},
                  { expandableVideoDescriptionBodyRenderer: { attributedDescriptionBodyText: { content: 'Zeile 1\nZeile "2"' } } },
                ],
              },
            },
          },
        },
      ],
    }
    const text = JSON.stringify(page)
      .replaceAll('\\', '\\\\')
      .replace(/[{}"[\]]/g, (c) => `\\x${c.charCodeAt(0).toString(16)}`)
    const video = readVideo(
      `<script>var ytInitialPlayerResponse = null;//# sourceURL=x.js</script>
       <script>var ytInitialData = '${text}';</script>${source(DATA)}`,
      ID,
    )
    expect(video).toMatchObject({ title: shown, channel: 'Some Channel', description: 'Zeile 1\nZeile "2"' })
  })

  it('refuses another video and pages without one', () => {
    expect(readVideo(source(DATA), 'xxxxxxxxxxx')).toBeUndefined()
    expect(readVideo('<p>Before you continue</p>', ID)).toBeUndefined()
    expect(readVideo('ytInitialPlayerResponse = {broken</script>', ID)).toBeUndefined()
  })
})

describe('videoHtml', () => {
  it('has the player, the facts and the description', () => {
    expect(videoHtml(readVideo(source(DATA), ID)!, 'en-GB')).toBe(
      `<p><a href="${WATCH}">${WATCH}</a></p>` +
        '<p><a href="https://www.youtube.com/@some">Some Channel</a> · 1 March 2026 · 8:09</p><p>Text</p>',
    )
  })

  it('leaves out what is missing', () => {
    const video = readVideo(source({ videoDetails: { videoId: ID, title: 'T', author: '<b>' } }), ID)!
    expect(videoHtml(video, 'en')).toBe(`${playerHtml(ID)}<p>&lt;b&gt;</p>`)
  })
})

describe('descriptionHtml', () => {
  const html = (...lines: string[]) => descriptionHtml(lines.join('\n'), ID)

  it('keeps paragraphs and line breaks', () => {
    expect(html('One', 'two', '', '', 'Three')).toBe('<p>One<br>two</p><p>Three</p>')
  })

  it('makes lists from bullets', () => {
    expect(html('POINTS', '• a', '- b', 'End')).toBe('<p>POINTS</p><ul><li>a</li><li>b</li></ul><p>End</p>')
  })

  it('keeps a list together across blank lines', () => {
    expect(html('• a', '', '• b', '', 'End')).toBe('<ul><li>a</li><li>b</li></ul><p>End</p>')
  })

  it('makes a code block from a continued command', () => {
    expect(html('Run', 'server \\', '  -m "a<b" \\', '  -c 1', '• next')).toBe(
      '<p>Run</p><pre><code>server \\\n  -m &quot;a&lt;b&quot; \\\n  -c 1</code></pre><ul><li>next</li></ul>',
    )
  })

  it('links addresses without the punctuation after them', () => {
    expect(html('See https://example.com/a?b=1&c=2.')).toBe(
      '<p>See <a href="https://example.com/a?b=1&amp;c=2">https://example.com/a?b=1&amp;c=2</a>.</p>',
    )
  })

  it('links chapters to their time', () => {
    expect(html('1:02:03 Third')).toBe(`<p><a href="${WATCH}&amp;t=3723s">1:02:03</a> Third</p>`)
    expect(html('At 1:02 nothing')).toBe('<p>At 1:02 nothing</p>')
  })

  it('escapes markup', () => {
    expect(html('<img src=x onerror=alert(1)>')).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>')
  })
})
