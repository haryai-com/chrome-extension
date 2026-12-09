import { fetchModels } from "./api.js";
import { siteUrl } from "./config.js";
import { applyI18n, t, ui } from "./i18n.js";

const $ = (id) => document.getElementById(id);
applyI18n();
$("dashboard").href = siteUrl("/dashboard", ui());
$("signup").href = siteUrl("/signup", ui());

const status = (text, ok) => {
  $("status").textContent = text;
  $("status").className = ok == null ? "" : ok ? "ok" : "bad";
};

chrome.storage.local.get("key").then(({ key }) => { if (key) $("key").value = key; });

// Saving checks the key with GET /v1/models, which costs nothing.
$("form").onsubmit = async (e) => {
  e.preventDefault();
  const key = $("key").value.trim();
  if (!key) return;
  status("…");
  try {
    await fetchModels(key);
    await chrome.storage.local.set({ key });
    status(t("optSaved"), true);
  } catch (err) {
    status(t(err.kind === "key" ? "optBad" : "optNet"), false);
  }
};

$("remove").onclick = async () => {
  await chrome.storage.local.remove("key");
  $("key").value = "";
  status("");
};
