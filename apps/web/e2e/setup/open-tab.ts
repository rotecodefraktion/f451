import type { BrowserContext, Page } from '@playwright/test'

/**
 * Resolves when React has taken over the server-rendered page. Before that a
 * button is visible and clickable for Playwright, but nothing reacts to it —
 * on a slow machine the click or key press is simply lost. Rendered page
 * content (`.page-body`) is plain HTML that React never touches.
 */
async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('button'))
      .filter((button) => !button.closest('.page-body'))
      .every((button) => Object.keys(button).some((key) => key.startsWith('__reactProps'))),
  )
  // Effects (global shortcuts such as ⌘K) run right after; idle means they did.
  await page.evaluate(() => new Promise<void>((done) => requestIdleCallback(() => done(), { timeout: 2_000 })))
}

/** Like `context.newPage()`, but `goto`, `reload` and `waitForURL` return only
 *  once the page reacts to input. */
export async function openTab(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  const { goto, reload, waitForURL } = page
  page.goto = async (...args) => {
    const response = await goto.apply(page, args)
    await hydrated(page)
    return response
  }
  page.reload = async (...args) => {
    const response = await reload.apply(page, args)
    await hydrated(page)
    return response
  }
  page.waitForURL = async (...args) => {
    await waitForURL.apply(page, args)
    await hydrated(page)
  }
  return page
}
