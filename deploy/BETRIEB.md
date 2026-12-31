# Operations

Operations documentation for the f451 deployment: architecture, environment
variables, restore after total loss, failure behaviour and monitoring. Audience:
whoever operates the stack (not: whoever develops it — for that see
`apps/api/README.md` and `apps/web/README.md`). All statements are verified
against the code (grep for `process.env.F451_*` in `apps/api/src/`), not copied
from `.env.example`.

## 1. Architecture overview

Two Docker Compose stacks, separated by lifecycle and criticality (spec §8), and
in production a reverse proxy (Caddy/Traefik) in front of them as the TLS
entry point — the proxy itself is NOT part of these Compose stacks.

1. **`deploy/git/`** — Forgejo (Git infrastructure, source of truth for wiki
   content). One service (`forgejo`), one volume:
   - **`forgejo-data`** — repositories + Forgejo configuration + Forgejo's own
     SQLite database. **The only backup-critical volume** of the whole
     deployment (spec §8). Without a backup of this volume, wiki content is
     irretrievably lost.

2. **`deploy/wiki/`** — the application itself: six services.
   - `web` (Next.js, build-time configuration `API_URL`, see section 2) —
     proxies `/api`, `/auth`, `/admin`, `/media` internally to `api`, `/drawio`
     to the `drawio` container (draw.io embed same-origin, see section 2)
     and `/mcp` to the `mcp` container (section 8).
   - `api` (Fastify) — indexing, read/write API, webhooks, admin endpoints,
     drift job, session sweeper.
   - `postgres` — index (page content/search vector/edges), sessions,
     provider tokens (encrypted), locks. Volume **`pg-data`**.
   - `drawio` (self-hosted draw.io, phase 3e) — no persistent volume, purely
     stateless.
   - `mcp` (MCP server for AI agents, section 8) — stateless, no volume,
     **no published port**; reachable only through `web` under `/mcp`.
   - `convert` (Office import/export) — stateless, no volume, **no published
     port**; reachable only from `api`.

   **`pg-data` is NOT backup-critical in the same sense as `forgejo-data`:**
   the complete page content (text, HTML, search vector, edges) is purely
   derived from the Git repository and is rebuilt from Forgejo by
   `POST /admin/reindex` or the drift job (section 3). Losing `pg-data` means
   ONLY: all sessions are gone (users have to sign in again — according to
   `auth/sessions.ts`, sessions are explicitly "flüchtige Betriebsdaten"
   (volatile operational data)), all open locks are gone (not critical,
   TTL-based), and the index is empty until a reindex runs. A backup of
   `pg-data` still makes sense (it saves the reindex time, and the encrypted
   provider tokens of the "Forgejo/GitHub verbinden" (connect Forgejo/GitHub)
   account link would otherwise have to be linked again), but it is NOT the only
   source of anything.

   **Bookmarks and recently opened pages** (`bookmarks`, `recent_pages`,
   migration 0016) also live only here. Losing `pg-data` loses them; there is
   no export, users set their bookmarks again.

   **`user_settings` is the other exception** (migration 0013, personal themes):
   a user has no Git repository, so this table is the only copy of their
   personal theme. Losing `pg-data` loses every personal theme, like the
   sessions. The backup is the user's own export,
   `GET /api/me/theme?format=yaml` (the settings page's download button); the
   same file goes back in with `PUT /api/me/theme` (`Content-Type:
   application/yaml`).

## 2. Environment reference

Complete, verified against `apps/api/src/server.ts` (+ `spaces/config.ts`, to
which values are passed on) — every place in the code that reads an `F451_*`
variable has a row below. On the web side there is exactly ONE `NEXT_PUBLIC_*`
variable (grep over `apps/web/{src,middleware.ts,lib}`).

### API (`deploy/wiki/docker-compose.yml`, service `api`)

| Variable | Required | Default | Effect |
|---|---|---|---|
| `DATABASE_URL` | yes (set directly in the Compose file, no allow-list entry needed) | — | Postgres connection. Without it: `/readyz` → 503, webhook/admin/read/write routes are not registered at all (minimal mode). |
| `F451_SPACES` | no | — (minimal mode) | JSON array of configured spaces. If it is missing, only `/healthz`/`/readyz` run. |
| `F451_FORGEJO_URL` | yes, if a space uses `provider:"forgejo"` OR `F451_FORGEJO_OAUTH_CLIENT_ID` is set | — | Base URL of the Forgejo instance (without `/api/v1`). ONE source for the service account registry, the write permission probe AND the user provider factory. |
| `F451_FORGEJO_TOKEN` | yes, if a space uses `provider:"forgejo"` | — | Service account token (the indexer never reads/writes as a user). |
| `F451_GITHUB_TOKEN` | yes, if a space uses `provider:"github"` | — | Service account token for the GitHub API. |
| `F451_WEBHOOK_SECRET_FORGEJO` | no, but without it EVERY Forgejo webhook signature check fails (401) | — | HMAC secret, must match the secret stored in the Forgejo repository. |
| `F451_WEBHOOK_SECRET_GITHUB` | no, likewise | — | HMAC secret for GitHub webhooks. |
| `F451_ADMIN_TOKEN` | no, but without it `POST /admin/reindex` AND `GET /admin/status` are disabled fail-closed (503) | — | Bearer token for both admin endpoints (the same gate). Practically mandatory in production (the restore procedure in section 3 needs it). |
| `F451_GLOBAL_TEMPLATES` | no | — | JSON object `{"provider","owner","repo"}` — additional provider-wide template repository. |
| `F451_INSTANCE_CONFIG` | no | — (no instance theme, the built-in default applies) | JSON object `{"provider","owner","repo"}` — instance repo holding `_meta/theme.yaml`; may name the same repo as `F451_GLOBAL_TEMPLATES`. Its provider must also be used by a space in `F451_SPACES` (service-account registry). |
| `F451_OIDC_ISSUER` | no | — (auth disabled, unless `F451_GITHUB_LOGIN=1` is set) | Set = auth active (`/api/*`, `/admin/*`, `/media/*` require a session). **Without it AND without `F451_GITHUB_LOGIN=1`, the whole API is unprotected** — practically mandatory in production (at least one of the two). |
| `F451_TOKEN_KEY` | yes, if `F451_OIDC_ISSUER` OR `F451_GITHUB_LOGIN=1` is set (otherwise fail-fast at startup) | — | 32 bytes base64 (`openssl rand -base64 32`), AES-256-GCM key for provider tokens. |
| `F451_OIDC_CLIENT_ID` | yes, if `F451_OIDC_ISSUER` is set | — | Entra app registration, client ID. |
| `F451_OIDC_CLIENT_SECRET` | yes, if `F451_OIDC_ISSUER` is set | — | Entra app registration, client secret. |
| `F451_OIDC_REDIRECT_URL` | yes, if `F451_OIDC_ISSUER` is set | — | `https://<api-host>/auth/callback`, exactly as registered in Entra. |
| `F451_OIDC_PROVIDER_NAME` | no | — | Name on the sign-in button (`Sign in with <name>`), e.g. `Microsoft Entra`, `Forgejo`. Unset → neutral `Sign in`. |
| `F451_SIGNIN_NOTE` | no | — | Plain-text note under the sign-in buttons (e.g. demo credentials); `\n` becomes a line break. |
| `F451_INSECURE_COOKIES` | no | `0` (off) | `1` disables `secure` on session/transaction cookies. **Local HTTP development only — do NOT set in production.** |
| `F451_COOKIE_PREFIX` | no | `f451` | Prefix of the auth cookie names (`<prefix>_session`, `_oidc_tx`, `_connect_tx`). Set a different value per instance when two stacks run on the same host — browsers do not separate cookies by port. |
| `F451_OIDC_ALLOW_INSECURE` | no | value of `F451_INSECURE_COOKIES` | `1` allows an http issuer in OIDC discovery, independently of the cookie mode. **Do NOT set in production** (Entra only speaks HTTPS anyway). |
| `F451_FORGEJO_OAUTH_CLIENT_ID` / `_SECRET` | no (pair) | — (linking disabled) | Enables "Forgejo verbinden" (connect Forgejo). Additionally needs `F451_FORGEJO_URL`. |
| `F451_GITHUB_OAUTH_CLIENT_ID` / `_SECRET` | no (pair) | — (linking disabled) | Enables "GitHub verbinden" (connect GitHub). With `F451_GITHUB_LOGIN=1` the same app doubles as the sign-in app — the authorization callback URL must then allow `https://<api-host>/auth/` (covers both `/auth/github/callback` and `/auth/connect/github/callback`). |
| `F451_GITHUB_LOGIN` | no | `0` (off) | `1` enables "Sign in with GitHub" (#8) — additionally needs `F451_GITHUB_OAUTH_CLIENT_ID`/`_SECRET` (fail-fast if only `F451_GITHUB_LOGIN=1` is set) and `F451_TOKEN_KEY`, even WITHOUT `F451_OIDC_ISSUER` (GitHub-only instances). The signed-in account is immediately adopted as the GitHub link — no separate "GitHub verbinden" (connect GitHub) step needed. |
| `F451_MAX_UPLOAD_MB` | no | `10` | Size limit (MiB) for media uploads into drafts. |
| `F451_IMPORT_BOOKSTACK_URLS` | no | — (feature off) | Comma-separated base URLs of the BookStack instances the API may contact for import/export from the web UI (operator allow-list; anything else is rejected with 400). Empty or unset keeps the feature off and hides the sidebar entry. See `docs/import-export.md`. |
| `F451_IMPORT_MAX_UPLOAD_MB` | no | `200` | Size limit (MiB) for the ZIP upload of the file import (Markdown folder, Obsidian vault) in the web UI; larger files answer 413. No allow-list is needed: the upload fetches no remote address. See `docs/import-export.md`. |
| `F451_CONVERT_URL` | no | — (Office import off) | Base URL of the convert service (e.g. `http://convert:8080`, internal network only). Set → the file import offers "Office files" (Word, PowerPoint, Excel); unset or empty → the format is hidden and `format=office` answers 400. The `convert` service itself reads `CONVERT_QUEUE`, `CONVERT_TIMEOUT_S`, `CONVERT_MAX_TIMEOUT_S` and `CONVERT_MAX_MB` — see "Convert service" below. |
| `F451_RATE_LIMIT_AUTH_MAX` | no | `10` | Requests/minute PER auth route and client IP (6 routes, each with its OWN counter — no overall budget). |
| `F451_RATE_LIMIT_SEARCH_MAX` | no | `60` | Requests/minute for `GET /api/search` per client IP; calls with an API token are counted per user. |
| `F451_RATE_LIMIT_API_TOKEN_MAX` | no | `300` | Requests/minute for all calls with an API token (`/api`, `/media`), per user across all of their tokens. Exceeding it → 429 with `Retry-After`. |
| `F451_RATE_LIMIT_MCP_MAX` | no | `300` | Read by the `mcp` service: requests per minute and client IP to `/mcp`, with or without a valid token (429 with `Retry-After`). The client IP comes from `F451_TRUST_PROXY`, which `mcp` reads as well; agents behind one shared address share the counter. |
| `F451_TRUST_PROXY` | no, but see the warning below | — (no proxy trusted) | Number of trusted reverse proxy hops for `X-Forwarded-For` (a number `n`) or `true` (ONLY for exotic setups, see below). Controls which IP counts as the client IP for the rate limits. |
| `F451_PUBLIC_BASE_URL` | in production: yes | — (Host header fallback) | Public base URL (scheme+host, without path) — basis of the OAuth `redirect_uri` AND the "own origin" of the CSRF origin check. **A misconfiguration blocks ALL mutating browser requests with 403.** |

**`F451_TRUST_PROXY` — the hop count depends on the REAL proxy chain, not on the
Compose deployment alone:** this Compose deployment does not terminate TLS
itself — an external reverse proxy (Caddy/Traefik) passes requests on to `web`,
and `web` in turn proxies `/api`/`/auth`/`/admin`/`/media` internally to `api`
(Next.js rewrite). There are therefore two possible chains:
- **Caddy → `api` directly** (if the external proxy forwards the API paths to
  `api:3001` WITHOUT the detour through `web`): **1** hop.
- **Caddy → `web` → `api`** (Next.js proxies internally, this is the default
  case with this stack): the correct value is **1** IF the internal
  `web`→`api` proxy step passes `X-Forwarded-For` through unchanged from the
  external proxy (Next.js usually does this for simple rewrites), or **2** IF
  `web` itself appends its own `X-Forwarded-For` header (then the external AND
  the internal hop count separately). **Verify manually before going into
  production:** send a request with a forged `X-Forwarded-For` header through
  the complete chain and check whether `req.ip` in the logs shows the REAL
  client IP (correct hop count) or the forged one (hop count too high — rate
  limits can be bypassed) or always the same proxy IP (hop count too low — rate
  limits hit all users together).

### Convert service (`deploy/wiki/docker-compose.yml`, service `convert`)

LibreOffice headless behind a small HTTP wrapper (`apps/convert`); it turns Word,
PowerPoint and Excel files into HTML for the Office import (#88). It sits on its
own internal network `convert` that only `api` joins: no egress, no published
port. The API finds it through `F451_CONVERT_URL` (compose default
`http://convert:8080`; set the variable empty to switch the Office import off).
Memory is capped at 1 GB (`mem_limit: 1g`); conversions run one at a time.

| Variable | Default | Meaning |
|---|---|---|
| `CONVERT_QUEUE` | `20` | Requests that may wait; more are rejected. |
| `CONVERT_TIMEOUT_S` | `60` | Time limit of one conversion (also ends a hung LibreOffice, e.g. a password prompt). |
| `CONVERT_MAX_TIMEOUT_S` | `600` | Upper bound for the `timeout` a caller may ask for. |
| `CONVERT_MAX_MB` | `200` | Request body limit; larger files answer 413. |

### Web (`deploy/wiki/docker-compose.yml`, service `web`, runtime)

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `F451_IMPRINT_URL`, `F451_PRIVACY_URL` | no (in practice yes for public instances in Germany) | — | Links to the legal notice and privacy policy, shown next to the attribution notice on every page including sign-in. |
| `F451_CUSTOM_STYLESHEET` | no | — | Same-origin path of an extra stylesheet loaded after f451's own CSS (base colour/font tokens, self-hosted `@font-face`). Serve it from the reverse proxy; example `deploy/demo/theme/`. |

**Operator stylesheet vs. theme stylesheet.** `F451_CUSTOM_STYLESHEET` is the
operator's file: a path on your own host, delivered by the reverse proxy,
changed by redeploying. The *theme stylesheet* is `_meta/theme.css` (plus
`_meta/fonts/*.woff2`) in the instance repository and in each space repository:
it lives in Git, is served by the api under `/api/theme/stylesheet` and
`/api/spaces/:space/theme/stylesheet`, is checked (no `@import`, restricted
`url()`, at most 256 KB) and changes with a push or an upload on the settings
page. Both can be used at once. The page loads the operator file first, then
the instance's, then the space's, so the repository files win. If a theme
stylesheet breaks the settings page, open it with `?ohne-stylesheet`. Details:
Admin Guide, page *Theming*.

### Web (`deploy/wiki/docker-compose.yml`, service `web`, BUILD time)

| Variable | Required | Default | Effect |
|---|---|---|---|
| `API_URL` | no (not `F451_`/`NEXT_PUBLIC_`, listed here for completeness) | `http://api:3001` | Target of the Next standalone build for server-side API calls. Baked in at BUILD time — changing it at runtime has no effect. |
| `DRAWIO_INTERNAL_URL` | no | `http://drawio:8080` | Internal Docker network name of the `drawio` container, to which the Next rewrite `/drawio/:path*` proxies (`apps/web/next.config.ts`). Like `API_URL`, baked into the rewrite rules at BUILD time (and mirrored as a runtime env). As with `API_URL`, this is the INTERNAL name, because the Next server (not the browser) opens the connection. |
| `NEXT_PUBLIC_DRAWIO_URL` | no | *(empty → relative proxy path `/drawio`)* | **Default case: do NOT set.** Then `drawioBaseUrl()` returns the RELATIVE URL `/drawio` and the draw.io embed loads SAME-ORIGIN through the `/drawio` rewrite (above) — this works through ANY deployment URL without a rebuild and without a host IP, and the CSP gets by with `frame-src 'self'`. **Only set it** to bypass the proxy and run the editor against an ABSOLUTE draw.io origin (e.g. `https://embed.diagrams.net` or an external instance). In that case: it is BUILD-time configuration (baked into the client bundle); the value must be the draw.io address reachable by the BROWSER (NOT `localhost` if the browser runs on a different machine than the Docker host); it also goes into the `frame-src` CSP (`apps/web/middleware.ts`) and must stay consistent with `drawioBaseUrl()` — changing it later without a rebuild keeps the old URL in the bundle AND the CSP. |

## 3. Restore procedure

After total loss (spec §8): the index is purely derived from Forgejo, ONLY
`forgejo-data` has to be restored from a backup.

1. **Stop both stacks** (if still running):
   ```bash
   docker compose -f deploy/wiki/docker-compose.yml down
   docker compose -f deploy/git/docker-compose.yml down
   ```
2. **Restore `forgejo-data` from the backup** — restore the volume content 1:1
   (the backup tool and storage location are deliberately not prescribed here —
   spec §8 only requires that THIS volume is backed up, not HOW). Example with a
   tar backup:
   ```bash
   docker volume create git_forgejo-data
   docker run --rm -v git_forgejo-data:/data -v /path/to/backup:/backup \
     alpine sh -c "cd /data && tar xzf /backup/forgejo-data.tar.gz"
   ```
3. **Start the Git stack and wait until Forgejo is healthy:**
   ```bash
   docker compose -f deploy/git/docker-compose.yml up -d
   docker compose -f deploy/git/docker-compose.yml ps   # forgejo: healthy
   ```
4. **Start the wiki stack** (Postgres starts empty — no problem, see section 1;
   `server.ts` does NOT migrate automatically at startup, so migrate explicitly
   first — for this the production image contains the compiled migration runner
   `dist/db/migrate-cli.js`, not the `pnpm db:migrate` script from development,
   which depends on `tsx` [dev dependency, not in the image]):
   ```bash
   docker compose -f deploy/wiki/docker-compose.yml up -d postgres
   docker compose -f deploy/wiki/docker-compose.yml run --rm api node dist/db/migrate-cli.js
   docker compose -f deploy/wiki/docker-compose.yml up -d
   docker compose -f deploy/wiki/docker-compose.yml ps   # api/web: healthy
   ```
   **This migration run is not just a restore step** — it has to be run after
   EVERY update of the `api` image (before the new containers take over the
   traffic), because it applies all not yet applied migrations in one go.
   Currently relevant among others: `0005` (`pages.last_author`, metadata
   feature "last changed by") and `0006` (`pages.order_key`, tree reordering) —
   both are covered by exactly this command, no separate action needed.
5. **One-time ID backfill after this update** — see section 3a. This step is
   NOT part of the actual restore procedure (it belongs to the rollout of the
   "stable page id" feature, not to the data loss), but after a restore to a
   state from BEFORE this feature it has to be done once, just as with any other
   deployment of this update.
6. **Trigger a full reindex of all spaces** — after the restart the index is
   empty (fresh database), and `GET /api/pages/...` returns 404 until then. The
   drift job does catch this up automatically within 5 minutes (section 4b),
   but after a restore you should NOT wait:
   ```bash
   curl -X POST https://<api-host>/admin/reindex \
     -H "Authorization: Bearer $F451_ADMIN_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{}'
   ```
   **With OIDC active, this plain `curl` gets a 401:** `/admin/*` then needs a
   signed-in session in addition to the token. Sign in to the wiki first and
   send the request from the browser, as described in section 3a.

   `$F451_ADMIN_TOKEN` is the value from `.env` (section 2) — without a correct
   bearer token the endpoint answers 401 (wrong token) or 503 (token not
   configured at all, fail-closed). The response is a partial report per space
   (`[{space, report}|{space, error}]`, see `apps/api/README.md`, section
   "Reindexierung" (reindexing)) — `200` if at least one space succeeded, `502`
   only if ALL requested spaces fail (then check `GET /admin/status` AND the API
   logs, section 5).
7. **Verify:** `GET /api/spaces` returns the configured spaces, a known page is
   readable through `GET /api/pages/:id`, `GET /admin/status` shows
   `counters.indexerErrors: 0` for the reindex that just ran (> 0 means: at
   least one file could not be read — provider/network problem, reindex again).
   Also check: `report.idConflicts` of every space should be empty (issue #7) —
   an entry `{id, path, ownerSpace}` means that this page carries the same `id`
   in its frontmatter as a page that already belongs to ANOTHER space; ids are
   meant to be instance-wide (not just per space), so page `id`s from different
   spaces must never overlap. The indexer does NOT take over a page that
   collides like this (the space indexed first stays the owner,
   `pagesWithErrors` counts the conflict too) — only the later page is affected,
   it is missing from the index until the `id` in the frontmatter is corrected
   by hand (there is no automatic repair path, because it cannot be decided
   which of the two pages should keep the "right" id).

Sessions/provider links are NOT part of this procedure (section 1) — after
losing `pg-data`, users sign in again once and, if needed, link their
Forgejo/GitHub account again.

## 3a. One-time ID backfill (mandatory step after this update)

Phase 3.1 ("stable page id") gives every page an immutable frontmatter `id`
(format `p-<10-character base36>`) — a prerequisite for moving/renaming
(phase 3.2) not tearing off running drafts/locks and for old URLs being
redirected to the new one. Existing pages that were written before this update
do NOT yet have an `id` in their frontmatter — that is what the backfill is for.

**When:** ONCE after rolling out this update (like a data migration, not
recurring) — after the new wiki stack is running (see section 3, step 4/5). Per
space individually or for all spaces in one go.

**How:**
```bash
curl -X POST https://<api-host>/admin/backfill-ids \
  -H "Authorization: Bearer $F451_ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{}'                          # all spaces
# or ONE specific space:
curl -X POST https://<api-host>/admin/backfill-ids \
  -H "Authorization: Bearer $F451_ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"space":"<space-id>"}'
```
Needs the admin token (`F451_ADMIN_TOKEN`) AND — like `POST /admin/reindex` — a
signed-in session (the same known behaviour, see issue #24: with OIDC active,
`/admin/*` requires a session in addition to the bearer token,
`apps/api/test/admin-session-gate.test.ts`). A bearer-only call without a
session (e.g. plain `curl` from outside the browser) therefore reproducibly gets
`401` — make the call in the context of a signed-in admin (e.g. with a fetch in
the browser DevTools using the existing session cookie), not with plain
curl/bearer.

**Properties:**
- **Idempotent** — safe to run several times. Pages that already have an `id`
  are never touched again (the response only counts them under `alreadyHadId`).
- Pages with an open draft branch or an active lock are skipped (response:
  `skipped`) and are caught up automatically on the NEXT run as soon as the
  draft/lock is gone — no manual rework needed.
- After the backfill, page URLs switch to the stable format
  `/wiki/<space>/p-<id>`; old, path-based URLs are automatically redirected
  there (no broken links/bookmarks).

## 3b. One-time reindex after this update (issue #9, alert/YouTube labels)

Since this update, callout titles (Hinweis/Tipp/Wichtig/Warnung/Achtung (Note,
Tip, Important, Warning, Caution)) and the YouTube play label are NO longer
rendered as fixed German text into the stored HTML (`pages` table) — they now
follow the UI language (de/en switch) and are only added via CSS at display time
(see `packages/markdown/src/alerts.ts`, `render.ts`,
`apps/web/app/layout.tsx`). Pages that were last indexed BEFORE this update
still carry the old German text as a real text node in the stored HTML — a CSS
`:empty` condition reliably prevents a DUPLICATE display (old HTML still shows
exactly ONE title, just always the German one regardless of the selected UI
language). Only a one-time `POST /admin/reindex` (command as in section 3,
step 6) re-renders these pages with the new, language-neutral HTML — after that
their callout/YouTube titles follow the UI language too.

## 4. Incident runbook

Three scenarios from spec §9 ("reading must never fail, writing must never
silently lose data"). This is DOCUMENTATION of the expected behaviour with
manual check steps — since phase 4b task 5 (spec §11 acceptance), each of the
three scenarios is also covered by automated tests (see the reference in each
section below); the manual steps remain as an operations reference for on-site
diagnosis.

### (a) Forgejo stopped / unreachable

**Expected behaviour (spec §9):** reading continues entirely from the index +
rendered HTML — the API does NOT need Forgejo for `GET` read endpoints (page
content, search, graph and broken links come exclusively from Postgres). The
editor shows an error state as soon as a write operation (opening/saving a
draft, lock) actually needs the provider (4b: autosave buffer in
`localStorage`, not yet part of this task). Workflow actions (request review,
release & merge, direct provider access) answer with `502` — no silent failure.

**Manual check steps:**
1. `docker compose -f deploy/git/docker-compose.yml stop forgejo`
2. Call `GET /api/spaces/:space/tree` and `GET /api/pages/:id` for an already
   indexed page → still `200` with the last indexed state.
3. In the web UI, open a page for editing (`POST /api/pages/:id/draft` — the
   autosave afterwards uses `PUT`) → error, because the provider is needed for
   creating/writing the branch (the provider error is passed through as `502`).
4. `docker compose -f deploy/git/docker-compose.yml start forgejo` — reading
   was never interrupted in the meantime, writing works again immediately.

**Covered by automated tests in** `apps/api/test/provider-down.test.ts`
(`GET /api/spaces/:space/tree` and `GET /api/pages/:id` stay `200` during a
total provider outage, `POST /api/pages/:id/draft` returns `502
{status,reason}`) and `apps/web/e2e/resilienz.spec.ts` flow 1 (offline buffer +
catch-up in the editor, byte-exact status bar).

### (b) Webhooks dropped (e.g. network problem between Forgejo and the API)

**Expected behaviour (spec §9):** the HEAD drift reconciliation job
(`checkDrift`, every 5 minutes, `apps/api/src/server.ts`) compares, per space,
the current `main` HEAD SHA with the one last fully indexed
(`spaces.indexedHeadSha`) and automatically triggers a full reindex if they
differ — a missed webhook heals by itself within 5 minutes, without manual
intervention.

**Observable through:**
- Log line when drift is detected (Pino JSON, `msg` contains the space —
  `checkDrift` itself does not log directly, but the resulting reindex runs
  through the same path as `POST /admin/reindex`; a FAILED drift reconciliation
  of a space logs explicitly: `drift: HEAD-Abgleich für Space
  "<id>" fehlgeschlagen` (drift: HEAD reconciliation for space failed), level
  `warn`).
- `GET /admin/status` — `counters.driftErrors` increases with every failed
  reconciliation of ONE space (provider unreachable or similar);
  `counters.indexerErrors` increases if a reindex triggered by the drift job
  had to skip individual files because of an IO error.

**Manual check steps:**
1. Change a page directly in Forgejo WITHOUT the API receiving a webhook for it
   (e.g. configure `F451_WEBHOOK_SECRET_FORGEJO` wrongly for the test, so that
   the HMAC check fails and the change is never processed).
2. `GET /api/pages/:id` at first still shows the old state.
3. Wait up to 5 minutes (or — for testing only — trigger `POST /admin/reindex`
   manually, which is the "manual hammer" for the same effect).
4. `GET /api/pages/:id` shows the new state; `GET /admin/status` shows the
   counter values BEFORE and AFTER the test for comparison.

**Covered by automated tests in** `apps/api/test/drift.test.ts` (scenario
"Drift erkannt" (drift detected): a commit lands DIRECTLY through the provider,
without a webhook — `indexedHeadSha` demonstrably stays at the old state until
the next `checkDrift` run and is only brought up to date by the healing).

### (c) Token revoked / session deleted

**Expected behaviour (spec §9):** a revoked Entra token (offboarding) takes
effect immediately on NEW logins, and on existing sessions within the token TTL
(~1 h). An invalid/expired session leads to a clean request to sign in again
(`401`, header `WWW-Authenticate: session`) — the editor content survives the
re-login (4b: `localStorage` persistence, not yet part of this task). Expired
sessions are additionally cleaned up on the server every hour
(`deleteExpiredSessions` sweeper, phase 4a task 3 M3,
`apps/api/src/server.ts`) — the set of `sessions` does not grow without bound.

**Manual check steps:**
1. While signed in, call a protected route (`GET /api/me`) → `200`.
2. Delete the session row directly in Postgres (simulates expiry/revocation):
   ```sql
   delete from sessions where user_id = '<user-id>';
   ```
3. Call the same route again → `401`, `WWW-Authenticate: session` set (no
   `500`, no error message with implementation details).
4. In the web UI: the application redirects to the login instead of showing a
   broken page.

**Covered by automated tests in** `apps/web/e2e/resilienz.spec.ts` flow 2
(session cookie deleted → redirect with `?next=`, content survives in the
`localStorage` buffer, re-login → mount recovery dialog → "Übernehmen" (apply)
→ save persists) and flow 3 (recovery "Verwerfen" (discard) — the server state
remains authoritative).

## 5. Monitoring

- **`GET /healthz`** — `200 {status:"ok"}`, always (no database access). The
  process is running.
- **`GET /readyz`** — `200 {status:"ok"}` if `SELECT 1` against Postgres
  succeeds; otherwise `503 {status:"unavailable",reason:"..."}`. For
  orchestration readiness probes (in the Compose deployment, the
  `healthcheck:` definition of the `api` service).
- **`GET /admin/status`** (task 5, operations) — the same admin gate as `POST
  /admin/reindex` (bearer token `F451_ADMIN_TOKEN`; without a token 503, wrong
  token 401). Response:
  ```json
  { "counters": { "webhookErrors": 0, "indexerErrors": 0, "driftErrors": 0, "since": "2026-…T…Z" }, "uptime": 12345 }
  ```
  - `counters.webhookErrors` — real error paths while processing a webhook
    (asynchronous indexing after a push, post-merge cleanup after a natively
    merged review PR). NOT counted: ignored/expected 202 responses (unknown
    repository, no `main` branch, broken JSON, PR not merged) — these are not
    errors but expected states.
  - `counters.indexerErrors` — files that had to be skipped while reading
    because of a transient IO/network error (`readPageFileSafe`,
    `apps/api/src/indexer/index-space.ts`); counts full reindex
    (`POST /admin/reindex`), incremental webhook indexing AND the drift job
    together, because all three share this function.
  - `counters.driftErrors` — a space HEAD reconciliation in the drift job
    failed completely (e.g. provider unreachable), NOT merely "no drift
    detected".
  - `since` — timestamp from which counting started. The counters are
    **deliberately in-memory**: a process restart (deploy, crash, manual
    restart) resets all three to 0. Sufficient for an operational signal of "is
    something going wrong right now?", NOT suitable as a historical audit log —
    according to spec §11, a Prometheus export is a later expansion stage,
    deliberately not built here.
- **Log format** — structured Pino JSON on stdout (`level`, `time`, `pid`,
  `hostname`, `reqId` per request, `msg`, plus context fields such as `err`).
  **Redaction** (`apps/api/src/app.ts`, `buildApp`): the paths
  `req.headers.authorization`, `req.headers.cookie` and
  `req.headers["x-hub-signature-256"]` are replaced with `"[Redacted]"` in
  EVERY log line should they ever appear — defence in depth, because Fastify's
  built-in request serializer never logs headers anyway (the automatic
  "incoming request"/"request completed" lines contain only
  `method`/`url`/`host`/`remoteAddress`/`remotePort`, never `headers`). The
  redaction also applies to any future or manual log call that sends headers in
  a non-standard way.

## 6. Local operation WITHOUT Entra (development)

Auth is "OIDC, configurable" (spec §7) — for local development, the **bundled
Forgejo serves as the OIDC login provider** (instead of Azure Entra). Forgejo
comes with a built-in OIDC provider (`/.well-known/openid-configuration`), so no
cloud IdP is needed. There is **no user management of its own** — the accounts
live in Forgejo.

> **For development only.** This mode sets `F451_INSECURE_COOKIES=1` and
> `F451_OIDC_ALLOW_INSECURE=1` (HTTP). NEVER in production — there Entra is the
> IdP (section 2).

### Setup (one script)

    # 1. Start the Forgejo dev instance
    docker compose -f deploy/git/docker-compose.yml up -d

    # 2. Register the OAuth2 app, seed the demo space "betrieb", write deploy/wiki/.env
    ./scripts/dev-local-setup.sh

The script is idempotent: it creates (if necessary) the admin account
`wiki-admin`/`admin1234`, the org `dev-docs`, the OAuth2 app `f451-wiki-dev`
and the demo repository `dev-docs/betrieb` (pages `index`, `onboarding`,
`richtlinien` + diagram) and writes a ready-to-use `deploy/wiki/.env`. An
existing client secret is reused (no rotation that would disconnect a running
API).

### Start the host dev flow (recommended — no split horizon)

Browser and API both see `localhost:3300`, so the OIDC login works without any
further tricks:

    set -a; source deploy/wiki/.env; set +a
    export DATABASE_URL=postgres://…            # your own Postgres instance
    pnpm --filter @f451/api db:migrate
    # Terminal A:
    PORT=3001 pnpm --filter @f451/api dev
    # Terminal B:
    API_URL=http://127.0.0.1:3001 pnpm --filter @f451/web dev

Then `http://localhost:3000` → **Anmelden** (Sign in) → Forgejo login
(`wiki-admin`/`admin1234`). To make the space **readable**, run "Forgejo
verbinden" (connect Forgejo) once (second OAuth flow) — read permissions are
inherited from the actual repository access (spec §7).

Reproducible end-to-end login smoke test (real browser):

    # from apps/web (playwright is resolved there); F451_ADMIN_TOKEN from .env
    (cd apps/web && node ../../scripts/dev-local-smoke.mjs)

### Container route (`compose up`)

If everything runs in containers, the OIDC issuer must be reachable under the
same URL for both the browser **and** the API. `localhost` does not satisfy this
(inside the API container, `localhost` points to the container itself).
Solution: make `host.docker.internal` resolvable on both sides —

    echo '127.0.0.1 host.docker.internal' | sudo tee -a /etc/hosts

— and in `deploy/wiki/.env` change `F451_OIDC_ISSUER`,
`F451_OIDC_REDIRECT_URL`, `F451_PUBLIC_BASE_URL` as well as Forgejo's
`ROOT_URL` to `http://host.docker.internal:3300`/`:8080`. The host dev flow
above is more robust without this change and is therefore recommended for
development.

## 7. Deployment E2E gate

All other tests (vitest, Playwright against `next dev`, Testcontainers) NEVER
run against the **built production Docker images** and NEVER cover the
**complete user journey including editing/saving**. That is why a whole class of
deployment/runtime errors (see
`docs/superpowers/HANDOFF-2026-07-16-deployment-e2e.md`) only showed up when
actually trying things out in the delivered stack. The deployment E2E gate
(`scripts/deploy-e2e.mjs`) closes exactly this gap: a real Chromium
(Playwright) drives the full journey against the running, BUILT stack —

login → "Forgejo verbinden" (connect Forgejo) → view → edit → type → autosave
(server evidence: draft branch+commit on Forgejo) → mode switch
(WYSIWYG↔Markdown) → request review (server evidence: open PR) → review diff →
release & merge → merge visible (server evidence: marker in the `main` commit).

Each of the 11 steps has both a DOM check and, where applicable, an independent
server check through the Forgejo REST API (no `page.evaluate(fetch(...))` as a
substitute for a real click/keyboard input). A break in ANY step ends the run
with exit code ≠0 and writes a screenshot, DOM dump and console/network
recording to `e2e-artifacts/` (gitignored) — **exit≠0 is the definition of a
"break"**, and a green run without these artifacts means "the complete journey
worked in the real deployment".

### Self-resetting (idempotent)

Every run types a fresh marker, unique per run, into the seed page
(`path:betrieb/index.md`) and merges it into `main` through review→release —
without cleanup, the markers would accumulate in the H1 over several runs.
Therefore a `resetState()` phase at the START of every run (before the login
step, pure Forgejo API — no browser action) restores the deterministic initial
state: close all open PRs in `dev-docs/betrieb`, delete all `draft/*` branches,
and — if it differs — reset `index.md` on `main` to exactly
`scripts/seed/index.md` (including the `> [!NOTE]` alert block that guards
against the editor crash regression from issue #22). The same call also runs as
a best-effort teardown at the end of every run, so that the state is already
clean between two runs. An admin reindex (`POST /admin/reindex`) is attempted
too, but is NOT strictly enforced: in every deployment with active OIDC,
`/admin/*` requires a session in addition to the bearer token (by design, see
`apps/api/test/admin-session-gate.test.ts`) — a bearer-only call before the
login therefore reproducibly gets 401. This is harmless: according to
`apps/api/src/drafts/lifecycle.ts`, drafts are always read directly from the Git
provider, never from the Postgres index; only the reading view (not checked by
the gate) stays cosmetically outdated until the next periodic drift
reconciliation (section 4b).

### Running it

Prerequisite: the target stack is already running (`docker compose ... up -d`,
section 6 or the production equivalent) — the gate itself starts NOTHING.

    pnpm e2e:deploy
    # equivalent to: node scripts/deploy-e2e.mjs
    # Target URLs can be overridden via env: WEB_BASE, FORGEJO_BASE, FORGEJO_USER/_PASS
    # FORGEJO_TOKEN falls back automatically to deploy/wiki/.env#F451_FORGEJO_TOKEN.

For the complete from-scratch run (Forgejo stack + `dev-local-setup.sh` + wiki
stack rebuild including database migration + gate) in one command:

    pnpm e2e:deploy:full
    # equivalent to: bash scripts/deploy-e2e-full.sh
    # WEB_BASE/FORGEJO_URL can be overridden via env (default: the LAN instance
    # documented in the HANDOFF) — deploy/wiki/.env stays machine-specific
    # and is rewritten idempotently by dev-local-setup.sh.

The image rebuild in `e2e:deploy:full` takes several minutes, depending on the
machine — for a quick gate run against an already running stack,
`pnpm e2e:deploy` is enough.

### Discovery E2E (supplementary)

`scripts/discovery-e2e.mjs` checks — unlike the linear happy path above — the
WHOLE app from the user's point of view in 24 areas: all pages + wikilinks +
images/diagrams, search, graph, link report, theme toggle, connections
(including disconnect/reconnect), the complete editor (toolbar, all 5 alert
types, table, code block, quote, horizontal rule, creating a new draw.io diagram
AND an existing diagram, Excalidraw, wikilink autocomplete, mode switch
WYSIWYG↔Markdown, findings panel, image upload), creating a new page, review
"request changes" and logout/re-login.

Each of the 24 areas runs **continue-on-error** in its own try/catch: a break is
collected as a finding (including screenshot, DOM dump, console/network
recording in `e2e-artifacts/discovery/`), and the run continues immediately with
the NEXT area — the goal is to find ALL breaks in ONE run, not just the first.

    pnpm run e2e:discovery
    # equivalent to: node scripts/discovery-e2e.mjs
    # Same prerequisite as above: the target stack is already running.
    # Exit code ≠0 as soon as at least one area is broken.
    # Result table + raw findings: e2e-artifacts/discovery/findings.json

Known coverage limits (stated honestly, no faked green):

- **Review "request changes"** runs as a self-request with the single-user dev
  seed (the author requests changes on their own draft) — the real reviewer flow
  would need a SECOND user and is therefore structurally not covered; the only
  check is that the app reacts cleanly (success OR documented 409/422, no
  crash/500).
- No mobile/responsive test (only one desktop viewport).
- Media upload only checks the positive case (a valid image uploads
  successfully); no error cases (too large, wrong type, aborted upload).

## 8. MCP server (access for AI agents)

The `mcp` service provides the wiki as tools for AI agents
(plan: `docs/superpowers/plans/2026-07-18-mcp-server.md`). It is a **stateless
MCP↔HTTP translator**: it wraps only the f451 API and has no database or Forgejo
connection of its own. As a result, exactly the same permissions, the same
review workflow and the same indexing apply to agents as to people in the
browser — there is no second way around the rules.

### Reachability

The container **publishes no port**. Agents talk to it through the app origin,
where the Next rewrite `/mcp` points internally to `mcp:3002`:

```
URL:    https://<wiki-host>/mcp
Header: Authorization: Bearer f451_pat_…
```

The MCP service in turn talks to the API internally through `F451_API_URL`
(`http://api:3001`) — not through the public proxy.

### Authentication

Every user creates a personal access token (`f451_pat_…`, scope `read` or
`write`) in the app under **Einstellungen → Verbindungen** (Settings →
Connections). The plain text is shown exactly once; only the SHA-256 hash is
stored.

**The MCP service holds no secret itself.** It reads the token from the
`Authorization` header on each request and passes it 1:1 to the API — that is
why it is multi-user capable without users knowing of each other. Checking
happens exclusively in `apps/api` (hash lookup, expiry, revocation, scope).

For the same reason the transport runs **stateless**
(`sessionIdGenerator: undefined`) and creates new server and transport instances
for every request: a session-based transport would reuse instances across
requests and thereby bind one user's token to the next.

### Two prerequisites for writing

1. A token with scope `write` (a `read` token is rejected with 403 on every
   non-GET).
2. **A connected Forgejo/GitHub account.** The API token only identifies the
   user; commits are made with that user's stored provider token, so that
   changes appear under their account. If the link is missing, every write
   attempt fails with 403 — this is not a defect, but can only be fixed in the
   browser (Einstellungen → Verbindungen → Verbinden (Settings → Connections →
   Connect)). An agent cannot do this itself.

### Tools

| Read | Write |
|---|---|
| `search_wiki`, `list_spaces`, `get_tree` | `create_page`, `edit_page` |
| `read_page` (rendered), `get_page_source` (Markdown) | `update_page_draft`, `discard_page_draft` |
| `get_graph`, `list_broken_links` | `request_review`, `release_page`, `request_changes`, `request_deletion` |

Writing always goes through the review workflow: draft → review PR → release.
There is no direct write access to the published version.

**SHA contract:** `update_page_draft` builds on a `baseSha` and fails with a
conflict if the draft has moved in the meantime. Because the service is
stateless, `baseSha` is optional — if it is not given, the service determines
the current state itself. A conflict is deliberately **not** resolved
automatically: the error message returns `currentSha`/`currentContent`, so that
the agent starts again from there instead of silently overwriting someone else's
changes.

### Failure symptoms

| Symptom | Cause |
|---|---|
| `401` even before any tool call | No token, or no `f451_pat_` token, in the header. |
| "Token ungültig, abgelaufen oder widerrufen" (token invalid, expired or revoked) | Token revoked in the UI or expired → create a new one. |
| "Kein verbundenes Forgejo-/GitHub-Konto" (no connected Forgejo/GitHub account) | See prerequisite 2 above — a person has to do this in the browser. |
| "nur Lese-Rechte (Scope read)" (read-only permissions, scope read) | Create a token with scope `write`. |
| `405` on GET/DELETE `/mcp` | Expected: the service runs stateless and accepts only POST. |
| Too many requests (429) | The API's rate limits apply to agents too (among others, search 60/min) — see "Rate limits" below. |

**Rate limits:** calls with an API token are counted per user
(`F451_RATE_LIMIT_API_TOKEN_MAX`, 300 per minute), the search has its own limit
(60 per minute). The MCP service itself also limits the requests per client IP
(`F451_RATE_LIMIT_MCP_MAX`, 300 per minute). Without the right
`F451_TRUST_PROXY` all agents share that one counter.

### Checking that the service is alive

```bash
docker compose -f deploy/wiki/docker-compose.yml --env-file deploy/wiki/.env \
  exec mcp wget -qO- http://127.0.0.1:3002/healthz     # {"status":"ok"}

# Tool list through the app origin (insert a token from the UI):
curl -s https://<wiki-host>/mcp \
  -H "Authorization: Bearer f451_pat_…" \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

## 9. Page versioning

Stage 1 (design: `docs/superpowers/specs/2026-07-19-seitenversionierung-design.md`)
gives released pages a human-readable version number (semver, `1.2.0`) with a
changelog in the frontmatter. Stage 2 (version list, diff against an earlier
version, reconstruction on reindex) is NOT YET built — this section describes
only the current state.

### Activation (per space)

There is no global switch — each space decides for itself, through
`versioning: true` as a top-level key in `_meta/schema.yaml` of the respective
space repository, next to the existing `fields:` key:

```yaml
fields:
  - key: ...
    ...
versioning: true
```

If the file or the key is missing, the space stays unversioned (default
`false`) — the existing behaviour of all spaces without this line remains
exactly unchanged. The file can be written either with the schema editor in the
web UI or — as was done here when enabling it for the demo space `betrieb` — by
a direct commit to `main` through the provider API; the API loads
`_meta/schema.yaml` with a 5-minute cache
(`apps/api/src/spaces/metadata-schema.ts`), and restarting `api` clears the
cache immediately.

### Reserved frontmatter keys

Since this feature, `version` and `changelog` are reserved top-level frontmatter
keys (system-managed, see above) — they CANNOT be declared as a metadata field
of their own (`- key: version, type: text` or similar) in a space's
`_meta/schema.yaml`. The schema parser (`packages/markdown/src/schema.ts`)
rejects such an entry with an error message instead of silently accepting it —
a metadata field with the same name would otherwise lose its value on reading
and be removed from the file the next time it is saved through the metadata
form.

### Meaning of the number

The version denotes the **last released state** — it only increases when a
review PR is released (`POST /api/pages/:id/release`), where the person
releasing chooses the size of the step (`patch`/`minor`/`major`) and a changelog
note in the release dialog.

If a page is **edited directly in Git**, bypassing the review workflow (e.g. a
commit directly to `main` through the provider's interface), the version number
stays where it is — it does NOT increase automatically. The reading view detects
this case (comparing the last indexed blob SHA with the SHA under which the
version was last assigned, column `pages.last_blob_sha`) and shows the notice
"geändert seit X" (changed since X) instead — a deliberately visible signal that
the displayed content is newer than the last assigned version number, rather
than letting the number silently appear wrong.

### `page_versions` is a cache — with an open gap until stage 2

Like the rest of the index (section 1), the new table `page_versions` is also
designed as a **derivable cache**, not as backup-critical data — the backup
concept from section 1 continues to apply unchanged, `pg-data` still is NOT the
only volume that has to be backed up.

**Open, and deliberately not glossed over here:** the path for reconstruction
from the Git history (reindex rebuilds `page_versions` from the commits) is part
of stage 2 and does not exist yet. Until stage 2 has been delivered, therefore:
**if `pg-data` is lost, the version→Git merge SHA mappings are irretrievably
gone** until stage 2 delivers this reconstruction path — a
`POST /admin/reindex` does NOT bring the version table back. The versions
themselves are not lost: version number and changelog are still in the
frontmatter of every page (source of truth, see the design document,
"Entschiedene Eckpunkte" (decided key points)) and can be traced by hand through
the Git history at any time — only the convenient version list/diff in the app
(stage 2) is missing until then for versions that were assigned before the data
loss.

### Known limit: move/rename

The (future) reconstruction from the Git history scans by path. If a page is
moved or renamed, the reconstruction therefore loses the versions from BEFORE
the rename — they no longer appear in a reconstructed version list, although
they are still in the page's frontmatter changelog. This limit concerns only the
reconstruction (stage 2), not the frontmatter itself.

### Migration

New in stage 1: `apps/api/drizzle/0008_dapper_vivisector.sql` (table
`page_versions`, column `pages.last_blob_sha`). Like every migration, it runs
through the regular migration run (section 3, step 4) —
`docker compose ... run --rm api node dist/db/migrate-cli.js` before starting
the new containers, no separate action needed.

## 10. Classifications and release archive

Design: `docs/superpowers/specs/2026-10-01-security-klassen-und-release-archiv-design.md`.
User-facing description: Admin Guide pages *Classifications* and *Releases*.

- **Migrations:** `0010` adds `api_tokens.max_classification` (default
  `internal`), `0011` the table `page_releases`. Both run with the regular
  migration step before starting the new containers.
- **Classifications** are switched on per space with a `classification:` block
  in `_meta/schema.yaml`; without it nothing changes. The class itself lives in
  each page's frontmatter, so it needs no backup beyond Git.
- **Release archive:** frozen copies live in Git under
  `<page folder>/_releases/<version>/` and are covered by the Forgejo backup
  like every page. `page_releases` is a derived cache: a full reindex
  (`POST /admin/reindex`) rebuilds it from the `_releases/` folders, marks
  copies changed after freezing as `tampered` and drops rows whose copy was
  deleted.
