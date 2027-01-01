/** Problems the user is told about, with their text in `_locales`. */
export const NOTICES = {
  unreadable: 'noticeUnreadable',
  empty: 'noticeEmpty',
  handOver: 'noticeHandOver',
  failed: 'noticeFailed',
} as const

export type Notice = keyof typeof NOTICES

export function isNotice(value: string | null): value is Notice {
  return value !== null && Object.hasOwn(NOTICES, value)
}

/** Fills the elements marked with `data-i18n` on one of the extension's pages. */
export function localisePage(): void {
  document.documentElement.lang = chrome.i18n.getUILanguage()
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    element.textContent = chrome.i18n.getMessage(element.dataset.i18n ?? '')
  }
}
