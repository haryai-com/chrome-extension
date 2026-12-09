# Chrome Web Store: privacy practices tab

## Single purpose

Turn an image on a web page into a video, or edit it, with AI models on the
user's HaryAI account, from the right-click menu, with the result in the side
panel.

## Permission justifications

- **contextMenus**: adds "Make it a video" and "Edit this image" to the menu
  when the user right-clicks an image. That menu is the extension's only
  entry point.
- **sidePanel**: the prompt, settings, price and result are shown in Chrome's
  side panel, next to the page the image came from.
- **storage**: keeps the user's HaryAI key and last choices on this device
  (local), and the picked image and running video task until the browser
  closes (session).
- **activeTab**: after the user clicks one of our menu items on an image, lets
  the extension read that one image from inside the tab (with the page's own
  access), when the image's server doesn't let the extension fetch it
  directly.
- **scripting**: used only with activeTab, to run a single fetch of the
  clicked image's address in that tab. No script is injected into any page
  otherwise.
- **downloads**: the Download button saves the generated video or image.
- **Host permission https://api.haryai.com/***: the HaryAI API, where the key
  is sent and the video and image requests go. No other host gets the key.
- **Optional host permissions (http and https sites)**: requested at run
  time, one site at a time, only when the user presses "Allow images from
  <site>" because that site's image couldn't be read otherwise. Not granted at
  install.

## Remote code

No. All code is in the package; the extension only fetches JSON and media
from api.haryai.com.

## Data usage (form answers)

- Collected: authentication information (the HaryAI key, stored locally and
  sent to api.haryai.com only); website content (only the image the user
  right-clicks and chose to send, plus the prompt they write).
- Not collected: personally identifiable information, health, financial,
  location, web history, user activity.
- Certify: not sold to third parties; not used or transferred for purposes
  unrelated to the single purpose; not used for creditworthiness or lending.
- Privacy policy URL: the published PRIVACY.md (the GitHub repo's copy once
  it's public) or https://haryai.com/en/legal/privacy if it gains an extension
  section.
