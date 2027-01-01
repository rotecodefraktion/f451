import type { GitProvider, RepoRef } from '@f451/git-provider'

/**
 * Forgejo closes a pull request asynchronously after its head branch is deleted,
 * up to two seconds later. Until then `findOrCreateOpenPr` (`routes/workflow.ts`)
 * would take it for the review of a branch created anew under the same name.
 * Forgejo then closes it, and the page is left without a review (f451#196).
 */

const POLL_BUDGET_MS = 10_000
const POLL_START_MS = 250

/** Only what is needed of a logger, so that tests can pass a stub. */
export interface WaitForPrClosedLogger {
  warn(obj: Record<string, unknown>, msg: string): void
}

/** `now` and `sleep` are injectable, so that tests need not wait. */
export interface WaitForPrClosedDeps {
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  log?: WaitForPrClosedLogger
}

/**
 * Waits until pull request `number` is no longer open. Asks for its own state:
 * while the branch is missing, Forgejo lists the pull request with the head
 * `refs/pull/<number>/head`, so a search by branch does not find it.
 * Gives up after ten seconds without an error: the caller then works with the
 * old pull request as if it were current. If the provider closes it later after
 * all, requesting the review again opens a new one.
 */
export async function waitForPrClosed(
  provider: GitProvider,
  repo: RepoRef,
  number: number,
  deps: WaitForPrClosedDeps = {},
): Promise<void> {
  const now = deps.now ?? Date.now
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const deadline = now() + POLL_BUDGET_MS
  let delay = POLL_START_MS
  for (;;) {
    if ((await provider.getPullRequest(repo, number)).state !== 'open') return
    const remaining = deadline - now()
    if (remaining <= 0) {
      deps.log?.warn(
        { prNumber: number, budgetMs: POLL_BUDGET_MS },
        'waitForPrClosed: poll budget used up, the old pull request is still open',
      )
      return
    }
    await sleep(Math.min(delay, remaining))
    delay *= 2
  }
}
