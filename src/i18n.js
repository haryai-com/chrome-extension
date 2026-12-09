// Words come from _locales (Chrome picks the user's language).
export const t = (key, subs) => chrome.i18n.getMessage(key, subs) || key;
export const ui = () => chrome.i18n.getUILanguage();

export function applyI18n(root = document) {
  document.documentElement.lang = ui();
  for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll("[data-i18n-title]")) {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute("aria-label", el.title);
  }
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
}
