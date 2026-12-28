/**
 * Namespace "tags" — the tag overview of a space (#102):
 * `app/wiki/[space]/(shell)/tags/page.tsx`.
 */
export const tags = {
  pageTitle: 'Schlagworte',
  intro: 'Alle Schlagworte der veröffentlichten Seiten dieses Space.',
  empty: 'Noch keine Schlagworte.',
  count_one: '{count} Seite',
  count_other: '{count} Seiten',
  filteredTitle: 'Schlagwort #{tag}',
  allTags: 'Alle Schlagworte',
  childTags: 'Unterschlagworte',
  pages: 'Seiten',
  updated: 'Aktualisiert am {date}',
  emptyTag: 'Keine Seiten mit diesem Schlagwort.',
} as const
