# @f451/clipper

Browser extension for Chrome, Edge (110 or later) and Firefox (128 or later). It hands the current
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

Both come from one source and differ only in the manifest (`build.mjs`). The version is the one in
`package.json`, or `CLIPPER_VERSION` if set (the release workflow sets it from the tag).

## Load unpacked

- **Chrome:** `chrome://extensions`, switch on "Developer mode", "Load unpacked", choose `dist/chrome`.
- **Edge:** `edge://extensions`, then the same.
- **Firefox:** `about:debugging#/runtime/this-firefox`, "Load Temporary Add-on", choose
  `dist/firefox/manifest.json`. Firefox removes it when it closes; a permanent installation needs a
  package signed by Mozilla.

The first click on the icon opens the settings: enter the address of your f451 there and, if you
want, allow images from other websites.

## Use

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

- Title, address, content and images of the clipped page go to the f451 tab, and nowhere else. They
  reach the f451 server when you create the draft.
- The images are requested again from the hosts the page takes them from: from the page's own
  host with your session there, from other hosts without cookies.
- On a YouTube video the extension requests the video's page once more from YouTube, with your session
  there, and reads the description from it.
- No statistics, no other servers. The address of your f451 stays in the browser's local storage.

## Code

The logic is in modules without browser calls, with tests next to them: `address.ts`, `images.ts`,
`clip.ts`, `youtube.ts`. `collect.ts` and `line-breaks.ts` run in the clipped tab, `hand-over.ts` in
the f451 tab, `background.ts` connects them. `hand-over.ts` and `fetch-image.ts` are injected as
source text and must not use anything outside their function.
