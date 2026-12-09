// The right-click menu on images. A click opens the side panel and hands it
// the image (in session storage, which the panel reads and watches).

const MENUS = [
  { id: "haryai-video", mode: "video", title: "menuVideo" },
  { id: "haryai-edit", mode: "edit", title: "menuEdit" },
];

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const m of MENUS) chrome.contextMenus.create({ id: m.id, title: chrome.i18n.getMessage(m.title), contexts: ["image"] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const menu = MENUS.find((m) => m.id === info.menuItemId);
  if (!menu || !info.srcUrl) return;
  // open() first: it needs the click's user gesture, which an await would lose.
  if (tab?.windowId != null) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  chrome.storage.session.set({
    pick: { mode: menu.mode, src: info.srcUrl, page: info.pageUrl || "", tabId: tab?.id, frameId: info.frameId || 0, at: Date.now() },
  });
});

// The toolbar icon opens the panel too.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
