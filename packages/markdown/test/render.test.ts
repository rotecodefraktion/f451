import { describe, expect, it } from 'vitest'
import { renderHtml } from '../src/render.js'

const resolve = {
  resolveLink: (t: string) =>
    t.includes('fehlt') ? null : { href: `/pages/id-${t.replaceAll('/', '_')}` },
}

describe('renderHtml', () => {
  it('rendert GFM (Tabelle, Tasklist, Codeblock mit Sprachklasse) mit Heading-IDs', () => {
    const html = renderHtml(
      '## Abschnitt Eins\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] erledigt\n\n```ts\nconst x = 1\n```\n',
      resolve,
    )
    expect(html).toContain('<h2 id="abschnitt-eins">')
    expect(html).toContain('<table>')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('<code class="language-ts">')
  })

  it('löst Wikilinks und relative Links über den Callback auf', () => {
    const html = renderHtml('[[betrieb/monitoring]] und [Runbook](../runbooks/index.md)', resolve)
    expect(html).toContain('<a href="/pages/id-betrieb_monitoring">betrieb/monitoring</a>')
    expect(html).toContain('<a href="/pages/id-.._runbooks_index.md">Runbook</a>')
  })

  it('renders [[id\\|alias]] in a table cell as one resolved link and keeps the columns', () => {
    const html = renderHtml('| Page | Note |\n| --- | --- |\n| [[p-abc\\|Setup]] | x |\n', resolve)
    expect(html.match(/<a /g)).toHaveLength(1)
    expect(html).toContain('<a href="/pages/id-p-abc">Setup</a>')
    expect(html.match(/<th[ >]/g)).toHaveLength(2)
    expect(html.match(/<td[ >]/g)).toHaveLength(2)
  })

  it('markiert nicht auflösbare interne Links als broken-link (kein href)', () => {
    const html = renderHtml('[[fehlt/seite]]', resolve)
    expect(html).toContain('class="broken-link"')
    expect(html).not.toContain('href')
    expect(html).not.toContain('missing-page')
  })

  it('marks a link by name to a page that does not exist yet as missing-page with its title', () => {
    const html = renderHtml('[[Seite fehlt#Teil|dort]]', resolve)
    expect(html).toContain('class="missing-page"')
    expect(html).toContain('data-title="Seite fehlt"')
    expect(html).toContain('>dort</span>')
    expect(html).not.toContain('broken-link')
    expect(html).not.toContain('href')
  })

  it('lässt externe Links unangetastet, ergänzt rel-Schutz', () => {
    const html = renderHtml('[ext](https://example.com)', resolve)
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('rel="noopener noreferrer"')
  })

  it('schreibt Bildpfade über resolveImage um', () => {
    const html = renderHtml('![d](_media/arch.drawio.svg)', {
      ...resolve,
      resolveImage: (s) => `/media/8f3ka2/${s.replace('_media/', '')}`,
    })
    expect(html).toContain('<img src="/media/8f3ka2/arch.drawio.svg" alt="d"')
  })

  it('Obsidian-Bildbreite `![Alt|400](url)` → width-Attribut, Alt bereinigt, resolveImage greift', () => {
    const html = renderHtml('![Programmablauf|400](_media/pa.drawio.svg)', {
      ...resolve,
      resolveImage: (s) => `/media/8f3ka2/${s.replace('_media/', '')}`,
    })
    expect(html).toContain('src="/media/8f3ka2/pa.drawio.svg"')
    expect(html).toContain('width="400"')
    expect(html).toContain('alt="Programmablauf"')
    expect(html).not.toContain('alt="Programmablauf|400"')
  })

  it('Obsidian-Bildgröße `![Alt|400x300](url)` → width + height', () => {
    const html = renderHtml('![d|400x300](_media/x.svg)', resolve)
    expect(html).toContain('width="400"')
    expect(html).toContain('height="300"')
  })

  it('Bild ohne Größen-Suffix bleibt unverändert (kein width, Alt intakt)', () => {
    const html = renderHtml('![ganz normal](_media/x.svg)', resolve)
    expect(html).toContain('alt="ganz normal"')
    expect(html).not.toContain('width=')
  })

  it('Frontmatter erscheint nicht im HTML', () => {
    const html = renderHtml('---\ntitle: X\n---\n\ntext', resolve)
    expect(html).not.toContain('title: X')
    expect(html).toContain('<p>text</p>')
  })

  it('doppelte Headings bekommen eindeutige HTML-IDs (id="setup" + id="setup-1")', () => {
    const html = renderHtml('## Setup\n\ntext\n\n## Setup\n\nmehr text', resolve)
    expect(html).toContain('id="setup"')
    expect(html).toContain('id="setup-1"')
  })

  it('Umlaute im Heading bleiben in der HTML-ID erhalten', () => {
    const html = renderHtml('## Größe ändern', resolve)
    expect(html).toContain('id="größe-ändern"')
  })

  it('YouTube-URL allein auf einer Zeile → Thumbnail-Embed-Markup (kein iframe)', () => {
    const html = renderHtml('https://www.youtube.com/watch?v=dQw4w9WgXcQ\n', { resolveLink: () => null })
    expect(html).toContain('class="yt-embed"')
    expect(html).toContain('data-video-id="dQw4w9WgXcQ"')
    expect(html).toContain('href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"')
    expect(html).toContain('i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')
    // Play-Beschriftung ist bewusst NICHT im HTML (Issue #9): der Text folgt der
    // UI-Sprache und kommt erst clientseitig über eine CSS-Variable herein (s.
    // apps/web/app/styles/61-lese.css, `.yt-play::before`).
    expect(html).toContain('<span class="yt-play"></span>')
    expect(html).not.toContain('<iframe')
    // Fix-Runde 1: die className-Attribute müssen die Sanitisierung überstehen.
    // defaultSchema.attributes.a enthält bereits einen ['className', ...]-Eintrag
    // (Footnote-Backref); hast-util-sanitize nimmt pro Property-Namen nur den
    // ERSTEN Eintrag der Liste. Ein einfach angehängter zweiter className-Eintrag
    // würde nie greifen -> a.yt-link bliebe class="" (Task-3-Klick-Handler tot).
    expect(html).toContain('class="yt-link"')
    expect(html).toContain('class="yt-thumb"')
    expect(html).toContain('class="yt-play"')
  })

  it('YouTube-URL im Satz bleibt normaler Link (kein Embed)', () => {
    const html = renderHtml('Siehe https://www.youtube.com/watch?v=dQw4w9WgXcQ dazu.\n', { resolveLink: () => null })
    expect(html).not.toContain('yt-embed')
    expect(html).toContain('<a')
  })

  it('YouTube-URL allein in einer Listenzeile → Embed innerhalb <li> (kein Top-Level-Only)', () => {
    // remarkYoutubeEmbeds nutzt unist-util-visit ohne Tiefenbeschränkung: "URL
    // allein auf einer Zeile" gilt bewusst unabhängig vom Kontext (Liste,
    // Blockquote, Alert) — ein Embed dort ist gültiger Flow-Content.
    const html = renderHtml('- https://youtu.be/dQw4w9WgXcQ\n', { resolveLink: () => null })
    expect(html).toContain('<li>')
    expect(html).toContain('class="yt-embed"')
    expect(html).toContain('data-video-id="dQw4w9WgXcQ"')
  })

  it('XSS: yt-Markup übersteht die Sanitisierung nur mit exakten Klassen/Attributen', () => {
    // Handgeschriebenes Roh-HTML, das die freigegebenen Klassen missbraucht,
    // wird vom Sanitizer entschärft: fremde Attribute/Tags fliegen raus.
    const html = renderHtml('<div class="yt-embed" data-video-id="x" onclick="alert(1)"><iframe src="javascript:alert(1)"></iframe></div>\n', { resolveLink: () => null })
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('<iframe')
  })
})

