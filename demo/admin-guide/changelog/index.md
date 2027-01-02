---
id: changelog
title: Changelog
description: What changed in each f451 release, newest first.
tags: [admin, changelog]
lang: en
---

# Changelog

What changed in each release of f451, newest first. **Operators** notes list
what to do after an upgrade; how to upgrade is described in
[[production-setup]].

> [!NOTE]
> This page is generated from [CHANGELOG.md](https://github.com/rotecodefraktion/f451/blob/main/CHANGELOG.md)
> in the f451 repository. Changes belong there.

## Unreleased

**Added**
- Web clipper for Safari on iPhone and iPad (iOS 18 or later), in an app that
  shows how to switch it on. Not in the App Store yet.

**Changed**
- Web clipper: the Firefox package declares which data leaves the browser, as
  Mozilla requires for signing: content and address of the clipped page, sent to
  your own f451. It now needs Firefox 140 or later.
- Web clipper: the source of a clipped YouTube video is its plain address,
  without playlist and tracking.

**Fixed**
- Web clipper: clips of YouTube's mobile page have the channel, date, length and
  chapter links, like those of the normal page.

## 1.6.3 — 2027-01-01

Reviews no longer disappear when they are requested right after discarding the
previous one. No breaking changes, no database migration and no reindex when
coming from 1.6.2.

**Fixed**
- A deletion or a review requested within a second or two after discarding the
  previous one no longer disappears: discarding now waits until the Git server
  has closed the old review ([#196](https://github.com/rotecodefraktion/f451/issues/196)).

## 1.6.2 — 2027-01-01

Links to missing pages are no longer errors, pages are found by their aliases,
and the web clipper can replace a page. No breaking changes and no database
migration when coming from 1.6.1.

**Operators, after upgrading:** run `POST /admin/reindex` once ([#205](https://github.com/rotecodefraktion/f451/issues/205), [#206](https://github.com/rotecodefraktion/f451/issues/206)).

**Added**
- Links to pages that do not exist yet are no longer reported as errors ([#205](https://github.com/rotecodefraktion/f451/issues/205)).
  They are marked quietly in the text; for people who can write, a click opens
  the new page dialog with the title filled in. The link report lists these
  pages first, separate from links that are really broken.
- Wikilinks and relations find a page by the `aliases` in its frontmatter ([#206](https://github.com/rotecodefraktion/f451/issues/206)),
  if no id, path or title matches. Search finds pages by alias too.
- Web clipper: a clip can replace an existing page ([#202](https://github.com/rotecodefraktion/f451/issues/202)). If there is already a
  page with this title, "Take over as new version" makes the clip a draft of that
  page and puts it to review. Title, tags, address and history stay.
- Web clipper: the settings take a default space and parent page. Both are
  preselected when you clip a page and can still be changed there.
- The web clipper runs in Safari on macOS 13 or later ([#199](https://github.com/rotecodefraktion/f451/issues/199)), as an app that contains the
  extension. The release builds, signs and notarises it once the Apple
  certificate is set up; see `apps/clipper/README.md`.

**Fixed**
- Links on other pages follow at once when a page is created, renamed or deleted.
  They kept their old state in the reading view until the next full reindex.
- Long requests such as `POST /admin/reindex` of a large space no longer end with
  a 500 after 30 seconds when they go through the web app.
- The page tree no longer closes and opens again with every click on a page, and
  it keeps its scroll position. Pages change without reloading the whole document.
- Leaving the editor through a link in the app, such as a tool in the side bar or
  a search result, saves what was typed last. It was lost before if the automatic
  save had not run yet.

**Security**
- `glob` updated to 15 (two advisories, moderate and low).

## 1.6.1 — 2027-01-01

Fixes the page tree: large spaces and renaming in Safari. Updating is
recommended for every installation. No breaking changes and no database
migration when coming from 1.6.0.

**Fixed**
- Pages of a large space load again. The page tree carried a hidden list of all
  pages for every page; with 2,000 pages a single view was 490 MB and took more
  than 40 seconds. It is now 5.5 MB and 0.6 seconds.
- Renaming and moving a page from the page tree works in Safari. A click on a
  button of the dialog got lost when the pointer moved by a few pixels.

## 1.6.0 — 2026-12-31

Unlinked mentions, a document outline across subpages, a web clipper for the
browser and a plugin that syncs with Obsidian. No database migration. No breaking
changes to the HTTP API, the MCP tools, the page format or the configuration.

**Operators, after upgrading:** run `POST /admin/reindex` once ([#118](https://github.com/rotecodefraktion/f451/issues/118), search for
`&` and `<`).

**Added**
- Unlinked mentions ([#99](https://github.com/rotecodefraktion/f451/issues/99)): the info panel finds pages of the space that name the
  current page without linking to it. "Link" sets the link in a draft and opens a
  review. A page can carry further names in the new frontmatter list `aliases`;
  the Markdown and Obsidian import keeps it. New routes
  `GET /api/pages/:id/mentions` and `POST /api/pages/:id/mentions/link`.
- Document outline ([#174](https://github.com/rotecodefraktion/f451/issues/174)): on a page with subpages, or on a subpage, the info
  panel shows the parent page, its subpages and their main headings. In a long
  outline only the headings of the current page are open. New route
  `GET /api/pages/:id/outline`.
- Web clipper ([#107](https://github.com/rotecodefraktion/f451/issues/107)): a browser extension for Chrome, Edge and Firefox hands a web
  page, or the selected part of it, to the new page `/clip`. There you choose
  space and parent page and create a draft, with source and date in its first
  line. A YouTube video becomes a page with the player, channel, date and the
  formatted description. The extension needs no token. Its ZIP files are attached
  to the release; [apps/clipper](https://github.com/rotecodefraktion/f451/blob/main/apps/clipper/README.md) describes how to load it.
- Page list with change marks for clients that keep a copy of a space, such as the
  new [Obsidian plugin](https://github.com/rotecodefraktion/f451-obsidian) ([#96](https://github.com/rotecodefraktion/f451/issues/96)):
  `GET /api/spaces/:space/pages`.
- MCP tool `request_deletion` ([#156](https://github.com/rotecodefraktion/f451/issues/156)): an agent can request the deletion of a page.
  Nothing is deleted until a person releases the review.

**Changed**
- `aliases` in the frontmatter is a field of its own. If the metadata schema of a
  space declares a field with this key, the form no longer shows it; the values
  in the pages stay.

**Security**
- Ids from inline HTML (`<a id="…">`) get the prefix `user-content-`, so they can
  no longer shadow names in the page's scripts ([#118](https://github.com/rotecodefraktion/f451/issues/118)). Links to them on the same
  page are adjusted.

**Fixed**
- The search index held `&` and `<` as `&#x26;` and `&#x3C;`, so "AT&T" was not
  found as written.

## 1.5.2 — 2027-01-01

Fixes the page tree: large spaces and renaming in Safari. Updating is recommended for every
installation. No breaking changes and no database migration when coming from
1.5.1.

**Fixed**
- Pages of a large space load again. The page tree carried a hidden list of all
  pages for every page; with 2,000 pages a single view was 490 MB, took more
  than 40 seconds and blocked the web server for everyone. It is now 5.5 MB and
  0.6 seconds.
- Renaming and moving a page from the page tree works in Safari. A click on a
  button of the dialog got lost when the pointer moved by a few pixels.

## 1.5.1 — 2026-12-28

A small fix for the edit lock, and the documentation for operators and
developers in English. Nothing to do after upgrading.

**Fixed**
- Edit lock: closing and reopening the editor within a moment could remove the
  new lock, so others did not see for up to 45 seconds that the page was being
  edited.
- Operations manual: the reindex after a restore needs a signed-in session as
  well as the admin token; the `convert` service was missing from the overview.

**Changed**
- The operations manual ([deploy/BETRIEB.md](https://github.com/rotecodefraktion/f451/blob/main/deploy/BETRIEB.md)) and the
  READMEs of the apps and packages are in English.

## 1.5.0 — 2026-12-28

A new graph view, a tag overview, a command palette, bookmarks and recently
opened pages. Contains the security fixes of 1.4.1. No breaking changes to the
HTTP API, the MCP tools, the page format or the configuration.

**Operators, after upgrading:**
1. Run the database migration: `node dist/db/migrate-cli.js` in the API
   container (see [deploy/BETRIEB.md](https://github.com/rotecodefraktion/f451/blob/main/deploy/BETRIEB.md)). Without it, bookmarks
   and the history fail.
2. If you use your own deployment files, set `F451_TRUST_PROXY` for the `mcp`
   service as well (see 1.4.1).

**Added**
- Tag overview ([#102](https://github.com/rotecodefraktion/f451/issues/102)): **Tags** in the sidebar lists all tags of a space with
  the number of pages, nested tags (`sap/hana`) as a tree. A tag leads to its
  pages, and the tags in the info panel are links now. New routes
  `GET /api/spaces/:space/tags` and `GET /api/spaces/:space/tags/pages?tag=`.
- Command palette ([#105](https://github.com/rotecodefraktion/f451/issues/105)): the search dialog (⌘K) also finds commands, such as
  "New page", "Open reviews", "Toggle light/dark" and switching the space. `>`
  at the start searches commands only. `GET /api/spaces?canWrite=true` adds
  `canWrite` to each space.
- Bookmarks and recently opened pages ([#106](https://github.com/rotecodefraktion/f451/issues/106)): **Bookmark** on a page puts it
  into a group at the top of the sidebar, across all spaces. The search dialog
  shows the recently opened pages while its field is empty; the history can be
  cleared there. New routes `/api/me/bookmarks` and `/api/me/recent` (browser
  session only, API tokens get a 403). Migration `0016`. Both live only in
  Postgres, see [deploy/BETRIEB.md](https://github.com/rotecodefraktion/f451/blob/main/deploy/BETRIEB.md).

**Changed**
- Graph view redesigned ([#98](https://github.com/rotecodefraktion/f451/issues/98)): nodes are coloured by folder, tag or status and
  keep their shape for the status; pointing at a page lights up its neighbours,
  titles appear while zooming in, and a selected page can be shown with its
  neighbourhood only. Edge types, folders and unconnected pages can be hidden.
  The graph in the info panel looks the same, shows one or two steps and opens
  the large one at that page. Both graph endpoints return `folders`
  additionally. New theme tokens `--graph-1` to `--graph-6`.

## 1.4.2 — 2027-01-01

Fixes the page tree: large spaces and renaming in Safari. Updating is recommended for every
installation. No breaking changes and no database migration when coming from
1.4.1.

**Fixed**
- Pages of a large space load again. The page tree carried a hidden list of all
  pages for every page; with 2,000 pages a single view was 490 MB, took more
  than 40 seconds and blocked the web server for everyone. It is now 5.5 MB and
  0.6 seconds.
- Renaming and moving a page from the page tree works in Safari. A click on a
  button of the dialog got lost when the pointer moved by a few pixels.

## 1.4.1 — 2026-12-28

Security patch, no new features. Updating is recommended for every
installation. No breaking changes to the HTTP API, the MCP tools, the page
format or the configuration, and no database migration when coming from
1.4.0.

**Operators:** the `mcp` service now reads `F451_TRUST_PROXY`. The Compose files
pass it on; with your own deployment files, set it for `mcp` as for `api`.
Otherwise all agents share one request counter.

**Security**
- Prepared input could block the API for many seconds: page titles, template
  and file names, page ids, link targets and theme stylesheets with very long
  runs of one character. All of it needed write access to a space. These texts
  are now processed in linear time.
- The MCP service limits requests per client IP, also without a valid token
  (300 per minute, new optional setting `F451_RATE_LIMIT_MCP_MAX`; 429 with
  `Retry-After`).
- New page ids use an unbiased random choice. Existing ids stay.

**Fixed**
- The change list of a review showed `&` and `<` as `&#x26;` and `&#x3C;`.
- `F451_RATE_LIMIT_API_TOKEN_MAX` from `.env` did not reach the API in the
  Compose stack.

## 1.4.0 — 2026-12-28

Import from Markdown folders, Obsidian vaults, HTML folders and Office files;
export to Word, PowerPoint, Excel and PDF. No breaking changes to the HTTP API,
the MCP tools, the page format or the configuration, and no database migration
when coming from 1.3.x.

**Operators, after upgrading:**
1. The stack has a new service, `convert` (headless LibreOffice, image
   `f451-convert`, about 1.2 GB, capped at 1 GB of memory). It starts with the
   Compose files. To run without it, set `F451_CONVERT_URL` to an empty value;
   Office import and file export are then off.
2. Run `POST /admin/reindex` once, so that existing links to a heading keep
   their anchor ([#163](https://github.com/rotecodefraktion/f451/issues/163)).

**Added**
- File import: `f451-import markdown` and `f451-import obsidian` import a
  Markdown folder or an Obsidian vault (directory or ZIP) as drafts with
  reviews, and the web import panel accepts the same as a ZIP upload ([#90](https://github.com/rotecodefraktion/f451/issues/90),
  [#92](https://github.com/rotecodefraktion/f451/issues/92), [#103](https://github.com/rotecodefraktion/f451/issues/103)). Wikilinks, embeds, callouts, highlights and tags are converted.
  New route `POST /api/spaces/:space/import/file`; new optional setting
  `F451_IMPORT_MAX_UPLOAD_MB` (default 200). See
  [docs/import-export.md](https://github.com/rotecodefraktion/f451/blob/main/docs/import-export.md).
- File import: `f451-import html` and the format "HTML folder" in the import
  panel import a folder or ZIP of HTML files ([#92](https://github.com/rotecodefraktion/f451/issues/92)). Content comes from
  `<main>`, `<article>` or `<body>`; relative links and media are resolved,
  nothing is fetched. Notion moved to its own enhancement ([#165](https://github.com/rotecodefraktion/f451/issues/165)).
- Office import: `f451-import office` and the format "Office files" in the
  import panel import Word, PowerPoint and Excel files (and the LibreOffice
  formats), single or as a ZIP, with optional splitting into chapters, slides
  and sheets ([#88](https://github.com/rotecodefraktion/f451/issues/88)). A new `convert` service (headless LibreOffice, internal
  network only) does the conversion; new setting `F451_CONVERT_URL`, and the
  service reads `CONVERT_QUEUE`, `CONVERT_TIMEOUT_S`, `CONVERT_MAX_TIMEOUT_S`
  and `CONVERT_MAX_MB`. `GET /api/import/instances` reports
  `fileImport.office`. See [docs/import-export.md](https://github.com/rotecodefraktion/f451/blob/main/docs/import-export.md).
- Office export: a page, or a page with its subpages, as Word, PowerPoint, Excel
  or PDF ([#88](https://github.com/rotecodefraktion/f451/issues/88)). Button "Export as …" in the page view (instant download, up to
  200 pages), target "File" in the import/export panel (background job, no page
  limit), `f451-import export office` and the MCP tool `export_page`. New routes
  `GET /api/pages/:id/export`, `POST /api/spaces/:space/export/file` and
  `GET /api/jobs/:id/file`; uses the convert service of the Office import. See
  [docs/import-export.md](https://github.com/rotecodefraktion/f451/blob/main/docs/import-export.md).
- Word import options ([#172](https://github.com/rotecodefraktion/f451/issues/172)): keep or drop the outline numbers, name the main
  page by title, file name or an own ID with a counter (`DOC-###`), split at
  heading level 1–3, name the subpages four ways and add a table of contents
  to the main page. In the panel under "Office files", as `f451-import office`
  flags (`--no-numbering`, `--main-name`, `--id-pattern`, `--id-display`,
  `--sub-name`, `--split-level`, `--no-toc`, `--toc-depth`) and as fields of
  `POST /api/spaces/:space/import/file`. See
  [docs/import-export.md](https://github.com/rotecodefraktion/f451/blob/main/docs/import-export.md).
- Office import: slides are imported as an image plus text — a rendered SVG of
  each slide, then its text and notes ([#177](https://github.com/rotecodefraktion/f451/issues/177)). The convert image now includes
  `poppler-utils`.

**Fixed**
- Wikilinks with an anchor (`[[Page#Heading]]`) keep the anchor ([#163](https://github.com/rotecodefraktion/f451/issues/163)).
- An import update finds pages whose title was changed at the source, so a
  renamed page is updated in place instead of created again ([#172](https://github.com/rotecodefraktion/f451/issues/172)).
- Import and export handle pages without an `id` in the frontmatter; the export to
  BookStack or a file answered "not known" for them.
- A wikilink with an alias inside a table cell is written `[[id\|text]]`, so
  the pipe no longer splits the cell.

## 1.3.3 — 2027-01-01

Fixes the page tree: large spaces and renaming in Safari. Updating is recommended for every
installation. No breaking changes and no database migration when coming from
1.3.2.

**Fixed**
- Pages of a large space load again. The page tree carried a hidden list of all
  pages for every page; with 2,000 pages a single view was 490 MB, took more
  than 40 seconds and blocked the web server for everyone. It is now 5.5 MB and
  0.6 seconds.
- Renaming and moving a page from the page tree works in Safari. A click on a
  button of the dialog got lost when the pointer moved by a few pixels.

## 1.3.2 — 2026-12-28

Security patch, no new features. Updating is recommended for every
installation. No breaking changes to the HTTP API, the MCP tools, the page
format or the configuration, and no database migration when coming from
1.3.0 or later.

**Operators:** the `mcp` service now reads `F451_TRUST_PROXY`. The Compose files
pass it on; with your own deployment files, set it for `mcp` as for `api`.
Otherwise all agents share one request counter.

**Security**
- Prepared input could block the API for many seconds: page titles, template
  and file names, page ids, link targets and theme stylesheets with very long
  runs of one character. All of it needed write access to a space. These texts
  are now processed in linear time.
- The MCP service limits requests per client IP, also without a valid token
  (300 per minute, new optional setting `F451_RATE_LIMIT_MCP_MAX`; 429 with
  `Retry-After`).
- New page ids use an unbiased random choice. Existing ids stay.

**Fixed**
- The change list of a review showed `&` and `<` as `&#x26;` and `&#x3C;`.
- `F451_RATE_LIMIT_API_TOKEN_MAX` from `.env` did not reach the API in the
  Compose stack.

## 1.3.1 — 2026-12-28

Security patch: dependency updates only, no new features. Updating is
recommended for every installation. No breaking changes to the HTTP API, the
page format or the configuration, and no database migration when coming
from 1.3.0.

**Security**
- Dependencies with known vulnerabilities raised, among them Next.js, Fastify,
  the MCP SDK, zod, tiptap, undici and sharp. `pnpm audit` reports no known
  vulnerabilities as of 2026-12-28.

**Changed**
- MCP tools: error texts for invalid input are now one-line messages instead of
  a JSON list, and `list_spaces` accepts a call without `arguments`.

## 1.3.0 — 2026-10-15

Import from and export to BookStack, from the command line and the web UI;
an overview of open reviews; Mermaid diagrams, backlinks and link previews.

One behaviour change in the HTTP API: `DELETE /api/pages/:id` no longer
deletes at once. It opens a review that deletes the page's whole folder when
released, and answers `409` for the root page, a page with a pending draft or
a busy subpage ([#155](https://github.com/rotecodefraktion/f451/issues/155)). No changes to the MCP tools, the page format or the
configuration beyond the new optional `F451_IMPORT_BOOKSTACK_URLS`.

**Operators, after upgrading:**
1. Run the database migration: `node dist/db/migrate-cli.js` in the API
   container (see `deploy/BETRIEB.md`). Without it, page requests fail.
2. Run `POST /admin/reindex` once, for backlink excerpts ([#97](https://github.com/rotecodefraktion/f451/issues/97)) and trees
   indexed before [#133](https://github.com/rotecodefraktion/f451/issues/133).
3. Optional: set `F451_IMPORT_BOOKSTACK_URLS` to enable import and export in
   the web UI ([#128](https://github.com/rotecodefraktion/f451/issues/128)).

**Added**
- Import core and `f451-import bookstack`: imports a BookStack shelf, book or
  page as drafts with reviews ([#87](https://github.com/rotecodefraktion/f451/issues/87), [#93](https://github.com/rotecodefraktion/f451/issues/93)). See
  [docs/import-export.md](https://github.com/rotecodefraktion/f451/blob/main/docs/import-export.md).
- `f451-import export bookstack`: exports a space or subtree as a BookStack
  book; a second export updates in place ([#94](https://github.com/rotecodefraktion/f451/issues/94)). See
  [docs/import-export.md](https://github.com/rotecodefraktion/f451/blob/main/docs/import-export.md).
- Mermaid diagrams: a fenced code block with the language `mermaid` renders as
  a diagram in the reading view and as a live preview in the editor. The source
  stays a plain code block; a diagram that fails to render shows the code ([#104](https://github.com/rotecodefraktion/f451/issues/104)).
- Backlinks: the rail lists every page that links to the current one, each
  with the passages around its links ([#97](https://github.com/rotecodefraktion/f451/issues/97)). On the phone this section replaces
  the "linked from" list. **Operators:** run `POST /admin/reindex` once after
  upgrading; until then, existing links show without an excerpt.
- Link preview: hovering an internal link, or reaching it with the keyboard,
  shows the target page's title and first paragraph (or the linked section's)
  ([#100](https://github.com/rotecodefraktion/f451/issues/100)). Off on touch devices. New route `GET /api/pages/:id/preview`.
- Import and export from the web UI: a signed-in user can start the BookStack
  import and export from the space sidebar, watch the progress and cancel a
  running job ([#128](https://github.com/rotecodefraktion/f451/issues/128)). Off until the operator sets `F451_IMPORT_BOOKSTACK_URLS`.
  See [docs/import-export.md](https://github.com/rotecodefraktion/f451/blob/main/docs/import-export.md).
- Review overview: `/wiki/<space>/reviews` lists the open reviews of a space
  and releases several at once, for example the pages of an import ([#131](https://github.com/rotecodefraktion/f451/issues/131)). New
  route `GET /api/spaces/:space/reviews`.

**Changed**
- The import client waits for the time given in `Retry-After` on a `429` instead
  of failing the page ([#128](https://github.com/rotecodefraktion/f451/issues/128)).
- Deleting a page goes through a review instead of committing to main, and
  removes the whole folder: subpages, media and releases ([#155](https://github.com/rotecodefraktion/f451/issues/155)). The pages
  stay visible until the review is released.

**Fixed**
- Deleting a page with subpages left them orphaned ([#155](https://github.com/rotecodefraktion/f451/issues/155)).
- A page released before its parent folder page stayed at the root of the tree.
  The incremental index now re-resolves the parent of pages below a page that
  appears or goes away ([#133](https://github.com/rotecodefraktion/f451/issues/133)). `POST /admin/reindex` repairs trees indexed
  before.
- Import from BookStack (review of the 1.3 block):
  - Page content can no longer make the importer fetch addresses outside the
    configured BookStack; redirects are not followed ([#136](https://github.com/rotecodefraktion/f451/issues/136)).
  - Media the API refuses (unsupported type, invalid SVG, too large) is
    reported and keeps its BookStack link instead of failing the page ([#137](https://github.com/rotecodefraktion/f451/issues/137)).
  - A page that fails before its content is saved leaves no draft behind
    ([#138](https://github.com/rotecodefraktion/f451/issues/138)); writes are not retried after a 5xx ([#139](https://github.com/rotecodefraktion/f451/issues/139), [#140](https://github.com/rotecodefraktion/f451/issues/140)).
  - Cancelling also stops reading from BookStack ([#142](https://github.com/rotecodefraktion/f451/issues/142)); repeated update runs
    no longer re-upload unchanged images ([#143](https://github.com/rotecodefraktion/f451/issues/143)).
  - Skipped media and source links use BookStack's public address ([#146](https://github.com/rotecodefraktion/f451/issues/146)).
  - Links written by import and export use BookStack's public address when
    the API reaches BookStack under an internal one ([#152](https://github.com/rotecodefraktion/f451/issues/152)).
- Export to BookStack: a failing chapter no longer aborts the export ([#147](https://github.com/rotecodefraktion/f451/issues/147));
  stale pages beyond 100 search hits are listed ([#145](https://github.com/rotecodefraktion/f451/issues/145)).
- Open pull requests are read across all result pages, so the review overview
  is complete after large imports ([#141](https://github.com/rotecodefraktion/f451/issues/141)).
- Import jobs revoke their token when the API shuts down mid-run ([#144](https://github.com/rotecodefraktion/f451/issues/144)); the
  import panel survives malformed job responses, and the editor retries a
  failed Mermaid load ([#148](https://github.com/rotecodefraktion/f451/issues/148)).
- Import: the text of raw HTML is read with an HTML parser, so markup that
  hides a tag (`<<b>script>`) can no longer reach the Markdown as HTML; base
  URLs are trimmed without a backtracking regular expression (CodeQL, [#160](https://github.com/rotecodefraktion/f451/issues/160),
  [#161](https://github.com/rotecodefraktion/f451/issues/161)).

## 1.2.17 — 2027-01-01

Fixes the page tree: large spaces and renaming in Safari. Updating is recommended for every
installation. No breaking changes and no database migration when coming from
1.2.16.

**Fixed**
- Pages of a large space load again. The page tree carried a hidden list of all
  pages for every page; with 2,000 pages a single view was 490 MB, took more
  than 40 seconds and blocked the web server for everyone. It is now 5.5 MB and
  0.6 seconds.
- Renaming and moving a page from the page tree works in Safari. A click on a
  button of the dialog got lost when the pointer moved by a few pixels.

## 1.2.16 — 2026-12-28

Security patch, no new features. Updating is recommended for every
installation. No breaking changes to the HTTP API, the MCP tools, the page
format or the configuration, and no database migration when coming from
1.2.14 or later.

**Operators:** the `mcp` service now reads `F451_TRUST_PROXY`. The Compose files
pass it on; with your own deployment files, set it for `mcp` as for `api`.
Otherwise all agents share one request counter.

**Security**
- Prepared input could block the API for many seconds: page titles, template
  and file names, page ids, link targets and theme stylesheets with very long
  runs of one character. All of it needed write access to a space. These texts
  are now processed in linear time.
- The MCP service limits requests per client IP, also without a valid token
  (300 per minute, new optional setting `F451_RATE_LIMIT_MCP_MAX`; 429 with
  `Retry-After`).
- New page ids use an unbiased random choice. Existing ids stay.

**Fixed**
- The change list of a review showed `&` and `<` as `&#x26;` and `&#x3C;`.
- `F451_RATE_LIMIT_API_TOKEN_MAX` from `.env` did not reach the API in the
  Compose stack.

## 1.2.15 — 2026-12-28

Security patch: dependency updates only, no new features. Updating is
recommended for every installation. No breaking changes to the HTTP API, the
page format or the configuration, and no database migration.

**Security**
- Dependencies with known vulnerabilities raised, among them Next.js, Fastify,
  the MCP SDK, zod, tiptap, undici and sharp. `pnpm audit` reports no known
  vulnerabilities as of 2026-12-28.

**Changed**
- MCP tools: error texts for invalid input are now one-line messages instead of
  a JSON list, and `list_spaces` accepts a call without `arguments`.

## 1.2.14 — 2026-10-10

No breaking changes to the API, the MCP tools, the page format or the
configuration.

**Added**
- Writing mode on phones: tapping into the text hides the page chrome and
  shows a slim header (save state, **Done**) with a formatting bar and a
  **More** sheet for further formats.
- Photos from the camera or the photo library, downscaled to 2560 px on the
  long edge before upload.

**Changed**
- The editor saves immediately when the page is hidden (app switch, locked
  phone, closed laptop lid) and resumes the lock on return — in all layouts.
- The viewport sets `interactive-widget=resizes-content`, so Android keeps
  fixed bars above the keyboard.

## 1.2.13 — 2026-10-09

**Security**
- Fixes for findings of a security review on 2026-10-09: page rendering,
  request gates, and classification limits of API tokens in search, graph,
  broken links and drafts. Details: [#112](https://github.com/rotecodefraktion/f451/issues/112) – [#117](https://github.com/rotecodefraktion/f451/issues/117). Updating is recommended for
  every installation.

## 1.2.12 — 2026-10-07

No breaking changes to the API, the MCP tools, the page format or the
configuration.

**Added**
- Linked pages on phones: the Info sheet lists **Links to** and **Linked
  from** instead of the mini graph.
- Graph page on phones: the pages of the space as a list, sorted by number of
  connections. The graph itself stays on tablets and computers.

**Changed**
- Diagrams (draw.io, Excalidraw) are view-only on phones; the editor shows a
  hint in place of the edit button, and the diagram entries are removed from
  the slash menu on phones.
- The review view is laid out for phones: one-column actions, a comment box,
  and the update dialog as a bottom sheet.
- The top bar on phones has no ⌘K hint and shortens the space name instead of
  clipping it.
- Form fields use 16 px text on phones, so iOS does not zoom in.

## 1.2.11 — 2026-10-07

**Demo**
- Security headers in Caddy (HSTS, `X-Content-Type-Options`, `Referrer-Policy`,
  framing restricted on the Git host) and request size limits of 12 MB; Forgejo
  attachments are capped at 10 MB.
- `demo.sh watch` with `f451-demo-watch.timer`: restarts containers whose health
  check fails (the API's now uses `/readyz`, which includes the database) and
  warns via ntfy (`F451_NTFY_TOPIC`) when the disk reaches 80 %.

## 1.2.10 — 2026-10-07

**Fixed**
- Wikilinks resolve by page id first, as the editor stores them (`[[my-settings]]`);
  until now a nested page was only found by its root-relative path or its title, so
  links to pages below the first folder level were reported as unresolvable. A
  reindex (`POST /admin/reindex`) or the next push rebuilds the affected pages.

## 1.2.9 — 2026-10-06

No breaking changes to the API, the MCP tools, the page format or the
configuration. Footnotes stay standard GFM.

**Added**
- Footnotes in the WYSIWYG editor: a reference is a superscript number, a
  definition a bordered block where it stands in the source. Insert one with
  the slash menu item **Footnote**, the toolbar button, or ⌘⇧F (Ctrl+Shift+F
  on Windows and Linux): the reference gets the next free number and an empty
  definition is appended at the end of the page, with the cursor in it.
- Clicking a reference jumps to its definition; clicking the definition's
  label jumps back to the first reference.

**Changed**
- Pages with footnotes open in the visual editor again instead of Markdown
  mode.

**Known limitations**
- Labels are not renamed in the WYSIWYG mode; use the Markdown mode for word
  labels such as `[^reboot]`. A deleted reference leaves its definition in
  place, and definitions without references are not rendered on the page.

## 1.2.8 — 2026-10-06

No breaking changes to the API, the MCP tools, the page format or the
configuration. Footnotes stay standard GFM (`Text[^1]` … `[^1]: Note`).

**Added**
- Margin notes from footnotes: with the new building-block switch
  `marginalia: margin` (Editorial, Fokus, Klar & Warm) a footnote sits in the
  margin next to the paragraph with its first reference; in a column narrower
  than 32 rem, and on the phone, below that paragraph. The number in the text
  jumps to the note and back.
- `marginalia: list` (System / Raster, Werkbank, Rotecodefraktion): a styled
  footnote list at the end of the page. Footnotes with more than one
  paragraph, a list or a code block always go to this list.

**Changed**
- `layout-note-w` (10–20 rem) and `layout-note-gap` (0–2 rem) are settable
  again; they were locked since 1.2.5.

**Fixed**
- The review diff shows footnote references as superscript numbers and
  definitions as note blocks.

**Known limitations**
- In 1.2.8 the editor opens pages with footnotes in Markdown (source) mode
  only; WYSIWYG support for footnotes was added in 1.2.9.

## 1.2.7 — 2026-10-06

No breaking changes to the API, the MCP tools, the page format or the
configuration.

**Added**
- Theme stylesheet: `_meta/theme.css` in the instance repository and in each
  space repository, plus WOFF2 fonts under `_meta/fonts/`. Checked on upload
  and on read (`css_import`, `css_url`, `css_forbidden`, `css_too_large`,
  `css_not_text`); no design checks. Linked after `F451_CUSTOM_STYLESHEET`:
  instance, then space.
- Routes `GET /api/theme/stylesheet`, `GET /api/theme/fonts/:name`, the same
  under `/api/spaces/:space/theme/`, and `PUT`/`DELETE` on the stylesheet.
- Settings page: **Stylesheet** strip for instance and space (upload, remove,
  fonts) and the query `?ohne-stylesheet` to view the page without it.
- `stylesheets` in `GET /api/theme/resolved`.

**Documentation**
- Template guides: "Create your own template" and "Theme stylesheet" in the
  Admin Guide, the new developer page *Theme templates*, the appearance pages
  of the User Guide checked against 1.2.6, `deploy/BETRIEB.md` on operator
  versus theme stylesheet.

## 1.2.6 — 2026-10-05

No breaking changes to the API, the MCP tools, the page format or the
configuration. **The default frame changes:** without a theme, f451 now shows
the Editorial frame (no top bar, a title row instead of the toolbar, an info
rail as tall as its content). The frame of 1.2.5 lives on in the built-in
template `rotecodefraktion` — `use: rotecodefraktion` keeps it.

**Added**
- Group **Rahmen** with five choice tokens (`topbar`, `page-head`,
  `pane-controls`, `rail-scroll`, `status-bar`); the five built-in templates
  set all five explicitly.
- Filter field in the page tree ("Filter pages"; Escape clears).
- Bottom status bar (`status-bar: bottom`).
- `switches` in `GET /api/theme/resolved`.

## 1.2.5 — 2026-10-05

No breaking changes to the API, the MCP tools, the page format or the
configuration. **The default look changes:** without a theme, f451 now shows
the Editorial reference design (open tables, card top rules, dash list
markers, numbered table of contents, tree guide lines, hairlines between rail
blocks). The construction of 1.2.0 lives on as the built-in template
`rotecodefraktion` — `use: rotecodefraktion` in `_meta/theme.yaml` plus your
own colours keeps it.

**Added**
- Group **Bausteine** with twelve choice tokens (`table-style`,
  `callout-style`, `card-top-rule`, `button-primary`, `chip-style`,
  `heading-number`, `heading-depth`, `toc-style`, `tree-guides`,
  `code-header`, `rail-blocks`, `list-marker`); deviations from Editorial are
  rendered as `data-<name>` attributes on `<html>` (`GET /api/theme/resolved`
  → `attributes`), never as custom properties.
- The five built-in templates carry the construction of their mockups and set
  all twelve switches explicitly.
- Settings page: **Adopt template** replaces the draft with the chosen
  template; **Save as template …** embeds the chosen template instead of dropping
  it; translated labels for switch values.
- Code blocks carry `data-lang`; `code-header: on` shows the language.

**Changed**
- `heading-number` is a switch (`numeral` | `none`); `heading-number-sub` is
  replaced by `heading-depth` (`top` | `all`). Old files are read in the new
  form with a `value_migrated` warning and rewritten on save.
- Ending the program preview reloads the page (switch attributes cannot be
  restored client-side).
- `layout-note-w` and `layout-note-gap` are locked until margin notes exist
  ([#63](https://github.com/rotecodefraktion/f451/issues/63)); they had no effect since 1.2.0.

## 1.2.0 — 2026-10-03

No breaking changes. Without `F451_INSTANCE_CONFIG` and without theme files,
the appearance is unchanged.

**Added**

- **Themes per instance and space** — `_meta/theme.yaml` in the instance repo
  (new env `F451_INSTANCE_CONFIG`) and in each space repo. Token values are
  resolved per token and per mode, validated against a closed grammar and
  delivered inline in the page head. Rights, history and review come from Git.
- **Personal theme** — "My settings" stored with the account (migration
  0013, table `user_settings`), applied on top of instance and space in every
  space. Download and upload as YAML in the `_meta/theme.yaml` format;
  adjustments from the old browser-only preview can be taken over once.
- **Templates** — `_meta/themes/<slug>.yaml` per instance and space,
  selected with `use`, and five built-in ones: fokus, klar-warm,
  system-raster, werkbank, rotecodefraktion.
- **Corridors** — `--measure`, `--measure-wide`, grid widths and
  `--control-h` are settable within fixed ranges; breakpoints stay fixed.
- **Brand** — name, logo and favicon per instance, name and logo per space
  (SVG only, 256 KB).
- **Contrast thresholds** — per role, set instance-wide in
  `_meta/contrast.yaml` (1.5–7.0) against a fixed AA reference. Below the
  threshold blocks saving an instance or space theme; personal themes only
  get warnings.
- **Appearance settings page** — `/einstellungen/erscheinungsbild` with the
  scopes My settings, Instance and each writable space, origin marks,
  template picker, contrast feedback and a phone layout.
- **API** — `/api/theme`, `/api/spaces/:space/theme`, `/api/me/theme`,
  `/api/theme/resolved`, `/api/theme/scopes`, `/api/theme/editor`,
  `/api/theme/contrast`, the template library routes and the brand routes.

## 1.1.2 — 2027-01-01

Fixes the page tree: large spaces and renaming in Safari. Updating is recommended for every
installation. No breaking changes and no database migration when coming from
1.1.1.

This line does not contain the security fixes of 1.2.13 and later. If you can,
update to 1.2.17 or a newer line instead.

**Fixed**
- Pages of a large space load again. The page tree carried a hidden list of all
  pages for every page; with 2,000 pages a single view was 490 MB, took more
  than 40 seconds and blocked the web server for everyone. It is now 5.5 MB and
  0.6 seconds.
- Renaming and moving a page from the page tree works in Safari. A click on a
  button of the dialog got lost when the pointer moved by a few pixels.

## 1.1.1 — 2026-10-02

No breaking changes. `implicitVersion` and `implicit` are new optional API fields.

**Fixed**

- Versions in a versioned space: 1.0.0 is a release the reviewer chooses, not
  automatic. A new page's first release offers 0.1.0 (default) or 1.0.0; until
  now it always became 1.0.0. A page that already existed when versioning was
  turned on counts as 0.1.0, its first release offers 0.1.1, 0.2.0 or 1.0.0,
  and its original state appears in the version list as the initial version.
  Drafts have no version; nothing is written to Git until a release.
- Review page: section titles use one font and style, and the version box's
  title sits inside the box instead of on its border.

## 1.1.0 — 2026-10-01

No breaking changes. Spaces without a `classification:` block behave as before.

**Added**

- **Security classifications** — four classes per page (public, internal,
  confidential, strictly confidential), shown as a chip and, for strictly
  confidential pages, a banner. Each space sets a default and a maximum in
  `_meta/schema.yaml`; the editor select is limited to the space maximum.
  Search hides strictly confidential pages and drops the snippets of
  confidential ones; the graph hides strictly confidential neighbours. API
  tokens carry a classification limit (default: internal). Existing tokens get
  internal by migration, which only matters in spaces that turn classifications
  on.
- **Release archive** — "Freeze as release" in the review and in `release_page`
  creates an immutable copy of the page with its attachments under
  `<page>/_releases/<version>/`. Releases open in a read-only view with
  metadata, are marked in the version list, and the page header links to the
  newest one. AI agents read a release with `read_page(version)` via MCP.
  Requires a versioned space.

**Fixed**

- Version and release entries in the page header now look like links.

## 1.0.1 — 2027-01-01

Fixes the page tree: large spaces and renaming in Safari. Updating is recommended for every
installation. No breaking changes and no database migration when coming from
1.0.0.

This line does not contain the security fixes of 1.2.13 and later. If you can,
update to 1.2.17 or a newer line instead.

**Fixed**
- Pages of a large space load again. The page tree carried a hidden list of all
  pages for every page; with 2,000 pages a single view was 490 MB, took more
  than 40 seconds and blocked the web server for everyone. It is now 5.5 MB and
  0.6 seconds.
- Renaming and moving a page from the page tree works in Safari. A click on a
  button of the dialog got lost when the pointer moved by a few pixels.

## 1.0.0 — 2026-09-30

First release. f451 is a wiki for documentation that lives in Git:
every space is a repository on Forgejo or GitHub, every page a Markdown file,
every change a draft, a review and a release.

**Features**

- **Git as the source of truth** — spaces are repositories, pages Markdown files
  with front matter; the database is only an index and can be rebuilt from Git.
- **Reading** — page tree, full-text search, table of contents, broken-link
  report, knowledge graph; light and dark mode; German and English interface;
  phone layout.
- **Writing** — WYSIWYG and raw Markdown editor with autosave and local buffer,
  visible conflicts instead of silent overwrites, templates, metadata schema per
  space, draw.io and Excalidraw diagrams editable inside the page, YouTube.
- **Review instead of direct writes** — draft (branch) → review (pull request)
  → release (merge), for people and AI agents alike; visual diff; optional page
  versioning with change notes.
- **Permissions from the Git provider** — no role system of its own; writes use
  the author's own Git account.
- **Sign-in** — any OpenID Connect provider (Microsoft Entra ID, Forgejo,
  Keycloak, …) with a configurable button label, one-step sign-in and linking
  with Forgejo, GitHub sign-in; e-mail fallback for Entra ID.
- **AI agents** — MCP service with personal API tokens: read, search, write
  drafts, generate diagrams, request reviews.
- **Look** — design tokens, operator stylesheet (`F451_CUSTOM_STYLESHEET`),
  self-hosted typefaces, the f451 mark and favicon.
- **Operations** — Docker Compose stacks for Forgejo and the app, configurable
  ports and cookie prefix for several instances on one host, reindex and drift
  reconciliation, graceful API shutdown, a reproducible public demo
  (`deploy/demo/`) with nightly reset and automatic deploys.
- **Container images** — `ghcr.io/rotecodefraktion/f451-web`, `-api`, `-mcp`,
  built on every release tag.

**Fixed since the first public snapshot**

- A page id used in a second space no longer moves the page between spaces;
  the conflict is reported by the reindex ([#7](https://github.com/rotecodefraktion/f451/issues/7)).
- Callout titles and the YouTube label follow the interface language ([#9](https://github.com/rotecodefraktion/f451/issues/9)).
- No review or release for a draft without changes ([#11](https://github.com/rotecodefraktion/f451/issues/11)).
- Discarding a draft that no longer exists leaves the editor instead of asking
  to retry ([#22](https://github.com/rotecodefraktion/f451/issues/22)).
- Requests are no longer lost while containers are replaced; no orphan draft
  branches after an interrupted page creation.

**License**

f451 License 1.1 — PolyForm Shield 1.0.0 with additional conditions: free to
use, change and share, also commercially; a separate license is needed only to
sell f451 or offer it as a paid hosted service. See `LICENSE.md`.

[1.6.3]: https://github.com/rotecodefraktion/f451/releases/tag/v1.6.3
[1.6.2]: https://github.com/rotecodefraktion/f451/releases/tag/v1.6.2
[1.6.1]: https://github.com/rotecodefraktion/f451/releases/tag/v1.6.1
[1.6.0]: https://github.com/rotecodefraktion/f451/releases/tag/v1.6.0
[1.5.2]: https://github.com/rotecodefraktion/f451/releases/tag/v1.5.2
[1.5.1]: https://github.com/rotecodefraktion/f451/releases/tag/v1.5.1
[1.5.0]: https://github.com/rotecodefraktion/f451/releases/tag/v1.5.0
[1.4.1]: https://github.com/rotecodefraktion/f451/releases/tag/v1.4.1
[1.4.0]: https://github.com/rotecodefraktion/f451/releases/tag/v1.4.0
[1.3.2]: https://github.com/rotecodefraktion/f451/releases/tag/v1.3.2
[1.3.1]: https://github.com/rotecodefraktion/f451/releases/tag/v1.3.1
[1.3.0]: https://github.com/rotecodefraktion/f451/releases/tag/v1.3.0
[1.2.16]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.16
[1.2.15]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.15
[1.2.14]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.14
[1.2.13]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.13
[1.2.12]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.12
[1.2.11]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.11
[1.2.10]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.10
[1.2.9]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.9
[1.2.8]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.8
[1.2.7]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.7
[1.2.6]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.6
[1.2.5]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.5
[1.2.0]: https://github.com/rotecodefraktion/f451/releases/tag/v1.2.0
[1.1.1]: https://github.com/rotecodefraktion/f451/releases/tag/v1.1.1
[1.1.0]: https://github.com/rotecodefraktion/f451/releases/tag/v1.1.0
[1.0.0]: https://github.com/rotecodefraktion/f451/releases/tag/v1.0.0
