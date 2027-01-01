import { describe, expect, it } from 'vitest'
import { findMention, linkMention, mentionTerms, renderHtml } from '../src/index.js'

const render = (markdown: string): string =>
  renderHtml(markdown, { resolveLink: (target) => (target.startsWith('missing') ? null : { href: `/${target}` }) })

/** Finds in the rendered page and links in its source: both must agree. */
function expectLinked(markdown: string, terms: string[], expected: string): void {
  expect(findMention(render(markdown), terms)).not.toBeNull()
  expect(linkMention(markdown, terms, 'p1')).toBe(expected)
}

function expectNoMention(markdown: string, terms: string[]): void {
  expect(findMention(render(markdown), terms)).toBeNull()
  expect(linkMention(markdown, terms, 'p1')).toBeNull()
}

describe('mentionTerms', () => {
  it('trims, drops short terms and duplicates, longest first', () => {
    expect(mentionTerms(' Monitoring ', ['MONITORING', 'ab', '', 'Monitoring Stack', 'Üb1'])).toEqual([
      'Monitoring Stack',
      'Monitoring',
      'Üb1',
    ])
  })

  it('works without aliases', () => {
    expect(mentionTerms('Backup')).toEqual(['Backup'])
    expect(mentionTerms('QA')).toEqual([])
  })
})

describe('findMention', () => {
  it('returns the text around the first mention', () => {
    expect(findMention('<p>One.</p><p>See the <em>new</em> Backup guide.</p>', ['backup'])).toEqual({
      excerpt: 'See the new Backup guide.',
    })
  })

  it('keeps blocks apart in the excerpt', () => {
    expect(findMention('<ul><li>First</li><li>Backup</li></ul>', ['Backup'])).toEqual({ excerpt: 'Backup' })
  })

  it('returns null without terms', () => {
    expect(findMention('<p>Backup</p>', [])).toBeNull()
    expect(findMention('<p>Backup</p>', [' '])).toBeNull()
  })
})

describe('mentions in HTML and source', () => {
  it('matches umlauts in any case and keeps the spelling of the text', () => {
    expectLinked('Die ÜBERWACHUNG läuft.', ['Überwachung'], 'Die [[p1|ÜBERWACHUNG]] läuft.')
  })

  it('matches whole words only, with Unicode letters and digits', () => {
    expectNoMention('Backups, Übackup, backupä, 1backup, backup2', ['backup'])
    expectLinked('Backups („Backup“)', ['backup'], 'Backups („[[p1|Backup]]“)')
  })

  it('sees the word border across inline formatting', () => {
    expectNoMention('**Backup**s and x*Backup*', ['Backup'])
    expectLinked('A **Backup**.', ['Backup'], 'A **[[p1|Backup]]**.')
  })

  it('treats characters with a special meaning in regular expressions literally', () => {
    expectNoMention('CxxD', ['C..D'])
    expectLinked('Use C++ (new).', ['C++ (new)'], 'Use [[p1|C++ (new)]].')
  })

  it('skips code, links, links to missing pages, broken links and headings', () => {
    expectNoMention(
      [
        '# Backup',
        '',
        'Setext Backup',
        '---',
        '',
        '`Backup` [Backup](x.md) [the Backup][ref] [[Backup]] [[id|Backup]] [[missing|Backup]] [[missing/path|Backup]] <https://backup.example>',
        '',
        '```',
        'Backup',
        '```',
        '',
        '    Backup',
        '',
        '[ref]: x.md',
      ].join('\n'),
      ['Backup'],
    )
  })

  it('skips links, code and headings written as raw HTML', () => {
    const markdown = '<a href="https://x.example">Backup</a> <code>Backup</code>\n\n<h2>\n\nBackup\n\n</h2>\n\n'
    expectNoMention(markdown, ['Backup'])
    expectLinked(`${markdown}<b>Backup</b>`, ['Backup'], `${markdown}<b>[[p1|Backup]]</b>`)
  })

  it('links only the first mention after skipped ones', () => {
    expectLinked('# Backup\n\n`Backup`, Backup, Backup\n', ['Backup'], '# Backup\n\n`Backup`, [[p1|Backup]], Backup\n')
  })

  it('escapes the divider in a table cell', () => {
    expectLinked(
      '| Tool | Use |\n|---|---|\n| a \\| b | the Backup |\n',
      ['Backup'],
      '| Tool | Use |\n|---|---|\n| a \\| b | the [[p1\\|Backup]] |\n',
    )
  })

  it('prefers the longer term at the same position, in any order of terms', () => {
    for (const terms of [['Backup', 'Backup Plan'], ['Backup Plan', 'Backup']]) {
      expectLinked('The backup plan', terms, 'The [[p1|backup plan]]')
      expectLinked('The backup planner', terms, 'The [[p1|backup]] planner')
    }
  })

  it('takes the earlier mention even if a later one is longer', () => {
    expectLinked('Backup, Backup Plan', ['Backup Plan', 'Backup'], '[[p1|Backup]], Backup Plan')
  })

  it('ignores the number of a footnote reference', () => {
    expectLinked('See Backup[^1].\n\n[^1]: Note\n', ['Backup'], 'See [[p1|Backup]][^1].\n\n[^1]: Note\n')
  })

  it('stays fast on repetitive text and many terms', () => {
    const terms = Array.from({ length: 500 }, (_, i) => `${'a '.repeat(i % 100)}b${i}`)
    const started = Date.now()
    expect(findMention(`<p>${'a '.repeat(50_000)}</p>`, [...terms, 'a '.repeat(5_000) + 'b'])).toBeNull()
    expect(Date.now() - started).toBeLessThan(5_000)
  })
})

