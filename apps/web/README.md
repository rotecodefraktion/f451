# @f451/web

Next.js App Router frontend of the f451 wiki platform: login gate, page tree,
rendered wiki pages, ⌘K search — and, since Phase 2c, the WYSIWYG/Markdown
editor. Server Components load through `lib/api.ts` directly against `API_URL`
(cookie as an explicit parameter); client islands (editor, search, account menu)
fetch relative URLs through the Next rewrites (`next.config.ts`: `/api`, `/auth`,
`/admin`, `/media` → API) with `credentials: 'same-origin'`.

## Modules

- **`app/`** — App Router routes: `/` (login), `/wiki`, `/wiki/[space]`,
  `/wiki/[space]/[pageId]` (reading view), `/wiki/[space]/[pageId]/edit`
  (editor, Phase 2c), `/einstellungen` (provider linking).
- **`components/`** — server and client components of the reading view
  (`page-view.tsx`, `tree.tsx`, `rail.tsx`, `search-dialog.tsx`,
  `account-menu.tsx`) and `components/editor/` (Phase 2c, see below).
- **`lib/`** — `api.ts` (server-side API client), `urls.ts` (central URL
  helpers — EVERY wiki/media URL goes through them, see the comment there about
  fallback ids with slashes/colons), `page-view.ts`/`snippet.ts`/`session.ts`
  and `lib/editor/` (Phase 2c, see below).
- **`e2e/`** — Playwright end-to-end tests against the real stack, see
  "End-to-end tests" below.

## Editor (Phase 2c)

The editor is ONE client island (`components/editor/editor-root.tsx`,
`'use client'`), embedded on the server side only through
`app/wiki/[space]/[pageId]/edit/page.tsx` (loads title/breadcrumb through the
normal read API, main ref — the actual draft content comes exclusively from
client fetches, see `apps/api/README.md`, section "Draft API (writing)").

### Client island architecture

```
EditorRoot                    loads the draft (createDraft), decides the
  └─ EditorSession             start mode (checkEditorSupport), carries
       ├─ StatusBar            autosave/lock/conflict/mode switch (Task 4/6)
       ├─ LockBanner           for EXACTLY one loaded draft state — newly
       ├─ WysiwygEditor        mounted via key={draft.branch}, see the comment
       │    ├─ EditorToolbar   there (clean remount instead of a manual reset
       │    └─ (Tiptap)        of autosave instance/baseSha/lock status after
       │       ui-extensions:  an error retry).
       │       slash menu,
       │       [[ autocomplete,
       │       media upload,
       │       table guard
       ├─ RawEditor            CodeMirror 6, FULL document incl.
       │    (in raw mode)      frontmatter — the only frontmatter editor
       ├─ ModeSwitch           in 2c (tab toggle + normalization dialog)
       ├─ FindingsPanel        validation findings (checkEditorSupport)
       └─ ConflictDialog       409 merge view
```

`EditorRoot` itself only carries the loading state (`loading`/`error`/`ready`);
all of the session wiring lives in `EditorSession`, so that another `load()`
(error retry) always gets a clean state through the `key` remount instead of
resetting every session field individually.

Pure logic modules (no React/DOM, `lib/editor/*.test.ts`, node vitest):
`autosave.ts` (state machine), `mode-switch-core.ts` (`evaluateModeSwitch`),
`client-api.ts` (fetch wrapper), `table-guard.ts` (ProseMirror plugin + pure
Enter command), `slash-items.ts`/`wiki-suggest.ts`/`paste-rules.ts`
(filter/merge/classification logic of the three suggestion flows),
`upload-queue.ts` (reducer for parallel uploads), `frontmatter-offset.ts` (line
offset between `checkEditorSupport`'s body-relative lines and the full document
lines of raw mode/findings panel), `diagram.ts`/`diagram-versions.ts`
(path/slug helpers and version counter for diagram images, see "Diagrams"
below), `drawio-protocol.ts` (draw.io embed postMessage protocol, see there).
The DOM/Tiptap wiring itself (`ui-extensions.ts`, all
`components/editor/*.tsx`) is deliberately NOT unit-tested — React popups and
their glue code are Playwright territory (see "End-to-end tests" below).

### Autosave contract (`lib/editor/autosave.ts`)

