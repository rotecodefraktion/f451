/**
 * Namespace "clip" — the clip page of the web clipper (f451#107):
 * `app/clip/page.tsx` and the client island `components/clip-panel.tsx`.
 * `source` and `clippedOn` also form the source line at the start of the
 * created page.
 */
export const clip = {
  pageTitle: 'Webseite übernehmen',
  intro: 'Legt eine mit dem Web-Clipper übernommene Webseite als Entwurf in einem Space an.',
  waiting: 'Warte auf eine Webseite …',
  needsExtension:
    'Diese Seite braucht die Browser-Erweiterung „f451 Web Clipper“: Öffne die gewünschte Webseite und klicke dort auf die Erweiterung.',
  signedOut:
    'Du bist nicht angemeldet. Melde dich im neuen Tab an, komm hierher zurück und versuche es erneut — diese Seite bitte nicht schließen oder neu laden, sonst geht das Übernommene verloren.',
  signIn: 'Anmelden',
  retry: 'Erneut versuchen',
  loadFailed: 'Die Spaces konnten nicht geladen werden.',
  refused: {
    shape: 'Die Daten der Erweiterung konnten nicht gelesen werden. Vermutlich passt ihre Version nicht zu diesem f451.',
    size: 'Die Webseite ist zu groß: Erlaubt sind 50 Bilder, 10 MB je Bild und 25 MB insgesamt. Übernimm stattdessen eine Auswahl.',
  },
  sections: {
    page: 'Seite',
    target: 'Ziel',
  },
  title: 'Titel',
  source: 'Quelle',
  clippedOn: 'übernommen am {date}',
  textStart: 'Textanfang',
  noText: 'Kein Text enthalten.',
  imagesLabel: 'Bilder',
  images_one: '{count} Bild',
  images_other: '{count} Bilder',
  omitted: 'Nicht übernommene Bilder',
  omitReasons: {
    permission: 'keine Berechtigung für diese Website',
    size: 'zu groß',
    count: 'zu viele Bilder',
    error: 'nicht ladbar oder nicht unterstützt',
  },
  space: 'Space',
  parent: 'Übergeordnete Seite',
  loadingSpaces: 'Spaces werden geladen …',
  spacesUnavailable: 'Die Spaces stehen erst nach der Anmeldung oder einem erneuten Versuch zur Auswahl.',
  noSpaces: 'Du hast in keinem Space Schreibrecht.',
  treeFailed: 'Die Seiten dieses Space konnten nicht geladen werden; zur Wahl steht nur die Wurzel.',
  presetGone:
    'Das in der Erweiterung eingestellte Ziel gibt es nicht mehr, oder du hast dort kein Schreibrecht. Bitte prüfe Space und übergeordnete Seite.',
  create: 'Entwurf anlegen',
  creating: 'Wird hochgeladen …',
  done: 'Der Entwurf ist angelegt und wartet im Review auf Freigabe.',
  openDraft: 'Entwurf im Review öffnen',
  failed: 'Der Entwurf konnte nicht angelegt werden.',
  exists:
    'An dieser Stelle gibt es schon eine Seite oder einen Entwurf mit diesem Titel. Soll die neue Fassung die alte ersetzen, übernimm sie als neue Fassung: Sie geht als Entwurf ins Review, Adresse und Verlauf der Seite bleiben. Sonst ändere im Formular den Titel oder wähle eine andere übergeordnete Seite.',
  replace: 'Als neue Fassung übernehmen',
  draftOpen:
    'Diese Seite hat schon einen offenen Entwurf, deshalb wurde nichts übernommen. Gib den Entwurf auf der Seite frei oder verwirf ihn und versuche es dann erneut.',
  unchanged: 'Die Seite hat bereits diesen Inhalt — es wurde nichts verändert.',
  openExisting: 'Vorhandene Seite öffnen',
  back: 'Zurück zum Formular',
  errors: {
    missingTitle: 'Bitte einen Titel angeben.',
    busy: 'Es läuft bereits ein Import oder Export von dir. Bitte versuche es erneut, sobald er fertig ist.',
    jobGone: 'Der Lauf ist nicht mehr auffindbar. Bitte versuche es erneut.',
  },
} as const
