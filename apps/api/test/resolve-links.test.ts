import { describe, expect, it } from 'vitest'
import { buildResolveImage, buildResolveLink, LinkResolver } from '../src/indexer/resolve-links.js'

describe('LinkResolver: Titel-Kollisionen (F3)', () => {
  it('gewinnt bei mehreren Titel-Treffern über den kürzesten Pfad, unabhängig von der Reihenfolge', () => {
    const withOrderA = new LinkResolver([
      { id: 'long', path: 'ops/legacy/deployment-details/index.md', title: 'Deployment' },
      { id: 'short', path: 'dep/index.md', title: 'Deployment' },
    ])
    const withOrderB = new LinkResolver([
      { id: 'short', path: 'dep/index.md', title: 'Deployment' },
      { id: 'long', path: 'ops/legacy/deployment-details/index.md', title: 'Deployment' },
    ])

    // Kürzester Pfad gewinnt, gleiches Ergebnis unabhängig von der Eingabereihenfolge.
    expect(withOrderA.resolve('Deployment', 'wikilink', 'irrelevant/index.md')).toBe('short')
    expect(withOrderB.resolve('Deployment', 'wikilink', 'irrelevant/index.md')).toBe('short')
  })

  it('entscheidet bei gleicher Pfadlänge alphabetisch, unabhängig von der Reihenfolge', () => {
    const withOrderA = new LinkResolver([
      { id: 'zzz', path: 'zzz/index.md', title: 'Monitoring' },
      { id: 'aaa', path: 'aaa/index.md', title: 'Monitoring' },
    ])
    const withOrderB = new LinkResolver([
      { id: 'aaa', path: 'aaa/index.md', title: 'Monitoring' },
      { id: 'zzz', path: 'zzz/index.md', title: 'Monitoring' },
    ])

    // Gleiche Pfadlänge ('aaa/index.md' vs. 'zzz/index.md') → alphabetisch kleinster Pfad gewinnt.
    expect(withOrderA.resolve('Monitoring', 'wikilink', 'irrelevant/index.md')).toBe('aaa')
    expect(withOrderB.resolve('Monitoring', 'wikilink', 'irrelevant/index.md')).toBe('aaa')
  })
})

describe('LinkResolver: wikilink by page id', () => {
  const resolver = new LinkResolver([
    { id: 'settings', path: 'settings/index.md', title: 'Settings' },
    { id: 'my-settings', path: 'settings/appearance/my-settings/index.md', title: 'My settings' },
    { id: 'contrast', path: 'settings/appearance/contrast/index.md', title: 'Contrast' },
  ])

  it('resolves a nested page by its id, not only by root path or title', () => {
    expect(resolver.resolve('my-settings', 'wikilink', 'settings/appearance/index.md')).toBe('my-settings')
    expect(resolver.resolve('contrast#aa', 'wikilink', 'settings/appearance/my-settings/index.md')).toBe('contrast')
  })

  it('still resolves root-level pages by path and any page by title', () => {
    expect(resolver.resolve('settings', 'wikilink', 'x/index.md')).toBe('settings')
    expect(resolver.resolve('My settings', 'wikilink', 'x/index.md')).toBe('my-settings')
    expect(resolver.resolve('missing', 'wikilink', 'x/index.md')).toBeNull()
  })
})

