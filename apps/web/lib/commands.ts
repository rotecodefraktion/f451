/**
 * Commands of the search dialog (#105): which ones exist in the current
 * context, and which of them match what the user typed. Pure logic without
 * DOM or React — `components/search-dialog.tsx` renders the list and carries
 * out the `action` of the chosen command.
 */
import type { T } from './i18n/types.js'
import type { SpaceSwitcherSpace } from './space-switcher.js'
import { foldForFilter } from './tree-filter.js'
import { wikiGraphHref, wikiImportHref, wikiReviewsHref, wikiSpaceHref } from './urls.js'

/** Event on `document` that opens the new page dialog
 *  (`components/new-page-button.tsx`), which lives in the page tree. */
export const OPEN_NEW_PAGE_EVENT = 'f451:open-new-page'

/** Optional `detail` of {@link OPEN_NEW_PAGE_EVENT}. */
export interface OpenNewPageDetail {
  /** Fills the title field. */
  title: string
}

/** At most this many commands above the page results. */
export const COMMAND_LIMIT = 5

export type CommandAction =
  | { kind: 'navigate'; href: string }
  /** Full page load, like the space switcher: the target space brings its own theme. */
  | { kind: 'switch-space'; href: string }
  | { kind: 'new-page' }
  | { kind: 'toggle-theme' }
  | { kind: 'shortcuts' }

export interface Command {
  id: string
  label: string
  /** Space-separated search words besides the label, never shown. */
  keywords: string
  action: CommandAction
}

/** What the shell knows about the current page. Everything missing hides the
 *  commands that depend on it. */
export interface CommandContext {
  /** Readable spaces; the current one gets no switch command. */
  spaces?: SpaceSwitcherSpace[]
  currentSpaceId?: string
  /** The page tree with the new page button is on the page. */
  newPage?: boolean
  /** Only then new pages and the review list, which readers may not open. */
  canWrite?: boolean
  /** The API offers an import source (same condition as the sidebar link). */
  importExport?: boolean
}

export interface PaletteQuery {
  /** The trimmed input without the `>` prefix. */
  term: string
  /** The input started with `>`: no page search. */
  commandsOnly: boolean
}

export function parsePaletteQuery(input: string): PaletteQuery {
  const trimmed = input.trim()
  return trimmed.startsWith('>')
    ? { term: trimmed.slice(1).trim(), commandsOnly: true }
    : { term: trimmed, commandsOnly: false }
}

/** All commands available in `context`, in display order. The space switches
 *  come last, so a long list of spaces does not bury the other commands. */
export function buildCommands(context: CommandContext, t: T): Command[] {
  const { spaces = [], currentSpaceId, newPage = false, canWrite = false, importExport = false } = context
  const commands: Command[] = []

  if (currentSpaceId) {
    if (newPage && canWrite) {
      commands.push({
        id: 'new-page',
        label: t('search.commands.newPage.label'),
        keywords: t('search.commands.newPage.keywords'),
        action: { kind: 'new-page' },
      })
    }
    if (canWrite) {
      commands.push({
        id: 'reviews',
        label: t('search.commands.reviews.label'),
        keywords: t('search.commands.reviews.keywords'),
        action: { kind: 'navigate', href: wikiReviewsHref(currentSpaceId) },
      })
    }
    commands.push({
      id: 'graph',
      label: t('search.commands.graph.label'),
      keywords: t('search.commands.graph.keywords'),
      action: { kind: 'navigate', href: wikiGraphHref(currentSpaceId) },
    })
    if (importExport) {
      commands.push({
        id: 'import-export',
        label: t('search.commands.importExport.label'),
        keywords: t('search.commands.importExport.keywords'),
        action: { kind: 'navigate', href: wikiImportHref(currentSpaceId) },
      })
    }
  }

  commands.push(
    {
      id: 'toggle-theme',
      label: t('search.commands.toggleTheme.label'),
      keywords: t('search.commands.toggleTheme.keywords'),
      action: { kind: 'toggle-theme' },
    },
    {
      id: 'appearance',
      label: t('search.commands.appearance.label'),
      keywords: t('search.commands.appearance.keywords'),
      action: { kind: 'navigate', href: '/einstellungen/erscheinungsbild' },
    },
    {
      id: 'connections',
      label: t('search.commands.connections.label'),
      keywords: t('search.commands.connections.keywords'),
      action: { kind: 'navigate', href: '/einstellungen/verbindungen' },
    },
    {
      id: 'shortcuts',
      label: t('search.commands.shortcuts.label'),
      keywords: t('search.commands.shortcuts.keywords'),
      action: { kind: 'shortcuts' },
    },
  )

  for (const space of spaces) {
    if (space.id === currentSpaceId) continue
    commands.push({
      id: `space:${space.id}`,
      label: t('search.commands.switchSpace.label', { name: space.name }),
      keywords: t('search.commands.switchSpace.keywords'),
      action: { kind: 'switch-space', href: wikiSpaceHref(space.id) },
    })
  }

  return commands
}

/** Lower is better, `null` is no match: 0 the label starts with the input,
 *  1 the label contains every word, 2 at least one word needs a keyword.
 *  Keywords match from their beginning only, so short input stays precise. */
function rankCommand(command: Command, needle: string, words: string[]): 0 | 1 | 2 | null {
  const label = foldForFilter(command.label)
  if (label.startsWith(needle)) return 0
  const missing = words.filter((word) => !label.includes(word))
  if (missing.length === 0) return 1
  const keywords = foldForFilter(command.keywords).split(/\s+/)
  return missing.every((word) => keywords.some((keyword) => keyword.startsWith(word))) ? 2 : null
}

/**
 * The commands to show for `query`, best match first; equal matches keep the
 * order of `commands`. Without a term that is all of them. {@link COMMAND_LIMIT}
 * applies only next to page results, not after the `>` prefix.
 */
export function matchCommands(commands: readonly Command[], query: PaletteQuery): Command[] {
  if (query.term === '') return [...commands]
  const needle = foldForFilter(query.term)
  const words = needle.split(/\s+/)
  const matches = commands
    .flatMap((command) => {
      const rank = rankCommand(command, needle, words)
      return rank === null ? [] : [{ command, rank }]
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ command }) => command)
  return query.commandsOnly ? matches : matches.slice(0, COMMAND_LIMIT)
}
