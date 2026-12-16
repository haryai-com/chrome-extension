// Everything about HaryAI's API that doesn't need a browser: which models the
// key may use, quotes from the key's own prices, request bodies, task states
// and errors. Imported by the side panel, the options page and the node tests.
//
// Models, prices and limits come from the key's GET /v1/models at run time;
// nothing here names a model. Request shapes follow haryai.com/docs/video.md
// and /docs/image.md: Seedance in ModelArk's format, HappyWan in DashScope's
// (the model card's `api`), images by the card's `dialect`.

import { API_BASE } from "./config.js";

// ---- models -----------------------------------------------------------------

/** The video and image models a key may use, from its /v1/models reply,
 *  cheapest first. */
export function mediaModels(reply) {
  const cards = (reply?.data || []).filter((m) => m && m.price && (m.kind === "video" || m.kind === "image"));
  const video = cards.filter((m) => m.kind === "video" && m.price.perSecond && m.resolutions?.length && m.seconds);
  const image = cards.filter((m) => m.kind === "image" && m.price.perImage && m.sizes?.length);
  video.sort((a, b) => minPrice(a.price.perSecond) - minPrice(b.price.perSecond) || nameOf(a).localeCompare(nameOf(b)));
  // An edit always sends one input image, so rank by output plus that.
  const editCost = (m) => minPrice(m.price.perImage) + (m.price.perReferenceImage || 0);
  image.sort((a, b) => editCost(a) - editCost(b) || nameOf(a).localeCompare(nameOf(b)));
  return { video, image };
}

const minPrice = (table) => Math.min(...Object.values(table).filter((n) => typeof n === "number"));
export const nameOf = (m) => m.name || m.display_name || m.id;

export async function fetchModels(key, fetchImpl = fetch) {
  const res = await fetchImpl(`${API_BASE}/v1/models`, { headers: { Authorization: `Bearer ${key}` } });
  const text = await res.text();
  if (!res.ok) throw apiError(res.status, text);
  return mediaModels(JSON.parse(text));
}

// ---- defaults and limits -------------------------------------------------------

/** 720p where the model has it, else its first resolution. */
export const defaultResolution = (m) => (m.resolutions.includes("720p") ? "720p" : m.resolutions[0]);

export function clampSeconds(m, s) {
  const n = Number.isFinite(Number(s)) && s !== null && s !== "" ? Math.round(Number(s)) : 5;
  return Math.min(m.seconds.max, Math.max(m.seconds.min, n));
}

/** Every whole second the model takes. */
export const secondsOf = (m) => Array.from({ length: m.seconds.max - m.seconds.min + 1 }, (_, i) => m.seconds.min + i);

/** The largest size among those at the model's lowest price (Seedream's 1K
 *  and 1.5K cost the same, so 1.5K). */
export function defaultSize(m) {
  const low = minPrice(m.price.perImage);
  return m.sizes.filter((s) => m.price.perImage[s] === low).at(-1) || m.sizes[0];
}

// ---- quotes -------------------------------------------------------------------

/** USD for one video at this key's price (16:9 per-second price; other
 *  shapes at the same tier cost about the same). */
export function videoQuote(m, resolution, seconds) {
  const per = m.price.perSecond[resolution];
  if (typeof per !== "number") return null;
  return per * seconds;
}

/** USD for one edited image with one input image. */
export function imageQuote(m, size) {
  const per = m.price.perImage[size];
  if (typeof per !== "number") return null;
  return per + (m.price.perReferenceImage || 0);
}

/** $0.058, $1.25: two significant digits under a dollar. */
export const money = (n) => (n >= 1 ? `$${n.toFixed(2)}` : `$${Number(n.toPrecision(2))}`);

// ---- shapes ---------------------------------------------------------------------

/** Ratios Seedance and HappyWan take. */
export const VIDEO_RATIOS = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];

export function nearestRatio(w, h, list = VIDEO_RATIOS) {
  const r = Math.log(w / h);
  let best = list[0];
  let gap = Infinity;
  for (const x of list) {
    const [a, b] = x.split(":").map(Number);
    const d = Math.abs(Math.log(a / b) - r);
    if (d < gap) { gap = d; best = x; }
  }
  return best;
}

const r16 = (x) => Math.max(16, Math.floor(x / 16) * 16);

/** Seedream's pixels per tier at the source image's shape (1.5K stays under
 *  the 2.61 MP price step), as the site's studio sends them. */
