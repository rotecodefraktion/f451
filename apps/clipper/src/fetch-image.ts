import type { ImageResult } from './images.js'

/** Loads one image as base64. Runs in the extension and, injected, in the
 *  clipped tab: the browser passes on only the source text of this function, so
 *  it must not use anything from this module or its imports. */
export async function fetchImage(
  address: string,
  maxBytes: number,
  timeoutMs: number,
  credentials: RequestCredentials,
): Promise<ImageResult> {
  try {
    const response = await fetch(address, { credentials, signal: AbortSignal.timeout(timeoutMs) })
    if (!response.ok) return { omitted: 'error' }
    if (Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel()
      return { omitted: 'size' }
    }
    const blob = await response.blob()
    if (blob.size === 0) return { omitted: 'error' }
    if (blob.size > maxBytes) return { omitted: 'size' }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    return { type: blob.type, size: blob.size, data: dataUrl.slice(dataUrl.indexOf(',') + 1) }
  } catch {
    return { omitted: 'error' }
  }
}