describe('linkMention: source text', () => {
  it('keeps CRLF, frontmatter and all other bytes', () => {
    const before = '---\r\ntitle: Backup\r\ntags: [ a,b ]\r\n---\r\n\r\n*  odd   list  \r\n\r\nline one\r\nthe '
    const after = ' here\t\r\n\r\n\r\n__end__'
    expect(linkMention(`${before}Backup${after}`, ['Backup'], 'p1')).toBe(`${before}[[p1|Backup]]${after}`)
  })

  it('does not count a byte order mark', () => {
    expect(linkMention('\uFEFFThe Backup.', ['Backup'], 'p1')).toBe('\uFEFFThe [[p1|Backup]].')
  })

  it('maps escapes and character references before and inside the mention', () => {
    expect(linkMention('1 \\* 2 &amp; &auml; &nope; R\\&D', ['R&D'], 'p1')).toBe('1 \\* 2 &amp; &auml; &nope; [[p1|R&D]]')
    expect(linkMention('Die &Uuml;bersicht &#38; mehr', ['Übersicht & mehr'], 'p1')).toBe('Die [[p1|Übersicht & mehr]]')
  })

  it('joins a mention that spans a soft line break', () => {
    expect(linkMention('the Backup\nPlan here', ['Backup Plan'], 'p1')).toBe('the [[p1|Backup Plan]] here')
    expect(linkMention('the Backup \r\n   Plan here', ['Backup Plan'], 'p1')).toBe('the [[p1|Backup Plan]] here')
    expect(linkMention('> - the Backup\n>   Plan\n>   here', ['Backup Plan'], 'p1')).toBe(
      '> - the [[p1|Backup Plan]]\n>   here',
    )
  })

  it('maps lines after a quote marker', () => {
    expect(linkMention('> one\n> two\n> Backup', ['Backup'], 'p1')).toBe('> one\n> two\n> [[p1|Backup]]')
  })

  it('links in task list items', () => {
    expect(linkMention('- [ ] Backup\n', ['Backup'], 'p1')).toBe('- [ ] [[p1|Backup]]\n')
  })

  it('goes on to the next mention where a wikilink is not possible', () => {
    expect(linkMention('[Backup] \\[Backup\\] !Backup then Backup', ['Backup'], 'p1')).toBe(
      '[Backup] \\[Backup\\] !Backup then [[p1|Backup]]',
    )
    expect(linkMention('A|B Test, then Backup', ['A|B Test', 'Backup'], 'p1')).toBe('A|B Test, then [[p1|Backup]]')
    expect(linkMention('[[open Backup\n\nBackup', ['Backup'], 'p1')).toBe('[[open Backup\n\n[[p1|Backup]]')
  })

  it('returns null when only impossible mentions are left', () => {
    expect(linkMention('An A|B Test', ['A|B Test'], 'p1')).toBeNull()
    expect(linkMention('Notes [draft] here', ['Notes [draft]'], 'p1')).toBeNull()
  })

  it('ignores the marker of an alert', () => {
    expect(linkMention('> [!NOTE]\n> A note.', ['Note'], 'p1')).toBe('> [!NOTE]\n> A [[p1|note]].')
  })
})
