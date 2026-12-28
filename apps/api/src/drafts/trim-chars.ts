/** `text` without trailing characters from `chars`. A loop instead of `/[x]+$/`, which
 *  backtracks quadratically on long runs of `x` that are not at the end. */
export function trimEndChars(text: string, chars: string): string {
  let end = text.length
  while (end > 0 && chars.includes(text[end - 1]!)) end--
  return text.slice(0, end)
}

/** `text` without leading and trailing characters from `chars` (see `trimEndChars`). */
export function trimChars(text: string, chars: string): string {
  let start = 0
  while (start < text.length && chars.includes(text[start]!)) start++
  return trimEndChars(text.slice(start), chars)
}
