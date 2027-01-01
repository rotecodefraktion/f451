// Wraps dist/safari into the macOS app that Safari needs to install an extension:
//
//   node safari.mjs             unsigned app, to check that it builds
//   node safari.mjs --release   signed, notarised and zipped for the GitHub release
//
// Needs macOS with Xcode. Apple's packager writes the Xcode project anew each time,
// so there is none in the repository. `--release` reads:
//
//   APPLE_TEAM_ID                     the "Developer ID Application" certificate of this
//                                     team has to be in the keychain
//   NOTARY_KEY_FILE, NOTARY_KEY_ID, NOTARY_ISSUER_ID   App Store Connect API key
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const NAME = 'f451 Clipper'
const BUNDLE_ID = 'de.rotecodefraktion.f451-clipper'
// Came with Safari 16. Left alone, the app would need the macOS of the Xcode that builds it.
const MIN_MACOS = '13.0'
const EXTENSION = resolve('dist/safari')
const WORK = resolve('dist/safari-app')

const release = process.argv.includes('--release')
if (!existsSync(join(EXTENSION, 'manifest.json'))) throw new Error('dist/safari is missing, run the build first')
const { version } = JSON.parse(readFileSync(join(EXTENSION, 'manifest.json'), 'utf8'))

function run(command, ...args) {
  execFileSync(command, args, { stdio: 'inherit' })
}

function env(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

/** The packager was called "converter" before Xcode 27. */
function packager() {
  for (const tool of ['safari-web-extension-packager', 'safari-web-extension-converter']) {
    try {
      return execFileSync('xcrun', ['--find', tool], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      // Not in this Xcode.
    }
  }
  throw new Error('Xcode with the packager for Safari web extensions is needed')
}

// Read before the build, so that a missing value does not show only after it.
const signing = release
  ? {
      team: env('APPLE_TEAM_ID'),
      notary: ['--key', env('NOTARY_KEY_FILE'), '--key-id', env('NOTARY_KEY_ID'), '--issuer', env('NOTARY_ISSUER_ID')],
    }
  : undefined

rmSync(WORK, { recursive: true, force: true })
run(
  packager(), EXTENSION,
  '--project-location', WORK, '--app-name', NAME, '--bundle-identifier', BUNDLE_ID,
  '--swift', '--macos-only', '--copy-resources', '--no-open', '--no-prompt',
)

// The packager derives the app's id from its name and the extension's from
// BUNDLE_ID. They must match, upper and lower case included.
const project = join(WORK, NAME, `${NAME}.xcodeproj`)
const settings = join(project, 'project.pbxproj')
writeFileSync(
  settings,
  readFileSync(settings, 'utf8').replace(
    /(PRODUCT_BUNDLE_IDENTIFIER = ).*?(\.Extension)?"?;/g,
    (_, key, extension = '') => `${key}"${BUNDLE_ID}${extension}";`,
  ),
)

run(
  'xcodebuild', '-quiet', '-project', project, '-scheme', NAME, '-configuration', 'Release',
  '-destination', 'generic/platform=macOS', '-derivedDataPath', join(WORK, 'build'),
  `MARKETING_VERSION=${version}`, `CURRENT_PROJECT_VERSION=${version}`,
  `MACOSX_DEPLOYMENT_TARGET=${MIN_MACOS}`,
  'ARCHS=arm64 x86_64', 'ONLY_ACTIVE_ARCH=NO', 'CODE_SIGN_STYLE=Manual',
  // Xcode's own entitlements include the one for debuggers, which notarisation
  // refuses. Without any, the sandbox is missing, which Safari refuses.
  'CODE_SIGN_INJECT_BASE_ENTITLEMENTS=NO', `CODE_SIGN_ENTITLEMENTS=${resolve('safari.entitlements')}`,
  ...(signing
    ? [
        'CODE_SIGN_IDENTITY=Developer ID Application', `DEVELOPMENT_TEAM=${signing.team}`,
        'OTHER_CODE_SIGN_FLAGS=--timestamp',
      ]
    : ['CODE_SIGN_IDENTITY=-']),
  'build',
)

const app = join(WORK, 'build/Build/Products/Release', `${NAME}.app`)
run('codesign', '--verify', '--deep', '--strict', app)

if (signing) {
  const zip = resolve(`dist/f451-clipper-safari-${version}.zip`)
  const pack = () => run('ditto', '-c', '-k', '--keepParent', app, zip)
  pack()
  run('xcrun', 'notarytool', 'submit', zip, ...signing.notary, '--wait')
  // Fails if Apple refused the app. The ticket goes into the app, so pack again.
  run('xcrun', 'stapler', 'staple', app)
  run('spctl', '--assess', '--type', 'execute', '--verbose', app)
  pack()
}