describe('LinkResolver: aliases', () => {
  const kube = { id: 'kube', path: 'ops/kubernetes/index.md', title: 'Kubernetes', aliases: ['K8s', ' Kube '] }

  it('resolves wikilinks and relations by alias, ignoring case and outer spaces', () => {
    const resolver = new LinkResolver([kube])
    expect(resolver.resolve('k8s', 'wikilink', 'x/index.md')).toBe('kube')
    expect(resolver.resolve('Kube#Setup', 'wikilink', 'x/index.md')).toBe('kube')
    expect(resolver.resolveRelation('K8S')).toBe('kube')
    expect(resolver.healBroken('K8s', 'link', 'x/index.md')).toBe('kube')
  })

  it('does not resolve relative links by alias', () => {
    expect(new LinkResolver([kube]).resolve('K8s', 'relative', 'x/index.md')).toBeNull()
  })

  it('prefers id, path and title of another page over an alias', () => {
    const resolver = new LinkResolver([
      { ...kube, aliases: ['by-id', 'by-path', 'By title'] },
      { id: 'by-id', path: 'long/path/of/the/first/index.md', title: 'One' },
      { id: 'two', path: 'by-path/index.md', title: 'Two' },
      { id: 'three', path: 'long/path/of/the/third/index.md', title: 'By title' },
    ])
    for (const [target, id] of [['by-id', 'by-id'], ['by-path', 'two'], ['by title', 'three']] as const) {
      expect(resolver.resolve(target, 'wikilink', 'x/index.md')).toBe(id)
      expect(resolver.resolveRelation(target)).toBe(id)
    }
  })

  it('breaks ties like titles: shortest path, then alphabetical, in any input order', () => {
    const long = { id: 'long', path: 'ops/legacy/index.md', title: 'Long', aliases: ['K8s'] }
    const b = { id: 'b', path: 'bbb/index.md', title: 'B', aliases: ['K8s'] }
    const a = { id: 'a', path: 'aaa/index.md', title: 'A', aliases: ['k8s'] }
    for (const pages of [[long, b, a], [a, b, long], [b, long, a]]) {
      expect(new LinkResolver(pages).resolve('K8s', 'wikilink', 'x/index.md')).toBe('a')
    }
  })
})

describe('buildResolveImage', () => {
  // Bug (Live-Betrieb): Seiten ohne explizite Frontmatter-`id` bekommen die
  // Fallback-Id `path:<space>/<datei>` (siehe `index-space.ts`, Formel
  // `path:${spaceId}/${filePath}`) — mit Slashes. Unkodiert in die Media-URL
  // eingesetzt, bindet die Route `/media/:pageId/*` nur den Teil vor dem
  // ersten weiteren `/` als `pageId`, der Rest landet im Wildcard → falsches
  // Ziel, Bild/Diagramm kaputt. Das Frontend-Pendant (`apps/web/lib/urls.ts`,
  // `mediaHref`) kodiert die pageId deshalb bereits über
  // `encodeURIComponent` — `buildResolveImage` muss dasselbe tun, sonst
  // driften Server- und Client-Erzeugung der Media-URL auseinander.
  it('kodiert eine pageId mit Slashes (Fallback-Id `path:<space>/<datei>`)', () => {
    const resolveImage = buildResolveImage('path:betrieb/index.md')
    expect(resolveImage('_media/x.svg')).toBe('/media/path%3Abetrieb%2Findex.md/x.svg')
  })

  it('lässt eine einfache pageId ohne Sonderzeichen unverändert', () => {
    const resolveImage = buildResolveImage('page-1')
    expect(resolveImage('_media/x.svg')).toBe('/media/page-1/x.svg')
  })

  it('lässt absolute URLs und `/`-Pfade unangetastet (Bestandsverhalten)', () => {
    const resolveImage = buildResolveImage('path:betrieb/index.md')
    expect(resolveImage('https://example.org/bild.png')).toBe('https://example.org/bild.png')
    expect(resolveImage('/schon/absolut.png')).toBe('/schon/absolut.png')
  })

  // Bugfix Review-Diff: die Diff (`GET /review`, workflow.ts) MUSS die
  // vorgeschlagene Diagramm-/Bild-Version aus dem Draft-Branch laden, sonst
  // rendert sie die alte `main`-Fassung (die Media-Route defaultet ohne `ref`
  // auf `main`). `ref='draft'` hängt daher `?ref=draft` an die Media-URL.
  it("hängt bei ref='draft' `?ref=draft` an die Media-URL (Review-Diff-Frische)", () => {
    const resolveImage = buildResolveImage('home', 'draft')
    expect(resolveImage('_media/arch.drawio.svg')).toBe('/media/home/arch.drawio.svg?ref=draft')
  })

  it("hängt bei ref='draft' den Query auch bei kodierter Fallback-Id korrekt an", () => {
    const resolveImage = buildResolveImage('path:betrieb/index.md', 'draft')
    expect(resolveImage('_media/x.svg')).toBe('/media/path%3Abetrieb%2Findex.md/x.svg?ref=draft')
  })

  // Regression Leseansicht: der Default (main) bleibt query-frei — sonst würde
  // die indexierte, in `htmlRendered` gespeicherte URL einen `?ref`-Query
  // tragen und die Media-Route auf den Draft-Branch schicken.
  it("bleibt bei ref='main' (Default) query-frei", () => {
    expect(buildResolveImage('home')('_media/arch.drawio.svg')).toBe('/media/home/arch.drawio.svg')
    expect(buildResolveImage('home', 'main')('_media/arch.drawio.svg')).toBe('/media/home/arch.drawio.svg')
  })

  it("lässt absolute URLs auch bei ref='draft' unangetastet (kein `?ref` an Fremd-URLs)", () => {
    const resolveImage = buildResolveImage('home', 'draft')
    expect(resolveImage('https://example.org/bild.png')).toBe('https://example.org/bild.png')
    expect(resolveImage('/schon/absolut.png')).toBe('/schon/absolut.png')
  })
})

