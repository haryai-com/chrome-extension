// The addresses the extension talks to. The key is only ever sent to API_BASE.

export const API_BASE = "https://api.haryai.com";
export const SITE = "https://haryai.com";

/** The site's locale for Chrome's UI language (the site has en, ja, ko, zh,
 *  zh-hk, es, pt-br). */
export function siteLocale(ui = "en") {
  const l = ui.toLowerCase();
  if (l.startsWith("ja")) return "ja";
  if (l.startsWith("ko")) return "ko";
  if (l === "zh-tw" || l === "zh-hk" || l === "zh-mo" || l.startsWith("zh-hant")) return "zh-hk";
  if (l.startsWith("zh")) return "zh";
  if (l.startsWith("es")) return "es";
  if (l.startsWith("pt")) return "pt-br";
  return "en";
}

/** A page on haryai.com in the user's language, e.g. siteUrl("/dashboard"). */
export const siteUrl = (path, ui) => `${SITE}/${siteLocale(ui)}${path}`;
