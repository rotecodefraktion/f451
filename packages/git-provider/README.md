# @f451/git-provider

One contract (`GitProvider`), two implementations: `ForgejoProvider` and `GitHubProvider`.
Both speak the same API (readFile/writeFile/listTree/branches/PRs/commits) and throw
the same error contract, so that the wiki app stays provider-agnostic.

## Usage

```ts
import { ForgejoProvider, GitHubProvider, ConflictError } from '@f451/git-provider'

const forgejo = new ForgejoProvider({ baseUrl: 'https://git.firma.de', token })
const github = new GitHubProvider({ token }) // baseUrl optional, default api.github.com

const repo = { provider: 'forgejo', owner: 'acme', repo: 'wiki' } as const

const file = await forgejo.readFile(repo, 'docs/intro.md', 'main')

try {
  await forgejo.writeFile(repo, 'docs/intro.md', newContent, {
    branch: 'main',
    message: 'docs: update intro',
    sha: file.sha, // known state — on mismatch: ConflictError
  })
} catch (err) {
  if (err instanceof ConflictError) {
    // autosave 409 flow: the user has to reload/merge (spec section 9)
  }
}
```

## Tests

- **Contract suite (local, Forgejo container):** `pnpm test` starts Forgejo via Testcontainers
  and also runs automatically in CI on every push/PR. Podman users need the
  env vars from `apps/api/README.md`, section "Tests" (`DOCKER_HOST` + `TESTCONTAINERS_RYUK_DISABLED=true`).
- **GitHub live contract (manual, destructive-additive):**
  `GITHUB_CONTRACT=1 GITHUB_CONTRACT_TOKEN=… GITHUB_CONTRACT_REPO=owner/repo pnpm --filter @f451/git-provider test:contract:github`
  **Warning:** The target repo must be fresh/auto-initialized (main + README) — the run
  creates branches, files and PRs and is additive, not isolated. Do not use a production repo.
  In CI this test runs only manually via `workflow_dispatch` (input `github_live_contract`,
  secrets `GH_CONTRACT_TOKEN`/`GH_CONTRACT_REPO`).

## Error contract

| HTTP status      | Error type      | Meaning                                    |
| ----------------- | --------------- | ------------------------------------------- |
| 404                | `NotFoundError`  | File/branch/PR/repo does not exist          |
| 409                | `ConflictError`  | SHA conflict on write, PR not mergeable     |
| 422 (GitHub)       | `ConflictError`  | GitHub reports SHA mismatches as 422, treated as a conflict |
| other error        | `ProviderError`  | Base class, carries `status` and `body`     |