const SEEDREAM_PIXELS = { "1K": 1024 * 1024, "1.5K": 2_330_000, "2K": 2048 * 2048 };
export function seedreamSize(size, w, h) {
  const px = SEEDREAM_PIXELS[size] || SEEDREAM_PIXELS["2K"];
  const a = Math.min(16, Math.max(1 / 16, w / h));
  const width = Math.sqrt(px * a);
  return `${r16(width)}x${r16(width / a)}`;
}

/** GPT-Image's pixels: about the tier's area, no side over 3840, shape kept
 *  between 1:3 and 3:1, multiples of 16. */
const GPT_PIXELS = { "1K": 1024 * 1024, "2K": 2048 * 2048, "4K": 3840 * 2160 };
export function gptImageSize(size, w, h) {
  const a = Math.min(3, Math.max(1 / 3, w / h));
  let width = Math.sqrt((GPT_PIXELS[size] || GPT_PIXELS["1K"]) * a);
  let height = width / a;
  const over = Math.max(width, height) / 3840;
  if (over > 1) { width /= over; height /= over; }
  return `${r16(width)}x${r16(height)}`;
}

// ---- video ----------------------------------------------------------------------

/** How a video model is called: its card's `api`, ModelArk's by default. */
export const apiOf = (m) => m.api || "ark";

/** A model whose card takes no reference images (references.image 0, as
 *  Kling) takes the picked image as a first frame only. */
export const framesOnly = (m) => !!m?.references && !(m.references.image > 0);

/**
 * The submit request for one image-to-video job.
 * image: { url } (an http(s) or data: URL), width, height.
 * role: "first_frame" (the video starts on this image) or "reference_image"
 * (the image is a reference; the scene is new).
 */
export function videoRequest(m, { prompt, image, width, height, role = "first_frame", resolution, seconds, audio = false }) {
  if (framesOnly(m)) role = "first_frame";
  const frame = role === "first_frame";
  const ratio = frame ? "adaptive" : nearestRatio(width, height);
  if (apiOf(m) === "dashscope") {
    return {
      url: `${API_BASE}/api/v1/services/aigc/video-generation/video-synthesis`,
      headers: { "Content-Type": "application/json", "X-DashScope-Async": "enable" },
      body: {
        model: m.id,
        input: { prompt, media: [{ type: role, url: image }] },
        parameters: { resolution: resolution.toUpperCase(), duration: seconds, ratio, audio: !!audio },
      },
    };
  }
  return {
    url: `${API_BASE}/api/v3/contents/generations/tasks`,
    headers: { "Content-Type": "application/json" },
    // Always send the duration: without it the longest clip is held from the balance.
    body: {
      model: m.id,
      content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: image }, role }],
      duration: seconds,
      resolution,
      ratio,
      generate_audio: m.audio === "always" || !!audio,
    },
  };
}

/** The task id in a submit reply. */
export const taskIdOf = (api, reply) => (api === "dashscope" ? reply?.output?.task_id : reply?.id);

export const pollUrl = (api, id) =>
  api === "dashscope" ? `${API_BASE}/api/v1/tasks/${encodeURIComponent(id)}` : `${API_BASE}/api/v3/contents/generations/tasks/${encodeURIComponent(id)}`;

/** A task reply as { status: "running" | "succeeded" | "failed", videoUrl, error }. */
export function parseTask(api, reply) {
  if (api === "dashscope") {
    const o = reply?.output || {};
    if (o.task_status === "SUCCEEDED") return { status: o.video_url ? "succeeded" : "running", videoUrl: o.video_url };
    if (["FAILED", "CANCELED", "UNKNOWN"].includes(o.task_status)) return { status: "failed", error: { code: o.code || o.task_status, message: o.message || o.task_status } };
    return { status: "running" };
  }
  if (reply?.status === "succeeded") return { status: reply.content?.video_url ? "succeeded" : "running", videoUrl: reply.content?.video_url };
  if (reply?.status === "failed") return { status: "failed", error: reply.error || { message: "failed" } };
  return { status: "running" };
}

/** Seconds to wait before the next poll: 5 s for the first minute, then 10 s. */
export const pollDelay = (elapsedSeconds) => (elapsedSeconds < 60 ? 5 : 10);

// ---- images ---------------------------------------------------------------------

/**
 * The request for one image edit, by the model's dialect:
 * "size" (Seedream): JSON to /v1/images/generations with the image as a URL
 * or data: URL; "aspect" (Nano Banana) and "openai" (GPT-Image): multipart to
 * /v1/images/edits with the file. Returns { url, body, json } where body is a
 * plain object (json true) or a list of [field, value, filename?] for FormData.
 * image: { url, blob }.
 */
