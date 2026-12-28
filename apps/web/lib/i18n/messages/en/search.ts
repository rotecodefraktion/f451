import type { Messages } from '../../types.js'

/** English counterpart of `messages/de/search.ts`. */
export const search: Messages['search'] = {
  dialogAriaLabel: 'Search',
  inputAriaLabel: 'Search term',
  resultsAriaLabel: 'Commands and search results',
  idle: 'Type to search across all spaces.',
  loading: 'Searching …',
  error: 'Search is currently unavailable — please try again later.',
  noResults: 'No matches for "{query}".',
  noCommands: 'No command matches "{query}".',
  clearRecent: 'Clear history',
  clearRecentError: 'The history could not be cleared.',
  groups: {
    recent: 'Recently opened',
    commands: 'Commands',
    pages: 'Pages',
  },
  commands: {
    newPage: {
      label: 'New page',
      keywords: 'create add document neue seite anlegen erstellen',
    },
    switchSpace: {
      label: 'Switch to space "{name}"',
      keywords: 'change open wechseln bereich öffnen',
    },
    toggleTheme: {
      label: 'Toggle light/dark',
      keywords: 'theme mode switch night hell dunkel dunkelmodus hellmodus umschalten',
    },
    appearance: {
      label: 'Settings: Appearance',
      keywords: 'design theme colours colors fonts einstellungen erscheinungsbild farben schriften',
    },
    connections: {
      label: 'Settings: Connections',
      keywords: 'account git github forgejo token mcp ai agents einstellungen verbindungen konto',
    },
    reviews: {
      label: 'Open reviews',
      keywords: 'release approve drafts offene freigabe freigeben entwürfe',
    },
    graph: {
      label: 'Graph view',
      keywords: 'network knowledge ansicht netz',
    },
    importExport: {
      label: 'Import and export',
      keywords: 'upload bookstack importieren exportieren hochladen',
    },
    shortcuts: {
      label: 'Keyboard shortcuts',
      keywords: 'keys help tastenkürzel tastatur hilfe',
    },
  },
}
