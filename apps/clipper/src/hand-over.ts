import type { Clip } from './clip.js'
import type { Preset } from './preset.js'

/** Posts the clip to the f451 page until it answers, at most 20 seconds;
 *  resolves to whether it did. Injected into the f451 tab as source text, so it
 *  must not use anything from this module or its imports. */
export function handOver(clip: Clip, f451Origin: string, preset: Preset | null): Promise<boolean> {
  return new Promise((resolve) => {
    // The tab may have moved on to another site since it was checked.
    if (location.origin !== f451Origin) {
      resolve(false)
      return
    }
    const post = () => window.postMessage({ type: 'f451-clip', version: 1, clip, preset }, f451Origin)
    const finish = (received: boolean) => {
      clearInterval(repeat)
      clearTimeout(limit)
      window.removeEventListener('message', onMessage)
      resolve(received)
    }
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== f451Origin) return
      if (event.data?.type === 'f451-clip-received' && event.data.version === 1) finish(true)
    }
    window.addEventListener('message', onMessage)
    const repeat = setInterval(post, 250)
    const limit = setTimeout(() => finish(false), 20_000)
    post()
  })
}
