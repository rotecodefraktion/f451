/** `markup` without its tags. An unterminated tag at the end is dropped too, so
 *  the result never contains a `<` and no tag can be left over. */
export function stripTags(markup: string): string {
  const [text = '', ...rest] = markup.split('<')
  return rest.reduce((out, part) => {
    const end = part.indexOf('>')
    return end < 0 ? out : out + part.slice(end + 1)
  }, text)
}
