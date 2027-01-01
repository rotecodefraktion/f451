# @f451/api

Backend of the f451 wiki platform: a rebuildable Postgres index over one or
more Git repos (Forgejo/GitHub) plus the read API for it. The index is a
**cache** — it can be rebuilt from the Git repo at any time (see "Reindexing"
below). Sessions, provider and API tokens, locks, bookmarks and personal
themes exist only in Postgres, see also `deploy/BETRIEB.md`, section 1.

## Modules

- **`src/db/`** — Drizzle schema (`spaces`, `pages`, `edges`, `tags`, `locks`)
  and `createDb(connectionString)` (connection + migrations). Migrations live
  under `drizzle/`, are generated with `pnpm db:generate` and applied with
  `pnpm db:migrate`.
- **`src/spaces/`** — `loadSpacesConfig(env)` reads `F451_SPACES` (fail-fast:
  throws immediately at startup on misconfiguration) and
  `createProviderRegistry(env)` builds the matching
  `ForgejoProvider`/`GitHubProvider` instances from it (`@f451/git-provider`).
- **`src/indexer/`** — `indexSpace()` (full reindex: read the tree, parse,
  resolve links/hierarchy/relations, cache HTML + search vector),
  `indexChangedFiles()` (incremental indexing after a webhook, including
  broken-link healing) and `checkDrift()` (HEAD drift reconciliation job).
- **`src/templates/`** — `registry.ts` (Phase 3c Task 2): `listTemplates`/
  `readTemplateBody` read `_templates/*.md` directly from the provider (space
  repo and optionally the global templates repo, `F451_GLOBAL_TEMPLATES`) —
  the indexer deliberately does NOT pick up these files.
- **`src/routes/`** — `webhooks.ts` (`POST /webhooks/forgejo` + `/webhooks/github`,
  HMAC-verified, triggers `indexChangedFiles` asynchronously), `admin.ts`
  (`POST /admin/reindex`, token-protected), `pages.ts` + `search.ts` (read API:
  tree, page, raw, search), `templates.ts` (`GET /api/spaces/:space/templates`,
  see "Read API — space/pages endpoints" below; Phase 3c Task 4: `POST
  /api/spaces/:space/templates` — "Save as template", a DIRECT commit on
  `main`, see there), `auth.ts` (login/callback/logout, provider linking —
  see "Auth" below), `drafts.ts` (draft lifecycle + autosave + media upload
  + Phase 3e Task 2: `PUT .../draft/diagram`, create/overwrite
  draw.io/Excalidraw diagrams),
  `create-page.ts` (Phase 2d Task 5: `POST /api/pages`, new page as a
  draft-only page), `locks.ts` (soft locks) and `workflow.ts` (Phase 2d Task 3:
  request review, release & merge, update draft; Task 4:
  `GET .../review` provides the visual diff for the review view, see
  `@f451/markdown#diffMarkdown`) — see "Draft API (writing)" and
  "Workflow API" below. All read operations run exclusively against
  `ref='main'`.
- **`src/drafts/`** — `branch-name.ts` (git-safe `draft/<pageId>` mapping),
  `lifecycle.ts` (create/read/discard, state derivation `working` ⇔
  branch exists; Phase 2d Task 2: `getWorkflowState` extends this additively
  with `review` ⇔ open PR, `cleanupMergedDraft` cleans up branch/draft
  index/lock after a merge — a pattern shared between the webhook and the
  release route),
  `save.ts` (autosave with the SHA 409 contract + incremental draft indexing),
  `update.ts` (Phase 2d Task 3: edge case draft↔main diverged —
  `take-main`/`keep-mine`, see "Workflow API" below), `upload.ts` +
  `svg-sanitize.ts` (media upload, magic-bytes check, SVG sanitizing),
  `user-provider.ts` (provider instance with the signed-in user's token —
  real authorship, no service account).
