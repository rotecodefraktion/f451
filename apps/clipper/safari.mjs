// Wraps dist/safari into the app that Safari needs to install an extension:
//
//   node safari.mjs             unsigned app, to check that it builds
//   node safari.mjs --release   signed, notarised and zipped for the GitHub release
//   node safari.mjs --ios       app for iPhone and iPad, for the simulator
//   node safari.mjs --ios --release   signed, as dist/ios-app/export/*.ipa
//   node safari.mjs --ios --upload    the same, sent to App Store Connect for TestFlight
//
// Needs macOS with Xcode. Apple's packager writes the Xcode project anew each time,
// so there is none in the repository. `--release` and `--upload` read:
//
//   APPLE_TEAM_ID                     macOS: the "Developer ID Application" certificate of
//                                     this team has to be in the keychain. iOS: Xcode has to
//                                     be signed in to the team (Settings > Apple Accounts)
//   NOTARY_KEY_FILE, NOTARY_KEY_ID, NOTARY_ISSUER_ID   App Store Connect API key, macOS only
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const NAME = 'f451 Clipper'
const BUNDLE_ID = 'de.rotecodefraktion.f451-clipper'
// Came with Safari 16. Left alone, the app would need the macOS of the Xcode that builds it.
const MIN_MACOS = '13.0'
const MIN_IOS = '18.0'
const EXTENSION = resolve('dist/safari')

const release = process.argv.includes('--release')
const ios = process.argv.includes('--ios')
const upload = process.argv.includes('--upload')
const WORK = resolve(ios ? 'dist/ios-app' : 'dist/safari-app')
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
const team = release || upload ? env('APPLE_TEAM_ID') : undefined
const signing = release && !ios
  ? {
      notary: ['--key', env('NOTARY_KEY_FILE'), '--key-id', env('NOTARY_KEY_ID'), '--issuer', env('NOTARY_ISSUER_ID')],
    }
  : undefined

rmSync(WORK, { recursive: true, force: true })
run(
  packager(), EXTENSION,
  '--project-location', WORK, '--app-name', NAME, '--bundle-identifier', BUNDLE_ID,
  '--swift', ios ? '--ios-only' : '--macos-only', '--copy-resources', '--no-open', '--no-prompt',
)

// The packager derives the app's id from its name and the extension's from
// BUNDLE_ID. They must match, upper and lower case included.
const project = join(WORK, NAME, `${NAME}.xcodeproj`)
// Xcode 27.3 writes its projects in a new format under a new name.
const settings = ['project.xcproj', 'project.pbxproj'].map((name) => join(project, name)).find(existsSync)
if (!settings) throw new Error('The packager wrote no project')
writeFileSync(
  settings,
  readFileSync(settings, 'utf8').replace(
    /(PRODUCT_BUNDLE_IDENTIFIER(?: = |": )).*?(\.Extension)?"?([;,])$/gm,
    (_, key, extension = '', end) => `${key}"${BUNDLE_ID}${extension}"${end}`,
  ),
)

if (ios) buildIos()
else buildMacos()

function buildMacos() {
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
          'CODE_SIGN_IDENTITY=Developer ID Application', `DEVELOPMENT_TEAM=${team}`,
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
}

/** The guide, its view controller and the icon replace what the packager wrote. */
function buildIos() {
  const source = join(WORK, NAME, NAME)
  cpSync('ios/ViewController.swift', join(source, 'ViewController.swift'))
  cpSync('ios/Main.html', join(source, 'Resources/Base.lproj/Main.html'))
  cpSync('ios/Style.css', join(source, 'Resources/Style.css'))
  cpSync('ios/icon-1024.png', join(source, 'Assets.xcassets/AppIcon.appiconset/universal-icon-1024@1x.png'))
  const info = join(source, 'Info.plist')
  // Without the languages the web view reports English to the guide.
  run('plutil', '-insert', 'CFBundleLocalizations', '-json', '["en","de"]', info)
  // Only the encryption of the system; saves the question on every upload.
  run('plutil', '-insert', 'ITSAppUsesNonExemptEncryption', '-bool', 'NO', info)

  const build = [
    '-quiet', '-project', project, '-scheme', NAME, '-configuration', 'Release',
    '-derivedDataPath', join(WORK, 'build'),
    `MARKETING_VERSION=${version}`, `CURRENT_PROJECT_VERSION=${buildNumber()}`,
    `IPHONEOS_DEPLOYMENT_TARGET=${MIN_IOS}`,
  ]
  if (!team) {
    run('xcodebuild', ...build, '-destination', 'generic/platform=iOS Simulator', 'CODE_SIGNING_ALLOWED=NO', 'build')
    return
  }

  const archive = join(WORK, 'app.xcarchive')
  run(
    'xcodebuild', ...build, '-destination', 'generic/platform=iOS', '-archivePath', archive,
    '-allowProvisioningUpdates', 'CODE_SIGN_STYLE=Automatic', `DEVELOPMENT_TEAM=${team}`, 'archive',
  )
  const options = join(WORK, 'export.plist')
  writeFileSync(
    options,
    JSON.stringify({
      method: 'app-store-connect',
      destination: upload ? 'upload' : 'export',
      signingStyle: 'automatic',
      teamID: team,
      manageAppVersionAndBuildNumber: false,
    }),
  )
  run('plutil', '-convert', 'xml1', options)
  run(
    'xcodebuild', '-exportArchive', '-archivePath', archive, '-exportOptionsPlist', options,
    '-exportPath', join(WORK, 'export'), '-allowProvisioningUpdates',
  )
}

/** App Store Connect takes each number only once per version: the day and the minute in it, in UTC. */
function buildNumber() {
  const now = new Date()
  return `${now.toISOString().slice(0, 10).replaceAll('-', '')}.${now.getUTCHours() * 60 + now.getUTCMinutes()}`
}
