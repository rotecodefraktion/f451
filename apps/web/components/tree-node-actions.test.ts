import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('../lib/i18n/provider.js', () => ({ useT: () => ({ t: (key: string) => key, locale: 'en' }) }))

const { TreeNodeActions } = await import('./tree-node-actions')

describe('TreeNodeActions', () => {
  it('renders no dialog and no page list while closed', () => {
    // The tree contains it once per page: a list in here makes the document
    // grow with the square of the number of pages.
    const allNodes = Array.from({ length: 50 }, (_, i) => ({ id: `p-${i}`, title: `Page ${i}`, path: `a${i}/index.md`, depth: 0 }))
    const html = renderToStaticMarkup(createElement(TreeNodeActions, { space: 'demo', node: allNodes[0]!, allNodes }))
    expect(html).toContain('<button')
    expect(html).not.toMatch(/<dialog|<option/)
  })
})
