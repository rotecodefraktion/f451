import { ALL_SITES, checkF451Address, hostPattern } from './address.js'
import { localisePage } from './messages.js'
import { loadPages, loadSpaces, type Loaded } from './preset.js'
import { mayLoadAllImages, storeAddress, storedAddress, storedPreset, storePreset } from './settings.js'

const form = document.querySelector<HTMLFormElement>('#address-form')!
const input = document.querySelector<HTMLInputElement>('#address')!
const addressStatus = document.querySelector<HTMLElement>('#address-status')!
const presetFields = document.querySelector<HTMLElement>('#preset-fields')!
const spaceSelect = document.querySelector<HTMLSelectElement>('#space')!
const parentSelect = document.querySelector<HTMLSelectElement>('#parent')!
const presetStatus = document.querySelector<HTMLElement>('#preset-status')!
const presetRetry = document.querySelector<HTMLElement>('#preset-retry')!
const imagesToggle = document.querySelector<HTMLButtonElement>('#images-toggle')!
const imagesStatus = document.querySelector<HTMLElement>('#images-status')!

// Kept here because a permission request must directly follow the click: Firefox
// refuses it after an `await`.
let savedAddress: string | undefined
let imagesAllowed = false
/** Counts the loads of spaces and pages, so that a late answer is dropped. */
let presetLoad = 0

/** Safari asks for each website and ignores a request for all of them. */
const IS_SAFARI = chrome.runtime.getURL('').startsWith('safari-web-extension:')
/** Safari on iPad calls itself a Mac, but no Mac has a touchscreen. */
const IS_IOS = IS_SAFARI && navigator.maxTouchPoints > 0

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

spaceSelect.addEventListener('change', () => {
  const space = spaceSelect.value
  savePreset(space, '')
    .then(() => showPages(space, ''))
    .catch(console.error)
})

parentSelect.addEventListener('change', () => {
  savePreset(spaceSelect.value, parentSelect.value).catch(console.error)
})

document.querySelector('#preset-reload')!.addEventListener('click', () => {
  showPreset().catch(console.error)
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
  // Space and page belong to the f451 they were chosen in.
  if (previous && previous !== address) await storePreset(undefined)
  await showPreset()
}

async function savePreset(space: string, parentId: string): Promise<void> {
  await storePreset(space ? { space, parentId } : undefined)
  showPresetStatus(space ? 'presetSaved' : 'presetCleared')
}

/** Fills the two fields from f451 and selects what is stored. */
async function showPreset(): Promise<void> {
  const address = savedAddress
  document.querySelector<HTMLElement>('#preset')!.hidden = !address
  if (!address) return
  const run = ++presetLoad
  presetFields.hidden = true
  presetRetry.hidden = true
  showPresetStatus('presetLoading')
  const [preset, spaces] = await Promise.all([storedPreset(), loadSpaces(address)])
  if (run !== presetLoad) return
  if (!spaces.ok) return showPresetProblem(address, spaces)

  fill(spaceSelect, 'presetNoSpace', spaces.value.map(({ id, name }) => [id, name]))
  presetFields.hidden = false
  const known = !preset || spaces.value.some(({ id }) => id === preset.space)
  const space = preset && known ? preset.space : ''
  spaceSelect.value = space
  showPresetStatus(known ? undefined : 'presetGone')
  await showPages(space, preset?.parentId ?? '')
}

async function showPages(space: string, parentId: string): Promise<void> {
  const address = savedAddress
  const run = ++presetLoad
  parentSelect.disabled = true
  fill(parentSelect, 'presetNoParent', [])
  if (!space || !address) return
  const pages = await loadPages(address, space)
  if (run !== presetLoad) return
  if (!pages.ok) return showPresetProblem(address, pages)

  // Non-breaking spaces, which the browser keeps.
  fill(parentSelect, 'presetNoParent', pages.value.map(({ id, title, depth }) => [id, '\u00a0'.repeat(3 * depth) + title]))
  parentSelect.disabled = false
  if (pages.value.some(({ id }) => id === parentId)) parentSelect.value = parentId
  else if (parentId) showPresetStatus('presetGone')
}

function showPresetProblem(address: string, problem: Loaded<unknown> & { ok: false }): void {
  presetFields.hidden = true
  presetRetry.hidden = false
  document.querySelector<HTMLAnchorElement>('#preset-open')!.href = address
  showPresetStatus(problem.reason === 'signedOut' ? 'presetSignedOut' : 'presetFailed')
}

function showPresetStatus(message: string | undefined): void {
  presetStatus.textContent = message ? chrome.i18n.getMessage(message) : ''
}

function fill(select: HTMLSelectElement, emptyLabel: string, options: [value: string, label: string][]): void {
  select.replaceChildren(
    new Option(chrome.i18n.getMessage(emptyLabel), ''),
    ...options.map(([value, label]) => new Option(label, value)),
  )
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
  document.querySelector<HTMLElement>(IS_IOS ? '#images-ios' : '#images-safari')!.hidden = false
}
showSavedAddress().then(showPreset).catch(console.error)
showImagePermission().catch(console.error)
