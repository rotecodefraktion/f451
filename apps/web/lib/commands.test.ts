import { describe, expect, it } from 'vitest'
import {
  buildCommands,
  COMMAND_LIMIT,
  matchCommands,
  parsePaletteQuery,
  type Command,
  type CommandContext,
} from './commands.js'
import { t as translate } from './i18n/format.js'
import { de } from './i18n/messages/de/index.js'
import { en } from './i18n/messages/en/index.js'
import type { Messages, T } from './i18n/types.js'

const tFor =
  (messages: Messages): T =>
  (key, params) =>
    translate(messages, key, params)
const tDe = tFor(de)
const tEn = tFor(en)

const SPACES = [
  { id: 'demo', name: 'Demo' },
  { id: 'ops', name: 'Operations' },
  { id: 'path/x', name: 'Übersicht' },
]

const FULL: CommandContext = { spaces: SPACES, currentSpaceId: 'demo', newPage: true, canWrite: true, importExport: true }

const ids = (commands: Command[]) => commands.map((c) => c.id)
const find = (commands: Command[], input: string) => ids(matchCommands(commands, parsePaletteQuery(input)))

describe('parsePaletteQuery', () => {
  it('trims a plain query', () => {
    expect(parsePaletteQuery('  graph ')).toEqual({ term: 'graph', commandsOnly: false })
    expect(parsePaletteQuery('   ')).toEqual({ term: '', commandsOnly: false })
  })

  it('takes a leading `>` as the commands-only prefix', () => {
    expect(parsePaletteQuery('>graph')).toEqual({ term: 'graph', commandsOnly: true })
    expect(parsePaletteQuery(' > graph ')).toEqual({ term: 'graph', commandsOnly: true })
    expect(parsePaletteQuery('>')).toEqual({ term: '', commandsOnly: true })
  })

  it('leaves a `>` inside the query alone', () => {
    expect(parsePaletteQuery('a > b')).toEqual({ term: 'a > b', commandsOnly: false })
  })
})

describe('buildCommands', () => {
  it('offers everything in a space with all tools, space switches last', () => {
    expect(ids(buildCommands(FULL, tDe))).toEqual([
      'new-page',
      'reviews',
      'graph',
      'import-export',
      'toggle-theme',
      'appearance',
      'connections',
      'shortcuts',
      'space:ops',
      'space:path/x',
    ])
  })

  it('hides new page and the review list from readers', () => {
    const commands = ids(buildCommands({ ...FULL, canWrite: false }, tDe))
    expect(commands).not.toContain('new-page')
    expect(commands).not.toContain('reviews')
    expect(commands).toContain('import-export')
  })

  it('leaves out new page and import/export when they are not offered', () => {
    const commands = ids(buildCommands({ spaces: SPACES, currentSpaceId: 'demo', canWrite: true }, tDe))
    expect(commands).not.toContain('new-page')
    expect(commands).not.toContain('import-export')
    expect(commands).toContain('reviews')
    expect(commands).toContain('graph')
  })

  it('offers only the global commands outside a space', () => {
    const global = ['toggle-theme', 'appearance', 'connections', 'shortcuts']
    expect(ids(buildCommands({}, tDe))).toEqual(global)
    expect(ids(buildCommands({ newPage: true, importExport: true }, tDe))).toEqual(global)
  })

  it('names the target space and encodes its id', () => {
    const command = buildCommands(FULL, tEn).find((c) => c.id === 'space:path/x')
    expect(command?.label).toContain('Übersicht')
    expect(command?.action).toEqual({ kind: 'switch-space', href: '/wiki/path%2Fx' })
  })

  it('has a text for every command in both languages', () => {
    for (const t of [tDe, tEn]) {
      for (const command of buildCommands(FULL, t)) {
        expect(command.label).not.toMatch(/[⟦{]/)
        expect(command.keywords).not.toMatch(/[⟦{]/)
      }
    }
  })
})

describe('matchCommands', () => {
  const german = buildCommands(FULL, tDe)
  const english = buildCommands(FULL, tEn)

  it('returns all commands without a term, beyond the limit', () => {
    expect(german.length).toBeGreaterThan(COMMAND_LIMIT)
    expect(find(german, '')).toEqual(ids(german))
    expect(find(german, '>')).toEqual(ids(german))
  })

  it('matches labels in both languages', () => {
    expect(find(german, 'neue seite')[0]).toBe('new-page')
    expect(find(german, 'Tastenk')[0]).toBe('shortcuts')
    expect(find(english, 'new page')[0]).toBe('new-page')
    expect(find(english, 'KEYBOARD')[0]).toBe('shortcuts')
  })

  it('matches keywords, including the words of the other language', () => {
    expect(find(german, 'dunkelmodus')).toEqual(['toggle-theme'])
    expect(find(german, 'dark')).toEqual(['toggle-theme'])
    expect(find(english, 'dark mode')).toEqual(['toggle-theme'])
    expect(find(english, 'dunkel')).toEqual(['toggle-theme'])
  })

  it('ignores diacritics and matches space names', () => {
    expect(find(german, 'tastenkurzel')).toEqual(['shortcuts'])
    expect(find(german, 'ubersicht')).toEqual(['space:path/x'])
    expect(find(english, 'operations')).toEqual(['space:ops'])
  })

  it('needs every word to match', () => {
    expect(find(german, 'graph xyz')).toEqual([])
    expect(find(german, 'xyz')).toEqual([])
  })

  it('puts label matches before keyword matches', () => {
    const command = (id: string, label: string, keywords: string): Command => ({
      id,
      label,
      keywords,
      action: { kind: 'shortcuts' },
    })
    const commands = [
      command('keyword', 'Something', 'export'),
      command('inside', 'Import and export', ''),
      command('start', 'Export', ''),
    ]
    expect(find(commands, 'export')).toEqual(['start', 'inside', 'keyword'])
  })

  it('limits the commands next to page results, but not after `>`', () => {
    const spaces = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, name: `Team ${i}` }))
    const commands = buildCommands({ spaces }, tEn)
    expect(find(commands, 'team')).toEqual(['space:s0', 'space:s1', 'space:s2', 'space:s3', 'space:s4'])
    expect(find(commands, '>team')).toHaveLength(9)
  })
})
