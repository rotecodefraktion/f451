/** English counterpart of `messages/de/clip.ts` (same structure, see the
 *  comment there). */
import type { Messages } from '../../types.js'

export const clip: Messages['clip'] = {
  pageTitle: 'Clip a web page',
  intro: 'Creates a draft in a space from a web page taken over with the web clipper.',
  waiting: 'Waiting for a web page …',
  needsExtension:
    'This page needs the browser extension “f451 Web Clipper”: open the web page you want and click the extension there.',
  signedOut:
    'You are not signed in. Sign in in the new tab, come back here and try again — please do not close or reload this page, or the clip is lost.',
  signIn: 'Sign in',
  retry: 'Try again',
  loadFailed: 'The spaces could not be loaded.',
  refused: {
    shape: 'The data from the extension could not be read. Its version probably does not match this f451.',
    size: 'The web page is too large: at most 50 images, 10 MB per image and 25 MB in total are allowed. Clip a selection instead.',
  },
  sections: {
    page: 'Page',
    target: 'Target',
  },
  title: 'Title',
  source: 'Source',
  clippedOn: 'clipped on {date}',
  textStart: 'Start of the text',
  noText: 'Contains no text.',
  imagesLabel: 'Images',
  images_one: '{count} image',
  images_other: '{count} images',
  omitted: 'Images left out',
  omitReasons: {
    permission: 'no permission for this website',
    size: 'too large',
    count: 'too many images',
    error: 'could not be loaded or is not supported',
  },
  space: 'Space',
  parent: 'Parent page',
  loadingSpaces: 'Loading the spaces …',
  spacesUnavailable: 'The spaces can be chosen after signing in or trying again.',
  noSpaces: 'You have no write permission in any space.',
  treeFailed: 'The pages of this space could not be loaded; only the space root can be chosen.',
  presetGone:
    'The target set in the extension no longer exists, or you may not write there. Please check space and parent page.',
  create: 'Create draft',
  creating: 'Uploading …',
  done: 'The draft has been created and waits in review for release.',
  openDraft: 'Open draft in review',
  failed: 'The draft could not be created.',
  exists:
    'There is already a page or draft with this title in this place. If the new version is to replace the old one, take it over as a new version: it goes to review as a draft, and the page keeps its address and history. Otherwise change the title in the form or choose another parent page.',
  replace: 'Take over as new version',
  draftOpen:
    'This page already has an open draft, so nothing was taken over. Release or discard that draft on the page, then try again.',
  unchanged: 'The page already has this content — nothing was changed.',
  openExisting: 'Open existing page',
  back: 'Back to the form',
  errors: {
    missingTitle: 'Please enter a title.',
    busy: 'Another import or export of yours is still running. Please try again when it has finished.',
    jobGone: 'The run can no longer be found. Please try again.',
  },
}
