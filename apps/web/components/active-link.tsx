'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react'
import { isPageEditPath } from '../lib/urls'

export interface ActiveLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'aria-current' | 'onClick'> {
  href: string
  /** Zusätzliche Klasse, wenn `href` der aktuellen Route entspricht (Default: `active`). */
  activeClassName?: string
  /**
   * Stoppt die Event-Propagation eines Klicks (z. B. damit ein Link in einem
   * umgebenden `<summary>` dessen Auf-/Zuklapp-Toggle nicht mit auslöst). Ein
   * `boolean`-Prop statt einer `onClick`-Funktion, weil `<ActiveLink>` von
   * einer Server Component (`components/tree.tsx`) aus verwendet wird —
   * Funktionen lassen sich nicht über die Server/Client-Grenze reichen.
   */
  stopClickPropagation?: boolean
  children: ReactNode
}

/**
 * Small client island around a link of the page tree or the bookmarks: it
 * compares `href` with `usePathname()` and adds `activeClassName` (plus
 * `aria-current="page"`) on a match. `href` is already URL-encoded by
 * `wikiPageHref` (see `lib/urls.ts`) and `usePathname()` returns the same
 * encoded path, so the comparison is consistent. The rest of the tree
 * (`components/tree.tsx`) stays a Server Component.
 *
 * The link changes the page without reloading the document: the layout with
 * the tree stays mounted, so branches stay open and the tree keeps its scroll
 * position. With a full load the tree arrived closed and only opened after
 * hydration, which was visible in large spaces. `prefetch` is off because a
 * tree can show hundreds of links at once.
 *
 * Inside the editor it stays a full load: the editor saves pending changes on
 * `pagehide`, which a client-side change does not fire
 * (`components/editor/editor-root.tsx`).
 */
export function ActiveLink({
  href,
  activeClassName = 'active',
  className,
  stopClickPropagation,
  children,
  ...rest
}: ActiveLinkProps) {
  const pathname = usePathname()
  const active = pathname === href
  const classes = [className, active ? activeClassName : ''].filter(Boolean).join(' ')

  const props = {
    ...rest,
    href,
    className: classes || undefined,
    'aria-current': active ? ('page' as const) : undefined,
    onClick: stopClickPropagation ? (event: MouseEvent) => event.stopPropagation() : undefined,
  }

  if (isPageEditPath(pathname)) return <a {...props}>{children}</a>
  return (
    <Link {...props} prefetch={false}>
      {children}
    </Link>
  )
}
