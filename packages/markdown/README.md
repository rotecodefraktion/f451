# @f451/markdown

One pipeline, two consumers: the same Markdown processing delivers both the
structure for the indexer (`parsePage`) and the HTML for the reading view
(`renderHtml`). In Phase 2 it also serves as the reference for editor
serialization — hence the golden files.

## API

- **`parsePage(markdown, opts?)`** — parses frontmatter, wikilinks/relative links
  (no external/anchor/mailto links, no images), headings with slugs and the title
  (`frontmatter.title`, otherwise the first H1, otherwise `undefined`). Never throws.
- **`renderHtml(markdown, opts)`** — renders sanitized HTML. Callback contract:
  - `resolveLink(rawTarget, kind)` — `{ href }` on a match, otherwise `null` →
    the link becomes a `<span>` without `href`: `<span class="missing-page" data-title="…">`
    when the target names a page that does not exist yet (`missingPageTitle`), otherwise
    `<span class="broken-link" title="…">`.
  - `resolveImage?(src)` — rewrites relative image paths (e.g. to the page's
    media endpoint); without the callback, paths stay unchanged.

## Diff engine (Phase 2d Task 4)

**`diffMarkdown(oldMd, newMd, opts?)`** compares two complete Markdown documents
(frontmatter included) and returns a `MarkdownDiff`:

```ts
interface MarkdownDiff {
  blocks: DiffBlock[]                                  // c1..cN, sanitized HTML per block
  summary: { added: number; changed: number; removed: number }
  mdLines: MdDiffLine[]                                 // line diff of the full document
}
```

**Algorithm:** Frontmatter is split off (`splitFrontmatter`) and, if it differs, delivered as
a separate synthetic `changed` block BEFORE the body (raw display of both
versions, no YAML diff). The bodies are parsed, their top-level blocks canonicalized one by
one with `stringifyMarkdown` ("block string") and compared by LCS — identical
block strings are `same`. Unmatched blocks between two matches are treated
**pairwise** (old[i] ↔ new[i], in document order) as `changed`; any
surplus becomes `removed` or `added`.

For a `changed` pair of two **paragraphs** there is a **word diff**
(`diffWordsWithSpace` over the canonical Markdown **source** of both paragraphs —
first-run simplification: inside changed paragraphs the Markdown source appears
instead of rendered rich text, `**fett**` stays visible as a string instead of
disappearing into rendered bold — in return, formatting changes themselves stay
visible). For two **tables** there is a **cell comparison** (row/column index,
NO reordering detection): `cell-chg`/`cell-add` classes + `.cellflag` badges on
changed/new cells, `row-add` on entirely new rows — post-processing on the
self-rendered HTML of the new table. Every other `changed` type (code block,
alert/blockquote, list, heading, …) is delivered as a **`removed`+`added` pair**
(two blocks instead of one `changed` block).

`mdLines` is a pure line diff (`diffLines`) over the FULL documents (including
frontmatter) for a "Markdown" tab in the UI.

**Sanitizing:** `same`/`added`/`removed` blocks go unchanged through `renderHtml`
with the normal page schema. The three special paths (word diff, raw frontmatter block,
table cell comparison post-processing) assemble their HTML themselves and additionally
go through a **separate, extended** sanitizer (`ins`/`del`, `cell-chg`/
`cell-add`/`row-add`/`cellflag` classes, `data-diff` attribute) — the normal
page schema (`renderHtml`, all other consumers) is unaffected. Text that is
embedded in these three paths is HTML-escaped before assembly and then goes
through a reparse (`rehype-raw`) + the same sanitizer — a paragraph that
happens to look like a `<script>` tag therefore stays visible (escaped) text
instead of being interpreted as a real element; a real, dangerous construct
(e.g. `onerror` on an `<img>` in a table cell) is already removed completely by the first
`renderHtml` pass. See `test/diff.test.ts` (mandatory XSS test) and
the module comment in `src/diff.ts` for details.

`opts.resolveLink`/`opts.resolveImage` are passed through to the
`same`/`added`/`removed` blocks as with `renderHtml` (NOT into the word diff, which shows the
Markdown source). Without `resolveLink`, the default marks every wikilink/relative link
as `missing-page` or `broken-link` (without a resolver passed in, the diff does not know the
page graph).

**Deliberately not built (YAGNI):** no syntax highlighting in the code block diff, no
moved-block detection.

## Frontmatter contract

Invalid/missing frontmatter is never an exception — errors end up as
plain-text strings in `frontmatterErrors` (e.g. `"tags: muss eine Liste von Strings
sein"`, meaning "tags: must be a list of strings"), and the rest of the field simply stays
empty/default. That makes the pipeline fit for the
indexer: a broken page never blocks the whole run (spec section 9).

## Security boundary

`renderHtml` sanitizes with `rehype-sanitize` (GitHub default schema + extensions
for `broken-link`/`missing-page` spans and alert boxes). Among other things, `<script>`, `<iframe>`,
`<style>`, event handler attributes (`onerror` etc.) and `javascript:` URLs are removed. Raw
inline HTML deliberately goes through `rehype-raw` (otherwise `remark-rehype` would swallow it
completely instead of sanitizing it) — harmless tags such as
`<b>`, `<em>`, `<br>` therefore remain allowed. Details and test cases: `test/security.test.ts`.

## Golden file policy

`test/fixtures/beispielseite.md` covers all supported constructs (frontmatter,
wikilinks including alias, relative/external/broken links, table, task list,
code block, alert, image, normal blockquote). The corresponding `.html` and
`.parsed.json` files are generated and **manually reviewed** — they are considered
frozen. A change to them is always a deliberate review step (read the
diff, do not blindly regenerate), never a side effect of a refactoring.

## Tests

```sh
pnpm --filter @f451/markdown test
```
