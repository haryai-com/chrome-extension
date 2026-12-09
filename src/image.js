// Getting the picked image into a request. Tried in order, none sending the key:
//  1. fetch it from the extension (works when the image's server allows it,
//     or once the user has allowed this extension on that site);
//  2. fetch it inside the page, which has the page's cookies and referrer
//     (the context-menu click grants activeTab for that tab);
//  3. give up on the bytes: models that take a URL get the page's URL as is;
//     the panel offers to allow the site (an optional host permission).
// With the bytes, the image is resized into what the models accept (300 to
// 2048 px a side, at most about 3.5 MP) and sent as a JPEG data: URL; the
// gateway stores it and passes a link upstream.

const MAX_SIDE = 2048;
const MAX_PIXELS = 3_500_000;
const MIN_SIDE = 300;
const MAX_BYTES = 30 * 1024 * 1024;

export const originPattern = (url) => {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? `${u.protocol}//${u.hostname}/*` : null;
  } catch { return null; }
};

async function fromExtension(src) {
  const res = await fetch(src, { credentials: "omit" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  if (blob.size > MAX_BYTES) throw new Error("too-big");
  return blob;
}

async function fromPage(src, tabId, frameId) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId || 0] },
    args: [src, MAX_BYTES],
    func: async (url, max) => {
      try {
        const res = await fetch(url, { credentials: "include" });
        if (!res.ok) return { error: `HTTP ${res.status}` };
        const blob = await res.blob();
        if (blob.size > max) return { error: "too-big" };
        const data = await new Promise((ok, no) => {
          const fr = new FileReader();
          fr.onload = () => ok(fr.result);
          fr.onerror = () => no(fr.error);
          fr.readAsDataURL(blob);
        });
        return { data };
      } catch (e) {
        return { error: String(e?.message || e) };
      }
    },
  });
  if (!r?.result?.data) throw new Error(r?.result?.error || "no result");
  return (await fetch(r.result.data)).blob();
}

/** The picked image's bytes, or null when neither way can read them. */
export async function readImage(src, { tabId, frameId } = {}) {
  if (src.startsWith("data:")) return (await fetch(src)).blob();
  try { return await fromExtension(src); } catch { /* next */ }
  if (tabId != null) {
    try { return await fromPage(src, tabId, frameId); } catch { /* next */ }
  }
  return null;
}

/** Natural size of an image URL (for when only the URL is usable). */
export function sizeOf(url) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => ok({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => no(new Error("load"));
    img.src = url;
  });
}

/** The image resized into the models' limits, as a JPEG blob and data: URL. */
export async function prepare(blob) {
  const src = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    let w = img.naturalWidth || 1024;
    let h = img.naturalHeight || 1024;
    let k = Math.min(1, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)));
    if (Math.min(w, h) * k < MIN_SIDE) k = Math.min(MIN_SIDE / Math.min(w, h), MAX_SIDE / Math.max(w, h));
    w = Math.round(w * k);
    h = Math.round(h * k);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; // transparent PNGs become white, not black
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const out = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
    const url = await new Promise((ok, no) => {
      const fr = new FileReader();
      fr.onload = () => ok(fr.result);
      fr.onerror = () => no(fr.error);
      fr.readAsDataURL(out);
    });
    return { blob: out, url, width: w, height: h };
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** Seedance and HappyWan take images from 2:5 to 5:2. */
export const videoShapeOk = (w, h) => w / h >= 0.4 && w / h <= 2.5;
