import {
  apiOf, classifyError, clampSeconds, defaultResolution, defaultSize, fetchModels, framesOnly, imageOf, imageQuote, imageRequest,
  money, nameOf, parseTask, pollDelay, pollUrl, secondsOf, takesUrl, taskIdOf, videoQuote, videoRequest,
} from "./api.js";
import { siteUrl } from "./config.js";
import { applyI18n, t, ui } from "./i18n.js";
import { originPattern, prepare, readImage, sizeOf, videoShapeOk } from "./image.js";

const $ = (id) => document.getElementById(id);

// What each preset sends; video presets also say how the image is used.
const PRESETS = {
  video: [
    { label: "presetTurntable", prompt: "promptTurntable", role: "first_frame" },
    { label: "presetWear", prompt: "promptWear", role: "reference_image" },
    { label: "presetPushIn", prompt: "promptPushIn", role: "first_frame" },
    { label: "presetLifestyle", prompt: "promptLifestyle", role: "reference_image" },
  ],
  edit: [
    { label: "presetWhite", prompt: "promptWhite" },
    { label: "presetScene", prompt: "promptScene" },
    { label: "presetStudio", prompt: "promptStudio" },
  ],
};

const state = {
  key: "",
  models: null, // { video, image }
  mode: "video",
  pick: null, // { mode, src, tabId, frameId, at }
  image: null, // { src, bytes: {blob,url,width,height} | null, width, height }
  prefs: { video: {}, edit: {} },
  busy: false,
  result: null, // { mode, url, filename }
};

// ---- setup ---------------------------------------------------------------------

applyI18n();
$("getKey").href = siteUrl("/dashboard", ui());
$("settings").onclick = $("addKey").onclick = () => chrome.runtime.openOptionsPage();
for (const b of document.querySelectorAll(".tabs button")) b.onclick = () => setMode(b.dataset.mode);
$("submit").onclick = () => (state.mode === "video" ? makeVideo() : makeImage());
$("download").onclick = download;
for (const id of ["vModel", "vRole", "vRes", "vSec", "vAudio", "iModel", "iSize"]) $(id).onchange = onControl;
$("prompt").oninput = () => { markPreset(); render(); };

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes.pick?.newValue) onPick(changes.pick.newValue);
  if (area === "local" && changes.key) start();
});

start();

async function start() {
  const { key = "", prefs } = await chrome.storage.local.get(["key", "prefs"]);
  state.key = key.trim();
  if (prefs) state.prefs = { video: {}, edit: {}, ...prefs };
  state.models = null;
  if (state.key) {
    try {
      state.models = await fetchModels(state.key);
    } catch (e) {
      showError(e.kind || "failed", e.message);
    }
  }
  fillModels();
  const { pick, job } = await chrome.storage.session.get(["pick", "job"]);
  if (pick) await onPick(pick, { keepJob: true });
  else render();
  if (job?.status === "running" && state.key) resumeVideo(job);
  else if (job?.status === "succeeded" && job.videoUrl) showVideo(job.videoUrl, job.taskId);
}

// ---- the picked image --------------------------------------------------------------

async function onPick(pick, { keepJob = false } = {}) {
  state.pick = pick;
  if (!keepJob) {
    clearResult();
    await chrome.storage.session.remove("job");
  }
  hideError();
  setMode(pick.mode === "edit" ? "edit" : "video", { keepPrompt: keepJob });
  $("picked").src = pick.src;
  state.image = { src: pick.src, bytes: null, width: 0, height: 0 };
  await loadImage();
}

async function loadImage() {
  const pick = state.pick;
  const blob = await readImage(pick.src, { tabId: pick.tabId, frameId: pick.frameId }).catch(() => null);
  if (state.pick !== pick) return;
  if (blob) {
    try {
      const bytes = await prepare(blob);
      state.image = { src: pick.src, bytes, width: bytes.width, height: bytes.height };
      $("picked").src = bytes.url;
    } catch { /* fall back to the URL below */ }
  }
  if (!state.image.bytes) {
    const size = await sizeOf(pick.src).catch(() => null);
    if (size) Object.assign(state.image, size);
  }
  render();
}