A pure, node-testable state machine — no `fetch`/`setTimeout` in the module
itself, time always comes in as a `now` parameter. States:
`idle → dirty(t) → saving → idle | conflict`, plus a separate `error` state
after 3 failed attempts (exponential backoff 2s/4s/8s).

- **Debounce:** 30 s between the last change (`onChange`) and the automatic
  save (`dueAt()`).
- **Immediate save (`flushNow`):** triggered on a mode switch
  (WYSIWYG⇄Markdown), on ⌘S and when leaving the page (route change/tab close
  through `pagehide`/`beforeunload`, there with `keepalive: true`). Returns
  `false` (no save) while one is already running (in-flight guard — the change
  stays queued) or while the state is `conflict`.
- **`conflict` is frozen:** `dueAt()` returns `null`, `onChange` is a no-op,
  `flushNow` ALWAYS returns `false` — the only way forward is
  `resolveConflict()` from the conflict dialog ("Meine Fassung behalten" (Keep
  my version)/"Serverstand übernehmen" (Keep server version)). Without this
  block, a global ⌘S handler would bubble through the focused but non-modal
  conflict dialog and trigger a second save with fresh editor content but the
  old `baseSha`.
- **409 (`saveDraft` in `lib/editor/client-api.ts`)** is a discriminated result
  (`{ok:false, conflict:{currentSha, currentContent}}`), NOT a throw —
  `editor-root.tsx` builds `ConflictDialog` from it. No path ever silently
  overwrites the server state.

### Offline buffer + recovery (Phase 4b, spec §9/§11)

A failed autosave (backoff end state `error`, see above) additionally buffers
the most recently typed state locally instead of holding it only in React
state — otherwise a tab close/reload during an outage would lose it.

- **`lib/editor/offline-buffer.ts`** (pure, DOM-free module):
  `writeOfflineDraft`/`readOfflineDraft`/`clearOfflineDraft` store an
  `OfflineDraft` (`content` full Markdown incl. frontmatter, `baseSha`,
  `branch`, `savedAt`) in `window.localStorage` under the key
  **`f451.offline.<pageId>`**. All accesses are guarded by try/catch (Safari
  private mode, quota, corrupt entry) — a storage failure never degrades into a
  crash, only into the `error` state without a buffer.
- **Status bar:** the `saving` state from the 3rd backoff attempt gets its own
  intermediate step here — as long as autosave has NOT yet reached the `error`
  end state, BUT a network/5xx/session error has already occurred and buffering
  succeeded, the status line (`components/editor/status-bar.tsx`) shows the
  byte-exact wording **"Änderungen lokal — Server nicht erreichbar"** (Changes
  saved locally — server unreachable) (em dash U+2014, NOT a hyphen) instead of
  "Änderungen nicht gespeichert" (Changes not saved). From this state a manual
  ⌘S (`flushNow`) is always allowed as a retry; if it succeeds, the success
  path in `editor-root.tsx#saveContent` clears the buffer. A
  `SessionExpiredError` (401 from the server) buffers just like a network/5xx
  error — the editor content thus also survives a session revocation, see
  below.
- **Mount recovery (`OfflineRecoveryDialog`, `lib/editor/offline-recovery.ts`):**
  if `editor-root.tsx#load` finds a buffer entry when opening a draft, it is
  NEVER applied silently — `evaluateOfflineRecovery` first checks whether the
  buffered content differs at all from the freshly loaded server state
  (identical → cleared silently, no dialog). If it differs, a native `<dialog>`
  (no closing via Escape/backdrop — the only two ways out are the two buttons)
  shows the timestamp and, if the buffer stems from a draft branch that is now
  a different one, a foreign-branch hint:
  - **"Übernehmen"** (Apply) takes the buffered content into the editor (dirty;
    the buffer itself remains until the next successful save).
  - **"Verwerfen"** (Discard) clears the buffer for good, the editor stays at
    the server state.
