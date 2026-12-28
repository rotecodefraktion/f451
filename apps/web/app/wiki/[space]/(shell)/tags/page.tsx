import { cookies } from 'next/headers'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ApiError, apiFetch } from '../../../../../lib/api'
import { getT } from '../../../../../lib/i18n/server'
import {
  apiSpaceTagPagesPath,
  apiSpaceTagsPath,
  decodeRouteParam,
  wikiPageHref,
  wikiTagsHref,
} from '../../../../../lib/urls'

interface TagsPageProps {
  params: Promise<{ space: string }>
  searchParams: Promise<{ tag?: string | string[] }>
}

interface TagEntry {
  tag: string
  count: number
  total: number
}

interface TaggedPage {
  id: string
  title: string
  path: string
  updatedAt: string
}

/** Parent of a tag (`a/b/c` → `a/b`), `''` for a top-level tag. */
function parentTag(tag: string): string {
  const at = tag.lastIndexOf('/')
  return at > 0 ? tag.slice(0, at) : ''
}

/**
 * Tag overview of a space (#102), rendered on the server only. Without `?tag=`
 * all tags as a nested list; with it the pages at or below that tag and its
 * direct child tags. The API answers 404 without read access (→ not found).
 */
export default async function TagsPage({ params, searchParams }: TagsPageProps) {
  const { space: rawSpaceId } = await params
  const spaceId = decodeRouteParam(rawSpaceId)
  // Unlike `params`, Next.js delivers `searchParams` already decoded.
  const { tag: rawTag } = await searchParams
  // A repeated key uses its first value; a blank one means no filter.
  const firstTag = Array.isArray(rawTag) ? rawTag[0] : rawTag
  const tag = firstTag?.trim() ? firstTag : null
  const cookieHeader = (await cookies()).toString() || undefined
  const { t, locale } = await getT()

  let entries: TagEntry[]
  let pages: TaggedPage[]
  try {
    const [all, filtered] = await Promise.all([
      apiFetch<{ tags: TagEntry[] }>(apiSpaceTagsPath(spaceId), { cookie: cookieHeader }),
      tag
        ? apiFetch<{ pages: TaggedPage[] }>(apiSpaceTagPagesPath(spaceId, tag), { cookie: cookieHeader })
        : { pages: [] },
    ])
    entries = all.tags
    pages = filtered.pages
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      notFound()
    }
    throw err
  }

  const childrenOf = (parent: string) => entries.filter((e) => parentTag(e.tag) === parent)

  const renderList = (list: TagEntry[], parent: string) => (
    <ul>
      {list.map((entry) => {
        const children = childrenOf(entry.tag)
        return (
          <li key={entry.tag}>
            <Link href={wikiTagsHref(spaceId, entry.tag)}>{parent ? entry.tag.slice(parent.length + 1) || entry.tag : entry.tag}</Link>{' '}
            <span className="tags-meta">{t('tags.count', { count: entry.total })}</span>
            {children.length > 0 ? renderList(children, entry.tag) : null}
          </li>
        )
      })}
    </ul>
  )

  if (!tag) {
    return (
      <main className="main full doc-pad">
        <h1 className="tags-title">{t('tags.pageTitle')}</h1>
        {entries.length > 0 ? (
          <>
            <p className="tags-intro">{t('tags.intro')}</p>
            {renderList(childrenOf(''), '')}
          </>
        ) : (
          <p className="tags-empty">{t('tags.empty')}</p>
        )}
      </main>
    )
  }

  const children = childrenOf(tag)

  return (
    <main className="main full doc-pad">
      <h1 className="tags-title">{t('tags.filteredTitle', { tag })}</h1>
      <p>
        <Link href={wikiTagsHref(spaceId)}>{t('tags.allTags')}</Link>
      </p>
      {children.length > 0 ? (
        <>
          <h2>{t('tags.childTags')}</h2>
          <div className="tags">
            {children.map((child) => (
              <Link className="tag" key={child.tag} href={wikiTagsHref(spaceId, child.tag)}>
                <span className="h">#</span>
                {child.tag}
              </Link>
            ))}
          </div>
        </>
      ) : null}
      <h2>{t('tags.pages')}</h2>
      {pages.length > 0 ? (
        <ul>
          {pages.map((page) => (
            <li key={page.id}>
              <Link href={wikiPageHref(spaceId, page.id)}>{page.title}</Link>{' '}
              <span className="tags-meta">
                {t('tags.updated', { date: new Date(page.updatedAt).toLocaleDateString(locale) })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="tags-empty">{t('tags.emptyTag')}</p>
      )}
    </main>
  )
}
