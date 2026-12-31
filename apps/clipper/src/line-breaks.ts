/** Line breaks that a page shows only through its CSS (`white-space`) are lost
 *  outside of it. Puts `<br>` in their place, in the copy. The style is read
 *  from the original texts: a copy has none.
 *  `originals` and `copies` are the same texts in the same order. */
export function keepLineBreaks(originals: Text[], copies: Text[]): void {
  if (originals.length !== copies.length) return
  originals.forEach((original, index) => {
    if (!original.data.includes('\n') || !showsLineBreaks(original)) return
    const copy = copies[index]
    const parts = copy.data.split('\n').flatMap((line, n) => (n ? [copy.ownerDocument.createElement('br'), line] : [line]))
    copy.replaceWith(...parts)
  })
}

export function textsIn(root: Node): Text[] {
  if (root instanceof Text) return [root]
  const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) texts.push(walker.currentNode as Text)
  return texts
}

function showsLineBreaks(text: Text): boolean {
  const parent = text.parentElement
  if (!parent || parent.closest('pre, textarea, script, style')) return false
  if (!/^(?:pre|break-spaces)/.test(getComputedStyle(parent).whiteSpace)) return false
  // Between blocks the line break is only the layout of the page's source.
  return text.data.trim() !== '' || (isInline(text.previousSibling) && isInline(text.nextSibling))
}

function isInline(node: Node | null): boolean {
  if (node instanceof Element) return getComputedStyle(node).display.startsWith('inline')
  return node instanceof Text
}