- **`src/auth/`** — `crypto.ts` (AES-256-GCM token encryption,
  session ID generation), `sessions.ts` (session lifecycle, httpOnly cookie,
  `requireSession` preHandler), `oidc.ts` (Entra login with PKCE/state/nonce via
  `openid-client`), `connect.ts` (Forgejo/GitHub account linking, encrypted
  token storage), `permissions.ts` (permission inheritance from the Git
  platform including the write-permission probe `canWriteSpace`, 5-min cache).
  Details: spec section 7
  (`docs/superpowers/specs/2026-07-09-doku-plattform-design.md`).

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes (for everything except `/healthz`) | Postgres connection. Without it `/readyz` answers 503 and the webhook/admin/read routes are not registered at all. |
| `PORT` | no (default `3001`) | HTTP port. |
| `F451_SPACES` | no* | JSON array of configured spaces: `[{"id","name","provider":"forgejo"\|"github","owner","repo","defaultLang"}]`. If missing, the API runs in minimal mode (only `/healthz`, `/readyz`) — not a deployment error, just reduced functionality. |
| `F451_FORGEJO_URL` | yes, if a space uses `provider:"forgejo"` | Base URL of the Forgejo instance (without `/api/v1`). |
| `F451_FORGEJO_TOKEN` | yes, if a space uses `provider:"forgejo"` | Service account token (the indexer never reads/writes as a user, but as a service account). |
| `F451_GITHUB_TOKEN` | yes, if a space uses `provider:"github"` | Service account token for the GitHub API. |
| `F451_WEBHOOK_SECRET_FORGEJO` | yes, for Forgejo webhooks | HMAC secret, must match the webhook secret stored in the Forgejo repo. |
| `F451_WEBHOOK_SECRET_GITHUB` | yes, for GitHub webhooks | HMAC secret, must match the webhook secret stored in the GitHub repo. |
| `F451_ADMIN_TOKEN` | yes, for `/admin/reindex` | Bearer token. If missing, the endpoint rejects **every** request with 503 (fail-closed). In addition to the admin token, `/admin/*` also requires a valid session when auth is active (see below). |
| `F451_OIDC_ISSUER` | no* | Issuer URL of the OpenID provider (Entra ID). Set OR `F451_GITHUB_LOGIN=1` = auth active: from then on `/api/*` and `/admin/*` require a session; `F451_TOKEN_KEY` becomes mandatory. If both are missing, the API keeps the 1c behaviour (everything open, no auth routes). |
| `F451_OIDC_CLIENT_ID` | yes, if `F451_OIDC_ISSUER` is set | Client ID of the app registered with Entra. |
| `F451_OIDC_CLIENT_SECRET` | yes, if `F451_OIDC_ISSUER` is set | Client secret of the app registration. |
| `F451_OIDC_REDIRECT_URL` | yes, if `F451_OIDC_ISSUER` is set | Public callback URL, exactly as registered with Entra: `https://<api-host>/auth/callback`. |
| `F451_OIDC_PROVIDER_NAME` | no | Name on the sign-in button, e.g. `Microsoft Entra`, `Forgejo`. Unset → neutral `Sign in`. |
| `F451_SIGNIN_NOTE` | no | Plain-text note under the sign-in buttons (e.g. demo credentials); `\n` becomes a line break. |
| `F451_TOKEN_KEY` | yes, if `F451_OIDC_ISSUER` OR `F451_GITHUB_LOGIN=1` is set | 32 bytes, base64-encoded (`openssl rand -base64 32`). Key for the AES-256-GCM encryption of the provider tokens (`provider_accounts`). If missing, startup aborts immediately (fail-fast). |
| `F451_INSECURE_COOKIES` | no | `1` disables `secure` on session/transaction cookies (only for local HTTP development; do **not** set in production). |
| `F451_COOKIE_PREFIX` | no | Prefix of the auth cookie names (default `f451`). Needed when two instances share a host, since browsers do not separate cookies by port. |
| `F451_OIDC_ALLOW_INSECURE` | no | Phase 4a Task 3 (auth hardening M2): `1` allows http issuers during OIDC discovery, independently of `F451_INSECURE_COOKIES`. If the variable is not set, the value of `F451_INSECURE_COOKIES` applies as default (backwards compatible). Do **not** set in production. |
| `F451_FORGEJO_OAUTH_CLIENT_ID` / `F451_FORGEJO_OAUTH_CLIENT_SECRET` | no* | Enable "Connect Forgejo" (`GET /auth/connect/forgejo`). They use the same instance as `F451_FORGEJO_URL` (indexer service account and user linking share one Forgejo instance). Without them Forgejo linking is not available. |
| `F451_GITHUB_OAUTH_CLIENT_ID` / `F451_GITHUB_OAUTH_CLIENT_SECRET` | no* | Enable "Connect GitHub" (`GET /auth/connect/github`). Without them GitHub linking is not available. With `F451_GITHUB_LOGIN=1` the same app doubles as the sign-in app. |
| `F451_GITHUB_LOGIN` | no | `1` enables "Sign in with GitHub" (#8, `GET /auth/github/login`) — additionally needs `F451_GITHUB_OAUTH_CLIENT_ID`/`_SECRET` (otherwise fail-fast at startup) and `F451_TOKEN_KEY`, even entirely without `F451_OIDC_ISSUER` (GitHub-only instances: sessions, `/api/me`, account linking still work then). The signed-in account is stored as a GitHub link (`provider_accounts`) in the same step — no separate "Connect GitHub" step needed afterwards. |
| `F451_MAX_UPLOAD_MB` | no (default `10`) | Size limit in MiB for `POST /api/pages/:id/draft/media` (Phase 2a Task 5). Exceeding it is enforced server-side as a streaming limit (no buffering of oversized uploads), response `413`. |
| `F451_PUBLIC_BASE_URL` | in production: yes | Public base URL of the f451 UI (scheme + host, no path — the URL under which users reach the wiki in the browser). Since Phase 4a Task 3 **security-relevant**, no longer just cosmetic: (1) base of the OAuth `redirect_uri` of the provider linking routes (`/auth/connect/*`) — without it the `redirect_uri` is built from the Host header (attacker-influenceable, meant only as a dev fallback); (2) "own origin" of the CSRF origin check for mutating browser requests (POST/PUT/PATCH/DELETE with a foreign `Origin` header → 403) — without it the check compares against the Host header of the respective request. **Misconfiguration** (value ≠ real browser origin) blocks all mutating browser requests with 403 "Ungültige Origin" (invalid origin). Additionally (Phase 2d Task 3): `POST /api/pages/:id/review` appends a link to the review view to the PR body (`<F451_PUBLIC_BASE_URL>/wiki/<space>/<pageId>/review`); without it the PR body has no link. |
| `F451_GLOBAL_TEMPLATES` | no | JSON object `{"provider":"forgejo"\|"github","owner":"…","repo":"…"}` (Phase 3c Task 2) — a provider-wide additional repo whose `_templates/*.md` `GET /api/spaces/:space/templates` lists in addition to the space's own templates. Fail-fast on invalid JSON/missing fields, independently of `F451_SPACES`. If missing, the route returns only space templates (existing behaviour). If the global repo is unreachable at runtime, ONLY this source is skipped (warn log) — the space templates remain unaffected (reading must never fail entirely). |
| `F451_TRUST_PROXY` | no (default: no trust — `req.ip` = socket address) | Phase 4a Task 2: needed behind the reverse proxy of the Compose deployment (spec §8) so that rate limits (see below) and `req.ip` count per real client IP instead of per proxy IP. A number `n` = the last `n` hops of `X-Forwarded-For` are trusted (production: `1`, your own proxy); `true` trusts all hops (only exotic setups — the leftmost, client-spoofable entry would otherwise become `req.ip`, and the rate limits could be bypassed). Details/context: `deploy/BETRIEB.md`. |
| `F451_RATE_LIMIT_AUTH_MAX` | no (default `10`) | Phase 4a Task 2: request budget per minute **per auth route and client IP** (`@fastify/rate-limit`, separate counter per route) for the 6 auth/connect routes (`GET /auth/login`, `GET /auth/callback`, `POST /auth/logout`, `GET /auth/connect/:provider`, `GET /auth/connect/:provider/callback`, `DELETE /auth/connect/:provider`). Exceeded → `429 {status:'rate_limited', reason}`. Unset/invalid → default. Details: `deploy/BETRIEB.md`. |
| `F451_RATE_LIMIT_SEARCH_MAX` | no (default `60`) | Phase 4a Task 2: request budget per minute per client IP for `GET /api/search` (including `?ref=draft`). Exceeded → `429 {status:'rate_limited', reason}`. Unset/invalid → default. Details: `deploy/BETRIEB.md`. |

*All spaces/provider/webhook/admin variables are optional in the sense of
"without them the API still runs, just with less functionality". If
`F451_SPACES` is set but, for example, a required provider token is missing,
startup throws an error immediately (fail-fast — misconfiguration is a
deployment error).

See also `deploy/wiki/.env.example` for a complete example and
`deploy/wiki/docker-compose.yml` for how the values are passed through to the
`api` service.

## Reindexing

The index can be thrown away and rebuilt safely at any time — it is purely
derived from the Git repo. Two ways:

1. **Admin endpoint** — `POST /admin/reindex` with a bearer token
   (`F451_ADMIN_TOKEN`), body optionally `{"space": "<space-id>"}` (otherwise
   all configured spaces). The response is an array of partial reports
   `[{space, report}|{space, error}]` — a failing space never prevents the
   reports of the others (status code 200 if at least one space succeeded,
   502 only if all fail).

   ```bash
   curl -X POST http://localhost:3001/admin/reindex \
     -H "Authorization: Bearer $F451_ADMIN_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{}'
   ```

2. **Drift job** — runs automatically every 5 minutes (`src/server.ts`,
   `setInterval`) for all configured spaces: compares the current `main` HEAD
   SHA with the last fully indexed one (`spaces.indexedHeadSha`) and, on a
   difference (or after an incomplete run, see `filesSkippedIo` in
   `IndexReport`), automatically triggers a full reindex of the affected space.
   No manual intervention needed — the admin endpoint is for immediate/manual
   reindexing (e.g. after a configuration change).

## Operational status — `GET /admin/status` (Phase 4a Task 5)

Returns the in-memory error counters (`src/ops/counters.ts` — `webhookErrors`,
`indexerErrors`, `driftErrors`, each since process start, plus `since`, the
ISO timestamp of the process start or instance creation) and the process
uptime in seconds.
The same `OpsCounters` instance feeds both this route and the
indexer/webhook routes/drift job — the counters are purely an operational
signal (no replacement for structured logging, see `deploy/BETRIEB.md`), are
not persisted and lose their state on every restart.

**The same admin gate as `POST /admin/reindex`** (`requireAdminToken`,
`src/routes/admin.ts`) — bearer token against `F451_ADMIN_TOKEN`, compared in
constant time: if the token is missing on the server side, the endpoint answers
**fail-closed** with `503` (never "open"); if the bearer token sent does not
match, `401`. No separate, weaker auth pattern for this read-only endpoint —
the counters themselves should not be exposed without authentication.

```bash
curl -H "Authorization: Bearer $F451_ADMIN_TOKEN" http://localhost:3001/admin/status
# → 200 {"counters":{"webhookErrors":0,"indexerErrors":0,"driftErrors":0,"since":"…"},"uptime":123}
```

- `200` `{ counters: { webhookErrors, indexerErrors, driftErrors, since }, uptime }`
- `401` invalid/missing bearer token
- `503` `F451_ADMIN_TOKEN` not set (endpoint disabled)

## Webhook setup

Push events on the `main` branch trigger incremental indexing (only the changed
files are read, not the whole tree). Events on other branches or from unknown
repos are acknowledged with `202 {status:'ignored', reason}`.

**Forgejo** (Repo → Settings → Webhooks → Add Webhook → Forgejo):
- URL: `https://<wiki-host>/webhooks/forgejo` (the web app forwards `/webhooks/*` to the API)
- Content-Type: `application/json`
- Secret: value of `F451_WEBHOOK_SECRET_FORGEJO`
- Trigger: `Push events` **and** `Pull Request events` (the latter for the
  post-merge cleanup, see below — without this trigger only the synchronous
  release route cleans up, and interop with a native merge in the Forgejo UI
  is then missing).

**GitHub** (Repo → Settings → Webhooks → Add webhook):
- Payload URL: `https://<wiki-host>/webhooks/github`
- Content type: `application/json`
- Secret: value of `F451_WEBHOOK_SECRET_GITHUB`
- Trigger: "Let me select individual events" → `Pushes` **and** `Pull requests`

Signatures are checked before anything is processed — if the signature is
missing or does not match (`X-Gitea-Signature` or `X-Hub-Signature-256`,
HMAC-SHA256 over the raw body), the endpoint answers `401` and the payload is
discarded.

**Event type detection** (Phase 2d Task 2): both routes read the event type
header (Forgejo/Gitea `X-Gitea-Event`, GitHub `X-GitHub-Event`) — if it is
missing or not `pull_request`, the existing behaviour (`push`) applies.

**`pull_request` event — post-merge cleanup:** if a review PR is merged
**natively** in the Forgejo/GitHub UI (instead of via
`POST /api/pages/:id/release`, Task 3 — the primary, synchronous path), this
event cleans up the same existing data: draft branch, draft index row
(`ref='draft'`) and any lock still held are deleted (`cleanupMergedDraft`, DB
before branch as with manual discarding; a branch already deleted by the
provider — the "Delete branch" checkbox on merge — is not an error case). Such
a merge is recognised by `action === 'closed'` **and**
`pull_request.merged === true` **and** a head branch of the pattern
`draft/<pageId>`; a PR that was closed but NOT merged (rejected) is
acknowledged with `202 {status:'ignored', reason}` — the draft stays unchanged and the author
can keep working. Re-rendering the main page is NOT done by this event, but by
the `push`-to-`main` webhook that arrives immediately afterwards anyway (every
merge is also a push).

For this, the pageId is NOT naively computed back from the branch name (that
would fail for the NORMAL CASE — see below), but determined by a REVERSE
LOOKUP over the open drafts of the affected space
(`findPageIdForDraftBranch`, `drafts/lifecycle.ts`, fix round 1): candidates
are all `pages` rows with `ref='draft'` and all `locks` rows of the space; for
each candidate ID, `draftBranchName` is computed again and compared with the
head branch — a match yields the real pageId, even if the branch name carries a
hash suffix because of git-unsafe characters (`drafts/branch-name.ts`). No
match (e.g. a redelivered webhook after cleanup has already happened) → only
the branch is removed (tolerantly), without DB cleanup, with a log entry.

Background on why this matters: the indexer's fallback ID for pages WITHOUT a
frontmatter `id` is `path:<spaceId>/<filePath>` (`indexer/index-space.ts`) and
therefore always contains `:` and `/` — git-unsafe characters that
`draftBranchName` replaces with a hash suffix. Pages without a frontmatter `id`
are the NORMAL CASE (not the exception), so computing the pageId back from the
branch name by merely stripping the prefix (earlier implementation, Important
review finding) hit this case as a rule, not as an exception — draft index row
and lock were left orphaned after a native merge, although the branch was
deleted correctly.

## Auth

Fully described in the spec, section 7
(`docs/superpowers/specs/2026-07-09-doku-plattform-design.md`). Short version
for operating this service:

- **No user database of its own, no passwords.** Login via OIDC
  (in production Azure Entra ID), optionally also with GitHub (#8). The OIDC
  `sub` claim is the stable user ID, for GitHub `github:<numeric-id>`.
- **Sessions** live in Postgres (`sessions` table), TTL 7 days with sliding
  refresh (extended on every access once less than 50 % of the TTL remains).
  The browser only carries a random session ID in an `httpOnly`,
  `sameSite=lax`, `secure` cookie (`f451_session`) — its `maxAge` deliberately
  follows the same 7-day TTL as the server session (persistent login, not a
  cookie that disappears when the browser is closed).
- **Provider linking:** to read a space backed by Forgejo or GitHub, the user
  has to link the respective account once via OAuth ("Connect Forgejo" /
  "Connect GitHub"). The access token is stored AES-256-GCM-encrypted in
  `provider_accounts` (`F451_TOKEN_KEY`) — never in plain text in the DB, never
  in logs or error messages.
- **Permission inheritance:** there is no role system of its own. Whether a
  space is visible/readable for a user is checked live against the Git provider
  (`GET /api/v1/repos/{owner}/{repo}` or the GitHub equivalent, with the linked
  user token). 200 → readable, everything else (including a missing link) →
  not readable, answered with `404` (not `403`) — private repos are not
  revealed as "existing but forbidden". Results are cached per
  `(userId, spaceId)` for 5 minutes so that not every request probes the
  provider; a disconnect or a fresh connect invalidates the user's cache
  immediately.
- **Rate limit** (Phase 4a Task 2, spec §7): all 6 auth/connect routes
  (`GET /auth/login`, `GET /auth/callback`, `POST /auth/logout`,
  `GET /auth/connect/:provider`, `GET /auth/connect/:provider/callback`,
  `DELETE /auth/connect/:provider`) have their own request budget PER ROUTE
  and client IP (`@fastify/rate-limit`, default `10`/minute per route,
  configurable via `F451_RATE_LIMIT_AUTH_MAX`, see the env table above) —
  NO shared group budget across all six routes. Exceeded →
  `429 {status:'rate_limited', reason:'Zu viele Anfragen — bitte kurz warten.'}`
  (too many requests — please wait a moment).
  Behind a reverse proxy `F451_TRUST_PROXY` must be set, otherwise the limit
  counts all users together via the proxy IP (see the env table).
- **Provider token refresh** (Phase 4b Task 4, spec §9 "automatic token
  refresh"): the `encryptedRefreshToken` stored during account linking was
  previously NEVER redeemed — an expired provider token led straight to a hard
  re-login instead of a silent renewal.
  `drafts/user-provider.ts#getUserProvider` is the ONE central place through
  which all write paths (draft/save/media/diagram/workflow/create page/
  templates) get their `GitProvider` instance — it returns the instance wrapped
  with `auth/token-refresh.ts#withTokenRefresh`: if the provider
  (Forgejo/GitHub) answers **any** method call with `401`, **exactly ONE**
  refresh attempt is made (`grant_type=refresh_token` against the respective
  token endpoint; new access/refresh tokens are persisted with the same
  AES-256-GCM encryption as in the connect flow) and the original call is
  repeated ONCE with the new token. If the provider rejects the refresh
  (revoked, expired, not configured) or no refresh token is stored at all
  (e.g. GitHub — the connect flow never requests one there), the ORIGINAL 401
  propagates unchanged → existing re-login fallback path (the session stays
  valid, but the provider link has to be re-established). Parallel refresh
  attempts for the same (user, provider) are deduplicated into ONE actual
  provider call (in-process mutex, important with Forgejo's rotating refresh
  tokens — a second attempt with the already consumed token would otherwise
  fail unnecessarily).

### Flow

```
Login:
  Browser → GET /auth/login → 302 to the Entra authorize endpoint
          ← Entra: user signs in, redirect back with ?code&state
  Browser → GET /auth/callback?code&state
          → code exchange (PKCE), ID token validation (signature/issuer/audience/nonce)
          → user upsert, create session, Set-Cookie f451_session
          ← 302 to `/` (or `?next=`, relative paths only)

GitHub sign-in (#8, F451_GITHUB_LOGIN=1 — needs no OIDC session, also works
entirely without F451_OIDC_ISSUER):
  Browser → GET /auth/github/login → 302 to the GitHub authorize endpoint
          ← GitHub: user authorizes the app, redirect back with ?code&state
  Browser → GET /auth/github/callback?code&state
          → token exchange, fetch profile via API (id/login/name/email, if needed
            /user/emails for the primary verified address)
          → user upsert (Id `github:<numeric-id>`), create session
          → store the access token AES-256-GCM-encrypted IMMEDIATELY as a GitHub link
            in provider_accounts (no separate connect step)
          ← 302 to `/` (or `?next=`, relative paths only)

Provider linking (per provider, requires an existing session):
  Browser → GET /auth/connect/forgejo → 302 to the Forgejo authorize endpoint
          ← Forgejo: user authorizes the app, redirect back with ?code&state
  Browser → GET /auth/connect/forgejo/callback?code&state
          → token exchange, fetch login name via API
          → store access/refresh token AES-256-GCM-encrypted in provider_accounts
          ← 302 to `/`
  (analogously for GET /auth/connect/github; DELETE /auth/connect/:provider removes the link again)

Protected access:
  Browser → GET /api/... (cookie f451_session)
          → requireSession loads req.user; without a session: 401
          → requireSpaceAccess probes (cached) the user token against the provider
          → space unknown/not readable → 404 (tree/search filtered, page/raw 404)

Logout:
  Browser → POST /auth/logout → session deleted, cookie cleared → 204
```

### Entra app registration

1. Azure Portal → **App registrations** → **New registration**.
2. **Redirect URI** (platform: "Web"): `https://<api-host>/auth/callback` —
   must match `F451_OIDC_REDIRECT_URL` exactly.
3. Under **Certificates & secrets**, create a client secret → `F451_OIDC_CLIENT_SECRET`.
4. **Application (client) ID** → `F451_OIDC_CLIENT_ID`; **Directory (tenant) ID**
   yields the issuer → `F451_OIDC_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0`.
5. Under **API permissions**, the standard `openid`/`email`/`profile` scopes
   (Delegated, `Microsoft Graph`) are enough — no additional admin consent
   permissions needed.
6. Generate `F451_TOKEN_KEY` independently of this: `openssl rand -base64 32`.

### Forgejo OAuth app (for "Connect Forgejo")

1. On the Forgejo instance (the same one as `F451_FORGEJO_URL`), as admin or as
   the respective user: **Settings → Applications → OAuth2 Applications**
   → **Create a new OAuth2 Application**.
2. **Application Name:** e.g. `f451`.
3. **Redirect URI:** `https://<api-host>/auth/connect/forgejo/callback` —
   the API builds the callback URL itself from the incoming request
   (protocol + host), it is not configured separately; it still has to be
   registered here exactly, otherwise Forgejo rejects the authorize request.
4. The displayed **Client ID** / **Client Secret** → `F451_FORGEJO_OAUTH_CLIENT_ID`
   / `F451_FORGEJO_OAUTH_CLIENT_SECRET`.
5. Analogously for GitHub: create an OAuth app at
   `https://github.com/settings/developers` with **Authorization callback URL**
   `https://<api-host>/auth/connect/github/callback`
   → `F451_GITHUB_OAUTH_CLIENT_ID` / `F451_GITHUB_OAUTH_CLIENT_SECRET`.
6. If the same app should also serve as the sign-in app (`F451_GITHUB_LOGIN=1`,
   #8), set the **Authorization callback URL** to `https://<api-host>/auth/`
   instead — GitHub only checks the prefix, which allows both
   `/auth/github/callback` (sign-in) and `/auth/connect/github/callback`
   (linking an already signed-in account).

## Read API — space/pages endpoints

In addition to `GET /api/spaces`, `GET /api/spaces/:space/tree`, `GET /api/pages/:id`
and `GET /api/pages/:id/raw` (see "Modules" above):

`GET /api/pages/:id/raw?download=1` (feature "Markdown export"): identical to
the call without the parameter, but adds `Content-Disposition: attachment;
filename="<Verzeichnis-der-Seite>.md"` (the page's directory), so that the
browser downloads the file instead of opening it inline. Without the parameter
the interop endpoint is unchanged.

### `GET /api/spaces/:space/broken-links` (Phase 3a)

Space-wide broken-link report (spec §5). For each page with unresolvable
references it returns `{ pageId, title, path, entries: [{ rawTarget,
type: 'link'|'relation', label }] }`, sorted by path; for `relation`, `label`
is the relation type (e.g. `depends_on`). Only `ref='main'`.
Unknown or unreadable space → 404 (no existence oracle).

### `GET /api/spaces/:space/graph` and `GET /api/pages/:id/graph` (Phase 3b)

`GET /api/spaces/:space/graph?types=hierarchy,link,relation,tag` — graph of the space (spec §5). Nodes = all `ref='main'` pages (`{ id, title, path, status, tags, updatedAt }`), edges = `{ from, to, type, label }`; `types` (CSV, default `hierarchy,link,relation`) toggles edge types, `tag` edges are computed at query time (label = tag). For users with write permission, `status` is enriched with `working` (draft exists, from the index) and `review` (open PR, one provider call per request; degrades on provider error) — pure readers only see `released`/`archived`. Unknown/unreadable space → 404 (no existence oracle); unknown edge type → 400.

`GET /api/pages/:id/graph?depth=1..4&types=…` — neighbourhood of a page (default depth 2), BFS in both directions (incoming edges count — "who depends on me?"). Response shape, `types` and status semantics as for the space graph. Unknown page → 404.

Both responses also carry `folders: [{ key, title, count }]` for the **whole space**: the first path segments shared by at least two pages (`title` = title of the page `<key>/index.md`, else the key). Only pages the caller may see in the graph count. The web app derives the folder colours from it.

### `GET /api/spaces/:space/templates` (Phase 3c Task 2)

Lists the templates available in the space (spec §6): `_templates/*.md` files
(no subfolders, YAGNI) in the space repo and — if `F451_GLOBAL_TEMPLATES` is
configured — additionally from the global templates repo. The indexer does NOT
pick up these files (it only matches `index.md`), so they never appear in the
page tree or in search — a small registry module of its own
(`src/templates/registry.ts`) reads them directly from the provider on every
call.

Response: `200` `TemplateSummary[]`, each element `{ id, name, description,
source: 'space'|'global' }`. `id` = `<source>:<dateiname-ohne-.md>` (file name
without `.md`, e.g. `space:meeting-notiz`, `global:adr`); `name` = the file's
`frontmatter.title`, otherwise the file name; `description` =
`frontmatter.description`, otherwise `''`.
Sort order: space templates before global ones, within a source by `name`
(`localeCompare('de')`). If one of the two sources is unreachable (provider
outage), ONLY that one is skipped (warn log) — the other source still returns
its result. Unknown or unreadable space → 404 (no existence oracle, same
pattern as `broken-links`/`graph`).

`readTemplateBody` (`src/templates/registry.ts`) reads the content of ONE
template by `id` and returns `{ name, body }` with `body` = Markdown WITHOUT
the frontmatter block. It rejects every `id` whose file part does not match the
pattern `[a-z0-9._-]+` or contains `..` (path traversal protection — the ID
flows directly into the `readFile` path), as well as unknown source prefixes
and a `global:` prefix without a configured global repo — in all cases `null`
instead of an error. Since Phase 3c Task 3, `POST /api/pages` (optional
`templateId`) uses this function to create a new page with a template body
instead of the automatic `# <Titel>` (title) appendix (see "Draft API
(writing)" below).

### `POST /api/spaces/:space/templates` — "Save as template" (Phase 3c Task 4)

Takes the current editor content of a page as a new space template:
body `{ name: string, description?: string, content: string }` (`content` =
the full, current editor Markdown including the page frontmatter) →
commits `_templates/<slug>.md` (`<slug>` = `pathSegmentFromTitle(name)`,
the same git-path-safe slug formula as for page creation,
`src/drafts/create-page.ts`) WITH its own frontmatter (`title: <name>`,
optionally `description:`) and the editor body WITHOUT the old page frontmatter
(`splitFrontmatter(content).body`).

**Direct commit on `main`, NO draft branch/review detour** — deliberately
different from every other write path in this project (autosave/page creation
go through `draft/<pageId>` + `POST .../review` + `POST .../release`).
Rationale (decision documented in the plan, spec §6): a template is not
editorial content — a review detour for "remember a skeleton as a template"
would be disproportionate, and the indexer does not pick up `_templates/*.md`
anyway (no page content, no relation to the broken-link/search index). The
permission check still remains **inherited from the provider, not
privileged**: the commit runs with the USER token (`getUserProvider`, as on
every other write path), not via the service-account `providerRegistry` (which
remains reserved for the GET read path) — Forgejo/GitHub enforce the push
permission on `main` just as for any other direct push; a provider 403 while
writing is reported 1:1 as `403` (no bot bypass).

Gate chain identical to page creation (`resolveNewPageWriteContext`,
`src/routes/drafts.ts`, reused here instead of duplicated): space configured +
readable (otherwise `404`, no existence oracle) → linked provider account
(otherwise `403` with `action: 'connect'`) → write permission (otherwise
`403`, including a provider-side 403 on push). Response: `201 { file,
path }`. `400 {status:'bad_request', reason}` — handler validation instead of
strict AJV constraints (lesson from Phase 3b: an AJV `required`/`minLength` on
the body schema would produce Fastify's generic validation error shape instead
of the project-wide `{status,reason}` contract) — for an empty/missing `name`,
a name without usable characters (no slug, e.g. `"!!!"`), missing/wrongly
typed `content` or a wrongly typed `description`.
`409 { error, file }` if a template already exists at the target path
(creation only, never an overwrite — no `sha` in `writeFile`). Any other
provider error → `502` (no 500 path, lesson from Task 3). Registered ONLY when
auth is active (`canWrite`/`getUserProvider` set, same pattern as the
drafts/create-page routes in `app.ts`) — `GET .../templates` remains unchanged
(existing from Task 2, open when auth is missing).

## Draft API (writing)

Fully described in the spec, sections 4/7/9. Short version as a route reference
for Phase 2c (editor UI), which builds on this API.

**Basic principle:** every page has at most one draft — derived, never stored
separately: `working` ⇔ the Git branch `draft/<pageId>` exists (git-safe,
deterministic name, see `src/drafts/branch-name.ts`); `review` ⇔ additionally
an open pull request with head `draft/<pageId>` against `main` exists
(Phase 2d Task 2, `getWorkflowState` in `src/drafts/lifecycle.ts` — derived via
`listPullRequests`, NO status field of its own in the DB, spec §4/9). All write
operations run with the **signed-in user's token** (`getUserProvider`, the user
account must be linked, see "Auth" above) — every commit in the draft branch
therefore carries the user's real authorship, never that of a bot/service
account.

**Workflow information in the read API (Phase 2d Task 2):** `GET /api/pages/:id`
additionally returns `workflow: { state: 'working'|'review', pr: {number, url}
| null, lock: {user, mine} | null } | null` — **ONLY** for logged-in users with
(cached, 5 min) write permission on the page's space; readers and anonymous
users always get `null` (no information leak about drafts to read-only users).
If the provider request fails while determining the state, the field is also
`null` (logged) instead of letting the whole request fail — according to spec
§9, reading must never fail; in this case the page itself still comes unchanged
from the index. `lock` is the same (cheap, DB-only) information as in the draft
response, but without `heartbeatAt` (just a notice display, no autosave
contract).

**Gates** (identical for all routes in this section, `resolveWriteContext`
in `src/routes/drafts.ts`): session required (otherwise `401`) → page/space
known and readable for the user (otherwise `404`, no existence oracle for
private spaces) → provider account linked (otherwise `403`,
`{"error": "...", "action": "connect"}`) → the linked account may write to the
repository (`permissions.push`, otherwise `403` without `action`).

### `POST /api/pages` — create a new page (Phase 2d Task 5)

Creates a page that has **never been released** — deliberately NO commit on
`main` is made (that only happens through the regular review/release workflow
above): until its first release the new page exists exclusively as a
**draft-only page** (`ref='draft'` index row, no `ref='main'` counterpart).
It is immediately reachable via the editor path afterwards (`GET`/`PUT
/api/pages/:id/draft`, locks, `POST .../review`, …) — for an unknown `id`,
`resolveWriteContext` (see above) additionally falls back to an existing
`ref='draft'` row, precisely for this case.

Body: `{ space: string, parentId?: string, title: string }`. `parentId`
references an existing page (main **or** draft-only) — the new page is placed
in its directory; without `parentId`, at the space root.
Target path: `<Verzeichnis>/<slug(title)>/index.md` (`Verzeichnis` =
directory; `slug` = the Unicode slugification of `@f451/markdown`). Initial
content: `---\ntitle: <Titel>\n---\n\n# <Titel>\n` (`Titel` = title; no
frontmatter `id` — as for every other page without `id:`, the page ID is
derived from the path, `path:<space>/<Pfad>` (`Pfad` = path), **exactly the
same formula** as the main indexer,
`src/indexer/index-space.ts#derivePageId` — so the ID stays stable across the
full cycle of creation → autosave → review → release).

Gates: space configured + readable for the user (otherwise `404`) → provider
account linked (otherwise `403` `action: "connect"`) → write permission
(otherwise `403`) — the same gate chain as above, only starting from the
`space` field instead of an already known `pageId`
(`resolveNewPageWriteContext` in `src/routes/drafts.ts`).

- `201` `{ id, space, path, branch, baseSha, content }` — the same shape as
  `POST /api/pages/:id/draft`, the editor can open the response directly.
- `400` the title yields an empty slug (e.g. only punctuation/symbols)
- `403` no linked account / no write permission
- `404` space not configured/not readable, or `parentId` unknown
- `409` `{ error, pageId }` — a page (main **or** draft-only) already exists at
  the target path; `pageId` lets the client link directly to it instead of
  creating a second page at the same path.
- `502` provider unreachable

### `POST /api/pages/:id/draft`

Creates the draft branch from the current `main` HEAD if it does not exist yet
— **idempotent**: if it already exists, the same call returns 200 with the
unchanged existing data (no reset to main).

- `200` `{ branch, baseSha, content, lock: {user, heartbeatAt, mine} | null }`
  (`baseSha` = Git blob SHA of the file on the draft branch, for the next
  `PUT`; `mine` is computed server-side against the requesting userId — the
  client never gets another user's userId, see
  "`PUT /api/locks/:pageId` / `DELETE /api/locks/:pageId`" below)
- `403` no linked account / no write permission
- `404` page unknown or not readable for the user
- `502` provider unreachable

### `GET /api/pages/:id/draft`

Returns the same existing data as `POST` without creating a draft.

- `200` as above
- `403` / `404` / `502` as above — `404` additionally if there is no draft (yet)

### `PUT /api/pages/:id/draft` — autosave, 409 contract

Body: `{ content: string, baseSha: string, message?: string }` — `baseSha` is
the blob SHA the client builds on (from the last `POST`/`GET`/`PUT` response).
Commits to the draft branch with `message` (default
`docs: <Titel> (Entwurf)`, i.e. title + "draft").

- **`200`** `{ newSha, savedAt }` — save successful, `newSha` is the new blob
  SHA (computed deterministically from the committed content, no additional
  round trip) and becomes the `baseSha` of the next `PUT`.
- **`409`** — `baseSha` differs from the current state of the draft branch
  (someone else has saved in the meantime, or pushed directly via Git). The
  response carries the **current** state, NOT just an error message — no path
  overwrites silently (the `error` text means: draft "home" has already been
  changed since the loaded state):

  ```json
  {
    "error": "Entwurf \"home\" wurde seit dem geladenen Stand bereits geändert.",
    "currentSha": "3a7c…",
    "currentContent": "---\nid: home\n---\n# Home\n\n<current state>\n"
  }
  ```

  The client builds the merge view from this (Phase 2c) — its own, currently
  unsaved content is kept locally; simply call `PUT` again with
  `baseSha: currentSha` and a locally merged `content`.
- `403` / `404` (no draft) / `502` as above.

After every successful save the page is indexed incrementally with
`ref='draft'` — immediately findable via `GET /api/search?ref=draft` (see
below), independently of `main`.

### `DELETE /api/pages/:id/draft`

Discards the draft completely: branch deleted, the page's draft index rows
(`ref='draft'`) removed, any lock still held released.

- `204` successfully discarded
- `403` / `404` (no draft) / `502` as above

### `POST /api/pages/:id/draft/media`

Multipart upload (`multipart/form-data`, field `file`) into the existing draft
(NEVER creates a draft itself — call `POST .../draft` first).
Allow list `png`/`jpg`/`jpeg`/`gif`/`webp`/`svg` (images) AND
`pdf`/`docx`/`xlsx`/`pptx`/`zip`/`txt`/`csv`/`md` (file attachments), size
limit `F451_MAX_UPLOAD_MB` (default 10 MiB). Raster images are checked via
magic bytes against the claimed extension (a `.png` file with foreign content
→ `415`); the same applies to PDF (`%PDF-` signature) and the ZIP containers
docx/xlsx/pptx/zip (`PK\x03\x04` signature) — txt/csv/md are pure text formats
without a concept of magic bytes and pass without a signature check (the size
limit still applies). SVGs are sanitized server-side (scripts, event handlers,
`javascript:` hrefs removed — draw.io/Excalidraw metadata is preserved). The
file name is slugified, name collisions get a `-1`/`-2` suffix. Committed to
`<Seitenordner>/_media/<Name>` (page folder/name) on the draft branch.

- `200` `{ path: "_media/<name>", markdown: "![](_media/<name>)", kind: "image" }`
  for images, `{ path, markdown: "[<originalname>](_media/<name>)", kind: "file" }`
  for file attachments (the editor inserts images via `setImage`, file
  attachments as an ordinary Markdown link — `markdown` itself is only
  documentary, the editor client builds the insert from `path`/`kind` and the
  locally known original file name)
- `400` no/invalid multipart or field `file` missing
- `403` / `404` (no draft) as above
- `413` file larger than the limit
- `415` file type not allowed or magic-bytes check failed
- `422` SVG empty/invalid after sanitizing
- `502` provider unreachable

### `PUT /api/pages/:id/draft/diagram` (Phase 3e Task 2)

Creates a diagram (draw.io/Excalidraw) in the existing draft OR overwrites it
**in place** — unlike `POST .../draft/media` above (always a new file with a
collision suffix), the editor already knows the target name here.
JSON body (deliberately WITHOUT an AJV schema, see the code comment on the
route — a validation error would otherwise itself produce a 500 instead of a
400; validation runs manually in the handler):

```json
{ "path": "_media/<name>.drawio.svg", "content": "<svg …>", "ifAbsent": false }
```

- `path` must be `_media/<name>` (one path segment, starting alphanumerically)
  with the suffix `.drawio.svg` or `.excalidraw.svg`.
- `content` is the raw SVG text — it goes through the same sanitizer
  (`sanitizeSvg`) as the media upload (metadata comments are preserved, see
  above).
- `ifAbsent: true` (new creation via slash item) makes the request fail with
  `409` if the file already exists — without it (or with `false`) it overwrites
  an existing file in place (edit button flow).

Committed to `<Seitenordner>/_media/<Name>` on the draft branch (message
"Diagramm … angelegt"/"… aktualisiert", i.e. "diagram … created"/"… updated").

- `200` `{ path: "_media/<name>" }`
- `400` `path`/`content` missing or not a string, or `path` structurally
  invalid (not `_media/<name>`, traversal, empty name)
- `403` / `404` (no draft) as above
- `409` `ifAbsent: true` AND the file already exists
- `413` diagram larger than `F451_MAX_UPLOAD_MB`
- `415` suffix not `.drawio.svg`/`.excalidraw.svg`
- `422` SVG empty/invalid after sanitizing
- `502` provider unreachable

### `GET /media/:pageId/*`

Serves a binary file from `<Seitenordner>/_media/<Wildcard>` (additional task
Phase 1e). From `main` by default — with `?ref=draft` (Task 1, Phase 2c
groundwork) from the draft branch (`draft/<pageId>`) instead, so that freshly
uploaded draft images (`POST .../draft/media`) render in the editor before the
draft is saved/merged.

- `200` binary content. Images (png/jpg/jpeg/gif/webp/svg) inline with the
  matching `Content-Type`. Document attachments (pdf/docx/xlsx/pptx/zip/txt/
  csv/md, see the upload allow list above) with the correct `Content-Type` AND
  `Content-Disposition: attachment; filename="…"; filename*=UTF-8''…` (RFC
  5987, for names with special characters). Truly unknown extensions also as a
  download, but with `application/octet-stream`. Security headers
  (`X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox;
  default-src 'none'`) are always set.
- `404` unknown page/file — with `?ref=draft` additionally if the calling user
  has no write permission on the space (the gate is **write permission**,
  consistent with draft search below, NOT read permission) or without any auth
  wiring at all (fail-closed) — no existence oracle: identical to "unknown
  page".

### `PUT /api/locks/:pageId` / `DELETE /api/locks/:pageId`

Soft lock with heartbeat (spec section 4) — **purely advisory, blocks
nothing**. TTL 2 minutes.

Ownership is compared via the stable, unique **userId** (FK to `users.id`),
NOT via the display name (`userName`, from the OIDC `name` claim) — that is not
unique, and two accounts with the same display name could otherwise take over
or delete each other's locks (P1 fix Phase 2a). `userName` remains as a pure
display field.

- `PUT` → `200` `{ heldBy, expiresAt, mine }`. Without an existing (or with an
  expired) lock, the calling user takes it over; if ANOTHER user holds a still
  fresh lock, it stays — the response nevertheless reports `200` with THEIR
  `heldBy`/`expiresAt` (not an error, just information). `mine` is computed
  server-side against the requesting userId — the client NEVER gets another
  user's userId, only this precomputed answer to "is this my lock?".
- `DELETE` → `204`, releases ONLY your own lock (someone else's or a
  non-existent lock remains untouched, idempotent).
- Both: `403` (no write permission) / `404` (page unknown).
- The current lock is additionally part of every draft response (`POST`/`GET
  .../draft` → `lock: {user, heartbeatAt, mine} | null`).

### `GET /api/search?ref=draft`

The same search route as the read API (`q`, `space`, `tag`), with the
additional parameter `ref` (`main` default, `draft` for the draft index).
Filters by **write permission**, not read permission (drafts are part of the
write workflow) — a read-only collaborator sees their space but gets no hits
from `ref=draft`. The read API (`GET /api/pages/:id`, `GET /api/search` without
`ref`) remains **main-only** — draft content never appears there.

Since Task 1 (Phase 2c groundwork), every hit (main AND draft) additionally
carries `path` — the page's `index.md` path (from `pages.path`). The editor
needs it as a unique wikilink target for the `[[` autocomplete.

**`prefix`** (boolean, optional, Phase 3a): type-ahead search — the last word
of the query matches as a word prefix (`tsquery :*`) against the unstemmed
simple part of the search vector. Default `false`.

**Rate limit** (Phase 4a Task 2, spec §7): `GET /api/search` (with or without
`ref=draft`) has its own request budget per client IP (`@fastify/rate-limit`,
default `60`/minute, configurable via `F451_RATE_LIMIT_SEARCH_MAX`, see the env
table above) — independent of the auth route budget. Exceeded →
`429 {status:'rate_limited', reason:'Zu viele Anfragen — bitte kurz warten.'}`.

## Workflow API (Phase 2d Task 3 + 4)

`routes/workflow.ts` — the rest of the write workflow after the draft (spec
§4): open a review PR, release & merge (including synchronous cleanup), resolve
the edge case "draft and main have diverged" (Task 3), and the visual diff for
the review view (Task 4, `GET .../review`). The same gate chain as the
draft/lock routes (`resolveWriteContext`, `routes/drafts.ts`) — session, space
visibility, linked account, write permission, see "Draft API (writing)" above.

**The release permission is NOT checked separately** (spec §7: permissions are
inherited, never duplicated) — `POST /release` merges with the calling user's
token; a provider `403` WHILE doing so already is the answer "no release
permission".

### `POST /api/pages/:id/review`

Opens the review PR (head `draft/<pageId>`, base `main`). Body optionally
`{ reviewers?: string[] }` (Forgejo/GitHub login names).

By default the PR body contains only title + page ID. If `F451_PUBLIC_BASE_URL`
is configured (see "Environment variables" above), a clickable link to the review view
is appended additionally:
`<F451_PUBLIC_BASE_URL>/wiki/<space>/<pageId>/review` (segments individually
`encodeURIComponent`-encoded, as in `apps/web/lib/urls.ts`).

- **`200`** `{ number, url, state: 'review', mergeable: boolean | null }` —
  **idempotent**: if an open PR with the same head/base already exists, its
  existing data is returned (no duplicate creation, no renewed reviewer
  assignment). After creation, `mergeable` is polled for up to ~5 s
  (`getPullRequest`, short budget — purely informational for display, no merge
  attempt); if it is still `null` afterwards, the provider is still computing
  mergeability (the client can call `POST /review` again later, idempotent).
- `403` / `404` as for the draft routes (gate chain).
- `409` `{error: 'kein Entwurf vorhanden'}` (no draft exists) — no draft branch
  for the page.
- `422` `{error: 'Draft has no changes', reason: 'no_changes'}` — the draft
  branch does not yet have a single commit compared to `main`
  (`countCommitsAhead`). **No PR is created.** Forgejo does in principle allow
  creating a PR without any diff, but the later `mergePullRequest` then fails
  permanently with a transient `405` until the internal ~15s retry budget is
  exhausted (`502` to the caller) — this case is intercepted here UP FRONT.
- `422` (other case) — `reviewers` contains an unknown login name (or another
  provider error during reviewer assignment): the **PR remains nevertheless**,
  only the reviewer assignment failed (server message in the `error` field, no
  `reason` field).
- `502` provider unreachable.

### `POST /api/pages/:id/release`

Release & merge. Body optionally `{ comment?: string }`.

0. Pre-check (as for `POST /review`): if the branch of the open PR does not
   have a single commit compared to `main` (`countCommitsAhead`), the route
   answers IMMEDIATELY with `422` — BEFORE any approve/merge attempt and BEFORE
   the release's own additional commits (item 1 below does not count as an
   author change). Affects PRs that were opened before this fix or
   independently of the API.
1. Best-effort **approve** before the merge (`submitPullRequestReview`,
   `event: 'approve'`). Only the **tolerated error class** — `ConflictError`,
   which is how both the self-review prohibition and "already approved" surface
   on the provider side (409/422, see `@f451/git-provider#toProviderError`) —
   is swallowed silently (logged, not aborted): the merge itself remains the
   authoritative release action. **Any other error** (network, rate limit, 5xx,
   …) does not abort either (the merge remains authoritative and follows
   anyway), but the response then additionally carries `approveWarning` (see
   below) — the reviewer must not be left believing their approval is there
   when it actually failed. Without `comment`, a standard text is sent (Forgejo
   rejects an `APPROVE` without a body with an error of its own).
2. **Merge** with the user token.
3. On success, **synchronously**: `cleanupMergedDraft` (branch, draft index
   row, lock) **and** reindexing of the page from the new `main` HEAD
   (`indexChangedFiles` with exactly the one page path) — the read view shows
   the new state immediately, without waiting for the `pull_request` webhook
   (which remains the interop/fallback path for native merges in the
   Forgejo/GitHub UI, see "Webhook setup" above). If this step fails
   exceptionally, the response is still `200` (the merge has already happened
   and is irreversible) — it is only logged, and the webhook catches up in this
   rare case.

- **`200`** `{ mergeSha, approveWarning?: string }` — `approveWarning` is ONLY
  set if the best-effort approve failed with a NOT tolerated error class (item
  1 above); the merge was successful nevertheless.
- `403` / `404` as for the draft routes (gate chain) **or** — on the merge
  attempt itself — `{error: 'Kein Freigabe-Recht auf dieses Repository'}` (no
  release permission on this repository) if the user token is not allowed to
  merge (spec: merge permission = release permission).
- `409` `{error: 'kein offener Pull Request vorhanden'}` (no open pull request
  exists) — or `{error, reason: 'conflict'}` if the PR is not mergeable (the UI
  shows the conflict notice from this and refers to `POST /draft/update`).
- `422` `{error: 'Draft has no changes', reason: 'no_changes'}` — item 0 above.
- `502` provider unreachable.

### `POST /api/pages/:id/review/request-changes`

"Änderungen anfragen" (request changes; mockup action). Body **required**
`{ comment: string }`.

- `204` — changes requested (`submitPullRequestReview`,
  `event: 'request_changes'`).
- `403` / `404` as for the draft routes (gate chain).
- `409` `{error: 'kein offener Pull Request vorhanden'}`.
- `422` — provider error passed through 1:1 (e.g. the PR author requests
  changes on their own PR — typically rejected by providers).
- `502` provider unreachable.

### `POST /api/pages/:id/draft/update`

Resolves the edge case "draft and main have diverged" (spec §4). Body
`{ strategy: 'take-main' | 'keep-mine' }`:

- **`take-main`** — discards the draft completely and creates it afresh from
  `main` (draft == main afterwards).
- **`keep-mine`** — also discards the draft branch, but immediately commits the
  previously read content back onto the draft freshly derived from `main` (the
  same save path as autosave, deterministic blob SHA).

Both strategies discard the draft branch (`discardDraft`) — a previously open
review PR is thereby closed automatically by the provider (head branch
deleted). If a PR was open, a new one is opened afterwards (the same creation
logic as `POST /review`, idempotent).

- **`200`** `{ baseSha, content, state: 'working' | 'review', pr: {number, url}
  | null, warning?: string }`.
- `403` / `404` (no draft exists) as for the draft routes (gate chain).
- `502` provider unreachable — body `{status:'error', reason, preservedContent?}`.

**Content loss window + recovery (finding 3, fix round 1):** when discarding,
the old draft branch is deleted BEFORE the new one is created (`discardDraft`
runs first) — if one of the two following steps (`createOrGetDraft` for
`take-main`/`keep-mine`, or additionally `saveDraft` for `keep-mine`) then fails
(e.g. a transient provider outage), there is no draft branch at that moment —
without special handling the response would be a generic `502` without the
edited content, and the user's work would be **silently lost**. Instead, the
`502` response in this case additionally carries `preservedContent`: the
content that was on the (now deleted) draft branch immediately BEFORE
discarding, byte-identical. **Recovery**: the client keeps `preservedContent`
on the client side and calls `POST /draft/update` again (or — as soon as a
draft exists again, e.g. after another `POST /api/pages/:id/draft` — saves
`preservedContent` directly via `PUT /api/pages/:id/draft`); nothing is lost
permanently, it only costs one more attempt. A `502` BEFORE discarding (e.g.
`discardDraft` itself fails), on the other hand, has NO `preservedContent` —
in this case the old draft branch continues to exist unchanged, there is
nothing to rescue.

**Known limitation — media loss:** images that were uploaded into the (now
discarded) draft branch via `POST .../draft/media` but never merged to `main`
are irrevocably lost with **both** strategies (`keep-mine` only preserves the
Markdown **text**, not the binary files themselves) — **no silent loss**: if
such files exist, the response carries a `warning` field with the affected
paths, and the UI displays it. The author has to upload the affected images
again afterwards.

**The editor's lock is deleted along with the discard** (`discardDraft` cleans
up branch, draft index **and** lock) — no special handling needed, the editor
heartbeats again on every interaction anyway (`PUT /api/locks/:pageId`).

### `GET /api/pages/:id/review` (Phase 2d Task 4)

Returns the **visual diff** for the review view: main state vs. draft branch,
rendered block by block via `diffMarkdown` (`@f451/markdown`, see
`packages/markdown/src/diff.ts`). Works on the RAW Markdown states
(`provider.readFile(…, 'main')` / `readFile(…, draftBranch)`), not on the index
HTML — the draft index only exists after the first autosave and its HTML is
built with a single-page resolver; the diff renders its blocks itself via the
shared pipeline.

- **`200`** `{ pr: {number, url, state, mergeable, title}, authorName: string,
  diff: MarkdownDiff, page: {id, space, title} }`.
  - `authorName` comes from the last commit author of the draft branch
    (`listCommits(…, {ref: draftBranch, limit: 1})`) — according to the
    `@f451/git-provider` contract, `PullRequestInfo` carries no author; the
    last commit is the best available substitute (usually identical to the PR
    creator).
  - `diff.blocks[].html` is already fully sanitized (see
    `packages/markdown/README.md` or the module comment in `diff.ts`) — the
    route passes it through unchanged, no further escaping/sanitizing here.
  - `resolveImage` is passed through to `diffMarkdown` (`/media/<pageId>/…`,
    the same path rule as in normal page rendering). Since finding 2 (fix
    round 1), `resolveLink` is wired up as well: a space-wide `LinkResolver`
    (`indexer/resolve-links.ts`) is built per call from the DB index
    (`ref IN ('main', 'draft')`, deduplicated on `id` — the main row wins on
    conflict, draft-only rows cover brand-new pages not yet merged).
    `resolveLink`/`resolveImage` themselves are shared constructions
    (`buildResolveLink`/`buildResolveImage`) that `upsertPage`
    (`indexer/index-space.ts`) uses too.
- `403` / `404` as for the draft routes (gate chain).
- **`404`** `{status: 'not_found', reason: 'kein offenes Review'}` (no open
  review) — **no** open PR with head `draft/<pageId>`/base `main` (regardless
  of whether a draft branch exists at all: without an open PR there is nothing
  to review).
- `502` provider unreachable.

**Draft-only pages (Phase 2d Task 5, "+ New page") before their first release**
(fix, Task 8 — found by E2E): such a page has NO file on `main` yet.
`readFile(…, 'main')` throws a `NotFoundError` on the provider side for this —
it is specifically caught HERE and treated as an empty main document
(`content: ''`), NOT translated into a 502 like a real provider outage. The
diff then shows the complete draft content as `added` blocks (comparison
against an empty document, like a diff against `/dev/null`) — without this
catch, "new page → request review" was not possible.

**Backlog — reviewer list:** `PullRequestInfo` (`@f451/git-provider`) currently
carries no reviewer list; Forgejo/GitHub do include `requested_reviewers` in
the PR response, but `packages/git-provider` is deliberately **not** part of
this task (not in the file scope, see the Task 4 brief) — an extension by
`PullRequestInfo.reviewers?: string[]` (both providers + its own MockAgent test
for `packages/git-provider`) remains open for a follow-up task. Until then,
`GET /review` returns no reviewer list.

**Backlog / known simplifications of the diff engine** (first run, see the
comment in `packages/markdown/src/diff.ts` for details):

- A changed **paragraph** shows a word diff of the **Markdown source** (not of
  the rendered rich text) — `**fett**` (bold) appears in the diff as a string
  of characters, not as text displayed in bold. This way formatting changes
  themselves remain visible without having to build a separate rich-text diff.
- The table cell comparison goes purely by row/column index — **no** reordering
  detection (a moved row appears as row removed + row new, not as "moved").
- `resolveLink` has been wired up in `GET /review` since finding 2 (fix
  round 1) (space-wide `LinkResolver` from the DB index, see above) —
  wikilinks/relative links to existing space pages (main **or** draft-only)
  resolve in the diff; only targets that really do not exist still appear as
  `missing-page` or `broken-link`.
- No syntax highlighting in the code block diff, no "moved" detection at block
  level (YAGNI, plan Global Constraints).

## Error format (Phase 4a Task 1)

Every error response of this API — whether from a handler itself
(`reply.code(…).send(…)`) or from a thrown/Fastify-internal error — has the
same shape `{ status: string, reason: string }`. Two central places ensure that
this also applies to errors NOT worded by the handlers themselves
(`src/error-format.ts`, `src/app.ts`):

- **`app.setErrorHandler(formatErrorReply)`** — applies to everything Fastify
  throws AFTER routing (AJV validation errors, `bodyLimit`, JSON parse errors,
  rate limit exceeded, unhandled exceptions in handlers). Consistently
  translates Fastify's old format (`{statusCode,error,message}`) into the
  `{status,reason}` format:
  - AJV validation error → `400 {status:'bad_request', reason: <AJV message>}`.
  - `413` (body over the configured limit) → `413 {status:'payload_too_large', reason:'Request-Body zu groß.'}` (request body too large).
  - `429` (rate limit, see "Rate limit" under auth/search above) →
    `429 {status:'rate_limited', reason:'Zu viele Anfragen — bitte kurz warten.'}`.
  - Any other `4xx` (e.g. `415` for an invalid `Content-Type`,
    `FST_ERR_CTP_INVALID_MEDIA_TYPE`/`FST_ERR_CTP_EMPTY_JSON_BODY`) — the
    semantic status code is PRESERVED (`415` stays `415`, no forcing to `400`),
    only the body is normalised to `{status:'bad_request', reason:'Ungültiger Request-Body.'}` (invalid request body).
  - Real `5xx` → fully logged on the server side, generic to the outside:
    `500 {status:'error', reason:'Interner Fehler.'}` (internal error; no
    message leak).
  - Handlers that send their error response themselves (e.g. webhook
    `{status:'ignored'}`, 502 provider error paths) NEVER go through this
    handler — their behaviour is unchanged.
- **`app.setNotFoundHandler(...)`** — unknown routes (no handler registered)
  throw NO error; Fastify would otherwise answer directly with its old format;
  the custom handler instead returns
  `404 {status:'not_found', reason:'Unbekannte Route.'}` (unknown route).
  Affects ONLY unregistered paths — existing domain 404s of individual routes
  (e.g. "unknown page") keep their own `reason`, `/api/openapi.json`/`/api/docs`
  remain reachable unchanged.
- **`frameworkErrors: handleFrameworkError`** (Fastify constructor option,
  `app.ts`) — the only place for three error classes that Fastify throws BEFORE
  routing and that reach neither `setErrorHandler` nor `setNotFoundHandler`:
  `FST_ERR_BAD_URL` (`400`, broken percent-encoding, e.g. `/%zz`),
  `FST_ERR_MAX_PARAM_LENGTH` (`414`, a path parameter over `maxParamLength`,
  default 100 — actually reachable with long percent-encoded `path:` IDs) and
  `FST_ERR_ASYNC_CONSTRAINT` (`500`, unreachable in this project — no route
  constraints configured). Here too the semantic status code is preserved
  (`414` stays `414`), only the body is normalised to
  `{status:'bad_request', reason:'Ungültige URL.'}` (invalid URL) (`5xx` as in
  the 500 branch above: logged, generic body).

## Tests

A large part of the tests (indexer, webhooks, admin, read API, lifecycle) runs
against real Postgres and Forgejo testcontainers. Before every test run in this
shell:

```bash
# Node 22; the two variables only with Podman
export DOCKER_HOST="unix://$(podman machine inspect --format '{{.ConnectionInfo.PodmanSocket.Path}}')"
export TESTCONTAINERS_RYUK_DISABLED=true
pnpm test
```

Docker or Podman (`podman machine start`) must be running. `TESTCONTAINERS_RYUK_DISABLED=true`
is necessary because the Ryuk cleanup container of Testcontainers does not start
reliably under Podman — instead, the containers are stopped by the `afterAll`
hooks of the respective test files themselves.

`test/lifecycle.test.ts` is the end-to-end proof of the interplay of all
modules: seed repo → full reindex → page readable via API → external change +
webhook → page updated → external deletion + webhook → 404 → disposability
proof (empty all index tables → `POST /admin/reindex` → identical state).

Since Phase 2d Task 8, **`test/helpers/mock-idp.ts`** has a test control
endpoint `POST /test/user` (`{sub?, email?, name?}`) that switches the identity
the mock IdP returns at the NEXT login — needed by
`apps/web/e2e/workflow.spec.ts`, which logs in two REAL, independent identities
(author/reviewer) in two separate browser contexts, but cannot control the mock
IdP itself (running in the `start-stack.ts` subprocess) directly from the
separate Playwright test process. Not a production code path, exclusively test
infrastructure.

`test/auth-lifecycle.test.ts` is the auth equivalent: mock IdP login (a custom
OIDC provider started in the test, `test/helpers/mock-idp.ts`) → `/api/me` →
space without a provider link invisible (empty space list, tree/page 404)
→ Forgejo connect flow (the OAuth endpoint itself is mocked, but returns a real
access token of a Forgejo user created in the testcontainer as its result) →
space visible, page readable → logout → 401. Additionally a grep probe that the
plain-text token does not appear in any log line (for this test the Fastify
logger writes to its own stream instead of stdout).
The other `auth-*.test.ts` files cover the individual building blocks in
isolation (crypto, sessions, OIDC login, provider linking, permission
inheritance).

`test/draft-lifecycle.test.ts` is the draft equivalent (Phase 2a Task 6,
acceptance criterion of the phase): create draft → heartbeat lock → save twice
(second save with the `newSha` of the first) → Git log shows the user as the
real commit author → a SECOND Forgejo user pushes directly (without the API) to
the same draft branch → save with the now stale `baseSha` → `409` with the
current (externally pushed) state, the branch stays unchanged (no silent
overwrite) → image upload → draft findable via `GET /api/search?ref=draft` →
discard → branch, draft index rows (`ref='draft'`, checked by direct DB query)
and lock completely gone. The granular individual cases (all permission gates,
lock takeover, SVG sanitizing in detail, magic bytes …) are already covered in
`drafts-routes.test.ts`, `locks-routes.test.ts` and
`drafts-media-routes.test.ts` — this test proves the interplay of the real
`buildApp` composition, not the individual building blocks again.
