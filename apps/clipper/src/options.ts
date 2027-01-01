import { ALL_SITES, checkF451Address, hostPattern } from './address.js'
import { localisePage } from './messages.js'
import { mayLoadAllImages, storeAddress, storedAddress } from './settings.js'

const form = document.querySelector<HTMLFormElement>('#address-form')!
const input = document.querySelector<HTMLInputElement>('#address')!
const addressStatus = document.querySelector<HTMLElement>('#address-status')!
const imagesToggle = document.querySelector<HTMLButtonElement>('#images-toggle')!
const imagesStatus = document.querySelector<HTMLElement>('#images-status')!

// Kept here because a permission request must directly follow the click: Firefox
// refuses it after an `await`.
let savedAddress: string | undefined
let imagesAllowed = false

/** Safari asks for each website and ignores a request for all of them. */
const IS_SAFARI = chrome.runtime.getURL('').startsWith('safari-web-extension:')

form.addEventListener('submit', (event) => {
  event.preventDefault()
  const check = checkF451Address(input.value)
  if (!check.ok) {
    showAddressStatus(check.reason === 'insecure' ? 'addressInsecure' : 'addressInvalid')
    return
  }
  const { address } = check
  chrome.permissions
    .request({ origins: [hostPattern(address)] })
    .then((granted) => (granted ? saveAddress(address) : showAddressStatus('addressRefused')))
    .catch((error: unknown) => {
      console.error(error)
      showAddressStatus('addressRefused')
    })
})

imagesToggle.addEventListener('click', () => {
  const permission = { origins: [ALL_SITES] }
  const change = imagesAllowed ? chrome.permissions.remove(permission) : chrome.permissions.request(permission)
  change.catch(console.error).then(showImagePermission).catch(console.error)
})

async function saveAddress(address: string): Promise<void> {
  const previous = savedAddress
  await storeAddress(address)
  savedAddress = address
  input.value = address
  showAddressStatus('addressSaved', address)
  if (previous && hostPattern(previous) !== hostPattern(address)) {
    // Only one address at a time. Fails if "all websites" covers it, which is fine.
    await chrome.permissions.remove({ origins: [hostPattern(previous)] }).catch(() => {})
  }
}

function showAddressStatus(message: string, address?: string): void {
  addressStatus.textContent = chrome.i18n.getMessage(message, address)
}

async function showImagePermission(): Promise<void> {
  imagesAllowed = await mayLoadAllImages()
  imagesToggle.textContent = chrome.i18n.getMessage(imagesAllowed ? 'imagesWithdraw' : 'imagesAllow')
  imagesStatus.textContent = chrome.i18n.getMessage(imagesAllowed ? 'imagesAllowed' : 'imagesNotAllowed')
}

async function showSavedAddress(): Promise<void> {
  savedAddress = await storedAddress()
  if (savedAddress) input.value = savedAddress
}

localisePage()
if (IS_SAFARI) {
  imagesToggle.hidden = true
  document.querySelector<HTMLElement>('#images-safari')!.hidden = false
}
showSavedAddress().catch(console.error)
showImagePermission().catch(console.error)
