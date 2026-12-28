# @f451/editor

The headless ProseMirror/Tiptap core of the WYSIWYG editor (Phase 2b): schema,
Markdown&harr;ProseMirror converters and the validation API that checks before
switching modes whether a document can be edited without loss. No DOM, no
`EditorView` — the whole test suite runs in Node vitest without jsdom (this keeps
the way open for the Yjs path of the editor UI in Phase 2c, with no
non-JSON-serializable attributes).

**One Markdown truth:** This package has NO Markdown parse or stringify
configuration of its own. Parsing goes through `parseMarkdownTree`, serialization
through `stringifyMarkdown` — both from `@f451/markdown` (the same shared remark
processor as the reading pipeline and the indexer). No `markdown-it`, no second
`remark` setup here.

## API

- **`getEditorSchema(): Schema`** — builds the ProseMirror schema of the
  Markdown dialect (`editorExtensions()`, see below). The basis for
  `markdownToDoc`/`docToMarkdown` and the later Tiptap instance of the editor UI
  (`useEditor`/`new Editor({ extensions: editorExtensions() })`).
- **`editorExtensions(): Extensions`** — the Tiptap extension set: Document,
  Paragraph, Text, Heading (1–6), Bold/Italic/Strike/Code, Link (with a
  `literal` attribute for GFM autolink literals), Image (block-level),
  bullet/ordered/task lists, tables with column alignment, CodeBlock,
  Blockquote, HorizontalRule, HardBreak and two custom nodes: `Alert`
  (GFM alerts, 5 types) and `WikiLink`. Deliberately **no** `@tiptap/starter-kit`
  (it bundles History/Dropcursor/Gapcursor — History competes with Yjs' own
  undo manager, Phase 2c) and no extensions outside the Markdown dialect
  (no Underline/TextAlign/Color/Highlight).
- **`markdownToDoc(body: string): PmNode`** — converts Markdown body text
  (frontmatter already split off, see `splitFrontmatter`) into a
  ProseMirror document. Throws `UnsupportedMarkdownError` at the first node that
  cannot be mapped.
- **`docToMarkdown(doc: PmNode): string`** — the inverse: ProseMirror document
  to Markdown text, via `stringifyMarkdown` from `@f451/markdown`.
- **`collectUnsupported(tree: MdastRoot): UnsupportedFinding[]`** — a
  non-throwing collecting traversal: returns EVERY mdast node that cannot be
  mapped as `{ type, line }` instead of stopping at the first hit. The basis for
  `checkEditorSupport` (see below).
- **`UnsupportedMarkdownError`** — `{ nodeType, line }`, thrown by
  `markdownToDoc`.
- **`checkEditorSupport(markdown: string): EditorSupportReport`** — the
  validation API of this package, see "Validation contract" below.

## Round-trip guarantee

`docToMarkdown(markdownToDoc(body))` is **byte-identical** to the original for
the entire golden corpus from `@f451/markdown`
(`packages/markdown/test/fixtures/canonical/`) — proven in
`test/roundtrip.test.ts`, including all 5 GFM alert types, `.drawio.svg` image
links and bare autolink literals (URLs/YouTube lines). Frontmatter survives
`splitFrontmatter`/`joinFrontmatter` byte-identically independently of this
(Task 1, `@f451/markdown`) — the editor does not touch it.

Canonical input (bullet `-`, ATX headings, `*kursiv*`/`**fett**`, …)
stays unchanged in a round trip. Non-canonical but supported input is
**normalized** along the way (not discarded):

- `*`/`+` bullets &rarr; `-`
- Setext headings (`Titel\n=====`) &rarr; ATX (`# Titel`)
- `_kursiv_` &rarr; `*kursiv*`
- an image in the middle of a text paragraph &rarr; its own block (images are
  `group: 'block'` in this schema, see `from-markdown.ts`)

## Unsupported syntax

These mdast node types cannot be mapped onto the editor schema
(`markdownToDoc` throws, `checkEditorSupport` reports them as `unsupported`):

- raw HTML (block **and** inline, `html`)
- reference definitions (`[label]: /url`, `definition`)
- reference links/images (`[Text][label]`/`![Alt][label]`, `linkReference`/
  `imageReference`)

GFM footnotes (`[^label]` and `[^label]: …`) are supported since 1.2.9 as the
`footnoteReference` and `footnoteDefinition` nodes.

A document with one of these constructs can still be edited in **raw text mode**
— only the switch to WYSIWYG mode is refused (see below).

## Validation contract: `checkEditorSupport`

Protection against silent loss (spec): syntax that the editor cannot represent
is reported **before** switching modes, not first noticed when writing back.
Validation means **warn and prevent loss, do not block** — only `unsupported`
refuses the switch to WYSIWYG, everything else is a warning while editing remains
possible.

```ts
import { checkEditorSupport } from '@f451/editor'

const report = checkEditorSupport(markdown) // full document, including frontmatter
// report: { canEdit: boolean; findings: SupportFinding[]; canonicalBody?: string }
```

`markdown` is the **full** document (including optional frontmatter) —
`checkEditorSupport` splits it off internally with `splitFrontmatter`.
`canonicalBody`, when set, is ONLY the body (without frontmatter) and is
round-trip stable: calling `checkEditorSupport(canonicalBody)` again yields no
further findings.

`SupportFinding`:

```ts
interface SupportFinding {
  kind: 'unsupported' | 'normalization' | 'frontmatter'
  message: string
  line?: number // only for 'unsupported'
  nodeType?: string // only for 'unsupported'
}
```

| `kind`          | Meaning                                                                                 | `canEdit` | `canonicalBody` |
| --------------- | --------------------------------------------------------------------------------------- | --------- | ---------------- |
| `unsupported`   | Raw HTML, reference links/images/definitions — cannot be mapped (footnotes are supported since 1.2.9). | `false`   | never set         |
| `normalization` | The round trip changes bytes (different bullets, Setext headings, …), but everything can be mapped. | `true`    | set               |
| `frontmatter`   | Schema error from `parsePage` (e.g. `"tags: muss eine Liste von Strings sein"`, meaning "tags: must be a list of strings"). | `true`    | never set         |

**`unsupported` dominates:** if there is even a single node that cannot be
mapped, `canEdit` is `false` — regardless of any `frontmatter` findings
(combined case, see tests). The report is always the **complete** list of
findings (all unmappable nodes with their line, all frontmatter errors) —
`checkEditorSupport` never stops at the first hit.

## Tests

```sh
pnpm --filter @f451/editor test
pnpm --filter @f451/editor typecheck
```

Pure model level, no DOM/jsdom — `checkEditorSupport`/`markdownToDoc`/
`docToMarkdown` work exclusively with `prosemirror-model` and
`@f451/markdown`.
