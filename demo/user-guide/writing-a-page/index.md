---
id: writing-a-page
title: Writing a page
description: Draft, editor, review and approval — and what happens when two people edit at once.
tags: [guide, writing, review]
lang: en
---

# Writing a page

Writing in f451 always follows the same path: **draft → editor → review
→ approval**. There is no way to change the published version directly
— not for you, not for anyone else, not for an AI agent (see
[[ai-agents]]). That is by design: every change is reviewable before it
goes live, the same way code review works.

> [!IMPORTANT]
> Writing needs a linked Git account. If you have not connected one yet,
> see [[getting-started]].

## 1. Start a draft

Click **New page** to create a page, or **Edit** on an existing one to
open its draft. For a new page you choose a **Title**, a **Parent page**
(the current page or the space root), and optionally a **Template** to
start from (see [[templates-and-metadata]]).

If the theme uses the title row (see [[reading-and-navigating]]), a
`# heading` at the very start of the body is shown as the page's title and
does not appear again in the body; without one, the frontmatter `title` is
used.

Creating a draft creates a branch behind the scenes — you do not need to
know anything about Git to work with it.

## 2. Write

The editor autosaves as you go; the editor's own status bar (not the
page-reading status bar at the bottom of the page, which shows status and
section) shows **Saving …** and then **Last saved …**, or **Not saved
yet** for a brand-new draft. With the bottom status bar switched on, the
save status appears there. You
can also save explicitly with **Save (⌘S)**. If the connection drops,
your changes are kept locally in the browser until it comes back —
nothing is silently lost.

From the editor's status bar you can **Discard** the draft, **Reset to last
release**, go **Back to reading view**, **Save as template …**, or
**Export as Markdown**. **Delete page** requests the removal of
the page through a review (see [Deleting a page](#deleting-a-page)).

See [[editor-reference]] for formatting, wikilinks, images and diagrams.

### Choose a classification

In a space with classifications, the editor offers a **Classification**
select next to **Archive**. Pick the class that fits the content; the list
stops at the strictest class the space allows. **Space default (…)** leaves the
choice to the space. See [[reading-and-navigating]] for how classes show
up for readers.

## 3. Request review

When the draft is ready, click **Request review**. This opens a review
(a pull request) against the space's main branch. From here on, the
change is visible to reviewers as a side-by-side comparison of what
changed, and the page shows an **In review** status to other readers.

## 4. Approval

A reviewer reads the change, optionally leaves a comment, and either
clicks **Approve & merge** or **Request changes**. Approving asks for a
version bump — **Fix**, **Addition**, or **Major rework** — and a short
**Change note** describing what changed; for a page's first release,
the version is set automatically. Once merged, the page is released and
the reader is redirected to the reading view.

In a space with versioning, the approval dialog also has a **Freeze as
release** checkbox. Ticked, it stores an unchangeable copy of this version
with its attachments, which stays readable even after the page has been
edited many times. Frozen versions are marked in the version list (see
[[reading-and-navigating]]).

## Deleting a page

**Delete page** does not remove anything right away. It opens a review that
deletes the whole folder: the page, all its subpages, their images and media,
and their releases. The pages stay visible until a reviewer approves; the
review overview marks the review as **will be deleted**, and the review page
lists the pages that will disappear instead of showing a comparison.
Discarding the review keeps everything. A page that was never released is
simply discarded, without a review.

Deletion is refused for the space's root page, for a page with saved draft
changes (discard or release them first), and when a subpage has its own open
draft or is locked by someone else — the dialog names them. If pages were
added to the folder after you asked, the release is refused; discard the
review and request deletion again.

## Clip a web page

The browser extension **f451 Web Clipper** (Chrome, Edge, Firefox) hands a web
page to f451. The ZIP for your browser is attached to every
[f451 release](https://github.com/rotecodefraktion/f451/releases) from 1.6.0 on;
[its README](https://github.com/rotecodefraktion/f451/blob/main/apps/clipper/README.md)
says how to load it. The first click on its icon asks for the address of your
f451.

1. Open the web page. To take only a part of it, select that part.
2. Click the extension's icon. f451 opens in a new tab and shows the title, the
   beginning of the text and the number of images.
3. Choose the **Space** and the **Parent page**, change the title if you like and
   click **Create draft**.

The new page starts with a line that names its source and the date. It is a
draft with an open review, like every new page. Images from other websites need
an extra permission, which you give in the extension's settings; without it they
become links.

## Work in Obsidian

The Obsidian plugin **f451 Sync** keeps the pages of the spaces you choose as
notes in your vault. What you change there arrives in f451 as a draft with an
open review; the plugin never publishes anything itself. If a page was changed on
both sides, it asks which version to keep.

[Its README](https://github.com/rotecodefraktion/f451-obsidian#readme) describes
the installation and the setup. You need a personal access token with **Read and
write** from **Settings → Personal access tokens**.

## Edit conflicts

f451 never overwrites a change silently. Two situations can come up:

> [!WARNING]
> **Someone else is editing the same draft.** A banner tells you who,
> with an **Edit anyway** option if you decide to proceed regardless.

> [!WARNING]
> **Someone else saved a conflicting change while you were editing.** A
> dialog shows **your version** and the **version on the server**
> side by side; you choose **Keep server version** or **Keep my
> version** — nothing is discarded without you seeing both first.

A related case can happen during review: if the space's main branch has
changed since the review was opened, the review shows **main has
changed** and offers **Update draft**, either taking main as the new
base or keeping your version rebased onto it — the release button stays
disabled until you resolve it.