describe('buildResolveLink', () => {
  // Bug #27 (Live-Betrieb): buildResolveLink baute `{ href: '/pages/<tid>' }` —
  // `/pages/*` ist keine App-Route (die App nutzt `/wiki/<space>/<pageId>`,
  // `apps/web/lib/urls.ts#wikiPageHref` bzw. Route
  // `apps/web/app/wiki/[space]/(shell)/[pageId]/page.tsx`), UND `tid` wurde nicht
  // URL-kodiert — Fallback-Ids ohne Frontmatter-`id` haben die Form
  // `path:<space>/<datei>` (Doppelpunkt + Slashes), unkodiert im href ergäbe das
  // mehr als zwei Pfadsegmente und die dynamische Route würde nicht treffen
  // (404). Jeder Wikilink führte deshalb im Browser zu 404. Fix orientiert sich
  // an `buildResolveImage` (kodiert die pageId bereits korrekt) und an
  // `wikiPageHref`, deren Kodierung/Format hier exakt gespiegelt werden muss,
  // sonst driften Server- und Client-Erzeugung wieder auseinander.
  it('erzeugt eine /wiki/<space>/<pageId>-Route mit korrekt kodierter Fallback-Id (nicht /pages/…)', () => {
    const resolver = new LinkResolver([
      { id: 'path:demo/runbooks/deployment.md', path: 'runbooks/deployment/index.md', title: 'Deployment' },
    ])
    const resolveLink = buildResolveLink(resolver, 'irrelevant/index.md', 'demo', 'irrelevant-page-id')

    const resolved = resolveLink!('Deployment', 'wikilink')

    expect(resolved).toEqual({ href: '/wiki/demo/path%3Ademo%2Frunbooks%2Fdeployment.md' })
  })

  it('kodiert auch den space-Teil des hrefs (Konsistenz zu wikiSpaceHref)', () => {
    const resolver = new LinkResolver([{ id: 'p1', path: 'index.md', title: 'Ziel' }])
    const resolveLink = buildResolveLink(resolver, 'irrelevant/index.md', 'mein space', 'irrelevant-page-id')

    expect(resolveLink!('Ziel', 'wikilink')).toEqual({ href: '/wiki/mein%20space/p1' })
  })

  it('liefert null für nicht auflösbare Wikilinks (Bestandsverhalten, Broken Link)', () => {
    const resolver = new LinkResolver([])
    const resolveLink = buildResolveLink(resolver, 'irrelevant/index.md', 'demo', 'irrelevant-page-id')

    expect(resolveLink!('Unbekannt', 'wikilink')).toBeNull()
  })

  // Bug (Live-Betrieb, Editor-Erweiterung „Datei-Anhänge"): ein Dokument-
  // Anhang-Link `[test-doc.pdf](_media/test-doc.pdf)` wurde in der Leseansicht
  // als broken-link gerendert, weil `LinkResolver#resolveRelative` `_media/…`
  // nur gegen Seitenpfade auflöst (nie Treffer) — anders als Bilder, die über
  // `buildResolveImage` bereits korrekt auf die Media-URL umgeschrieben
  // werden. Fix: `buildResolveLink` erkennt `_media/…`-Ziele vor dem
  // Seiten-Resolver und liefert dieselbe Media-URL wie `buildResolveImage`.
  it('löst einen relativen `_media/…`-Anhang-Link auf die Media-URL auf (nicht broken)', () => {
    const resolver = new LinkResolver([])
    const resolveLink = buildResolveLink(resolver, 'onboarding/index.md', 'demo', 'page-1')

    expect(resolveLink!('_media/test-doc.pdf', 'relative')).toEqual({
      href: '/media/page-1/test-doc.pdf',
    })
  })

  it('kodiert Anhang-Dateiname und Fallback-pageId in der Media-URL wie buildResolveImage', () => {
    const resolver = new LinkResolver([])
    const resolveLink = buildResolveLink(resolver, 'onboarding/index.md', 'demo', 'path:demo/onboarding.md')

    expect(resolveLink!('_media/mein dokument.pdf', 'relative')).toEqual({
      href: '/media/path%3Ademo%2Fonboarding.md/mein%20dokument.pdf',
    })
  })

  it("hängt bei ref='draft' `?ref=draft` an die Anhang-Media-URL an (Review-Diff-Frische)", () => {
    const resolver = new LinkResolver([])
    const resolveLink = buildResolveLink(resolver, 'onboarding/index.md', 'demo', 'page-1', 'draft')

    expect(resolveLink!('_media/test-doc.pdf', 'relative')).toEqual({
      href: '/media/page-1/test-doc.pdf?ref=draft',
    })
  })

  it('löst relative Seiten-Links weiterhin über den Seiten-Resolver auf (kein Regress durch den `_media/`-Sonderfall)', () => {
    const resolver = new LinkResolver([
      { id: 'onboarding', path: 'onboarding/index.md', title: 'Onboarding' },
      { id: 'setup', path: 'onboarding/setup/index.md', title: 'Setup' },
    ])
    const resolveLink = buildResolveLink(resolver, 'onboarding/index.md', 'demo', 'onboarding')

    expect(resolveLink!('setup/index.md', 'relative')).toEqual({ href: '/wiki/demo/setup' })
  })

  describe('heading anchors (#163)', () => {
    const resolver = new LinkResolver([
      { id: 'p-x', path: 'p-x/index.md', title: 'X' },
      { id: 'onboarding', path: 'onboarding/index.md', title: 'Onboarding' },
      { id: 'page', path: 'onboarding/page.md', title: 'Page' },
    ])
    const resolveLink = buildResolveLink(resolver, 'onboarding/index.md', 'demo', 'onboarding')

    it('slugifies a heading text in a wikilink fragment', () => {
      expect(resolveLink!('p-x#Some Heading', 'wikilink')).toEqual({ href: '/wiki/demo/p-x#some-heading' })
    })

    it('keeps a fragment that is already a slug', () => {
      expect(resolveLink!('p-x#11-scope', 'wikilink')).toEqual({ href: '/wiki/demo/p-x#11-scope' })
    })

    it('decodes a percent-encoded fragment before slugifying', () => {
      expect(resolveLink!('p-x#Some%20Heading', 'wikilink')).toEqual({ href: '/wiki/demo/p-x#some-heading' })
    })

    it('carries the fragment of a relative page link', () => {
      expect(resolveLink!('page.md#a', 'relative')).toEqual({ href: '/wiki/demo/page#a' })
    })

    it('adds no hash for an empty fragment', () => {
      expect(resolveLink!('p-x#', 'wikilink')).toEqual({ href: '/wiki/demo/p-x' })
    })
  })
})

describe('LinkResolver: slashes at the end of a target', () => {
  const resolver = new LinkResolver([{ id: 'dep', path: 'ops/dep/index.md', title: 'Deployment' }])

  it('ignores them', () => {
    expect(resolver.resolve('ops/dep//', 'wikilink', 'index.md')).toBe('dep')
    expect(resolver.resolveRelation('ops/dep/')).toBe('dep')
  })

  it('handles a long inner run in linear time', { timeout: 2000 }, () => {
    const target = `a${'/'.repeat(500_000)}b`
    expect(resolver.resolve(target, 'wikilink', 'index.md')).toBeNull()
    expect(resolver.resolveRelation(target)).toBeNull()
  })
})