async function allowSite() {
  const pattern = originPattern(state.pick?.src || "");
  if (!pattern) return;
  const ok = await chrome.permissions.request({ origins: [pattern] }).catch(() => false);
  if (ok) {
    hideError();
    await loadImage();
  }
}

// ---- controls ---------------------------------------------------------------------

function setMode(mode, { keepPrompt = false } = {}) {
  state.mode = mode;
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-selected", String(b.dataset.mode === mode));
  $("prompt").placeholder = t(mode === "video" ? "promptPlaceholderVideo" : "promptPlaceholderEdit");
  $("submit").textContent = t(mode === "video" ? "makeVideo" : "makeImage");
  fillPresets();
  if (!keepPrompt && !state.busy) $("prompt").value = "";
  markPreset();
  render();
}

// The presets the picked model takes: a model that takes the image only as a
// first frame drops the reference presets and the reference option.
function presets() {
  if (state.mode !== "video" || !framesOnly(videoModel())) return PRESETS[state.mode];
  return PRESETS.video.filter((p) => p.role !== "reference_image");
}

function fillPresets() {
  const refs = !framesOnly(videoModel());
  const ref = $("vRole").querySelector('option[value="reference_image"]');
  ref.hidden = ref.disabled = !refs;
  if (!refs) $("vRole").value = "first_frame";
  $("presets").replaceChildren(...presets().map((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = t(p.label);
    b.onclick = () => {
      $("prompt").value = t(p.prompt);
      if (p.role) $("vRole").value = p.role;
      markPreset();
      render();
    };
    return b;
  }));
}

function markPreset() {
  const text = $("prompt").value.trim();
  const buttons = $("presets").children;
  presets().forEach((p, i) => buttons[i]?.setAttribute("aria-pressed", String(text === t(p.prompt))));
}

const options = (sel, items, value) => {
  sel.replaceChildren(...items.map(([v, label]) => new Option(label, v)));
  if (value != null && items.some(([v]) => v === value)) sel.value = value;
};

function fillModels() {
  const ms = state.models || { video: [], image: [] };
  const pv = state.prefs.video;
  const pe = state.prefs.edit;
  options($("vModel"), ms.video.map((m) => [m.id, nameOf(m)]), pv.model);
  options($("iModel"), ms.image.map((m) => [m.id, nameOf(m)]), pe.model);
  if (pv.role) $("vRole").value = pv.role;
  $("vAudio").checked = !!pv.audio;
  fillVideoLimits(pv.resolution, pv.seconds);
  fillImageSizes(pe.size);
  fillPresets();
  markPreset();
}

const videoModel = () => state.models?.video.find((m) => m.id === $("vModel").value);
const imageModel = () => state.models?.image.find((m) => m.id === $("iModel").value);

function fillVideoLimits(res, sec) {
  const m = videoModel();
  if (!m) return options($("vRes"), []), options($("vSec"), []);
  options($("vRes"), m.resolutions.map((r) => [r, r]), m.resolutions.includes(res) ? res : defaultResolution(m));
  options($("vSec"), secondsOf(m).map((s) => [String(s), t("secondsN", [String(s)])]), String(clampSeconds(m, sec ?? 5)));
}

function fillImageSizes(size) {
  const m = imageModel();
  if (!m) return options($("iSize"), []);
  options($("iSize"), m.sizes.map((s) => [s, s]), m.sizes.includes(size) ? size : defaultSize(m));
}

function onControl(e) {
  if (e.target.id === "vModel") {
    fillVideoLimits($("vRes").value, Number($("vSec").value));
    fillPresets();
    markPreset();
  }
  if (e.target.id === "iModel") fillImageSizes($("iSize").value);
  state.prefs = {
    video: { model: $("vModel").value, role: $("vRole").value, resolution: $("vRes").value, seconds: Number($("vSec").value), audio: $("vAudio").checked },
    edit: { model: $("iModel").value, size: $("iSize").value },
  };
  chrome.storage.local.set({ prefs: state.prefs });
  render();
}