export function imageRequest(m, { prompt, image, width, height, size }) {
  if (m.dialect === "size") {
    return {
      url: `${API_BASE}/v1/images/generations`,
      json: true,
      body: { model: m.id, prompt, size: seedreamSize(size, width, height), image: [image.url], response_format: "b64_json" },
    };
  }
  if (!image.blob) throw new Error("needs-bytes");
  if (m.dialect === "openai") {
    return {
      url: `${API_BASE}/v1/images/edits`,
      json: false,
      body: [["model", m.id], ["prompt", prompt], ["size", gptImageSize(size, width, height)], ["quality", "high"], ["image[]", image.blob, "image.jpg"]],
    };
  }
  // Nano Banana: without aspect_ratio the edit keeps the input image's shape.
  return {
    url: `${API_BASE}/v1/images/edits`,
    json: false,
    body: [["model", m.id], ["prompt", prompt], ["image_size", size], ["image", image.blob, "image.jpg"]],
  };
}

/** Whether a model can take the image as a plain URL (no bytes needed). */
export const takesUrl = (m) => m.kind === "video" || m.dialect === "size";

/** The first image in an images reply: { b64 } or { url }. */
export function imageOf(reply) {
  const d = reply?.data?.[0];
  if (d?.b64_json) return { b64: d.b64_json };
  if (d?.url) return { url: d.url };
  return null;
}

// ---- errors ---------------------------------------------------------------------

/**
 * An API failure in words a buyer can act on. kind: "key" (set the key),
 * "balance" (top up), "model" (not available to this key now), "refused"
 * (content review), "copyright", "image" (upstream couldn't read the image),
 * "busy" (try again), "suspended", "failed".
 */
export function classifyError(status, body) {
  let message = typeof body === "string" ? body.slice(0, 300) : "";
  let code = "";
  try {
    const parsed = typeof body === "string" ? JSON.parse(body) : body;
    if (parsed && typeof parsed === "object") {
      const e = "error" in parsed ? parsed.error : parsed.output || parsed;
      if (typeof e === "string") message = e;
      else if (e && typeof e === "object") {
        if (typeof e.message === "string") message = e.message;
        if (typeof e.code === "string") code = e.code;
      }
    }
  } catch { /* plain text */ }

  if (status === 401 || code === "AuthenticationError") return { kind: "key", message };
  if (code === "AUTH_USER_DISABLED" || /user has been banned|用户已被封禁|使用者已被封禁/i.test(message)) return { kind: "suspended", message };
  const balanceCode = /^(insufficient_user_quota|insufficient_quota|insufficient_balance|balance_insufficient|quota_exceeded)$/i;
  const balanceMessage = /(?:balance|credits?|quota)\s+(?:is\s+|are\s+)?(?:too\s+low|insufficient|exhausted|not\s+enough)|(?:insufficient|not\s+enough)\s+(?:account\s+)?(?:balance|credits?|quota)|余额不足|餘額不足/i;
  if (status === 402 || balanceCode.test(code) || balanceMessage.test(message)) return { kind: "balance", message };
  if (code === "model_not_found" || /model_not_found|no available channel/i.test(message)) return { kind: "model", message };
  if (/copyright|版权|版權/i.test(message) || code === "IPInfringementSuspect") return { kind: "copyright", message };
  if (code === "DataInspectionFailed") return { kind: "refused", message };
  const moderation = /content[_ .-]?(?:policy|filter|moderation|safety)|(?:input|output)[_ .-]?text[_ .-]?sensitive|(?:input|output)[_ .-]?(?:image|video)[_ .-]?sensitive|sensitive[_ .-]?content|responsible[_ .-]?ai|safety[_ .-]?(?:check|violation|filter)|内容(?:审核|审查)|內容(?:審核|審查)/i;
  if (moderation.test(code) || moderation.test(message)) return { kind: "refused", message };
  if (/(download|fetch|retriev|access|load|read)\w*\s.*(image|url|file)|(image|url).*(download|fetch|unreachable|inaccessible|invalid url)|InvalidImage|image.*(timeout|timed out)/i.test(message)) return { kind: "image", message };
  if (status === 429 || status >= 500 || code === "RateLimitExceeded") return { kind: "busy", message };
  return { kind: "failed", message };
}

export function apiError(status, body) {
  const e = new Error(classifyError(status, body).message || `HTTP ${status}`);
  Object.assign(e, classifyError(status, body), { status });
  return e;
}
