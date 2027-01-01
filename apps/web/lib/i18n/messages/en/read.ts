import type { Messages } from '../../types.js'

/** Englisches Gegenstück zu `messages/de/read.ts`. */
export const read: Messages['read'] = {
  breadcrumbAriaLabel: 'Breadcrumbs',
  // Running head (2026 appearance, stage 3): breadcrumb + reading position,
  // see `components/reading-position.tsx`.
  runhead: {
    position: 'Section {current} of {total}',
  },
  status: {
    review: 'In review',
    draft: 'Draft',
    archived: 'Archived',
    released: 'Released',
  },
  // Security classifications (`components/page-view.tsx`, editor metadata panel).
  classification: {
    label: 'Classification',
    public: 'Public',
    internal: 'Internal',
    confidential: 'Confidential',
    'strictly-confidential': 'Strictly confidential',
    spaceDefault: 'Space default ({value})',
    banner: 'Strictly confidential — do not distribute.',
    hint: 'Classification of this page',
  },
  edit: 'Edit',
  subbar: {
    updated: 'Updated',
    space: 'Space',
    // Page versioning stage 1 (Task 8): version + "changed since" hint when
    // the page was committed directly (bypassing the release flow) after
    // the last release — see `components/page-view.tsx`.
    version: 'Version {version}',
    changedSince: 'changed since {version}',
    changedSinceHint: 'This page was edited directly after the last release.',
    versionsLink: 'All versions of this page',
  },
  // Release archive (#40): a frozen version, `releases/[version]/page.tsx`.
  releases: {
    crumb: 'Release {version}',
    banner: 'Release {version} from {date} — frozen version.',
    toCurrent: 'Current version ({version}) →',
    toPage: 'To the page →',
    tampered: 'This version was changed in the repository after it was frozen.',
    allVersions: 'All versions of this page',
    loadError: 'The release could not be loaded — the server is unreachable.',
    marker: 'Release',
    open: 'Open frozen version',
    subbarLink: 'Release {version}',
  },
  versions: {
    heading: 'Versions',
    empty: 'This page has no released version yet.',
    unversioned: 'This space does not keep versions.',
    current: 'current',
    initial: 'Initial version',
    by: 'by {author}',
    compare: 'Compare with today',
    diffHeading: 'Changes since version {from}',
    diffTo: 'up to version {to}',
    diffToday: 'up to today',
    noChanges: 'The content has not changed since version {from}.',
    gone: 'The state of version {version} is no longer available — the Git history was rewritten or the page has moved since.',
    unknownVersion: 'Version {version} is not known for this page.',
    loadError: 'The versions could not be loaded — the server is unreachable.',
    backToPage: 'Back to page',
    railHeading: 'All versions',
    railAriaLabel: 'Versions',
  },
  loadError: 'The page could not be loaded — the server is unreachable.',
  retry: 'Try again',
  notices: {
    draftInReview: 'A draft of this page exists — it is in review.',
    draftPending: 'A draft of this page exists — not yet released.',
    deletionInReview: 'Deletion waiting for review — the page and its subpages disappear on release.',
    viewDraft: 'View draft →',
    viewReview: 'View review →',
    lockedBySuffix: 'is currently editing the draft.',
    parseErrorTitle: 'This page contains processing errors',
    frontmatterTitle: 'Notes about the page header (frontmatter)',
    frontmatterFallback: 'The content is shown, but could not be fully processed.',
    brokenLinks_one: 'One link on this page cannot be resolved',
    brokenLinks_other: '{count} links on this page cannot be resolved',
  },
  // Title text of a link to a page that does not exist yet (`components/page-body.tsx`).
  missingPage: {
    create: 'Not created yet – create page',
    hint: 'Not created yet',
  },
  rail: {
    ariaLabel: 'Page information',
    toc: 'Table of contents',
    document: 'Document',
    documentTruncated: 'Only the first {count} pages are shown.',
    tags: 'Tags',
    metadata: 'Metadata',
    status: 'Status',
    space: 'Space',
    updated: 'Updated',
    relatedPages: 'Related pages',
    linksTo: 'Links to',
    backlinks: 'Backlinks',
  },
  // Unlinked mentions section (`components/unlinked-mentions.tsx`, f451#99).
  mentions: {
    title: 'Unlinked mentions',
    show: 'Show unlinked mentions',
    loading: 'Searching …',
    empty: 'No unlinked mentions',
    loadError: 'The mentions could not be loaded.',
    count_one: '{count} unlinked mention',
    count_other: '{count} unlinked mentions',
    link: 'Link',
    linkLabel: 'Link the mention in “{title}”',
    linking: 'Linking …',
    viewReview: 'View review →',
    errors: {
      draftPending: 'This page has an open draft, so nothing was linked.',
      noMention: 'There is no place in this page that can be linked.',
      forbidden: 'You may not change this page.',
      linkFailed: 'The link could not be created.',
    },
  },
  graph: {
    phoneHint: 'The graph view is available on tablets and computers.',
    backToSpace: 'Back to the space',
    connections_one: '{count} connection',
    connections_other: '{count} connections',
  },
  relations: {
    depends_on: 'Depends on',
    supersedes: 'Supersedes',
    superseded_by: 'Superseded by',
    related: 'Related',
    parent: 'Parent',
    child: 'Child',
    references: 'References',
  },
  youtubeTitle: 'YouTube video',
  // Labels for server-rendered page HTML (issue #9): see de/read.ts for why
  // these follow the UI language instead of the page language.
  alerts: {
    note: 'Note',
    tip: 'Tip',
    important: 'Important',
    warning: 'Warning',
    caution: 'Caution',
  },
  youtube: {
    play: 'Play video (YouTube)',
  },
  footnotes: {
    title: 'Footnotes',
  },
  lightbox: {
    ariaLabel: 'Image in full screen',
    close: 'Close',
    original: 'Original size',
    fit: 'Fit to screen',
    hint: 'Pinch with two fingers to zoom, swipe to pan.',
  },
}
