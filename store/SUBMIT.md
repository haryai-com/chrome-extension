# Submitting to the Chrome Web Store

Developer Dashboard: https://chrome.google.com/webstore/devconsole → New item.
Everything below is what to paste or pick, tab by tab.

## 0. Package

Upload `dist/haryai-image-to-video-<version>.zip`. Build it from a clean tree
with `npm run zip` (manifest, `_locales`, `icons`, `src`; no tests, no store
files). The version is the manifest's `version`; bump it for every upload.

The name and the summary are not typed in the dashboard: the store reads them
from the package (`extName` and `extDescription` in `_locales/<lang>/messages.json`),
per language. They are listed in `store/<lang>.md` so you can check them.

## 1. Store listing

**Language list.** Default language: English. The dashboard shows a listing
per language the package has; fill the description in each:

| Dashboard language | File | Name in the store |
|---|---|---|
| English | `store/en.md` | HaryAI: Image to Video |
| Japanese | `store/ja.md` | HaryAI：画像から動画 |
| Korean | `store/ko.md` | HaryAI: 이미지를 영상으로 |
| Chinese (China) | `store/zh_CN.md` | HaryAI 一键成片 |
| Chinese (Taiwan) | `store/zh_TW.md` | HaryAI 一鍵成片 |
| Spanish | `store/es.md` | HaryAI: de imagen a video |
| Portuguese (Brazil) | `store/pt_BR.md` | HaryAI: de imagem para vídeo |

**Description**: paste the "Description" section of that language's file
(plain text; the store shows line breaks, not Markdown).

**Category**: Art & Design. (Alternative: Tools.)

**Graphic assets** (per language; English first, the others fall back to it):

- Store icon 128x128: `icons/icon-128.png`.
- Screenshots: 1280x800 PNG or JPEG, 1 to 5. The five to take are in
  `store/screenshots.md`. How to make them without touching your own
  browser: run the extension in a throwaway headless Chrome (as
  `test/browser.mjs` does) with a real key, open a product page at 880x800
  and the side panel page at 400x800, screenshot both, and put them side by
  side on a 1280x800 canvas. Headless Chrome can't capture the right-click
  menu (it's a native menu): for screenshot 1, use a visible Chrome on a
  GitHub macOS or Windows runner (as haryai-com/docs-screenshots does), or
  leave that one out.
- Small promo tile 440x280: optional; recommended, as the store uses it in
  lists. The logo, the name, and the discount line from the summary.
- Marquee 1400x560: optional, only used if the store features it. Skip.

**Additional fields**

- Official URL: https://haryai.com (only selectable once haryai.com is
  verified for this developer account in Search Console; optional).
- Homepage URL: https://haryai.com/en
- Support URL: https://github.com/haryai-com/chrome-extension/issues
- Mature content: No.

## 2. Privacy practices

**Single purpose description**

> Turn an image on a web page into a video, or edit it, with AI models on the
> user's HaryAI account, from the right-click menu, with the result in the
> side panel.

**Permission justifications** (one box each):

- contextMenus: Adds "Make it a video" and "Edit this image" to the menu when the user right-clicks an image. That menu is the extension's only entry point.
- sidePanel: The prompt, settings, price and result are shown in Chrome's side panel, next to the page the image came from.
- storage: Keeps the user's HaryAI key and last choices on this device, and the picked image and running video task until the browser closes.
- activeTab: After the user clicks one of our menu items on an image, lets the extension read that one image from inside the tab when the image's server doesn't let the extension fetch it directly.
- scripting: Used only with activeTab, to run a single fetch of the clicked image's address in that tab. No script is injected into any page otherwise.
- downloads: The Download button saves the generated video or image.
- Host permission (https://api.haryai.com/*): The HaryAI API, where the user's key is sent and the video and image requests go. No other host receives the key.
- Optional host permissions (http and https sites): Requested at run time for one site at a time, only when the user presses "Allow images from <site>" because that site's image couldn't be read otherwise. Not granted at install.

**Remote code**: No, I am not using remote code.

**Data usage**, what the extension collects (tick these):

- [x] Authentication information (the user's HaryAI API key; stored locally, sent only to api.haryai.com)
- [x] Website content (only the image the user right-clicks and chooses to send, and the prompt they write)
- [ ] Personally identifiable information
- [ ] Health information
- [ ] Financial and payment information
- [ ] Personal communications
- [ ] Location
- [ ] Web history
- [ ] User activity

Certifications (tick all three):

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL**: https://github.com/haryai-com/chrome-extension/blob/main/PRIVACY.md

## 3. Distribution

- Payments: Free of charge.
- Visibility: Public.
- Regions: All regions.

## 4. Before you press Submit

- The zip's version is higher than the last upload.
- `npm test` and `test/browser.sh` pass.
- Rerun `node --import ./build/register.mjs build/all.mts` in haryai-geo if
  prices or models changed, so the summaries and descriptions are current.