function currentQuote() {
  if (state.mode === "video") {
    const m = videoModel();
    return m ? videoQuote(m, $("vRes").value, Number($("vSec").value)) : null;
  }
  const m = imageModel();
  return m ? imageQuote(m, $("iSize").value) : null;
}

function render() {
  const hasKey = !!state.key;
  $("nokey").hidden = hasKey;
  $("empty").hidden = !hasKey || !!state.pick;
  $("work").hidden = !hasKey || !state.pick;
  $("videoControls").hidden = state.mode !== "video";
  $("editControls").hidden = state.mode !== "edit";
  // A result shows under the tab that made it.
  $("result").hidden = !state.result || state.result.mode !== state.mode;
  const q = currentQuote();
  $("quote").textContent = q != null ? t("quote", [money(q)]) : "";
  $("submit").disabled = state.busy || q == null || !$("prompt").value.trim() || !state.image;
}

// ---- errors --------------------------------------------------------------------------

const ERRORS = {
  key: "errKey", balance: "errBalance", model: "errModel", refused: "errRefused", copyright: "errCopyright",
  image: "errImage", busy: "errBusy", suspended: "errSuspended", shape: "errShape", noImage: "errNoImage",
};

function showError(kind, message) {
  $("error").hidden = false;
  $("errorText").textContent = ERRORS[kind] ? t(ERRORS[kind]) : t("errFailed", [message || "?"]);
  const actions = [];
  const link = (label, href) => Object.assign(document.createElement("a"), { textContent: t(label), href, target: "_blank", rel: "noopener" });
  const button = (label, fn, subs) => Object.assign(document.createElement("button"), { type: "button", className: "secondary", textContent: t(label, subs), onclick: fn });
  if (kind === "key") actions.push(button("addKey", () => chrome.runtime.openOptionsPage()));
  if (kind === "balance") actions.push(link("topUp", siteUrl("/dashboard", ui())));
  if (kind === "image" || kind === "noImage") {
    const pattern = originPattern(state.pick?.src || "");
    if (pattern) actions.push(button("allowSite", allowSite, [new URL(state.pick.src).hostname]));
  }
  $("errorActions").replaceChildren(...actions);
}

const hideError = () => { $("error").hidden = true; };

// ---- progress and results ---------------------------------------------------------

