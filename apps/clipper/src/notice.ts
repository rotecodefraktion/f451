import { isNotice, localisePage, NOTICES } from './messages.js'

localisePage()
const notice = new URLSearchParams(location.search).get('notice')
document.querySelector('#notice')!.textContent = chrome.i18n.getMessage(NOTICES[isNotice(notice) ? notice : 'failed'])
