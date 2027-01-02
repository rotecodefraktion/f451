import { hostPattern, isWebAddress } from './address.js'
import { buildClip } from './clip.js'
import type { CollectResult } from './collect.js'
import { fetchImage } from './fetch-image.js'
import { handOver } from './hand-over.js'
import { loadImages, MAX_IMAGE_BYTES, type ImageResult } from './images.js'
import { NOTICES, type Notice } from './messages.js'
import { mayLoadAllImages, storedAddress, storedPreset } from './settings.js'

const MENU_ID = 'clip-selection'
const IMAGE_TIMEOUT_MS = 15_000
const PAGE_TIMEOUT_MS = 60_000

/** Tabs being clipped, so that a double click does not clip twice. */
const working = new Set<number>()

chrome.runtime.onInstalled.addListener(() => {
  // Firefox keeps the entry across updates; creating it again would fail.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: chrome.i18n.getMessage('menuClipSelection'),
      contexts: ['selection'],
    })
  })
})

chrome.action.onClicked.addListener((tab) => {
  void run(tab, 0)
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  // The selection may be inside a frame.
  if (info.menuItemId === MENU_ID && tab) void run(tab, info.frameId ?? 0)
})

async function run(tab: chrome.tabs.Tab, frameId: number): Promise<void> {
  const tabId = tab.id
  if (tabId === undefined || working.has(tabId)) return
  working.add(tabId)
  try {
    const problem = await clipTab(tab, tabId, frameId)
    await setBadge(tabId, '')
    if (problem) await showNotice(tabId, problem)
  } catch (error) {
    console.error(error)
    await showNotice(tabId, 'failed')
  } finally {
    working.delete(tabId)
  }
}

/** Clips the tab; returns what to tell the user if that did not work. */
async function clipTab(tab: chrome.tabs.Tab, tabId: number, frameId: number): Promise<Notice | undefined> {
  const f451 = await storedAddress()
  if (!f451 || !(await chrome.permissions.contains({ origins: [hostPattern(f451)] }))) {
    await chrome.runtime.openOptionsPage()
    return undefined
  }
  if (!isWebAddress(tab.url)) return 'unreadable'

  await setBadge(tabId, '…')
  const target = { tabId, frameIds: [frameId] }
  const marker = `f451-image-${crypto.randomUUID()}`
  const page = await readPage(target, marker)
  if (page.status !== 'ok') return page.status

  const images = await loadImages(
    page.images.map(({ address }) => address),
    {
      pageOrigin: page.origin,
      allSites: await mayLoadAllImages(),
      usedBytes: new Blob([page.html]).size,
      load: (address, route) => (route === 'tab' ? fetchInTab(target, address) : fetchHere(address)),
      // Any call of an extension API also keeps the service worker from being
      // stopped for idleness, which waiting for `fetch` alone does not.
      onProgress: () => setBadge(tabId, '…'),
    },
  )
  // The address of the tab, not of a frame inside it.
  const clip = buildClip(page, tab.url, marker, images)

  const clipPage = `${f451}/clip`
  const opened = await chrome.tabs.create({
    url: clipPage,
    index: tab.index + 1,
    windowId: tab.windowId,
    openerTabId: tabId,
  })
  if (opened.id === undefined) return 'handOver'
  const state = await waitForPage(opened.id, clipPage)
  if (state === 'closed') return undefined
  if (state === 'timeout') return 'handOver'
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: opened.id },
      func: handOver,
      // `null`, because `undefined` is no valid argument here.
      args: [clip, f451, (await storedPreset()) ?? null],
    })
    return injection?.result ? undefined : 'handOver'
  } catch (error) {
    // For example the browser's error page if f451 cannot be reached.
    console.error(error)
    return 'handOver'
  }
}

async function readPage(target: { tabId: number; frameIds: number[] }, marker: string): Promise<CollectResult> {
  try {
    await chrome.scripting.executeScript({ target, files: ['collect.js'] })
  } catch (error) {
    // The browser refuses its own pages, the extension stores and PDF viewers.
    console.warn(error)
    return { status: 'unreadable' }
  }
  const [injection] = await chrome.scripting.executeScript({
    target,
    func: (text: string) => globalThis.f451Collect(text),
    args: [marker],
  })
  if (!injection?.result) throw new Error('Reading the page returned nothing')
  return injection.result
}

async function fetchInTab(target: { tabId: number; frameIds: number[] }, address: string): Promise<ImageResult> {
  try {
    const [injection] = await chrome.scripting.executeScript({
      target,
      func: fetchImage,
      args: [address, MAX_IMAGE_BYTES, IMAGE_TIMEOUT_MS, 'same-origin'],
    })
    return injection?.result ?? { omitted: 'error' }
  } catch {
    return { omitted: 'error' }
  }
}

/** Without cookies: other hosts need not learn who clips. */
function fetchHere(address: string): Promise<ImageResult> {
  return fetchImage(address, MAX_IMAGE_BYTES, IMAGE_TIMEOUT_MS, 'omit')
}

/** Waits until the tab shows the page. Asks instead of listening for
 *  `tabs.onUpdated`: the page may be ready before a listener is, and Firefox
 *  reports the empty page of a new tab as complete, too. */
async function waitForPage(tabId: number, address: string): Promise<'ready' | 'closed' | 'timeout'> {
  const deadline = Date.now() + PAGE_TIMEOUT_MS
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId).catch(() => undefined)
    if (!tab) return 'closed'
    if (tab.status === 'complete' && tab.url?.startsWith(address)) return 'ready'
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return 'timeout'
}

async function setBadge(tabId: number, text: string): Promise<void> {
  // The tab may have been closed in the meantime.
  await chrome.action.setBadgeText({ tabId, text }).catch(() => {})
}

/** A badge alone is easily missed, and on the pages concerned the extension
 *  cannot show anything itself; hence a small window, or a tab on iOS, where
 *  Safari has no windows to create. */
async function showNotice(tabId: number, notice: Notice): Promise<void> {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: '#c8102e' }).catch(() => {})
  await setBadge(tabId, '!')
  await chrome.action.setTitle({ tabId, title: chrome.i18n.getMessage(NOTICES[notice]) }).catch(() => {})
  const url = chrome.runtime.getURL(`notice.html?notice=${notice}`)
  if (chrome.windows?.create) await chrome.windows.create({ url, type: 'popup', width: 460, height: 220 })
  else await chrome.tabs.create({ url })
}
