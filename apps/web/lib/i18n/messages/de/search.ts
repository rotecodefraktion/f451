/**
 * Namespace "search" — content of the ⌘K dialog (`components/search-dialog.tsx`).
 * The top bar TRIGGER (placeholder, short form, shortcut badge) lives in the
 * `shell.search` namespace (`messages/de/shell.ts`); the dialog's input has the
 * same placeholder and therefore uses that key (`t('shell.search.placeholder')`)
 * instead of a copy here.
 *
 * `commands.*.keywords` are never shown: space-separated words the command is
 * also found by (`lib/commands.ts`). Each language lists the words of the other
 * one too, so "dark" works in the German interface.
 */
export const search = {
  dialogAriaLabel: 'Suche',
  inputAriaLabel: 'Suchbegriff',
  resultsAriaLabel: 'Befehle und Suchergebnisse',
  idle: 'Tippe, um in allen Spaces zu suchen.',
  loading: 'Suche läuft …',
  error: 'Die Suche ist derzeit nicht erreichbar — bitte später erneut versuchen.',
  noResults: 'Keine Treffer für „{query}“.',
  noCommands: 'Kein Befehl passt zu „{query}“.',
  clearRecent: 'Verlauf löschen',
  clearRecentError: 'Der Verlauf konnte nicht gelöscht werden.',
  groups: {
    recent: 'Zuletzt geöffnet',
    commands: 'Befehle',
    pages: 'Seiten',
  },
  commands: {
    newPage: {
      label: 'Neue Seite anlegen',
      keywords: 'erstellen hinzufügen dokument new page create add',
    },
    switchSpace: {
      label: 'Zu Space „{name}“ wechseln',
      keywords: 'bereich öffnen switch change open',
    },
    toggleTheme: {
      label: 'Hell/Dunkel umschalten',
      keywords: 'dunkelmodus hellmodus nachtmodus farbmodus wechseln theme toggle dark light mode',
    },
    appearance: {
      label: 'Einstellungen: Erscheinungsbild',
      keywords: 'design theme aussehen farben schriften settings appearance colours colors fonts',
    },
    connections: {
      label: 'Einstellungen: Verbindungen',
      keywords: 'konto git github forgejo token mcp ki agenten settings connections account agents',
    },
    reviews: {
      label: 'Offene Reviews',
      keywords: 'freigabe freigeben prüfen entwürfe open release approve drafts',
    },
    graph: {
      label: 'Graph-Ansicht',
      keywords: 'netz wissensgraph view network',
    },
    importExport: {
      label: 'Import und Export',
      keywords: 'importieren exportieren hochladen bookstack upload',
    },
    shortcuts: {
      label: 'Tastenkürzel',
      keywords: 'tastatur hilfe keyboard shortcuts keys help',
    },
  },
} as const