- **Session revocation → re-login fallback:** if an autosave hits a 401
  (session/cookie gone), `lib/editor/client-api.ts` itself navigates to the
  login page with `?next=` back to the edit route — the offline buffer has
  already been written before that. After a successful re-login, the login
  transaction automatically lands on the same edit route again, where the mount
  recovery dialog offers the rescued state (see above). Similarly, a 401 FROM
  THE GIT PROVIDER (not from the app's own session) triggers exactly one
  automatic token refresh + retry on the server side before the client notices
  anything at all — see `apps/api/README.md`, section "Provider token refresh".

### Lock contract (soft lock, `EditorSession` in `editor-root.tsx`)

Purely advisory (never blocks hard), ownership is **userId-based** (not display
name — two accounts with the same name could otherwise "steal" each other's
locks, see `apps/api/README.md`), TTL 2 min (`LOCK_TTL_MS`, on the API side).

- **Entry:** `entryGateActive` starts synchronously from the `createDraft`
  response (no waiting for the first heartbeat round trip — avoids a brief
  "editable" flicker). If ANOTHER user holds a fresh lock, the editor starts
  read-only and `LockBanner` shows "Trotzdem bearbeiten" (Edit anyway) — a
  click unlocks deliberately (`handleOverride`), NO automatic takeover.
- **Heartbeat:** every 45 s (`HEARTBEAT_INTERVAL_MS`, well below the 2-min TTL,
  so that latency between two heartbeats never lets one's own lock expire),
  does NOT run while `entryGateActive` applies. A failed heartbeat blocks
  nothing (purely advisory) — the next interval tick tries again.
- **Leaving releases the lock** — on a real React unmount (route change) AND on
  `pagehide`/`beforeunload` (tab close, no React unmount). **Bugfix (Phase 2c
  Task 7, found by E2E):** this release effect may depend ONLY on `pageId`, not
  on `saveContent`/`readCurrentContent` — the latter are coupled through `mode`
  (`readCurrentContent` depends directly on `[mode]`), so a mode switch would
  otherwise have triggered an effect teardown including `releaseLock` on EVERY
  WYSIWYG⇄Markdown switch (one's own lock would have been lost by merely
  toggling the editor mode — spec: "leaving releases it", not "mode switch").
  The two callbacks are therefore referenced through refs (always current,
  without being in the dependency array).

### Mode switch rules (`lib/editor/mode-switch-core.ts`)

- **WYSIWYG → Markdown:** always allowed, `flushNow` runs BEFORE the switch.
- **Markdown → WYSIWYG:** through `evaluateModeSwitch(fullMarkdown)` (builds on
  `checkEditorSupport` from `@f451/editor`, "never throws"), three outcomes:
  1. `allowed:false` — at least one node that cannot be represented (raw HTML,
     footnotes, reference links/images/definitions). The switch is REFUSED, the
     WYSIWYG tab stays inactive (with the reason in the tab `title`), the
     findings panel opens with the full list.
  2. `allowed:true, needsConfirmation:true` — every node can be represented,
     but the roundtrip changes bytes (different bullet characters, Setext
     instead of ATX headings, …). A confirmation dialog shows `canonicalBody`
     BEFORE any loss; it is applied only after "Normalisieren und wechseln"
     (Normalize and switch).
  3. `allowed:true, needsConfirmation:false` — canonical, or only `frontmatter`
     findings (the WYSIWYG editor does not touch the frontmatter anyway) —
     direct switch.

  Start mode (`EditorRoot`): `canEdit:false` forces raw mode on first load —
  the same `checkEditorSupport` report that `evaluateModeSwitch` uses
  internally for later switches.
- **Table cells cannot take a second block through the UI**
  (`lib/editor/table-guard.ts`): Enter in a cell jumps to the next cell instead
  of splitting the paragraph, and a `filterTransaction` safety net rejects any
  transaction that still produces a cell with ≠1 blocks (paste, Markdown
  shortcuts, drag & drop). The 2b hard throw in `docToMarkdown` (more than one
  block/a non-paragraph block in a cell) is therefore unreachable in UI
  operation — proven by `editor.spec.ts` (flow 2) as regression protection.

### Media upload

The toolbar button/slash item "Bild/Datei" (Image/File) triggers the same custom command
(`editor.commands.triggerImageUpload()`) as a drop/paste event triggers the
upload path — both end up in `wysiwyg-editor.tsx#handleImageFiles` (uploaded
sequentially, errors COLLECTED instead of overwritten,
`lib/editor/upload-queue.ts`). Display in the editor runs through `?ref=draft`
(`GET /media/:pageId/*`, see `apps/api/README.md`), so that freshly uploaded
images render before the draft is saved.

**Bugfix (Phase 2c Task 7, found by E2E):** `lib/urls.ts#mediaHref` appended the
`_media/` prefix of the Markdown image reference (`_media/diagramm.png`)
UNCHANGED to the URL path — but the server route already builds the Git path
itself as `<page folder>/_media/<wildcard>`, so a leftover prefix produced a
doubled `_media/_media/…` on the server side and thus a 404 (neither the seed
image nor a freshly uploaded draft image loaded in the editor). `mediaHref` now
removes the leading `_media/` segment before building the URL path —
consistent with the image src rewriting of the reading view
(`apps/api/src/indexer/index-space.ts`), which serves the same server contract
correctly.

### Diagrams (Phase 3e)

Image nodes whose `src` ends in `.drawio.svg`/`.excalidraw.svg`
(`lib/editor/diagram.ts#diagramKind`) render in the NodeView
(`ui-extensions.ts`) with a floating "Diagramm bearbeiten" (Edit diagram) button
instead of as a plain `<img>` — in the reading view (pure Markdown rendering, no
ProseMirror NodeView), by contrast, it remains an ordinary image without a
button. The slash items "draw.io-Diagramm" (draw.io diagram)/"Excalidraw" ask
for a name via `window.prompt` (transliterated/slugified by `diagramSlug`) and
create a new `_media/<slug>.drawio.svg` or `_media/<slug>.excalidraw.svg` entry
(`ifAbsent` save — a name conflict shows "Eine Datei mit diesem Namen existiert
bereits." (A file with this name already exists.) in the dialog, which stays
open); "Diagramm bearbeiten" opens the same dialog in overwrite mode for the
existing image. Both dialogs are native `<dialog class="diagram-dialog">` (no
mockup model).

`components/editor/drawio-dialog.tsx` embeds a **self-hosted** draw.io editor
via `<iframe>` (embed mode, `proto=json` — see `lib/editor/drawio-protocol.ts`
for the pure, DOM-free postMessage protocol; `noSaveBtn=1` makes "Save & Exit"
the only way to save, and its `save` event, as observed against the real
`jgraph/drawio` container, carries NO `exit` field — a missing field is
therefore treated as `exit:true`). The iframe URL comes from
`NEXT_PUBLIC_DRAWIO_URL` (like `API_URL` a BUILD-time variable, see
`Dockerfile`/`deploy/wiki/docker-compose.yml`) — in local dev without the
variable set it falls back to the public `https://embed.diagrams.net`. In the
Compose deployment the `drawio` service (`jgraph/drawio`, port 8081) runs
instead — `deploy/wiki/.env.example` sets
`NEXT_PUBLIC_DRAWIO_URL=http://localhost:8081` as an example value; the URL must
be reachable from the BROWSER (unlike `API_URL`, which uses the internal Docker
network name of `api`).

`components/editor/excalidraw-dialog.tsx` embeds **`@excalidraw/excalidraw` as a
real React component** (no external service, no iframe) —
`lib/editor/excalidraw-io.ts` exports the scene via `exportToSvg` WITH the scene
embedded (`exportEmbedScene: true`, ALWAYS set, even for an empty scene) as SVG
text with `<!-- payload-… -->` comments, which `sanitizeSvg` (`apps/api`,
Phase 1 sanitizer) explicitly preserves — without these comments a saved
`.excalidraw.svg` could no longer be re-edited through
`loadFromBlob`/`sceneFromSvgText`. "Speichern und schließen" (Save and close)
always closes the dialog on success (no optional `exit` flag as with draw.io).

## Workflow (Phase 2d)

Since Phase 2d the reading view and the editor carry the complete release
workflow (spec §4/9) — the UI derives it exclusively from what `apps/api`
derives (branch existence + open-PR lookup, see `apps/api/README.md`, section
"Draft API (writing)"), **no client-side status field of its own**.

- **Chips/notices in the reading view** (`components/page-view.tsx`): `.chip.released`
  "Released" (default, no draft), `.chip.working` "Entwurf" (Draft) (draft without
  an open PR), `.chip.review` "In Review" (open review PR), `.chip.archived`
  "Archiviert" (Archived). `.notice.draft` additionally appears for EVERY user
  with write access as soon as a draft exists (the text distinguishes
  `working`/`review`, the link "Entwurf ansehen →" (View draft →) points to
  `/edit` or `/review` depending on the state); `.notice.lock` additionally when
  ANOTHER user is currently holding the draft.
- **"Neue Seite anlegen"** (New page) (`components/new-page-button.tsx`, in the
  header of the page tree): dialog with a title + visible parent choice (current
  page/space root, no tree picker — YAGNI). Creates the page as **draft-only**
  (`POST /api/pages`, see `apps/api/README.md`) and opens the editor directly
  with `# <Titel>` as initial content — the page appears in the page tree/reading
  view only after its first release.
- **"Review anfordern" (Request review)/"Auf letzte Freigabe zurücksetzen"
  (Reset to last release)** (`StatusBar`, `components/editor/status-bar.tsx`,
  see "Editor (Phase 2c)" above for the rest of the status line): flush autosave
  immediately (same pattern as the mode switch) before the respective call. The
  reset (`POST /api/pages/:id/draft/update` `{strategy:'take-main'}`) has its own
  error path — if it fails AFTER the old branch has been discarded
  (`preservedContent` in the 502 body, see `apps/api/README.md`, "Content loss window + recovery"), `ResetRecoveryDialog`
  (`components/editor/reset-recovery-dialog.tsx`) shows the rescued content
  untruncated; "Inhalt in den Editor übernehmen" (Apply content to the editor)
  marks it as a pending change, and the next autosave saves it regularly. No
  automatic `alert()`+discard — that would be the silent loss this route
  explicitly avoids.
- **Review page** (`/wiki/[space]/[pageId]/review`, Server Component
  `app/wiki/[space]/[pageId]/review/page.tsx` + two client islands):
  - `DiffView` (`components/review/diff-view.tsx`) — tabs "Visuell"
    (Visual)/"Markdown" (`.viewbar`), visual blocks from `GET .../review`'s
    `diff.blocks` (`.dchange.add`/`.dchange.chg` for new/changed blocks, word
    diff via `ins.add`/`del.rm` WITHIN a changed block, `<details
    class="removed">` for removed blocks — see `apps/api/README.md`, "Known
    simplifications of the diff engine": the word diff runs on the Markdown
    **source**, not on the rendered rich text). The rail (`.rail .rsum`) shows
    the same `diff.summary` count as badges.
  - `ReviewView` (`components/review/review-view.tsx`) — "Freigeben & mergen"
    (Approve & merge) (comment optional) and "Änderungen anfragen" (Request
    changes) (comment required). If `pr.mergeable === false`, `.notice.conflict`
    appears and the merge button is `disabled` (with the reason in the `title`)
    — "Entwurf aktualisieren" (Update draft) opens a strategy dialog
    (`.update-strategy-dialog`, the same building-block pattern as
    `ConflictDialog` in the editor): "main übernehmen" (Take main)
    (`take-main`, discards the draft completely) or "Meine Fassung behalten"
    (`keep-mine`, keeps the text, warns about media loss if applicable) — then
    `router.refresh()`; a fresh server state ALWAYS resets a client-side
    conflict override (never a stale state after the update).
  - A provider `403` on the merge attempt itself is the complete authorization
    answer (no separate release-permission field, spec §7) — the UI shows it as
    a generic error message, no dedicated not-authorized view.
  - **Fix (Task 8, found by E2E):** after a successful merge,
    `router.push(wikiPageHref(...))` is additionally followed by
    `router.refresh()` — the space layout route (page tree) sits in the same
    Next router segment tree as `/review` and the reading view; a plain `push`
    kept its cached state (App Router soft navigation), so a new page merged
    JUST NOW this way (draft-only, "Neue Seite anlegen") did not appear in the page
    tree as long as the same tab kept running without a hard reload.

## Security headers (Phase 4a Task 4)

The `Content-Security-Policy` (spec §7: iframes ONLY for the draw.io embed and
youtube-nocookie) is built by **`middleware.ts`** per request with a fresh nonce
(the official Next App Router CSP pattern); the request-independent headers
`X-Content-Type-Options: nosniff`/`Referrer-Policy: same-origin` are still set
by `next.config.ts`'s `headers()` — they also belong on the `_next/static` asset
responses, which the middleware matcher deliberately excludes.

```
default-src 'self'; script-src 'self' 'nonce-<per-request>'
  [Dev: + 'unsafe-eval']; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob: https://i.ytimg.com;
  frame-src https://www.youtube-nocookie.com <drawio-origin>;
  connect-src 'self' [Dev: + ws:]; font-src 'self' data:;
  worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self';
  form-action 'self'
```

- **Why a nonce instead of a hash** (fix round 1, review blocker): the App
  Router streams its hydration payload through inline scripts GENERATED PER
  REQUEST (`self.__next_f.push(...)`) — a sha256 hash fixed at build time cannot
  cover them in principle, so a static hash CSP blocks EVERY hydration. The
  middleware puts the nonce CSP into the REQUEST headers (from which Next reads
  the nonce and automatically attaches it to all of its OWN inline scripts) and
  into the RESPONSE headers (the enforced CSP); the inline theme script
  (`app/layout.tsx`, `NO_FLASH_THEME` — sets `data-theme` BEFORE the first paint
  to prevent FOUC) reads the nonce from the `x-nonce` request header via
  `headers()`. This makes all routes dynamic — a per-request CSP inherently
  rules out static prerendering of the document (all page routes were dynamic
  anyway).
- **`frame-src`**: `https://www.youtube-nocookie.com` (fixed, see
  `lib/youtube.ts#youtubeEmbedSrc`) plus the draw.io origin — derived from
  `NEXT_PUBLIC_DRAWIO_URL` with the same fallback as
  `lib/editor/drawio-protocol.ts#drawioBaseUrl()`
  (`https://embed.diagrams.net` without the variable set; the two-line fallback
  logic is deliberately duplicated, and both places have comments referring to
  each other). **Coupling**: if `NEXT_PUBLIC_DRAWIO_URL` changes (e.g. a Compose
  deployment against the `drawio` service, see "Diagrams" above), the variable
  MUST be set at build time (`NEXT_PUBLIC_*` is compiled inline into the
  middleware during the build), otherwise `frame-src` blocks the real draw.io
  iframe. **Fail fast**: a value that cannot be parsed as a URL makes
  `new URL()` throw during middleware initialization — the app then does not
  even start with a broken CSP.
- **`img-src … https://i.ytimg.com`**: YouTube thumbnails
  (`packages/markdown/src/render.ts`, `i.ytimg.com/vi/<id>/hqdefault.jpg`) —
  "thumbnail first, iframe only on click" (Phase 3d).
- **Dev deviation** (`NODE_ENV !== 'production'`): ONLY `'unsafe-eval'` in
  `script-src` (webpack's HMR runtime/React Refresh uses `eval()`/`new
  Function()`) and `ws:` in `connect-src` (HMR WebSocket) — calibrated
  empirically against `next dev` + a Playwright console probe. NO
  `'unsafe-inline'`: with a nonce CSP in the request, Next adds the nonce to all
  of its own inline scripts in dev mode too. The CSP is ACTIVE in dev/E2E
  operation (no bypass) — the full E2E suite runs under the same strictness as
  production, minus these two HMR relaxations.
- **Rewrites remain untouched**: the middleware matcher excludes
  `/api`/`/auth`/`/admin`/`/media` (and `_next/static`/`_next/image`) — the
  rewrites proxy straight through to the API; these responses do NOT carry the
  web CSP but the API's own headers (the global `onSend` hook in
  `apps/api/src/app.ts` and the sandboxed `Content-Security-Policy` of
  `routes/media.ts`, see `apps/api/README.md`).

## End-to-end tests (Playwright)

`e2e/lese-ui.spec.ts` (Phase 1e) covers the four reading flows (login gate →
mock IdP login, page tree → page with ToC/image, ⌘K search, logout gate).
`e2e/editor.spec.ts` (Phase 2c Task 7) covers the editor, serial flows against
the same stack:

1. **Edit cycle** — login → page → "Bearbeiten" (Edit) → type → switch mode to
   Markdown (flushes the save) → the draft API shows the typed text AND
   `lock.mine === true` → back to WYSIWYG → "Entwurf verwerfen" (Discard draft)
   → reading view, draft API then 404.
2. **Slash menu + wikilink autocomplete** — a `[[` selection renders
   `a.wiki-link` and ends up as `[[ziel|Alias]]` in the saved draft; the `/`
   menu inserts a table; Enter in a cell jumps to the next one instead of
   creating a second block in the same field; the `/` menu does NOT appear
   inside a table cell (regression protection for a review finding from
   Task 5).
3. **Media upload** — the toolbar button opens the REAL file dialog
   (`page.waitForEvent('filechooser')`, proves the trigger wiring), the image
   loads via `?ref=draft` and ends up as `![](_media/…)` in the draft.
4. **Mode switch protection** — a page with a raw HTML block starts in Markdown
   mode, the WYSIWYG tab is inactive (with a reason), the findings panel shows
   the finding.
5. **Responsive** — the edit route produces no horizontal scroll at 390×844 (the
   first automated mockup-fidelity assertion in the repo).

For this, `e2e/setup/start-stack.ts` seeds a SECOND Forgejo user (non-admin,
with `write` permission on the wiki repo via the collaborator API, following the
pattern from `apps/api/test/draft-lifecycle.test.ts`) and links that user's
token — NOT the admin token — to the E2E user, so that autosave commits carry
real authorship independent of the repo owner.

`e2e/workflow.spec.ts` (Phase 2d Task 8) covers the workflow from draft to
release — six serial flows against the same stack, on its own pages untouched by
`editor.spec.ts` (`workflow-*`, see `seedRepo` in `start-stack.ts`), so that the
order of the spec files does not matter:

1. **Full release cycle** — user A types a marker into an existing page →
   "Review anfordern" → the review page shows `.chip.review`, the marker as
   `ins.add` in the diff, a consistent rail summary → user B (a second, REAL
   identity) "Freigeben & mergen" with a comment → the reading view shows the
   marker, `.chip.released`, `GET .../draft` → 404, the draft branch is gone
   according to Forgejo REST (proof of cleanup on two levels).
2. **Reading view notices** — after editing again, `.notice.draft` +
   `.chip.working` for author A, after "Review anfordern" `.chip.review` with a review
   link.
3. **Conflict flow** — a direct main commit (raw Forgejo REST API, admin/seed
   token from the stack state file) changes the same source line as an open
   draft, in a different way → `.notice.conflict`, merge button disabled →
   "Entwurf aktualisieren" → "Meine Fassung behalten" → the notice disappears,
   one's own text remains in the diff → release → the reading view contains it.
4. **New page** — "Neue Seite anlegen" in the tree → the editor opens with
   `# <Titel>` → review → release (user B) → the page appears in the page tree
   AND in the reading view.
5. **Responsive** — the review route produces no horizontal scroll at 390×844.
6. **Reset recovery** (added afterwards from the Task 6 review ledger, not a
   brief flow) — a `page.route` network stub makes `POST .../draft/update` fail
   with `502` + `preservedContent` (simulates
   `DraftUpdateContentLostError`) → `ResetRecoveryDialog` shows the rescued
   content → "Inhalt in den Editor übernehmen" restores it in the editor.

**Two real identities:** the mock IdP normally knows only ONE active identity;
since this task, `test/helpers/mock-idp.ts` has a test control endpoint
`POST /test/user`, which `workflow.spec.ts` (its own process, cannot import the
mock IdP instance of `start-stack.ts` directly) uses to switch to the reviewer
identity before the second login — a separate browser context each (its own
session cookie) then keeps the two identities independent of each other. User B
is a REAL second Forgejo collaborator with write permission (`start-stack.ts`,
analogous to the author user) — "Freigeben & mergen" is therefore not a
self-review.

`e2e/diagramme.spec.ts` (Phase 3e Task 6) covers the diagram flows, against its
own seed page "Architektur" (Architecture) (`seedRepo` in `start-stack.ts`, an
already committed `.drawio.svg` next to the page):

1. **Reading view** — the diagram renders as an ordinary `<img>`; outside the
   editor there is neither `.diagram-node` nor `.diagram-edit`.
2. **Editor + draw.io** — the edit button of an existing diagram NodeView is
   clickable in the real `contentEditable` AND opens the dialog, WITHOUT the
   click instead (only) selecting the whole image node via `NodeSelection`
   (**bugfix, found by this test**: the NodeView is an atomic ProseMirror leaf
   without `contentDOM` — a click on the button triggered a `NodeSelection` in
   addition to opening, visible as the `ProseMirror-selectednode` class; fixed
   via `stopEvent: (event) => event.target === button` in the NodeView in
   `ui-extensions.ts`). A protocol stub (`page.route` on the fake origin
   configured via `NEXT_PUBLIC_DRAWIO_URL`, see below) simulates the complete
   init→load→save→export cycle of the real `jgraph/drawio` container —
   including the observation that `save` carries NO `exit` field (the dialog
   closes anyway, see "Diagrams" above). Forgejo REST confirms the new content
   on the draft branch.
3. **Creating a new Excalidraw** — `/` menu → "Excalidraw" → `window.prompt`
   (`page.on('dialog')`) → the REAL `@excalidraw/excalidraw` component loads, a
   rectangle is actually drawn (tool click + mouse drag over the canvas —
   Excalidraw's tool selection is technically an
   `<input type="radio" data-testid="toolbar-rectangle">` inside a `<label>`,
   not a `<button>`, and the visible icon covers the input itself; the test
   therefore clicks the `<label>`) → "Speichern und schließen" → Forgejo REST
   confirms not only that the committed file exists but that it CONTAINS
   `payload-type:application/vnd.excalidraw+json` (proof that the server
   sanitizer preserved the Excalidraw metadata) — and the edit button then loads
   the same file into an Excalidraw canvas again, without a load error banner.
4. **ifAbsent protection** — a second "Excalidraw" slash item with the same name
   on the same page triggers the 409 conflict path: "Eine Datei mit diesem Namen
   existiert bereits.", the dialog stays open.

`start-stack.ts` additionally sets
`NEXT_PUBLIC_DRAWIO_URL=http://127.0.0.1:4599` for the `next dev` process (a
port with no real service — the test intercepts every iframe request to it via
`page.route`). Choice (flow 3): a REALLY drawn rectangle instead of an empty
scene — `exportEmbedScene` does carry the comments that prove the sanitizer's
behavior even for an empty scene, but only a real drawing interaction proves
that toolbar and canvas actually work.

`e2e/resilienz.spec.ts` (Phase 4b Task 5) covers the incident runbook from
`deploy/BETRIEB.md` as automated behavior, against three pages of its own,
untouched by other spec files (`resilienz-1/2/3`):

1. **Offline buffer + catch-up** — a `page.route` stub makes the autosave PUT
   fail like a real connection abort (`route.abort('connectionrefused')`); the
   state machine goes through the backoff up to the `offline` state (status bar
   exactly "Änderungen lokal — Server nicht erreichbar"), the buffer holds the
   typed marker under `f451.offline.<pageId>`. Releasing the route + a second ⌘S
   clears the buffer again, and the server draft contains the marker.
2. **Token revocation, content survives** — change the text WITHOUT saving
   first, then `context.clearCookies()`; the next save hits a 401 → re-login
   redirect WITH `?next=` back to the edit route, the buffer having been written
   before that. After re-login, the mount recovery dialog shows the rescued
   state, "Übernehmen" restores it in the editor, and a regular save afterwards
   persists it and clears the buffer.
3. **Discarding recovery** — a buffer entry prepared via `page.evaluate` BEFORE
   navigation (with the real `branch`/`baseSha` of the current draft) triggers
   the same dialog; "Verwerfen" clears it, and the editor still shows the
   unchanged server state.

The Playwright suite thus comprises 40 tests across seven spec files
(`komfort` 9, `lese-ui` 5, `space-switcher` 4, `editor` 6, `workflow` 7, `diagramme` 5,
`resilienz` 4 — each spec file counts its own `Login` test; `komfort` flow 9
was added with Phase 4a Task 4 — the nonce CSP carries `frame-src` for
draw.io/youtube-nocookie, no violations across flows 1–8, see "Security headers"
above).

```
export DOCKER_HOST='unix:///…/podman-machine-default-api.sock'   # with Podman
export TESTCONTAINERS_RYUK_DISABLED=true                          # with Podman
pnpm --filter @f451/web test:e2e
```

In CI the suite runs on every pull request to `main`, and by hand
(`workflow_dispatch` with `run_e2e`). Tests open pages with `openTab`
(`e2e/setup/open-tab.ts`), which waits until the page reacts to input.

`e2e/setup/start-stack.ts` starts and seeds the stack (test containers, mock
IdP, `next dev`).