describe('renderHtml: ids from inline HTML (#118)', () => {
  it('prefixes the id of a raw anchor', () => {
    const html = renderHtml('<a id="x"></a>Text', resolve)
    expect(html).toContain('<a id="user-content-x"></a>')
  })

  it('keeps the heading slug when a raw id equals it; the link means the heading', () => {
    const html = renderHtml('<a id="setup"></a>Text\n\n## Setup\n\n[go](#setup)', resolve)
    expect(html).toContain('<h2 id="setup">')
    expect(html).toContain('<a id="user-content-setup"></a>')
    expect(html).toContain('<a href="#setup">go</a>')
  })

  it('rewrites same-page links to a raw anchor, from Markdown and from inline HTML', () => {
    const html = renderHtml('[md](#x) and <a href="#x">raw</a>\n\n<a id="x"></a>Text', resolve)
    expect(html).toContain('<a href="#user-content-x">md</a>')
    expect(html).toContain('<a href="#user-content-x">raw</a>')
  })

  it('compares hrefs percent-decoded and survives a malformed escape', () => {
    const html = renderHtml('<a id="größe"></a>Text [go](#größe) <a href="#100%">odd</a>', resolve)
    expect(html).toContain('<a href="#user-content-gr%C3%B6%C3%9Fe">go</a>')
    expect(html).toContain('<a href="#100%">odd</a>')
  })

  it('leaves links to headings and to unknown anchors alone', () => {
    const html = renderHtml('<a id="x"></a>Text\n\n## Setup\n\n[go](#setup) [none](#nowhere)', resolve)
    expect(html).toContain('<a href="#setup">go</a>')
    expect(html).toContain('<a href="#nowhere">none</a>')
  })

  it('does not prefix a raw id twice', () => {
    const html = renderHtml('<a id="user-content-x"></a>Text [go](#user-content-x)', resolve)
    expect(html).toContain('<a id="user-content-x"></a>')
    expect(html).toContain('<a href="#user-content-x">go</a>')
  })

  it('prefixes aria-describedby, headers and for per id, only where the target was prefixed', () => {
    const html = renderHtml(
      '<p id="a">A</p>\n<p id="b">B</p>\n<a href="#a" aria-describedby="a setup b other">C</a>\n<span for="a">D</span>\n'
        + '<table><tr><th id="col">H</th></tr><tr><td headers="col none">1</td></tr></table>\n\n## Setup\n',
      resolve,
    )
    expect(html).toContain('aria-describedby="user-content-a setup user-content-b other"')
    expect(html).toContain('for="user-content-a"')
    expect(html).toContain('headers="user-content-col none"')
  })

  it('leaves GFM footnotes unchanged; only their own label keeps the bare id', () => {
    const html = renderHtml('<p id="footnote-label">Raw</p>\n\nNote.[^1]\n\n[^1]: The note.\n', resolve)
    expect(html).toContain('<p id="user-content-footnote-label">Raw</p>')
    expect(html.match(/ id="footnote-label"/g)).toHaveLength(1)
    expect(html).toContain('aria-describedby="footnote-label"')
    expect(html).toContain('id="user-content-fn-1"')
    expect(html).toContain('href="#user-content-fn-1"')
    expect(html).toContain('id="user-content-fnref-1"')
    expect(html).toContain('href="#user-content-fnref-1"')
    expect(html).not.toContain('user-content-user-content-')
  })
})
