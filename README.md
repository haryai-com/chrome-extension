# HaryAI: Image to Video (Chrome extension)

Right-click any image on any web page and choose **Make it a video** or
**Edit this image**. The result opens in Chrome's side panel, ready to play
and download. It runs on your [HaryAI](https://haryai.com) account: video and
image models below their official prices, paid from one balance.

- **Image to video**: the video models on sale at HaryAI. Presets for a turntable spin, a
  model wearing the product, a slow push-in and a lifestyle scene, or your
  own prompt. The image is the first frame or a reference.
- **Edit**: the image models on sale at HaryAI. White background, a new
  scene, a studio product shot, or any change you describe.
- The panel lists the models your key can use and shows the price before
  you make anything. Models, limits and prices are read from the key's
  `GET /v1/models`, so new models appear without an update.

## Start

1. Create an account at https://haryai.com/en/signup and copy your key from
   https://haryai.com/en/dashboard
2. Install the extension, open its settings and paste the key.
3. Right-click an image.

## Privacy

No analytics, no tracking. The key stays in your browser and is sent only to
api.haryai.com. Details: [PRIVACY.md](PRIVACY.md).

## Develop

No build step and no dependencies. Load this folder at `chrome://extensions`
(Developer mode → Load unpacked).

- `npm test`: unit tests for quotes, request bodies, polling and errors
  (spends nothing).
- `test/browser.sh`: loads the extension in a throwaway headless Chrome,
  checks the menu, the options page and the side panel, with every paid call
  mocked.
- `npm run zip`: the Chrome Web Store package in `dist/`.

The API: https://haryai.com/docs/video.md and https://haryai.com/docs/image.md
