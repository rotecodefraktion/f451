// Builds the extension for all browsers from one source: dist/chrome, dist/firefox
// and one ZIP of each, and dist/safari, which safari.mjs wraps into an app. They
// differ only in the manifest.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { build } from 'esbuild'
import { strToU8, zipSync } from 'fflate'

const ICON_SIZES = [16, 32, 48, 128]
const READABILITY = 'node_modules/@mozilla/readability'

// The release workflow sets the version from the tag.
const version = process.env.CLIPPER_VERSION || JSON.parse(readFileSync('package.json', 'utf8')).version

/** Path inside the extension -> content; the same for all browsers. */
const files = {}

const bundle = await build({
  entryPoints: ['src/background.ts', 'src/collect.ts', 'src/options.ts', 'src/notice.ts'],
  bundle: true,
  // Classic scripts: `scripting.executeScript` cannot inject ES modules.
  format: 'iife',
  // Not minified: the stores review the code, and functions injected into a tab
  // travel as their source text.
  minify: false,
  target: ['chrome110', 'firefox140'],
  outdir: 'dist',
  write: false,
  logLevel: 'info',
})
for (const file of bundle.outputFiles) files[basename(file.path)] = file.contents

for (const entry of readdirSync('static', { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || entry.name.startsWith('.') || entry.name === 'manifest.json') continue
  const path = join(entry.parentPath, entry.name)
  files[relative('static', path).split(sep).join('/')] = readFileSync(path)
}

const mark = readFileSync('../../docs/brand/mark.svg', 'utf8')
const icons = {}
for (const size of ICON_SIZES) {
  const name = `icons/${size}.png`
  files[name] = new Resvg(mark, { fitTo: { mode: 'width', value: size } }).render().asPng()
  icons[size] = name
}

// The bundle contains Readability (Apache-2.0), which has to come with its licence.
const licence = readdirSync(READABILITY).find((name) => /^licen[cs]e/i.test(name))
if (!licence) throw new Error('@mozilla/readability comes without a licence file')
files['LICENSE-readability.md'] = readFileSync(join(READABILITY, licence))
files['LICENSE.md'] = readFileSync('../../LICENSE.md')

const base = JSON.parse(readFileSync('static/manifest.json', 'utf8'))
const manifest = { ...base, version, icons, action: { ...base.action, default_icon: icons } }

const targets = {
  chrome: {
    ...manifest,
    minimum_chrome_version: '110',
    background: { service_worker: 'background.js' },
  },
  firefox: {
    ...manifest,
    // Firefox runs the background as an event page, not as a service worker.
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      gecko: {
        id: 'clipper@f451',
        // 140: first version that shows the data declaration below on installing.
        // Older ones would need a consent page of our own.
        strict_min_version: '140.0',
        // Mozilla counts the hand-over to the user's own f451 as transmission, too.
        data_collection_permissions: { required: ['websiteContent', 'browsingActivity'] },
      },
    },
  },
  safari: {
    ...manifest,
    background: { service_worker: 'background.js' },
  },
}

rmSync('dist', { recursive: true, force: true })
for (const [browser, content] of Object.entries(targets)) {
  const all = { ...files, 'manifest.json': strToU8(`${JSON.stringify(content, null, 2)}\n`) }
  for (const [name, data] of Object.entries(all)) {
    const path = join('dist', browser, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
  }
  // Safari installs an app, not a ZIP of the extension.
  if (browser !== 'safari') writeFileSync(`dist/f451-clipper-${browser}-${version}.zip`, zipSync(all))
}
