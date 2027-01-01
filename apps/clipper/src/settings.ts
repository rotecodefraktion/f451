import { ALL_SITES } from './address.js'
import type { Preset } from './preset.js'

const ADDRESS_KEY = 'f451Address'
const PRESET_KEY = 'f451Preset'

export async function storedAddress(): Promise<string | undefined> {
  const value: unknown = (await chrome.storage.local.get(ADDRESS_KEY))[ADDRESS_KEY]
  return typeof value === 'string' ? value : undefined
}

export async function storeAddress(address: string): Promise<void> {
  await chrome.storage.local.set({ [ADDRESS_KEY]: address })
}

export async function storedPreset(): Promise<Preset | undefined> {
  return (await chrome.storage.local.get(PRESET_KEY))[PRESET_KEY] as Preset | undefined
}

export async function storePreset(preset: Preset | undefined): Promise<void> {
  if (preset) await chrome.storage.local.set({ [PRESET_KEY]: preset })
  else await chrome.storage.local.remove(PRESET_KEY)
}

export function mayLoadAllImages(): Promise<boolean> {
  return chrome.permissions.contains({ origins: [ALL_SITES] })
}
