import { ALL_SITES } from './address.js'

const ADDRESS_KEY = 'f451Address'

export async function storedAddress(): Promise<string | undefined> {
  const value: unknown = (await chrome.storage.local.get(ADDRESS_KEY))[ADDRESS_KEY]
  return typeof value === 'string' ? value : undefined
}

export async function storeAddress(address: string): Promise<void> {
  await chrome.storage.local.set({ [ADDRESS_KEY]: address })
}

export function mayLoadAllImages(): Promise<boolean> {
  return chrome.permissions.contains({ origins: [ALL_SITES] })
}
