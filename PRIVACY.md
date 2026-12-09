# Privacy

The HaryAI extension is made by JustOG, Inc. (support@haryai.com). It has no
analytics, no tracking and no server of its own. This is everything it stores
and sends.

## Stored in your browser

- Your HaryAI key, in the extension's local storage (`chrome.storage.local`),
  after you paste it in the settings. Remove it there at any time; uninstalling
  the extension deletes it too.
- Your last choices (model, resolution, length, size, sound), so the panel
  opens with them.
- The image you picked and the running video task, in session storage, which
  Chrome clears when the browser closes.

## Sent to HaryAI (api.haryai.com), and nowhere else

Only when you open the panel or press a button:

- Your key, with every request, to identify your account.
- When the panel opens and when you save the key: a request for the list of
  models and prices your key may use.
- When you press Make video or Edit image: your prompt, your settings and the
  image you picked, either as its web address or as the image itself (resized
  to at most 2048 pixels a side). HaryAI passes them to the company that runs
  the model you chose, to make the result. What HaryAI keeps and for how long
  is in its privacy policy: https://haryai.com/en/legal/privacy
- While a video is being made: requests for the task's status.

## Read from the page you are on

Only the image you right-clicked, only after you choose one of the
extension's menu items. To read it, the extension asks the image's server for
it, or reads it from inside that tab (Chrome's activeTab permission, granted
by your click). If neither works, the panel asks you to allow the extension to
read images from that one site; you can take this back in Chrome's extension
settings. The extension reads nothing else on any page and never runs on a
page you didn't click.

## Downloads

Download saves the result through Chrome's downloads to your usual folder.
Videos are fetched from api.haryai.com, where links expire after 24 hours.
