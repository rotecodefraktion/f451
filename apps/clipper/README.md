# @f451/clipper

Browser extension for Chrome, Edge (110 or later), Firefox (140 or later) and Safari on macOS 13, iOS 18, iPadOS 18 or later. It hands the current
page, or the selected part of it, to the page `/clip` of your f451 (1.6 or later). There you choose
space and parent page and create the draft with your normal session; the extension has no token and
creates nothing itself.

## Build

```
pnpm --filter @f451/clipper build
```

| Output | Content |
|---|---|
| `dist/chrome`, `dist/firefox` | The unpacked extension |
| `dist/f451-clipper-chrome-<version>.zip`, `dist/f451-clipper-firefox-<version>.zip` | The same as ZIP |
| `dist/safari` | The extension for the Safari app, see [Safari](#safari) |

All come from one source and differ only in the manifest (`build.mjs`). The version is the one in
`package.json`, or `CLIPPER_VERSION` if set (the release workflow sets it from the tag).

## Load unpacked

- **Chrome:** `chrome://extensions`, switch on "Developer mode", "Load unpacked", choose `dist/chrome`.
- **Edge:** `edge://extensions`, then the same.
- **Firefox:** `about:debugging#/runtime/this-firefox`, "Load Temporary Add-on", choose
  `dist/firefox/manifest.json`. Firefox removes it when it closes; a permanent installation needs a
  package signed by Mozilla.

- **Safari:** the app from the GitHub release, see [Safari](#safari). For a quick try: Safari >
  Settings > Developer > "Add Temporary Extension…", choose `dist/safari`. Safari removes it after
  24 hours or when it quits.

The first click on the icon opens the settings: enter the address of your f451 there and, if you
want, allow images from other websites.

## Safari

Safari takes an extension only as part of an app. Unpack `f451-clipper-safari-<version>.zip`, move the
app to "Applications", open it once, then switch the extension on in Safari > Settings > Extensions.

Safari asks for access per website. For images from other hosts choose "Always Allow on Every
Website…" there; the button in the extension's settings does not exist in Safari.

### Build the app

Needs macOS with Xcode:

```
pnpm --filter @f451/clipper build
cd apps/clipper && node safari.mjs
```

This gives an unsigned app under `dist/safari-app`, which runs on your own Mac only. The app for
everyone is signed and notarised by `release.yml` on a version tag. That takes, once:

1. An Apple Developer membership and a "Developer ID Application" certificate (Xcode > Settings >
   Accounts > Manage Certificates), exported from the keychain as `.p12` with a password.
2. An App Store Connect API key with the role "Developer" (Users and Access > Integrations), `.p8`.
3. In the GitHub repository an environment `apple-signing` that only tags `v*` may use, with the
   secrets `APPLE_CERTIFICATE_P12` (base64), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_NOTARY_KEY_P8`,
   `APPLE_NOTARY_KEY_ID` and `APPLE_NOTARY_ISSUER_ID`.
4. The repository variable `APPLE_TEAM_ID`. Without it the release leaves the Safari app out.

### iPhone and iPad

The same extension in an app of its own, which shows how to switch it on (`ios/`). On the iPhone the
clipper is in the page menu next to the address, on the iPad behind the puzzle piece.

```
node safari.mjs --ios                                # dist/ios-app/build, for the simulator
APPLE_TEAM_ID=… node safari.mjs --ios --release      # signed .ipa in dist/ios-app/export
APPLE_TEAM_ID=… node safari.mjs --ios --upload       # sends it to App Store Connect
```

The last two need an Xcode that is signed in to the team, and a release version of Xcode: Apple
refuses apps built with a beta. `--upload` also needs the app's entry in App Store Connect (My Apps >
"+" > New App). The release workflow does not do this yet.

## Use

- In the settings choose a default space and parent page (f451 1.6.2 or later). They are preselected on
  the page `/clip`, where you can still change them.
- Click the icon: clips the selection, or the article if nothing is selected.
- Context menu on a selection: "Clip selection to f451".
- On a YouTube video the icon clips the player, channel, date, length and description, with links to
  the chapters. Comments and suggestions stay out. The transcript is not included.

Limits: 10 MB per image, 50 images, 24 MB per clip. Images that are left out become links, and
f451 names them. f451 takes PNG, JPEG, GIF, WebP and SVG.

Browser pages, extension stores, PDF files and local files cannot be clipped; a notice says so.

## Permissions

| Permission | Why |
|---|---|
| `activeTab` | Read the tab you click the extension in, only then and only that tab |
| `scripting` | Run the script that reads the page, and the one that hands the clip to f451 |
| `storage` | Remember the address of your f451 |
| `contextMenus` | The entry for a selection |
| Your f451 address (asked for on saving) | Hand the clip to the page `/clip` |
| All websites (optional, button in the settings) | Load the images that a clipped page takes from other hosts |

## What leaves the browser

The privacy policy for the stores is [PRIVACY.md](PRIVACY.md); keep both in step.

- Title, address, content and images of the clipped page go to the f451 tab, and nowhere else. They
  reach the f451 server when you create the draft.
- The images are requested again from the hosts the page takes them from: from the page's own
  host with your session there, from other hosts without cookies.
- On a YouTube video the extension requests the video's page once more from YouTube, with your session
  there, and reads the description from it.
- The settings ask your f451, with your session there, for the spaces you may write to and their pages.
- No statistics, no other servers. The address of your f451 and the default target stay in the browser's
  local storage.

## Code

The logic is in modules without browser calls, with tests next to them: `address.ts`, `images.ts`,
`clip.ts`, `youtube.ts`. `collect.ts` and `line-breaks.ts` run in the clipped tab, `hand-over.ts` in
the f451 tab, `background.ts` connects them. `hand-over.ts` and `fetch-image.ts` are injected as
source text and must not use anything outside their function.
