---
id: search-and-graph
title: Search and the graph
description: Full-text search, the knowledge graph, and the link report.
tags: [guide, search, graph]
lang: en
---

# Search and the graph

## Search

Press **⌘K** (Ctrl+K on Windows/Linux) anywhere, use the search field at
the top of the page tree (in themes with a top bar: the field in the top
bar), or pick **Search** from a space's sidebar, to open the search
dialog. When the tree is closed, the magnifier on the left edge opens it. Start typing to search
full text across the spaces you have access to; results update as you
type.

In spaces with classifications, search respects them: **strictly
confidential** pages never appear in results, and **confidential** pages
appear without a text snippet.

While the field is empty, the dialog shows the pages you opened last, in any
space. **Clear history** removes them. Only you can see your history.

## Commands

The search dialog also runs commands: type "new", "dark" or the name of a
space, choose the command with the arrow keys and press Enter. Start with `>`
to search commands only. Commands you have no permission for are not listed.

## Tags

Choose **Tags** in the sidebar to see every tag of the space with its number
of pages. Tags with a slash, such as `sap/hana`, are listed below their parent.
Click a tag to see its pages; the tags in a page's info panel lead there too.

## Graph view

Choose **Graph view** in the sidebar to see a space's pages as a network
instead of a tree. Nodes are pages: the colour shows the folder, the shape
the status, and well-connected pages are larger. Edges show how pages
relate to each other:

| Edge | Meaning |
|---|---|
| Hierarchy | one page contains the other |
| Links | one page references the other (a wikilink or Markdown link) |
| Relations (dashed) | a named relation such as *depends on* |

Drag to move the graph, use the wheel, a pinch or the buttons at the bottom
right to zoom. Titles appear as you zoom in; point at a node to see its
neighbours. **Find a page in the graph** highlights pages by title.

**View** opens and closes the panel on the right:

- **Colour by** — folder, tags or status. The six largest folders (or most
  frequent tags) have a colour of their own, the rest is grey. Click a row of
  the legend to hide or show its pages.
- **Show** — edge types, and pages without connections.
- **Neighbourhood** — only the pages around the selected one, up to the
  **Depth** you choose (1 to 4 steps).

> [!TIP]
> Click a node to see its title, status, tags, connections and last update.
> **Open page** takes you there, **Show neighbourhood** reduces the graph to
> what is around it.

While you read, the info panel shows the neighbours of the current page as a
small graph. Switch it to depth 2 to see their neighbours, too, or choose
**Open in the full graph**.

Strictly confidential pages are not shown as neighbours of other pages.

## Link report

Choose **Link report** in the sidebar to see every unresolvable
reference and relation in the current space. **Not created yet** lists the
pages that links ask for by title, the most wanted first. **Broken links**
lists the rest per page: paths, files and page ids that lead nowhere.
Broken references are treated as data to clean up, not as
errors that block anything; if there is nothing to fix, the report says
so plainly.
