// Writes the "Changelog" page of the demo's Admin Guide from CHANGELOG.md, so
// that the release notes are maintained in one place.
//
//   node scripts/demo-changelog.mjs           write the page
//   node scripts/demo-changelog.mjs --check   fail when the page is out of date (CI)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = 'https://github.com/rotecodefraktion/f451'
const root = new URL('../', import.meta.url)
const target = fileURLToPath(new URL('demo/admin-guide/changelog/index.md', root))

const HEAD = `---
id: changelog
title: Changelog
description: What changed in each f451 release, newest first.
tags: [admin, changelog]
lang: en
---

# Changelog

What changed in each release of f451, newest first. **Operators** notes list
what to do after an upgrade; how to upgrade is described in
[[production-setup]].

> [!NOTE]
> This page is generated from [CHANGELOG.md](${REPO}/blob/main/CHANGELOG.md)
> in the f451 repository. Changes belong there.

`

/** Issue numbers and repository paths become links; code spans stay as they are. */
function link(text) {
  return text
    .split(/(`[^`]*`)/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/(?<![\w/&#[])#(\d+)\b/g, `[#$1](${REPO}/issues/$1)`)
            .replace(/\]\((?!https?:|#)([^)]+)\)/g, `](${REPO}/blob/main/$1)`),
    )
    .join('')
}

const source = readFileSync(new URL('CHANGELOG.md', root), 'utf8')
const releases = source
  .split(/^(?=## \[)/m)
  .slice(1)
  // "Unreleased" appears only while something is listed there.
  .filter((section) => !/^## \[Unreleased\]\s*$/.test(section))
if (releases.length === 0) throw new Error('CHANGELOG.md: no release found')

// "Added", "Fixed" … as bold lines: the table of contents lists versions only.
const body = releases
  .map((section) => link(section.replace(/^## \[([^\]]+)\]/, '## $1').replace(/^### (.+)$/gm, '**$1**')))
  .join('')
const page = `${HEAD}${body.trimEnd()}\n`

if (process.argv.includes('--check')) {
  let current = ''
  try {
    current = readFileSync(target, 'utf8')
  } catch {}
  if (current !== page) {
    console.error('demo/admin-guide/changelog/index.md is out of date: run `node scripts/demo-changelog.mjs`')
    process.exit(1)
  }
} else {
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, page)
}