let ticker = null;
function busy(on, since = Date.now()) {
  state.busy = on;
  $("progress").hidden = !on;
  clearInterval(ticker);
  if (on) {
    const tick = () => {
      const s = Math.floor((Date.now() - since) / 1000);
      $("elapsed").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    tick();
    ticker = setInterval(tick, 1000);
  }
  render();
}

function clearResult() {
  if (state.result?.url?.startsWith("blob:")) URL.revokeObjectURL(state.result.url);
  state.result = null;
  $("result").hidden = true;
  $("resultVideo").hidden = true;
  $("resultVideo").removeAttribute("src");
  $("resultImage").hidden = true;
}

function showVideo(url, id) {
  clearResult();
  state.result = { mode: "video", url, filename: `haryai-${id || Date.now()}.mp4` };
  $("resultVideo").src = url;
  $("resultVideo").hidden = false;
  $("result").hidden = false;
}

function showImage(url, ext) {
  clearResult();
  state.result = { mode: "edit", url, filename: `haryai-${Date.now()}.${ext}` };
  $("resultImage").src = url;
  $("resultImage").hidden = false;
  $("result").hidden = false;
}

function download() {
  if (state.result) chrome.downloads.download({ url: state.result.url, filename: state.result.filename, saveAs: false });
}

// ---- calls ---------------------------------------------------------------------------

const auth = () => ({ Authorization: `Bearer ${state.key}` });

async function readError(res) {
  const body = await res.text().catch(() => "");
  return classifyError(res.status, body);
}

/** The image to send: the resized bytes, else the page's URL for models that take one. */
function imageInput(m) {
  const img = state.image;
  if (img?.bytes) return { url: img.bytes.url, blob: img.bytes.blob, width: img.width, height: img.height };
  if (img && /^https?:/.test(img.src) && takesUrl(m) && img.width) return { url: img.src, width: img.width, height: img.height };
  return null;
}

async function makeVideo() {
  const m = videoModel();
  const prompt = $("prompt").value.trim();
  if (!m || !prompt) return;
  hideError();
  const image = imageInput(m);
  if (!image) return showError("noImage");
  if (!videoShapeOk(image.width, image.height)) return showError("shape");
  const req = videoRequest(m, {
    prompt, image: image.url, width: image.width, height: image.height, role: $("vRole").value,
    resolution: $("vRes").value, seconds: Number($("vSec").value), audio: $("vAudio").checked,
  });
  clearResult();
  busy(true);
  try {
    const res = await fetch(req.url, { method: "POST", headers: { ...req.headers, ...auth() }, body: JSON.stringify(req.body) });
    if (!res.ok) {
      const e = await readError(res);
      busy(false);
      return showError(e.kind, e.message);
    }
    const id = taskIdOf(apiOf(m), await res.json());
    if (!id) {
      busy(false);
      return showError("failed", "no task id");
    }
    const job = { status: "running", api: apiOf(m), taskId: id, started: Date.now(), byUrl: !state.image.bytes };
    await chrome.storage.session.set({ job });
    resumeVideo(job);
  } catch (e) {
    busy(false);
    showError("failed", e.message);
  }
}

async function resumeVideo(job) {
  busy(true, job.started);
  for (;;) {
    await new Promise((r) => setTimeout(r, pollDelay((Date.now() - job.started) / 1000) * 1000));
    const now = (await chrome.storage.session.get("job")).job;
    if (now?.taskId !== job.taskId) return; // a new pick replaced it
    let task;
    try {
      const res = await fetch(pollUrl(job.api, job.taskId), { headers: auth() });
      if (res.status === 401) {
        busy(false);
        return showError("key");
      }
      if (!res.ok) continue; // 429 / 5xx: poll again
      task = parseTask(job.api, await res.json());
    } catch {
      continue; // offline for a moment
    }
    if (task.status === "running") continue;
    busy(false);
    if (task.status === "failed") {
      await chrome.storage.session.set({ job: { ...job, status: "failed" } });
      const e = classifyError(0, JSON.stringify({ error: task.error }));
      return showError(e.kind === "failed" && job.byUrl ? "image" : e.kind, e.message);
    }
    await chrome.storage.session.set({ job: { ...job, status: "succeeded", videoUrl: task.videoUrl } });
    return showVideo(task.videoUrl, job.taskId);
  }
}

async function makeImage() {
  const m = imageModel();
  const prompt = $("prompt").value.trim();
  if (!m || !prompt) return;
  hideError();
  const image = imageInput(m);
  if (!image) return showError("noImage");
  let req;
  try {
    req = imageRequest(m, { prompt, image, width: image.width, height: image.height, size: $("iSize").value });
  } catch {
    return showError("noImage");
  }
  let body;
  if (req.json) body = JSON.stringify(req.body);
  else {
    body = new FormData();
    for (const [k, v, name] of req.body) name ? body.append(k, v, name) : body.append(k, v);
  }
  clearResult();
  busy(true);
  try {
    const res = await fetch(req.url, { method: "POST", headers: { ...(req.json ? { "Content-Type": "application/json" } : {}), ...auth() }, body });
    if (!res.ok) {
      const e = await readError(res);
      busy(false);
      return showError(e.kind, e.message);
    }
    const out = imageOf(await res.json());
    busy(false);
    if (!out) return showError("failed", "no image in the reply");
    if (out.url) return showImage(out.url, "png");
    const bytes = Uint8Array.from(atob(out.b64), (c) => c.charCodeAt(0));
    const png = bytes[0] === 0x89;
    showImage(URL.createObjectURL(new Blob([bytes], { type: png ? "image/png" : "image/jpeg" })), png ? "png" : "jpg");
  } catch (e) {
    busy(false);
    showError("failed", e.message);
  }
}
